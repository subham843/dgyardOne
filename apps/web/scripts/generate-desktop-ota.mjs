import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(__dirname, '..', 'out');

if (!fs.existsSync(outDir)) {
  console.error('[generate-desktop-ota] Missing apps/web/out directory.');
  process.exit(1);
}

const files = [];

function walk(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    const rel = `/${path.relative(outDir, full).replace(/\\/g, '/')}`;
    if (entry.isDirectory()) {
      // Desktop does not need Mobile Expo OTA bundles inside its cache
      if (rel === '/mobile-ota') continue;
      walk(full);
    } else if (entry.isFile()) {
      if (rel === '/desktop-ota.json' || rel === '/_headers') continue;
      const buf = fs.readFileSync(full);
      const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
      files.push({
        path: rel,
        sha256,
        size: buf.length,
      });
    }
  }
}

walk(outDir);

const rootDigest = crypto
  .createHash('sha256')
  .update(files.map((f) => `${f.path}:${f.sha256}`).join('\n'))
  .digest('hex');

const builtAt = Date.now();
const manifest = {
  version: `web-${rootDigest.slice(0, 12)}`,
  builtAt,
  fileCount: files.length,
  files,
};

fs.writeFileSync(path.join(outDir, 'desktop-ota.json'), JSON.stringify(manifest));
console.log(
  `[generate-desktop-ota] Generated desktop-ota.json (${manifest.version}, ${files.length} files)`,
);
