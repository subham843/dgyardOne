const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const CLOCK_DRIFT_TOLERANCE_MS = 60 * 60 * 1000;
const LICENSE_SEAL_SALT = 'dgyard-cosmotrack-license-seal-v1';
const EMBEDDED_VENDOR_PUBLIC_KEY_PEM =
  '-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEARpDyQDDJ1dTzF+gwSDUuv2rXn1I/HiX7SPbqXfbhxyQ=\n-----END PUBLIC KEY-----\n';

function readWindowsMachineGuid() {
  if (process.platform !== 'win32') return '';
  try {
    const out = execFileSync(
      'reg',
      ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'],
      { encoding: 'utf8', timeout: 1500, windowsHide: true },
    );
    const match = /MachineGuid\s+REG_SZ\s+([a-zA-Z0-9-]+)/i.exec(out);
    return match ? match[1].trim() : '';
  } catch {
    return '';
  }
}

function computeHardwareCode(overrideSeed) {
  if (overrideSeed) {
    return overrideSeed;
  }
  const machineGuid = readWindowsMachineGuid();
  const net = os.networkInterfaces();
  const macs = Object.values(net)
    .flat()
    .filter((iface) => iface && !iface.internal && iface.mac && iface.mac !== '00:00:00:00:00:00')
    .map((iface) => iface.mac)
    .sort()
    .slice(0, 3)
    .join(',');

  const raw = [
    machineGuid,
    os.hostname(),
    os.platform(),
    os.arch(),
    os.cpus()?.[0]?.model || '',
    macs,
  ]
    .filter(Boolean)
    .join('|');

  const digest = crypto.createHash('sha256').update(raw).digest('hex').toUpperCase();
  return `REQ-${digest.slice(0, 4)}-${digest.slice(4, 8)}-${digest.slice(8, 12)}-${digest.slice(12, 16)}`;
}

function verifyToken(token, publicKeyPem) {
  if (!token || !publicKeyPem) {
    return { valid: false, reason: 'Missing license token or verification key' };
  }
  const parts = String(token).trim().split('.');
  if (parts.length !== 3 || parts[0] !== 'CTK1') {
    return { valid: false, reason: 'Invalid D.G.Yard One license token format' };
  }
  const [, encodedPayload, encodedSig] = parts;
  try {
    const ok = crypto.verify(
      null,
      Buffer.from(encodedPayload, 'utf8'),
      publicKeyPem,
      Buffer.from(encodedSig, 'base64url'),
    );
    if (!ok) {
      return { valid: false, reason: 'License signature mismatch' };
    }
    const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
    if (!payload || payload.v !== 1 || !payload.licenseKey || !payload.businessId) {
      return { valid: false, reason: 'Corrupt license payload' };
    }
    return { valid: true, payload };
  } catch {
    return { valid: false, reason: 'Failed to verify license signature' };
  }
}

class DesktopLicenseStore {
  constructor(userDataDir, options = {}) {
    this.filePath = path.join(userDataDir, 'dgyard-license.json');
    this.hardwareCode = computeHardwareCode(options.hardwareCode);
    this.nowFn = options.nowFn || (() => Date.now());
  }

  setDataDir(nextDir) {
    this.filePath = path.join(nextDir, 'dgyard-license.json');
    return this.filePath;
  }

  signRecord(record) {
    const body = JSON.stringify({
      publicKeyPem: record.publicKeyPem || null,
      signedToken: record.signedToken || null,
      maxSeenUtcMs: record.maxSeenUtcMs || 0,
      updatedAt: record.updatedAt || null,
    });
    return crypto
      .createHmac('sha256', `${LICENSE_SEAL_SALT}:${this.hardwareCode}`)
      .update(body)
      .digest('hex');
  }

  readRaw() {
    if (!fs.existsSync(this.filePath)) {
      return { exists: false, data: null, tampered: false };
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      const expected = this.signRecord(parsed);
      if (parsed.seal !== expected) {
        return { exists: true, data: parsed, tampered: true };
      }
      return { exists: true, data: parsed, tampered: false };
    } catch {
      return { exists: true, data: null, tampered: true };
    }
  }

  writeRecord(record) {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const payload = {
      publicKeyPem: record.publicKeyPem || null,
      signedToken: record.signedToken || null,
      maxSeenUtcMs: record.maxSeenUtcMs || this.nowFn(),
      updatedAt: new Date(this.nowFn()).toISOString(),
    };
    payload.seal = this.signRecord(payload);
    fs.writeFileSync(this.filePath, JSON.stringify(payload, null, 2), 'utf8');
    return payload;
  }

  syncPublicKey(publicKeyPem) {
    if (!publicKeyPem) return { ok: false };
    const existing = this.readRaw();
    const base = existing.data && !existing.tampered ? existing.data : {};
    this.writeRecord({
      ...base,
      publicKeyPem: String(publicKeyPem),
      maxSeenUtcMs: Math.max(Number(base.maxSeenUtcMs || 0), this.nowFn()),
    });
    return { ok: true };
  }

