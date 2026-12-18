const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const DEFAULT_OTA_BASE_URL =
  process.env.DGYARD_DESKTOP_OTA_URL || 'https://dgyard-one.dgyard.workers.dev';

function readJsonSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function sha256File(filePath) {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function sanitizeRelativeAssetPath(relPath) {
  const normalized = String(relPath || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '');
  if (!normalized || normalized.includes('..')) {
    throw new Error(`Unsafe OTA asset path: ${relPath}`);
  }
  return normalized;
}

/**
 * Resolves whether to serve from the user's synced OTA cache (`active/`) or the
 * installer's bundled `web-dist/`. Newer installer builds always win cleanly.
 */
function resolveInitialWebRoot(bundledDir, userDataDir) {
  const cacheRoot = path.join(userDataDir, 'web-ota-cache');
  const activeDir = path.join(cacheRoot, 'active');
  const bundledManifest = readJsonSafe(path.join(bundledDir, 'desktop-ota.json'));
  const activeManifest = readJsonSafe(path.join(activeDir, 'desktop-ota.json'));

  const activeValid =
    activeManifest &&
    typeof activeManifest.version === 'string' &&
    typeof activeManifest.builtAt === 'number' &&
    fs.existsSync(path.join(activeDir, 'index.html'));

  if (!activeValid) {
    return {
      webRoot: bundledDir,
      source: 'bundled',
      manifest: bundledManifest,
    };
  }

  const bundledBuiltAt = Number(bundledManifest?.builtAt || 0);
  if (activeManifest.builtAt > bundledBuiltAt) {
    return {
      webRoot: activeDir,
      source: 'ota',
      manifest: activeManifest,
    };
  }

  return {
    webRoot: bundledDir,
    source: 'bundled',
    manifest: bundledManifest,
  };
}

function partitionOtaFiles(remoteFiles, candidateSourceDirs) {
  const localIndex = new Map();
  for (const dir of candidateSourceDirs) {
    if (!dir) continue;
    const manifest = readJsonSafe(path.join(dir, 'desktop-ota.json'));
    if (!manifest || !Array.isArray(manifest.files)) continue;
    for (const entry of manifest.files) {
      if (entry?.sha256 && entry?.path && !localIndex.has(entry.sha256)) {
        const clean = entry.path.replace(/^\/+/, '');
        const fullPath = path.join(dir, clean);
        if (fs.existsSync(fullPath)) {
          localIndex.set(entry.sha256, fullPath);
        }
      }
    }
  }

  const copyFromLocal = [];
  const downloadRemote = [];
  for (const file of remoteFiles) {
    const cleanRel = sanitizeRelativeAssetPath(file.path);
    const cachedPath = localIndex.get(file.sha256);
    if (cachedPath) {
      copyFromLocal.push({ rel: cleanRel, sha256: file.sha256, srcPath: cachedPath });
    } else {
      downloadRemote.push({ rel: cleanRel, urlPath: file.path, sha256: file.sha256 });
    }
  }
  return { copyFromLocal, downloadRemote };
}

async function fetchWithTimeout(url, timeoutMs = 15000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: ctrl.signal,
      cache: 'no-store',
      headers: { Accept: 'application/json, */*' },
    });
  } finally {
    clearTimeout(timer);
  }
}

class DesktopWebOtaUpdater {
  constructor({ bundledDir, userDataDir, otaBaseUrl = DEFAULT_OTA_BASE_URL }) {
    this.bundledDir = bundledDir;
    this.userDataDir = userDataDir;
    this.otaBaseUrl = otaBaseUrl.replace(/\/+$/, '');
    this.cacheRoot = path.join(userDataDir, 'web-ota-cache');
    this.activeDir = path.join(this.cacheRoot, 'active');
    this.stagingDir = path.join(this.cacheRoot, 'staging');
    this.inFlight = null;

    const initial = resolveInitialWebRoot(bundledDir, userDataDir);
    this.currentWebRoot = initial.webRoot;
    this.currentSource = initial.source;
    this.currentManifest = initial.manifest;
    this.pendingOtaDir = null;
    this.pendingVersion = null;
  }

  getActiveWebRoot() {
    return this.currentWebRoot;
  }

