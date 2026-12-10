import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  generateEd25519KeyPair,
  generateHumanLicenseKey,
  signLicensePayload,
  verifySignedLicenseToken,
} from './license-crypto';

describe('LicenseCrypto (Ed25519)', () => {
  it('signs and verifies a hardware-locked license payload cleanly', () => {
    const { publicKeyPem, privateKeyPem } = generateEd25519KeyPair();
    const licenseKey = generateHumanLicenseKey();
    assert.match(licenseKey, /^CTRK-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);

    const token = signLicensePayload(
      {
        v: 1,
        licenseId: 'lic-1',
        licenseKey,
        businessId: 'biz-1',
        businessName: 'Glow Beauty Traders',
        planTier: 'OFFLINE',
        billingCycle: 'WEEKLY',
        durationDays: 7,
        maxUsers: 5,
        maxDevices: 1,
        machineFingerprint: 'REQ-ABCD-1234-EFGH-5678',
        issuedAt: '2026-12-10T00:00:00.000Z',
        expiresAt: '2026-12-17T00:00:00.000Z',
      },
      privateKeyPem,
    );

    const verified = verifySignedLicenseToken(token, publicKeyPem);
    assert.equal(verified.valid, true);
    if (verified.valid) {
      assert.equal(verified.payload.licenseKey, licenseKey);
      assert.equal(verified.payload.planTier, 'OFFLINE');
      assert.equal(verified.payload.billingCycle, 'WEEKLY');
      assert.equal(verified.payload.machineFingerprint, 'REQ-ABCD-1234-EFGH-5678');
    }
  });

  it('rejects tampered payload tokens', () => {
    const { publicKeyPem, privateKeyPem } = generateEd25519KeyPair();
    const token = signLicensePayload(
      {
        v: 1,
        licenseId: 'lic-2',
        licenseKey: generateHumanLicenseKey(),
        businessId: 'biz-1',
        businessName: 'Glow Beauty',
        planTier: 'OFFLINE',
        billingCycle: 'MONTHLY',
        durationDays: 30,
        maxUsers: 3,
        maxDevices: 1,
        machineFingerprint: null,
        issuedAt: '2026-12-10T00:00:00.000Z',
        expiresAt: '2027-01-09T00:00:00.000Z',
      },
      privateKeyPem,
    );

    const [, payloadPart, sigPart] = token.split('.');
    const decoded = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8'));
    decoded.expiresAt = '2099-12-31T00:00:00.000Z';
    const tamperedPayload = Buffer.from(JSON.stringify(decoded), 'utf8').toString('base64url');

    const result = verifySignedLicenseToken(`CTK1.${tamperedPayload}.${sigPart}`, publicKeyPem);
    assert.equal(result.valid, false);
  });
});
