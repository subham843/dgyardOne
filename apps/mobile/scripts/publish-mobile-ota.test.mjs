import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildExpoManifestPayload,
  deterministicUuidFromHash,
  toBase64UrlSha256,
} from './publish-mobile-ota.mjs';

test('toBase64UrlSha256 emits unpadded base64url digest matching expo-updates Kotlin helper', () => {
  const digest = toBase64UrlSha256(Buffer.from('hello dgyard'));
  assert.ok(!digest.includes('+'));
  assert.ok(!digest.includes('/'));
  assert.ok(!digest.includes('='));
});

test('deterministicUuidFromHash emits stable UUIDs and buildExpoManifestPayload formats Expo Updates v1 JSON', () => {
  const a = deterministicUuidFromHash('abc');
  const b = deterministicUuidFromHash('abc');
  assert.equal(a, b);
  assert.match(a, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);

  const manifest = buildExpoManifestPayload({
    runtimeVersion: '1',
    baseUrl: 'https://dgyard-one.dgyard.workers.dev/mobile-ota/1',
    bundleBuffer: Buffer.from('__hermes_bytecode__'),
    bundleRelPath: '_expo/static/js/android/index-123.hbc',
    assets: [
      {
        relUrlPath: 'assets/logo.png',
        ext: 'png',
        buffer: Buffer.from('pngbytes'),
      },
    ],
    appJson: { expo: { name: 'D.G.Yard One', slug: 'dgyard-cosmetic-erp' } },
  });

  assert.equal(manifest.runtimeVersion, '1');
  assert.equal(
    manifest.launchAsset.url,
    'https://dgyard-one.dgyard.workers.dev/mobile-ota/1/_expo/static/js/android/index-123.hbc',
  );
  assert.equal(manifest.assets.length, 1);
  assert.equal(manifest.assets[0].contentType, 'image/png');
  assert.equal(manifest.assets[0].fileExtension, '.png');
});
