import crypto from 'node:crypto';
import type { SignedLicensePayload } from '@dgyard/shared';

const KEY_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export function generateEd25519KeyPair(): { publicKeyPem: string; privateKeyPem: string } {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  return { publicKeyPem: publicKey, privateKeyPem: privateKey };
}

export function generateHumanLicenseKey(): string {
  const bytes = crypto.randomBytes(16);
  const groups: string[] = [];
  for (let g = 0; g < 4; g++) {
    let chunk = '';
    for (let i = 0; i < 4; i++) {
      chunk += KEY_ALPHABET[bytes[g * 4 + i] % KEY_ALPHABET.length];
    }
    groups.push(chunk);
  }
  return `CTRK-${groups.join('-')}`;
}

export function signLicensePayload(
  payload: SignedLicensePayload,
  privateKeyPem: string,
): string {
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto.sign(null, Buffer.from(encodedPayload, 'utf8'), privateKeyPem);
  return `CTK1.${encodedPayload}.${signature.toString('base64url')}`;
}

export function verifySignedLicenseToken(
  token: string,
  publicKeyPem: string,
):
  | { valid: true; payload: SignedLicensePayload }
  | { valid: false; reason: string } {
  const trimmed = token.trim();
  const parts = trimmed.split('.');
  if (parts.length !== 3 || parts[0] !== 'CTK1') {
    return { valid: false, reason: 'Invalid D.G.Yard One license token format' };
  }

  const [, encodedPayload, encodedSig] = parts;
  if (!encodedPayload || !encodedSig) {
    return { valid: false, reason: 'Malformed license token' };
  }

  let signatureValid = false;
  try {
    signatureValid = crypto.verify(
      null,
      Buffer.from(encodedPayload, 'utf8'),
      publicKeyPem,
      Buffer.from(encodedSig, 'base64url'),
    );
  } catch {
    return { valid: false, reason: 'Cryptographic signature verification failed' };
  }

  if (!signatureValid) {
    return { valid: false, reason: 'License signature is invalid or tampered' };
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8'),
    ) as SignedLicensePayload;
    if (!parsed || parsed.v !== 1 || !parsed.businessId || !parsed.licenseKey) {
      return { valid: false, reason: 'Incomplete license payload' };
    }
    return { valid: true, payload: parsed };
  } catch {
    return { valid: false, reason: 'Corrupt license payload JSON' };
  }
}
