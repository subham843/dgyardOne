const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { DesktopLicenseStore } = require('./license-store');

function signForTest(payload, privateKeyPem) {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.sign(null, Buffer.from(encoded, 'utf8'), privateKeyPem).toString('base64url');
  return `CTK1.${encoded}.${sig}`;
}

test('DesktopLicenseStore activates hardware-locked token, detects clock rollback, and enforces expiry', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dgyard-lic-'));
  let fakeNow = Date.UTC(2026, 11, 10, 10, 0, 0);
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  const store = new DesktopLicenseStore(tmpDir, {
    hardwareCode: 'REQ-AAAA-BBBB-CCCC-DDDD',
    nowFn: () => fakeNow,
  });

  assert.equal(store.getStatus().status, 'UNLICENSED');

  const wrongHwToken = signForTest(
    {
      v: 1,
      licenseId: 'lic-wrong',
      licenseKey: 'CTRK-1111-2222-3333-4444',
      businessId: 'biz-1',
      businessName: 'Test Co',
      planTier: 'OFFLINE',
      billingCycle: 'WEEKLY',
      durationDays: 7,
      maxUsers: 5,
      maxDevices: 1,
      machineFingerprint: 'REQ-9999-9999-9999-9999',
      issuedAt: new Date(fakeNow).toISOString(),
      expiresAt: new Date(fakeNow + 7 * 86400_000).toISOString(),
    },
    privateKey,
  );
  const wrongRes = store.activateOffline(wrongHwToken, publicKey);
  assert.equal(wrongRes.ok, false);

  const validToken = signForTest(
    {
      v: 1,
      licenseId: 'lic-ok',
      licenseKey: 'CTRK-ABCD-EFGH-JKLM-NPQR',
      businessId: 'biz-1',
      businessName: 'Glow Distributors',
      planTier: 'OFFLINE',
      billingCycle: 'WEEKLY',
      durationDays: 7,
      maxUsers: 5,
      maxDevices: 1,
      machineFingerprint: 'REQ-AAAA-BBBB-CCCC-DDDD',
      issuedAt: new Date(fakeNow).toISOString(),
      expiresAt: new Date(fakeNow + 7 * 86400_000).toISOString(),
    },
    privateKey,
  );
  const okRes = store.activateOffline(validToken, publicKey);
  assert.equal(okRes.ok, true);
  assert.equal(okRes.status.status, 'ACTIVE');
  assert.equal(okRes.status.daysRemaining, 7);

  // Advance clock 3 days cleanly
  fakeNow += 3 * 86400_000;
  assert.equal(store.getStatus().daysRemaining, 4);

  // Roll Windows clock backward by 2 days -> CLOCK_TAMPERED
  fakeNow -= 2 * 86400_000;
  assert.equal(store.getStatus().status, 'CLOCK_TAMPERED');

  // Restore forward past 7 days -> EXPIRED
  fakeNow += 8 * 86400_000;
  assert.equal(store.getStatus().status, 'EXPIRED');

  fs.rmSync(tmpDir, { recursive: true, force: true });
});
