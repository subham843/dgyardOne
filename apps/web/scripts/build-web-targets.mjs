import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(__dirname, '..');
const outDir = path.join(webRoot, 'out');
const publicDir = path.join(webRoot, 'public');
const stageRoot = path.join(webRoot, '.out-stage');
const desktopStage = path.join(stageRoot, 'desktop-web');
const subpathStage = path.join(stageRoot, 'dgyardone-web');

function cleanDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

function copyFilteredStaticBuild(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  fs.cpSync(src, dest, {
    recursive: true,
    filter: (item) => {
      const rel = path.relative(src, item).replace(/\\/g, '/');
      return !rel.startsWith('mobile-ota') && rel !== '_headers';
    },
  });
}

function runNextExport(basePath) {
  cleanDir(outDir);
  cleanDir(path.join(webRoot, '.next'));
  execSync('npx next build', {
    cwd: webRoot,
    stdio: 'inherit',
    env: {
      ...process.env,
      NEXT_PUBLIC_BASE_PATH: basePath,
    },
  });
}

cleanDir(stageRoot);
fs.mkdirSync(stageRoot, { recursive: true });

console.log('[build-web-targets] Building Desktop/OTA root export (basePath="")...');
runNextExport('');
copyFilteredStaticBuild(outDir, desktopStage);
execSync(`node "${path.join(__dirname, 'generate-desktop-ota.mjs')}" "${desktopStage}"`, {
  cwd: webRoot,
  stdio: 'inherit',
});

console.log('[build-web-targets] Building Web subpath export (basePath="/dgyardone")...');
runNextExport('/dgyardone');
copyFilteredStaticBuild(outDir, subpathStage);

const subpathManifestPath = path.join(subpathStage, 'manifest.webmanifest');
if (fs.existsSync(subpathManifestPath)) {
  const manifest = JSON.parse(fs.readFileSync(subpathManifestPath, 'utf8'));
  manifest.start_url = '/dgyardone/dashboard/';
  if (Array.isArray(manifest.icons)) {
    manifest.icons = manifest.icons.map((icon) => ({
      ...icon,
      src:
        typeof icon.src === 'string' && icon.src.startsWith('/') && !icon.src.startsWith('/dgyardone/')
          ? `/dgyardone${icon.src}`
          : icon.src,
    }));
  }
  fs.writeFileSync(subpathManifestPath, JSON.stringify(manifest, null, 2));
}

cleanDir(outDir);
fs.mkdirSync(outDir, { recursive: true });
fs.cpSync(desktopStage, path.join(outDir, 'desktop-web'), { recursive: true });
fs.cpSync(subpathStage, path.join(outDir, 'dgyardone-web'), { recursive: true });

const mobileOtaSrc = path.join(publicDir, 'mobile-ota');
if (fs.existsSync(mobileOtaSrc)) {
  fs.cpSync(mobileOtaSrc, path.join(outDir, 'mobile-ota'), { recursive: true });
}
const headersSrc = path.join(publicDir, '_headers');
if (fs.existsSync(headersSrc)) {
  fs.copyFileSync(headersSrc, path.join(outDir, '_headers'));
}

cleanDir(stageRoot);
console.log('[build-web-targets] Ready in apps/web/out (dgyardone-web + desktop-web + mobile-ota).');
