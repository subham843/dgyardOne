const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { app, BrowserWindow, Menu, dialog, session, shell, ipcMain } = require('electron');
const { DesktopLocalStore } = require('./local-store');
const { DesktopLicenseStore } = require('./license-store');
const { DesktopDataConfig } = require('./desktop-config');
const { encryptCosmoBackup, decryptCosmoBackup } = require('./backup-crypto');
const { listWindowsDscCertificates, signPdfBuffer } = require('./dsc-signer');
const { DesktopWebOtaUpdater } = require('./desktop-web-updater');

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

function resolveBundledWebRoot() {
  const bundled = path.join(__dirname, 'web-dist');
  if (fs.existsSync(bundled)) return bundled;
  return path.resolve(__dirname, '..', 'web', 'out');
}

function startStaticServer(getRootDir) {
  return new Promise((resolve, reject) => {
    const httpServer = http.createServer((req, res) => {
      const rootDir = typeof getRootDir === 'function' ? getRootDir() : getRootDir;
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
        { label: 'Print Current Screen', accelerator: 'CmdOrCtrl+P', click: () => mainWindow?.webContents.print({ printBackground: true }) },
        { type: 'separator' },
        { role: 'quit', label: 'Exit D.G.Yard One' },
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
    const dataConfig = new DesktopDataConfig(app.getPath('userData'), app.getPath('documents'));
    const initialPaths = dataConfig.getPaths();
    const localStore = new DesktopLocalStore(initialPaths.dataDir);
    const licenseStore = new DesktopLicenseStore(initialPaths.dataDir);

    function listLocalBackups() {
      const { backupsDir } = dataConfig.getPaths();
      if (!fs.existsSync(backupsDir)) return [];
      return fs
        .readdirSync(backupsDir)
        .filter((name) => /\.(cosmobak|json)$/i.test(name))
        .map((name) => {
          const full = path.join(backupsDir, name);
          const stat = fs.statSync(full);
          return {
            name,
            filePath: full,
            sizeBytes: stat.size,
            modifiedAt: stat.mtime.toISOString(),
          };
        })
        .sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt))
        .slice(0, 30);
    }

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

    ipcMain.handle('dgyard:dataPath:getInfo', () => ({
      ...dataConfig.getPaths(),
      ...dataConfig.getCompanyState(),
      backups: listLocalBackups(),
    }));

    ipcMain.handle('dgyard:companies:list', () => ({
      ...dataConfig.getPaths(),
      ...dataConfig.getCompanyState(),
    }));

    ipcMain.handle('dgyard:companies:create', (_event, payload) => {
      const created = dataConfig.createCompany(payload || {});
      localStore.setDataDir(created.paths.dataDir);
      licenseStore.setDataDir(created.paths.dataDir);
      if (payload?.seedSnapshot) {
        localStore.saveSnapshot(payload.seedSnapshot);
      }
      if (payload?.offlineAuth?.identifier && payload?.offlineAuth?.password && payload?.offlineAuth?.user) {
        localStore.saveAuth(
          payload.offlineAuth.identifier,
          payload.offlineAuth.password,
          payload.offlineAuth.user,
        );
      }
      return {
        ok: true,
        ...created,
        backups: listLocalBackups(),
      };
    });

    ipcMain.handle('dgyard:companies:switch', (_event, companyId) => {
      const switched = dataConfig.switchCompany(companyId);
      localStore.setDataDir(switched.paths.dataDir);
      licenseStore.setDataDir(switched.paths.dataDir);
      return {
        ok: true,
        ...switched,
        backups: listLocalBackups(),
      };
    });

    ipcMain.handle('dgyard:dataPath:browse', async () => {
      const result = await dialog.showOpenDialog(mainWindow, {
        title: 'Select D.G.Yard One Data Folder',
        defaultPath: dataConfig.getPaths().dataDir,
        properties: ['openDirectory', 'createDirectory'],
      });
      if (result.canceled || !result.filePaths?.[0]) {
        return { ok: false, canceled: true, ...dataConfig.getPaths(), ...dataConfig.getCompanyState(), backups: listLocalBackups() };
      }
      const nextPaths = dataConfig.changeDataDir(result.filePaths[0], true);
      localStore.setDataDir(nextPaths.dataDir);
      licenseStore.setDataDir(nextPaths.dataDir);
      return { ok: true, canceled: false, ...nextPaths, ...dataConfig.getCompanyState(), backups: listLocalBackups() };
    });

    ipcMain.handle('dgyard:dataPath:openFolder', async () => {
      const target = dataConfig.getPaths().dataDir;
      await shell.openPath(target);
      return { ok: true, dataDir: target };
    });

    ipcMain.handle('dgyard:backup:saveEncrypted', async (_event, args) => {
      const { backupsDir } = dataConfig.getPaths();
      const safeBiz = String(args?.businessName || 'D.G.Yard_One')
        .replace(/[^a-z0-9-_]+/gi, '_')
        .slice(0, 28);
      const stamp = new Date().toISOString().slice(0, 10);
      const defaultPath = path.join(backupsDir, `${safeBiz}-${stamp}.cosmobak`);
      const res = await dialog.showSaveDialog(mainWindow, {
        title: 'Save Encrypted D.G.Yard One Offline Backup (.cosmobak)',
        defaultPath,
        filters: [
          { name: 'D.G.Yard One Encrypted Backup', extensions: ['cosmobak'] },
          { name: 'JSON Backup', extensions: ['json'] },
        ],
      });
      if (res.canceled || !res.filePath) return { ok: false, canceled: true };

      const usePlainJson = res.filePath.toLowerCase().endsWith('.json');
      const content = usePlainJson
        ? JSON.stringify(args.payload, null, 2)
        : encryptCosmoBackup(args.payload, args?.password);
      fs.writeFileSync(res.filePath, content, 'utf8');
      return {
        ok: true,
        filePath: res.filePath,
        sizeBytes: Buffer.byteLength(content, 'utf8'),
        backups: listLocalBackups(),
      };
    });

    ipcMain.handle('dgyard:backup:saveQuick', (_event, args) => {
      const { backupsDir } = dataConfig.getPaths();
      const safeBiz = String(args?.businessName || 'D.G.Yard_One')
        .replace(/[^a-z0-9-_]+/gi, '_')
        .slice(0, 28);
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const targetPath = path.join(backupsDir, `${safeBiz}-${stamp}.cosmobak`);
      const content = encryptCosmoBackup(args.payload, args?.password);
      fs.writeFileSync(targetPath, content, 'utf8');
      return {
        ok: true,
        filePath: targetPath,
        sizeBytes: Buffer.byteLength(content, 'utf8'),
        backups: listLocalBackups(),
      };
    });

    ipcMain.handle('dgyard:backup:pickAndDecrypt', async (_event, args) => {
      const res = await dialog.showOpenDialog(mainWindow, {
        title: 'Select D.G.Yard One Backup File (.cosmobak or .json)',
        defaultPath: dataConfig.getPaths().backupsDir,
        properties: ['openFile'],
        filters: [
          { name: 'D.G.Yard One Backups', extensions: ['cosmobak', 'json'] },
        ],
      });
      if (res.canceled || !res.filePaths?.[0]) return { ok: false, canceled: true };
      const chosenPath = res.filePaths[0];
      try {
        const raw = fs.readFileSync(chosenPath, 'utf8');
        const backup = decryptCosmoBackup(raw, args?.password);
        return { ok: true, canceled: false, filePath: chosenPath, backup };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return {
          ok: false,
          canceled: false,
          needPassword: msg.includes('BACKUP_PASSWORD_REQUIRED'),
          error: msg,
          filePath: chosenPath,
        };
      }
    });

    ipcMain.handle('dgyard:backup:readFile', (_event, args) => {
      try {
        const raw = fs.readFileSync(args.filePath, 'utf8');
        const backup = decryptCosmoBackup(raw, args?.password);
        return { ok: true, filePath: args.filePath, backup };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return {
          ok: false,
          needPassword: msg.includes('BACKUP_PASSWORD_REQUIRED'),
          error: msg,
          filePath: args?.filePath,
        };
      }
    });

    ipcMain.handle('dgyard:dsc:listCerts', async () => {
      try {
        return await listWindowsDscCertificates();
      } catch (err) {
        return {
          supported: process.platform === 'win32',
          certificates: [],
          error: err instanceof Error ? err.message : 'Unable to read Windows USB DSC certificates',
        };
      }
    });

    ipcMain.handle('dgyard:dsc:exportSignedPdf', async (_event, args) => {
      if (!mainWindow) return { ok: false, error: 'Main window unavailable.' };
      if (!args?.thumbprint) {
        return { ok: false, error: 'Select a USB DSC Certificate first.' };
      }

      const safeFile = String(args?.defaultFilename || 'Signed-Document')
        .replace(/[^a-z0-9-_.]+/gi, '_')
        .slice(0, 64);
      const defaultPath = path.join(
        app.getPath('documents'),
        safeFile.toLowerCase().endsWith('.pdf') ? safeFile : `${safeFile}.pdf`,
      );

      const saveRes = await dialog.showSaveDialog(mainWindow, {
        title: 'Save USB Token Digitally Signed PDF',
        defaultPath,
        filters: [{ name: 'Digitally Signed PDF', extensions: ['pdf'] }],
      });
      if (saveRes.canceled || !saveRes.filePath) {
        return { ok: false, canceled: true };
      }

      try {
        let pageSizeOpt = 'A4';
        if (args?.preset === 'A5') pageSizeOpt = 'A5';
        else if (args?.preset === 'LETTER') pageSizeOpt = 'Letter';
        else if (args?.preset === 'THERMAL_80') pageSizeOpt = { width: 80 / 25.4, height: 297 / 25.4 };
        else if (args?.preset === 'THERMAL_58') pageSizeOpt = { width: 58 / 25.4, height: 297 / 25.4 };
        else if (args?.preset === 'CUSTOM' && args?.customWidthMm && args?.customHeightMm) {
          pageSizeOpt = {
            width: Number(args.customWidthMm) / 25.4,
            height: Number(args.customHeightMm) / 25.4,
          };
        }

        const rawPdfBuffer = await mainWindow.webContents.printToPDF({
          printBackground: true,
          margins: { marginType: 'none' },
          landscape: Boolean(args?.landscape),
          pageSize: pageSizeOpt,
        });

        const signedPdf = await signPdfBuffer(Buffer.from(rawPdfBuffer), {
          thumbprint: args.thumbprint,
          signerName: args?.signerName,
          reason: args?.reason || 'Document Authentication',
          location: args?.location || 'India',
        });

        fs.writeFileSync(saveRes.filePath, signedPdf);
        shell.showItemInFolder(saveRes.filePath);
        return { ok: true, filePath: saveRes.filePath, sizeBytes: signedPdf.length };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'USB Token signing failed.',
        };
      }
    });

    ipcMain.handle('dgyard:pdf:prepareShare', async (_event, args) => {
      try {
        const cleanBase64 = String(args?.pdfBase64 || '')
          .replace(/^data:application\/pdf;base64,/, '')
          .trim();
        if (!cleanBase64) return { ok: false, error: 'Empty PDF payload' };
        const baseName =
          String(args?.filename || 'Document')
            .replace(/[^a-z0-9._-]+/gi, '_')
            .replace(/\.pdf$/i, '')
            .slice(0, 80) + '.pdf';
        const docsDir = path.join(app.getPath('documents'), 'D.G.Yard One PDFs');
        fs.mkdirSync(docsDir, { recursive: true });
        const targetPath = path.join(docsDir, baseName);
        fs.writeFileSync(targetPath, Buffer.from(cleanBase64, 'base64'));

        let copiedToClipboard = false;
        if (process.platform === 'win32') {
          copiedToClipboard = await new Promise((resolve) => {
            const escaped = targetPath.replace(/'/g, "''");
            const ps = `Add-Type -AssemblyName System.Windows.Forms; $col = New-Object System.Collections.Specialized.StringCollection; $col.Add('${escaped}'); [System.Windows.Forms.Clipboard]::SetFileDropList($col)`;
            execFile(
              'powershell.exe',
              ['-NoProfile', '-NonInteractive', '-STA', '-Command', ps],
              { windowsHide: true, timeout: 4000 },
              (err) => resolve(!err),
            );
          });
        }

        if (args?.revealInFolder) {
          shell.showItemInFolder(targetPath);
        }
        return { ok: true, filePath: targetPath, copiedToClipboard };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to prepare PDF file',
        };
      }
    });

    ipcMain.handle('dgyard:window:getMeta', () => ({
      appVersion: app.getVersion(),
      platform: process.platform,
      maximized: Boolean(mainWindow?.isMaximized()),
    }));

    ipcMain.handle('dgyard:window:minimize', () => {
      mainWindow?.minimize();
      return { ok: true };
    });

    ipcMain.handle('dgyard:window:maximizeToggle', () => {
      if (!mainWindow) return { maximized: false };
      if (mainWindow.isMaximized()) {
        mainWindow.unmaximize();
      } else {
        mainWindow.maximize();
      }
      return { maximized: mainWindow.isMaximized() };
    });

    ipcMain.handle('dgyard:window:close', () => {
      mainWindow?.close();
      return { ok: true };
    });

    const bundledWebRoot = resolveBundledWebRoot();
    const otaUpdater = new DesktopWebOtaUpdater({
      bundledDir: bundledWebRoot,
      userDataDir: app.getPath('userData'),
    });

    ipcMain.handle('dgyard:ota:getStatus', () => otaUpdater.getStatus());
    ipcMain.handle('dgyard:ota:checkNow', async () => {
      const res = await otaUpdater.checkAndSync();
      if (res.updated && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('dgyard:desktop:otaReady', otaUpdater.getStatus());
      }
      return { ...res, status: otaUpdater.getStatus() };
    });
    ipcMain.handle('dgyard:ota:applyAndReload', () => {
      const applied = otaUpdater.applyPendingUpdate();
      if (applied.applied && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.reloadIgnoringCache();
      }
      return { ...applied, status: otaUpdater.getStatus() };
    });

    const started = await startStaticServer(() => otaUpdater.getActiveWebRoot());
    server = started.server;

    session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
      const originUrl = webContents.getURL();
      const isLocal = originUrl.startsWith(`http://127.0.0.1:${started.port}`);
      callback(isLocal && (permission === 'media' || permission === 'camera'));
    });

    buildDesktopMenu();

    mainWindow = new BrowserWindow({
      width: 1380,
      height: 880,
      minWidth: 1024,
      minHeight: 680,
      frame: false,
      titleBarStyle: 'hidden',
      show: false,
      title: 'D.G.Yard One — Desktop Workstation',
      icon: path.join(__dirname, 'icon.png'),
      backgroundColor: '#EEF1F6',
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });

    mainWindow.setMenuBarVisibility(false);

    mainWindow.once('ready-to-show', () => {
      mainWindow?.show();
    });

    mainWindow.on('maximize', () => {
      mainWindow?.webContents.send('dgyard:window:maximizedChanged', true);
    });

    mainWindow.on('unmaximize', () => {
      mainWindow?.webContents.send('dgyard:window:maximizedChanged', false);
    });

    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (
        /^(https?:|mailto:)/i.test(url) &&
        !url.startsWith(`http://127.0.0.1:${started.port}`)
      ) {
        void shell.openExternal(url);
        return { action: 'deny' };
      }
      return { action: 'allow' };
    });

    mainWindow.webContents.on('will-navigate', (event, url) => {
      if (/^mailto:/i.test(url)) {
        event.preventDefault();
        void shell.openExternal(url);
      }
    });

    await mainWindow.loadURL(`http://127.0.0.1:${started.port}/`);

    const runBackgroundOtaCheck = () => {
      void otaUpdater.checkAndSync().then((res) => {
        if (res.updated && mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('dgyard:desktop:otaReady', otaUpdater.getStatus());
        }
      });
    };
    const otaStartupTimer = setTimeout(runBackgroundOtaCheck, 4500);
    const otaInterval = setInterval(runBackgroundOtaCheck, 30 * 60 * 1000);
    mainWindow.once('closed', () => {
      clearTimeout(otaStartupTimer);
      clearInterval(otaInterval);
    });
  });

  app.on('window-all-closed', () => {
    if (server) server.close();
    if (process.platform !== 'darwin') app.quit();
  });
}
