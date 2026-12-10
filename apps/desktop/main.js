const http = require('http');
const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, Menu, session, shell, ipcMain } = require('electron');
const { DesktopLocalStore } = require('./local-store');
const { DesktopLicenseStore } = require('./license-store');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

let server = null;
let mainWindow = null;

function resolveWebRoot() {
  const bundled = path.join(__dirname, 'web-dist');
  if (fs.existsSync(bundled)) return bundled;
  return path.resolve(__dirname, '..', 'web', 'out');
}

function startStaticServer(rootDir) {
  return new Promise((resolve, reject) => {
    const httpServer = http.createServer((req, res) => {
      const reqUrl = (req.url || '/').split('?')[0];
      const decoded = decodeURIComponent(reqUrl);
      const safePath = path.normalize(decoded).replace(/^(\.\.[/\\])+/, '');

      const candidates = [
        path.join(rootDir, safePath),
        path.join(rootDir, safePath, 'index.html'),
        path.join(rootDir, `${safePath}.html`),
        path.join(rootDir, 'index.html'),
      ];

      let target = null;
      for (const candidate of candidates) {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          target = candidate;
          break;
        }
      }

      if (!target) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }

      const ext = path.extname(target).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      fs.createReadStream(target).pipe(res);
    });

    const onError = (err) => {
      if (err && err.code === 'EADDRINUSE') {
        httpServer.listen(0, '127.0.0.1');
      } else {
        reject(err);
      }
    };

    httpServer.once('error', onError);
    httpServer.listen(43210, '127.0.0.1', () => {
      const addr = httpServer.address();
      resolve({ server: httpServer, port: typeof addr === 'object' && addr ? addr.port : 43210 });
    });
  });
}

function buildDesktopMenu() {
  const go = (route) => {
    if (!mainWindow) return;
    mainWindow.webContents.executeJavaScript(`window.location.href = "${route}";`).catch(() => {});
  };

  const template = [
    {
      label: 'File',
      submenu: [
        { label: 'Print Current Screen', accelerator: 'CmdOrCtrl+P', click: () => mainWindow?.webContents.print() },
        { type: 'separator' },
        { role: 'quit', label: 'Exit CosmoTrack ERP' },
      ],
    },
    {
      label: 'Navigate',
      submenu: [
        { label: 'Dashboard', click: () => go('/dashboard/') },
        { label: 'Sales Voucher (F8)', click: () => go('/sales/') },
        { label: 'Purchase Voucher (F9)', click: () => go('/purchases/') },
        { label: 'Order Booking (Alt+O)', click: () => go('/order-booking/') },
        { label: 'Order Register', click: () => go('/orders/') },
        { label: 'Inventory & Stock', click: () => go('/inventory/') },
        { label: 'Payment Collections', click: () => go('/collections/') },
        { label: 'Accounts & P&L', click: () => go('/accounts/') },
        { label: 'Reports & Export', click: () => go('/reports/') },
        { label: 'Settings & Backup', click: () => go('/settings/') },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    const localStore = new DesktopLocalStore(app.getPath('userData'));
    const licenseStore = new DesktopLicenseStore(app.getPath('userData'));

    ipcMain.handle('dgyard:db:getState', () => localStore.getState());
    ipcMain.handle('dgyard:db:saveSnapshot', (_event, snapshot) =>
      localStore.saveSnapshot(snapshot),
    );
    ipcMain.handle('dgyard:db:setCacheEntry', (_event, key, value) =>
      localStore.setCacheEntry(key, value),
    );
    ipcMain.handle('dgyard:db:setQueue', (_event, queue) => localStore.setQueue(queue));
    ipcMain.handle('dgyard:db:setMeta', (_event, patch) => localStore.setMeta(patch));
    ipcMain.handle('dgyard:db:saveAuth', (_event, payload) =>
      localStore.saveAuth(payload?.identifier, payload?.password, payload?.user),
    );
    ipcMain.handle('dgyard:db:verifyOfflineLogin', (_event, payload) =>
      localStore.verifyOfflineLogin(payload?.identifier, payload?.password),
    );

    ipcMain.handle('dgyard:license:getStatus', () => licenseStore.getStatus());
    ipcMain.handle('dgyard:license:getHardwareCode', () => licenseStore.hardwareCode);
    ipcMain.handle('dgyard:license:syncPublicKey', (_event, publicKeyPem) =>
      licenseStore.syncPublicKey(publicKeyPem),
    );
    ipcMain.handle('dgyard:license:activateOffline', (_event, payload) =>
      licenseStore.activateOffline(payload?.signedToken, payload?.publicKeyPem),
    );
    ipcMain.handle('dgyard:license:clear', () => licenseStore.clearLicense());

    const webRoot = resolveWebRoot();
    const started = await startStaticServer(webRoot);
    server = started.server;

    session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
      const originUrl = webContents.getURL();
      const isLocal = originUrl.startsWith(`http://127.0.0.1:${started.port}`);
      callback(isLocal && (permission === 'media' || permission === 'camera'));
    });

    buildDesktopMenu();

    mainWindow = new BrowserWindow({
      width: 1366,
      height: 860,
      minWidth: 1024,
      minHeight: 680,
      title: 'CosmoTrack ERP — Power By D.G.Yard',
      icon: path.join(__dirname, 'icon.png'),
      backgroundColor: '#f8fafc',
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });

    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//i.test(url) && !url.startsWith(`http://127.0.0.1:${started.port}`)) {
        void shell.openExternal(url);
        return { action: 'deny' };
      }
      return { action: 'allow' };
    });

    await mainWindow.loadURL(`http://127.0.0.1:${started.port}/`);
  });

  app.on('window-all-closed', () => {
    if (server) server.close();
    if (process.platform !== 'darwin') app.quit();
  });
}
