const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const crypto = require('node:crypto');
const {
  partitionOtaFiles,
  resolveInitialWebRoot,
  sanitizeRelativeAssetPath,
} = require('./desktop-web-updater');

test('sanitizeRelativeAssetPath blocks path traversal', () => {
  assert.equal(sanitizeRelativeAssetPath('/_next/static/app.js'), '_next/static/app.js');
  assert.throws(() => sanitizeRelativeAssetPath('../../etc/passwd'), /Unsafe OTA asset path/);
});

test('resolveInitialWebRoot chooses newer OTA cache or falls back to newer installer bundle', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dgyard-ota-test-'));
  try {
    const bundledDir = path.join(tmp, 'bundled');
    const userDataDir = path.join(tmp, 'userData');
    const activeDir = path.join(userDataDir, 'web-ota-cache', 'active');
    fs.mkdirSync(bundledDir, { recursive: true });
    fs.mkdirSync(activeDir, { recursive: true });

    fs.writeFileSync(path.join(bundledDir, 'index.html'), '<html>bundled</html>');
    fs.writeFileSync(
      path.join(bundledDir, 'desktop-ota.json'),
      JSON.stringify({ version: 'v1', builtAt: 1000, files: [] }),
    );
    fs.writeFileSync(path.join(activeDir, 'index.html'), '<html>ota</html>');
    fs.writeFileSync(
      path.join(activeDir, 'desktop-ota.json'),
      JSON.stringify({ version: 'v2', builtAt: 2000, files: [] }),
    );

    const otaChosen = resolveInitialWebRoot(bundledDir, userDataDir);
    assert.equal(otaChosen.source, 'ota');
    assert.equal(otaChosen.webRoot, activeDir);

    fs.writeFileSync(
      path.join(bundledDir, 'desktop-ota.json'),
      JSON.stringify({ version: 'v3', builtAt: 3000, files: [] }),
    );
    const bundledChosen = resolveInitialWebRoot(bundledDir, userDataDir);
    assert.equal(bundledChosen.source, 'bundled');
    assert.equal(bundledChosen.webRoot, bundledDir);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('partitionOtaFiles reuses unchanged cached files and downloads only changed ones', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dgyard-ota-diff-'));
  try {
    const bundledDir = path.join(tmp, 'bundled');
    fs.mkdirSync(bundledDir, { recursive: true });
    const sameContent = Buffer.from('console.log("same")');
    const sameSha = crypto.createHash('sha256').update(sameContent).digest('hex');
    fs.writeFileSync(path.join(bundledDir, 'app.js'), sameContent);
    fs.writeFileSync(
      path.join(bundledDir, 'desktop-ota.json'),
      JSON.stringify({
        version: 'v1',
        builtAt: 1000,
        files: [{ path: '/app.js', sha256: sameSha }],
      }),
    );

    const res = partitionOtaFiles(
      [
        { path: '/app.js', sha256: sameSha },
        { path: '/changed.js', sha256: 'deadbeef' },
      ],
      [bundledDir],
    );
    assert.equal(res.copyFromLocal.length, 1);
    assert.equal(res.copyFromLocal[0].rel, 'app.js');
    assert.equal(res.downloadRemote.length, 1);
    assert.equal(res.downloadRemote[0].rel, 'changed.js');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
