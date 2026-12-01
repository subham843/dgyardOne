const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const { DesktopLocalStore } = require('./local-store');

test('DesktopLocalStore persists snapshots, queues, and offline login credentials', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dgyard-desktop-store-'));
  try {
    const store = new DesktopLocalStore(tmpDir);
    const sampleUser = {
      profileId: 'prof-1',
      memberId: 'mem-1',
      fullName: 'Subham Kumar',
      mobile: '8298955009',
      email: 'admin@dgyard.com',
      roleCode: 'OWNER',
    };

    const saveAuthRes = store.saveAuth('8298955009', 'Secret@123', sampleUser);
    assert.equal(saveAuthRes.ok, true);

    store.saveSnapshot({
      serverTime: '2026-12-01T10:00:00.000Z',
      products: [{ id: 'p1', name: 'Lipstick' }],
      dealers: [{ id: 'd1', name: 'Asha' }],
    });
    store.setQueue([{ id: 'web-1', path: '/orders', status: 'PENDING' }]);
    store.setCacheEntry('/dealers', [{ id: 'd1', name: 'Asha' }]);

    // Re-open store from disk to verify durable persistence
    const reopened = new DesktopLocalStore(tmpDir);
    const state = reopened.getState();
    assert.equal(state.snapshot.products.length, 1);
    assert.equal(state.queue.length, 1);
    assert.equal(state.meta.lastSyncAt, '2026-12-01T10:00:00.000Z');
    assert.equal(state.getCache['/dealers'][0].name, 'Asha');

    const okMobile = reopened.verifyOfflineLogin('8298955009', 'Secret@123');
    assert.equal(okMobile.ok, true);
    assert.equal(okMobile.user.profileId, 'prof-1');

    const okEmail = reopened.verifyOfflineLogin('ADMIN@DGYARD.COM', 'Secret@123');
    assert.equal(okEmail.ok, true);

    const badPass = reopened.verifyOfflineLogin('8298955009', 'WrongPass');
    assert.equal(badPass.ok, false);
    assert.equal(badPass.reason, 'INVALID_PASSWORD');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
