import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { decryptCosmoBackup, encryptCosmoBackup } from './backup-crypto';

describe('BackupCrypto (.cosmobak AES-256-GCM)', () => {
  it('encrypts and decrypts backup payloads with optional password', () => {
    const sample = {
      version: '1.0',
      exportedAt: '2026-12-10T10:00:00.000Z',
      business: { name: 'Aurelia Cosmetics' },
      products: [{ sku: 'SKU-1', name: 'Lip Serum' }],
    };

    const protectedText = encryptCosmoBackup(sample, 'SecretPass#1');
    assert.throws(() => decryptCosmoBackup(protectedText), /BACKUP_PASSWORD_REQUIRED/);
    assert.throws(() => decryptCosmoBackup(protectedText, 'WrongPass'), /Incorrect backup password/);

    const restored = decryptCosmoBackup(protectedText, 'SecretPass#1');
    assert.deepEqual(restored, sample);

    const standardText = encryptCosmoBackup(sample);
    assert.deepEqual(decryptCosmoBackup(standardText), sample);
  });
});
