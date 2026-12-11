const crypto = require('crypto');
const zlib = require('zlib');

const DEFAULT_BACKUP_SECRET = 'dgyard-cosmotrack-backup-envelope-v1';

function deriveBackupKey(password, saltHex) {
  const secret =
    password && String(password).trim().length > 0
      ? String(password).trim()
      : DEFAULT_BACKUP_SECRET;
  return crypto.scryptSync(secret, Buffer.from(saltHex, 'hex'), 32);
}

function encryptCosmoBackup(backupPayload, password) {
  const rawJson = JSON.stringify(backupPayload);
  const compressed = zlib.gzipSync(Buffer.from(rawJson, 'utf8'));
  const salt = crypto.randomBytes(16).toString('hex');
  const iv = crypto.randomBytes(12);
  const key = deriveBackupKey(password, salt);

  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(compressed), cipher.final()]);
  const tag = cipher.getAuthTag();
  const sha256 = crypto.createHash('sha256').update(rawJson, 'utf8').digest('hex');

  const businessObj = backupPayload && backupPayload.business ? backupPayload.business : {};
  const envelope = {
    format: 'COSMOTRACK_BAK_V1',
    encrypted: true,
    passwordProtected: Boolean(password && String(password).trim().length > 0),
    businessName: businessObj.name || 'D.G.Yard One Business',
    exportedAt:
      backupPayload && typeof backupPayload.exportedAt === 'string'
        ? backupPayload.exportedAt
        : new Date().toISOString(),
    salt,
    iv: iv.toString('hex'),
    tag: tag.toString('hex'),
    sha256,
    ciphertext: ciphertext.toString('base64'),
  };

  return JSON.stringify(envelope);
}

function decryptCosmoBackup(rawText, password) {
  const parsed = JSON.parse(rawText);
  if (parsed && parsed.version === '1.0' && parsed.format !== 'COSMOTRACK_BAK_V1' && parsed.format !== 'DGYARD_BAK_V1') {
    return parsed;
  }
  if (!parsed || (parsed.format !== 'COSMOTRACK_BAK_V1' && parsed.format !== 'DGYARD_BAK_V1')) {
    throw new Error('Unrecognized D.G.Yard One backup file format.');
  }
  if (parsed.passwordProtected && (!password || !String(password).trim())) {
    throw new Error('BACKUP_PASSWORD_REQUIRED');
  }

  const key = deriveBackupKey(password, parsed.salt);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(parsed.iv, 'hex'));
  decipher.setAuthTag(Buffer.from(parsed.tag, 'hex'));

  let decrypted;
  try {
    decrypted = Buffer.concat([
      decipher.update(Buffer.from(parsed.ciphertext, 'base64')),
      decipher.final(),
    ]);
  } catch {
    throw new Error(
      parsed.passwordProtected
        ? 'Incorrect backup password or corrupted .cosmobak file.'
        : 'Corrupted or tampered .cosmobak backup file.',
    );
  }

  const rawJson = zlib.gunzipSync(decrypted).toString('utf8');
  const checkHash = crypto.createHash('sha256').update(rawJson, 'utf8').digest('hex');
  if (checkHash !== parsed.sha256) {
    throw new Error('Backup integrity SHA-256 verification failed.');
  }

  return JSON.parse(rawJson);
}

module.exports = { encryptCosmoBackup, decryptCosmoBackup };
