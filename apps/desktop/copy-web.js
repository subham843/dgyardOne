const fs = require('fs');
const path = require('path');

const srcDir = path.resolve(__dirname, '..', 'web', 'out');
const destDir = path.resolve(__dirname, 'web-dist');

if (!fs.existsSync(srcDir)) {
  console.error('Missing apps/web/out. Run "npm run build:web" from root first.');
  process.exit(1);
}

fs.rmSync(destDir, { recursive: true, force: true });
fs.cpSync(srcDir, destDir, {
  recursive: true,
  filter: (src) => {
    const rel = path.relative(srcDir, src).replace(/\\/g, '/');
    return !rel.startsWith('mobile-ota') && rel !== '_headers';
  },
});
console.log('Copied static ERP web bundle into apps/desktop/web-dist');