  getStatus() {
    return {
      source: this.currentSource,
      activeVersion: this.currentManifest?.version || null,
      pendingVersion: this.pendingVersion,
      updateReady: Boolean(this.pendingOtaDir),
    };
  }

  applyPendingUpdate() {
    if (!this.pendingOtaDir || !fs.existsSync(path.join(this.pendingOtaDir, 'index.html'))) {
      return { applied: false };
    }
    this.currentWebRoot = this.pendingOtaDir;
    this.currentSource = 'ota';
    this.currentManifest = readJsonSafe(path.join(this.pendingOtaDir, 'desktop-ota.json'));
    this.pendingOtaDir = null;
    const version = this.pendingVersion;
    this.pendingVersion = null;
    return { applied: true, version };
  }

  async checkAndSync() {
    if (this.inFlight) return this.inFlight;
    this.inFlight = this._runSync().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  async _runSync() {
    try {
      const manifestUrl = `${this.otaBaseUrl}/desktop-ota.json?t=${Date.now()}`;
      const res = await fetchWithTimeout(manifestUrl, 10000);
      if (!res.ok) return { updated: false, reason: `HTTP ${res.status}` };

      const remote = await res.json();
      if (!remote || typeof remote.version !== 'string' || !Array.isArray(remote.files)) {
        return { updated: false, reason: 'Invalid remote OTA manifest' };
      }

      const currentBuiltAt = Number(this.currentManifest?.builtAt || 0);
      const currentVersion = this.currentManifest?.version || null;
      if (
        remote.version === currentVersion ||
        (this.pendingVersion && remote.version === this.pendingVersion) ||
        (currentBuiltAt > 0 && Number(remote.builtAt || 0) <= currentBuiltAt)
      ) {
        return { updated: false, version: currentVersion };
      }

      fs.rmSync(this.stagingDir, { recursive: true, force: true });
      fs.mkdirSync(this.stagingDir, { recursive: true });

      const { copyFromLocal, downloadRemote } = partitionOtaFiles(remote.files, [
        this.activeDir,
        this.bundledDir,
      ]);

      for (const item of copyFromLocal) {
        const dest = path.join(this.stagingDir, item.rel);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(item.srcPath, dest);
        if (sha256File(dest) !== item.sha256) {
          throw new Error(`Checksum mismatch after local copy for ${item.rel}`);
        }
      }

      const concurrency = 6;
      let idx = 0;
      const worker = async () => {
        while (idx < downloadRemote.length) {
          const current = downloadRemote[idx++];
          const fileUrl = `${this.otaBaseUrl}${current.urlPath}`;
          const fRes = await fetchWithTimeout(fileUrl, 20000);
          if (!fRes.ok) {
            throw new Error(`Failed downloading OTA file ${current.urlPath} (${fRes.status})`);
          }
          const buf = Buffer.from(await fRes.arrayBuffer());
          const actualSha = crypto.createHash('sha256').update(buf).digest('hex');
          if (actualSha !== current.sha256) {
            throw new Error(`SHA-256 mismatch for downloaded OTA file ${current.urlPath}`);
          }
          const dest = path.join(this.stagingDir, current.rel);
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.writeFileSync(dest, buf);
        }
      };
      await Promise.all(
        Array.from({ length: Math.min(concurrency, Math.max(1, downloadRemote.length)) }, worker),
      );

      fs.writeFileSync(path.join(this.stagingDir, 'desktop-ota.json'), JSON.stringify(remote));

      const backupDir = path.join(this.cacheRoot, 'active-prev');
      fs.rmSync(backupDir, { recursive: true, force: true });
      if (fs.existsSync(this.activeDir)) {
        fs.renameSync(this.activeDir, backupDir);
      }
      fs.renameSync(this.stagingDir, this.activeDir);
      fs.rmSync(backupDir, { recursive: true, force: true });

      this.pendingOtaDir = this.activeDir;
      this.pendingVersion = remote.version;
      return {
        updated: true,
        version: remote.version,
        downloadedCount: downloadRemote.length,
        reusedCount: copyFromLocal.length,
      };
    } catch (err) {
      fs.rmSync(this.stagingDir, { recursive: true, force: true });
      return {
        updated: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
}

module.exports = {
  DesktopWebOtaUpdater,
  partitionOtaFiles,
  resolveInitialWebRoot,
  sanitizeRelativeAssetPath,
};
