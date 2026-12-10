const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

function createEmptyStore() {
  return {
    version: 1,
    snapshot: null,
    getCache: {},
    queue: [],
    meta: {
      lastSyncAt: null,
      autoSync: true,
    },
    authCache: {},
  };
}

class DesktopLocalStore {
  constructor(userDataDir) {
    this.filePath = path.join(userDataDir, 'dgyard-local-db.json');
    this.data = this.load();
  }

  setDataDir(nextDir) {
    this.filePath = path.join(nextDir, 'dgyard-local-db.json');
    this.data = this.load();
    return this.filePath;
  }

  load() {
    try {
      if (!fs.existsSync(this.filePath)) {
        return createEmptyStore();
      }
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw);
      return {
        ...createEmptyStore(),
        ...parsed,
        meta: { ...createEmptyStore().meta, ...(parsed.meta || {}) },
        getCache: parsed.getCache || {},
        queue: Array.isArray(parsed.queue) ? parsed.queue : [],
        authCache: parsed.authCache || {},
      };
    } catch {
      return createEmptyStore();
    }
  }

  persist() {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmpPath = `${this.filePath}.tmp`;
    const serialized = JSON.stringify(this.data);
    fs.writeFileSync(tmpPath, serialized, 'utf8');
    try {
      fs.renameSync(tmpPath, this.filePath);
    } catch {
      fs.writeFileSync(this.filePath, serialized, 'utf8');
      try {
        fs.unlinkSync(tmpPath);
      } catch {
        // ignore cleanup error
      }
    }
  }

  getState() {
    return {
      version: this.data.version,
      snapshot: this.data.snapshot,
      getCache: this.data.getCache,
      queue: this.data.queue,
      meta: this.data.meta,
      hasOfflineUsers: Object.keys(this.data.authCache || {}).length > 0,
      dbFilePath: this.filePath,
    };
  }

  saveSnapshot(snapshot) {
    this.data.snapshot = snapshot;
    if (snapshot && snapshot.serverTime) {
      this.data.meta.lastSyncAt = snapshot.serverTime;
    }
    this.persist();
    return { ok: true, lastSyncAt: this.data.meta.lastSyncAt };
  }

  setCacheEntry(key, value) {
    if (!key) return { ok: false };
    this.data.getCache[key] = value;
    this.persist();
    return { ok: true };
  }

  setQueue(queue) {
    this.data.queue = Array.isArray(queue) ? queue : [];
    this.persist();
    return { ok: true, count: this.data.queue.length };
  }

  setMeta(patch) {
    this.data.meta = {
      ...this.data.meta,
      ...(patch || {}),
    };
    this.persist();
    return this.data.meta;
  }

  saveAuth(identifier, password, user) {
    const keys = new Set();
    if (identifier && typeof identifier === 'string') {
      keys.add(identifier.trim().toLowerCase());
    }
    if (user && typeof user.mobile === 'string' && user.mobile.trim()) {
      keys.add(user.mobile.trim().toLowerCase());
    }
    if (user && typeof user.email === 'string' && user.email.trim()) {
      keys.add(user.email.trim().toLowerCase());
    }
    if (keys.size === 0 || !password) return { ok: false };

    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(password, salt, 32).toString('hex');
    const entry = {
      salt,
      hash: derived,
      user,
      savedAt: new Date().toISOString(),
    };
    for (const k of keys) {
      this.data.authCache[k] = entry;
    }
    this.persist();
    return { ok: true };
  }

  verifyOfflineLogin(identifier, password) {
    const key = typeof identifier === 'string' ? identifier.trim().toLowerCase() : '';
    const entry = key ? this.data.authCache[key] : null;
    if (!entry || !password) {
      return { ok: false, reason: 'NOT_CACHED' };
    }
    try {
      const candidate = crypto.scryptSync(password, entry.salt, 32);
      const expected = Buffer.from(entry.hash, 'hex');
      if (candidate.length !== expected.length || !crypto.timingSafeEqual(candidate, expected)) {
        return { ok: false, reason: 'INVALID_PASSWORD' };
      }
      return {
        ok: true,
        user: entry.user,
        savedAt: entry.savedAt,
      };
    } catch {
      return { ok: false, reason: 'VERIFY_ERROR' };
    }
  }
}

module.exports = { DesktopLocalStore };
