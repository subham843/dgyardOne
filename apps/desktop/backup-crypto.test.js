const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { encryptCosmoBackup, decryptCosmoBackup } = require('./backup-crypto');
const { DesktopDataConfig } = require('./desktop-config');
const { DesktopLocalStore } = require('./local-store');

test('Desktop backup encryption & configurable data path migration work cleanly', () => {
  const sample = {
    version: '1.0',
    exportedAt: '2026-12-10T10:00:00.000Z',
    business: { name: 'Universal Distributor' },
    products: [{ sku: 'SKU-1', name: 'Serum' }],
  };
  const encrypted = encryptCosmoBackup(sample, 'MyPass123');
  assert.throws(() => decryptCosmoBackup(encrypted), /BACKUP_PASSWORD_REQUIRED/);
  assert.deepEqual(decryptCosmoBackup(encrypted, 'MyPass123'), sample);

  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dgyard-path-'));
  const userDataDir = path.join(rootDir, 'userData');
  const docsDir = path.join(rootDir, 'Documents');
  const customDir = path.join(rootDir, 'CustomVaultData');
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.writeFileSync(path.join(userDataDir, 'dgyard-local-db.json'), '{"version":1}', 'utf8');

  const cfg = new DesktopDataConfig(userDataDir, docsDir);
  assert.ok(fs.existsSync(path.join(cfg.getPaths().dataDir, 'dgyard-local-db.json')));

  const updated = cfg.changeDataDir(customDir, true);
  assert.equal(updated.dataDir, path.resolve(customDir));
  assert.ok(fs.existsSync(path.join(updated.dataDir, 'dgyard-local-db.json')));
  assert.ok(fs.existsSync(updated.backupsDir));

  fs.rmSync(rootDir, { recursive: true, force: true });
});

test('Desktop multi-company vaults isolate local DB & credentials per company', () => {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dgyard-multico-'));
  const userDataDir = path.join(rootDir, 'userData');
  const docsDir = path.join(rootDir, 'Documents');
  fs.mkdirSync(userDataDir, { recursive: true });

  const cfg = new DesktopDataConfig(userDataDir, docsDir);
  const store = new DesktopLocalStore(cfg.getPaths().dataDir);
  store.saveAuth('9999900001', 'pass1', { fullName: 'Owner Default', roleCode: 'OWNER' });

  const co2 = cfg.createCompany({
    name: 'Sunrise Pharma Distributors',
    gstin: '27AAAAA0000A1Z5',
    city: 'Mumbai',
    industryType: 'PHARMA_COSMETIC',
  });
  store.setDataDir(co2.paths.dataDir);
  assert.equal(store.getState().hasOfflineUsers, false);

  store.saveAuth('8888800002', 'pass2', { fullName: 'Owner Sunrise', roleCode: 'OWNER' });
  assert.equal(store.verifyOfflineLogin('8888800002', 'pass2').ok, true);
  assert.equal(store.verifyOfflineLogin('9999900001', 'pass1').ok, false);

  const backToDefault = cfg.switchCompany('default');
  store.setDataDir(backToDefault.paths.dataDir);
  assert.equal(store.verifyOfflineLogin('9999900001', 'pass1').ok, true);
  assert.equal(store.verifyOfflineLogin('8888800002', 'pass2').ok, false);

  fs.rmSync(rootDir, { recursive: true, force: true });
});
