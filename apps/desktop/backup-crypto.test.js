const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { encryptCosmoBackup, decryptCosmoBackup } = require('./backup-crypto');
const { DesktopDataConfig } = require('./desktop-config');

test('Desktop backup encryption & Tally data path migration work cleanly', () => {
  const sample = {
    version: '1.0',
    exportedAt: '2026-12-10T10:00:00.000Z',
    business: { name: 'Cosmo Distributor' },
    products: [{ sku: 'SKU-1', name: 'Serum' }],
  };
  const encrypted = encryptCosmoBackup(sample, 'MyPass123');
  assert.throws(() => decryptCosmoBackup(encrypted), /BACKUP_PASSWORD_REQUIRED/);
  assert.deepEqual(decryptCosmoBackup(encrypted, 'MyPass123'), sample);

  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dgyard-path-'));
  const userDataDir = path.join(rootDir, 'userData');
  const docsDir = path.join(rootDir, 'Documents');
  const customDir = path.join(rootDir, 'CustomTallyData');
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