  activateOffline(signedToken, publicKeyPem) {
    const existing = this.readRaw();
    const resolvedKey =
      publicKeyPem ||
      (existing.data && !existing.tampered ? existing.data.publicKeyPem : null) ||
      process.env.DESKTOP_LICENSE_PUBLIC_KEY_PEM ||
      EMBEDDED_VENDOR_PUBLIC_KEY_PEM;

    const verified = verifyToken(signedToken, resolvedKey);
    if (!verified.valid) {
      return { ok: false, error: verified.reason };
    }

    const payload = verified.payload;
    if (payload.machineFingerprint && payload.machineFingerprint !== this.hardwareCode) {
      return {
        ok: false,
        error: `License is locked to hardware ${payload.machineFingerprint}, not this PC (${this.hardwareCode}).`,
      };
    }

    const nowMs = this.nowFn();
    const prevMaxSeen =
      existing.data && !existing.tampered ? Number(existing.data.maxSeenUtcMs || 0) : 0;
    if (prevMaxSeen > nowMs + CLOCK_DRIFT_TOLERANCE_MS) {
      return {
        ok: false,
        error: 'System clock appears rolled back. Correct Windows date/time to activate license.',
      };
    }

    if (payload.expiresAt) {
      const expMs = new Date(payload.expiresAt).getTime();
      if (Number.isFinite(expMs) && expMs <= nowMs) {
        return { ok: false, error: 'This offline license token has already expired.' };
      }
    }

    this.writeRecord({
      publicKeyPem: resolvedKey,
      signedToken: String(signedToken).trim(),
      maxSeenUtcMs: Math.max(prevMaxSeen, nowMs),
    });

    return { ok: true, status: this.getStatus() };
  }

  clearLicense() {
    if (fs.existsSync(this.filePath)) {
      fs.unlinkSync(this.filePath);
    }
    return { ok: true };
  }

  getStatus() {
    const nowMs = this.nowFn();
    const raw = this.readRaw();
    if (!raw.exists) {
      return {
        activated: false,
        valid: false,
        status: 'UNLICENSED',
        hardwareCode: this.hardwareCode,
      };
    }
    if (raw.tampered) {
      return {
        activated: false,
        valid: false,
        status: 'TAMPERED',
        hardwareCode: this.hardwareCode,
        reason: 'Local license store was modified or belongs to another machine.',
      };
    }

    const data = raw.data;
    if (!data.signedToken || !data.publicKeyPem) {
      return {
        activated: false,
        valid: false,
        status: 'UNLICENSED',
        hardwareCode: this.hardwareCode,
      };
    }

    if (Number(data.maxSeenUtcMs || 0) > nowMs + CLOCK_DRIFT_TOLERANCE_MS) {
      return {
        activated: true,
        valid: false,
        status: 'CLOCK_TAMPERED',
        hardwareCode: this.hardwareCode,
        reason: 'System date/time rolled backwards. Restore accurate Windows clock to continue.',
      };
    }

    const verified = verifyToken(data.signedToken, data.publicKeyPem);
    if (!verified.valid) {
      return {
        activated: false,
        valid: false,
        status: 'TAMPERED',
        hardwareCode: this.hardwareCode,
        reason: verified.reason,
      };
    }

    const payload = verified.payload;
    if (payload.machineFingerprint && payload.machineFingerprint !== this.hardwareCode) {
      return {
        activated: true,
        valid: false,
        status: 'HARDWARE_MISMATCH',
        hardwareCode: this.hardwareCode,
        reason: 'License is bound to another PC hardware fingerprint.',
      };
    }

    const effectiveNowMs = Math.max(nowMs, Number(data.maxSeenUtcMs || 0));
    if (effectiveNowMs > Number(data.maxSeenUtcMs || 0) + 60 * 1000) {
      this.writeRecord({
        ...data,
        maxSeenUtcMs: effectiveNowMs,
      });
    }

    const expMs = payload.expiresAt ? new Date(payload.expiresAt).getTime() : null;
    const daysRemaining =
      expMs !== null && Number.isFinite(expMs)
        ? Math.ceil((expMs - effectiveNowMs) / (24 * 60 * 60 * 1000))
        : null;

    if (expMs !== null && Number.isFinite(expMs) && expMs <= effectiveNowMs) {
      return {
        activated: true,
        valid: false,
        status: 'EXPIRED',
        hardwareCode: this.hardwareCode,
        licenseKey: payload.licenseKey,
        businessId: payload.businessId,
        businessName: payload.businessName,
        planTier: payload.planTier,
        billingCycle: payload.billingCycle,
        expiresAt: payload.expiresAt,
        daysRemaining: 0,
        reason: 'Offline license period expired.',
      };
    }

    return {
      activated: true,
      valid: true,
      status: 'ACTIVE',
      hardwareCode: this.hardwareCode,
      licenseKey: payload.licenseKey,
      businessId: payload.businessId,
      businessName: payload.businessName,
      planTier: payload.planTier,
      billingCycle: payload.billingCycle,
      maxUsers: payload.maxUsers,
      maxDevices: payload.maxDevices,
      expiresAt: payload.expiresAt,
      daysRemaining,
    };
  }
}

module.exports = { DesktopLicenseStore, computeHardwareCode, verifyToken };
