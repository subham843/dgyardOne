import crypto from 'node:crypto';
import zlib from 'node:zlib';

const DEFAULT_BACKUP_SECRET = 'dgyard-cosmotrack-backup-envelope-v1';

export interface EncryptedBackupEnvelope {
  format: 'COSMOTRACK_BAK_V1';
  encrypted: true;
  passwordProtected: boolean;
  businessName: string;
  exportedAt: string;
  salt: string;
  iv: string;
  tag: string;
  sha256: string;
  ciphertext: string;
}

function deriveBackupKey(password: string | undefined, saltHex: string): Buffer {
  const secret = password && password.trim().length > 0 ? password.trim() : DEFAULT_BACKUP_SECRET;
  return crypto.scryptSync(secret, Buffer.from(saltHex, 'hex'), 32);
}

export function encryptCosmoBackup(
  backupPayload: Record<string, unknown>,
  password?: string,
): string {
  const rawJson = JSON.stringify(backupPayload);
  const compressed = zlib.gzipSync(Buffer.from(rawJson, 'utf8'));
  const salt = crypto.randomBytes(16).toString('hex');
  const iv = crypto.randomBytes(12);
  const key = deriveBackupKey(password, salt);

  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(compressed), cipher.final()]);
  const tag = cipher.getAuthTag();
  const sha256 = crypto.createHash('sha256').update(rawJson, 'utf8').digest('hex');

  const businessObj = backupPayload.business as { name?: string } | undefined;
  const envelope: EncryptedBackupEnvelope = {
    format: 'COSMOTRACK_BAK_V1',
    encrypted: true,
    passwordProtected: Boolean(password && password.trim().length > 0),
    businessName: businessObj?.name || 'D.G.Yard One Business',
    exportedAt:
      typeof backupPayload.exportedAt === 'string'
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

export function decryptCosmoBackup(
  rawText: string,
  password?: string,
): Record<string, unknown> {
  const parsed = JSON.parse(rawText) as Record<string, unknown>;
  if (parsed && parsed.version === '1.0' && parsed.format !== 'COSMOTRACK_BAK_V1') {
    return parsed;
  }

  if (!parsed || parsed.format !== 'COSMOTRACK_BAK_V1') {
    throw new Error('Unrecognized D.G.Yard One backup file format.');
  }

  const env = parsed as unknown as EncryptedBackupEnvelope;
  if (env.passwordProtected && (!password || !password.trim())) {
    throw new Error('BACKUP_PASSWORD_REQUIRED');
  }

  const key = deriveBackupKey(password, env.salt);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(env.iv, 'hex'));
  decipher.setAuthTag(Buffer.from(env.tag, 'hex'));

  let decrypted: Buffer;
  try {
    decrypted = Buffer.concat([
      decipher.update(Buffer.from(env.ciphertext, 'base64')),
      decipher.final(),
    ]);
  } catch {
    throw new Error(
      env.passwordProtected
        ? 'Incorrect backup password or corrupted .cosmobak file.'
        : 'Corrupted or tampered .cosmobak backup file.',
    );
  }

  const rawJson = zlib.gunzipSync(decrypted).toString('utf8');
  const checkHash = crypto.createHash('sha256').update(rawJson, 'utf8').digest('hex');
  if (checkHash !== env.sha256) {
    throw new Error('Backup integrity SHA-256 verification failed.');
  }

  return JSON.parse(rawJson) as Record<string, unknown>;
}
