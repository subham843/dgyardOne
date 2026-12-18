import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mobileRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(mobileRoot, '..', '..');
const webPublicOtaRoot = path.join(repoRoot, 'apps', 'web', 'public', 'mobile-ota');
const webOutOtaRoot = path.join(repoRoot, 'apps', 'web', 'out', 'mobile-ota');

const OTA_ORIGIN =
  (process.env.DGYARD_MOBILE_OTA_ORIGIN || 'https://dgyard-one.dgyard.workers.dev').replace(
    /\/+$/,
    '',
  );

export function toBase64UrlSha256(buf) {
  return crypto
    .createHash('sha256')
    .update(buf)
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

export function deterministicUuidFromHash(hexOrStr) {
  const hex = crypto.createHash('sha256').update(hexOrStr).digest('hex');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `4${hex.slice(13, 16)}`,
    `8${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join('-');
}

const EXT_CONTENT_TYPE = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  ttf: 'font/ttf',
  otf: 'font/otf',
  json: 'application/json',
  lottie: 'application/json',
  bundle: 'application/javascript',
  hbc: 'application/javascript',
  js: 'application/javascript',
};

export function buildExpoManifestPayload({
  runtimeVersion,
  baseUrl,
  bundleBuffer,
  bundleRelPath,
  assets,
  appJson,
  createdAt = new Date().toISOString(),
}) {
  const bundleHash = toBase64UrlSha256(bundleBuffer);
  const bundleKey = crypto.createHash('md5').update(bundleBuffer).digest('hex');
  const bundleExt = path.extname(bundleRelPath) || '.bundle';

  const manifestAssets = assets.map((asset) => {
    const extNoDot = String(asset.ext || '').replace(/^\./, '').toLowerCase();
    return {
      hash: toBase64UrlSha256(asset.buffer),
      key: crypto.createHash('md5').update(asset.buffer).digest('hex'),
      contentType: EXT_CONTENT_TYPE[extNoDot] || 'application/octet-stream',
      fileExtension: extNoDot ? `.${extNoDot}` : undefined,
      url: `${baseUrl}/${asset.relUrlPath.replace(/^\/+/, '')}`,
    };
  });

  const digestSeed = [
    runtimeVersion,
    bundleHash,
    ...manifestAssets.map((a) => `${a.key}:${a.hash}`),
  ].join('\n');

  return {
    id: deterministicUuidFromHash(digestSeed),
    createdAt,
    runtimeVersion: String(runtimeVersion),
    launchAsset: {
      hash: bundleHash,
      key: bundleKey,
      contentType: 'application/javascript',
      fileExtension: bundleExt,
      url: `${baseUrl}/${bundleRelPath.replace(/^\/+/, '')}`,
    },
    assets: manifestAssets,
    metadata: {},
    extra: {
      expoClient: appJson?.expo || {},
    },
  };
}

function main() {
  const appJson = JSON.parse(fs.readFileSync(path.join(mobileRoot, 'app.json'), 'utf8'));
  const runtimeVersion = String(appJson?.expo?.runtimeVersion || '1');
  const exportDir = path.join(mobileRoot, '.expo-ota-export');

  fs.rmSync(exportDir, { recursive: true, force: true });
  console.log(`[ota:mobile] Exporting Android JS bundle (runtimeVersion=${runtimeVersion})...`);
  execSync(`npx expo export --platform android --output-dir "${exportDir}"`, {
    cwd: mobileRoot,
    stdio: 'inherit',
    env: {
      ...process.env,
      EXPO_NO_TELEMETRY: '1',
      EXPO_OFFLINE: '1',
    },
  });

  const metadata = JSON.parse(fs.readFileSync(path.join(exportDir, 'metadata.json'), 'utf8'));
  const androidMeta = metadata?.fileMetadata?.android;
  if (!androidMeta?.bundle) {
    throw new Error('Missing android bundle entry in metadata.json');
  }

  const bundleRel = androidMeta.bundle.replace(/\\/g, '/').replace(/^\/+/, '');
  const bundleFullPath = path.join(exportDir, bundleRel);
  const bundleBuffer = fs.readFileSync(bundleFullPath);

  const collectedAssets = (androidMeta.assets || []).map((a) => {
    const rel = String(a.path).replace(/\\/g, '/').replace(/^\/+/, '');
    const buf = fs.readFileSync(path.join(exportDir, rel));
    return {
      relUrlPath: rel,
      srcPath: path.join(exportDir, rel),
      ext: a.ext || '',
      buffer: buf,
    };
  });

  const baseUrl = `${OTA_ORIGIN}/mobile-ota/${runtimeVersion}`;
  const manifest = buildExpoManifestPayload({
    runtimeVersion,
    baseUrl,
    bundleBuffer,
    bundleRelPath: bundleRel,
    assets: collectedAssets,
    appJson,
  });

  for (const targetRoot of [webPublicOtaRoot, webOutOtaRoot]) {
    if (targetRoot === webOutOtaRoot && !fs.existsSync(path.join(repoRoot, 'apps', 'web', 'out'))) {
      continue;
    }
    const runtimeDir = path.join(targetRoot, runtimeVersion);
    fs.rmSync(runtimeDir, { recursive: true, force: true });
    fs.mkdirSync(runtimeDir, { recursive: true });

    const bundleOut = path.join(runtimeDir, bundleRel);
    fs.mkdirSync(path.dirname(bundleOut), { recursive: true });
    fs.copyFileSync(bundleFullPath, bundleOut);

    for (const a of collectedAssets) {
      const assetOut = path.join(runtimeDir, a.relUrlPath);
      fs.mkdirSync(path.dirname(assetOut), { recursive: true });
      fs.copyFileSync(a.srcPath, assetOut);
    }

    fs.writeFileSync(path.join(runtimeDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  }

  fs.rmSync(exportDir, { recursive: true, force: true });
  console.log(
    `[ota:mobile] Published manifest id=${manifest.id} (${collectedAssets.length} assets) to /mobile-ota/${runtimeVersion}/manifest.json`,
  );
}

const isEntry =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isEntry) {
  main();
}
