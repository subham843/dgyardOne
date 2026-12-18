const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('dgyardDesktop', {
  isDesktop: true,
  platform: process.platform,
  db: {
    getState: () => ipcRenderer.invoke('dgyard:db:getState'),
    saveSnapshot: (snapshot) => ipcRenderer.invoke('dgyard:db:saveSnapshot', snapshot),
    setCacheEntry: (key, value) => ipcRenderer.invoke('dgyard:db:setCacheEntry', key, value),
    setQueue: (queue) => ipcRenderer.invoke('dgyard:db:setQueue', queue),
    setMeta: (patch) => ipcRenderer.invoke('dgyard:db:setMeta', patch),
    saveAuth: (identifier, password, user) =>
      ipcRenderer.invoke('dgyard:db:saveAuth', { identifier, password, user }),
    verifyOfflineLogin: (identifier, password) =>
      ipcRenderer.invoke('dgyard:db:verifyOfflineLogin', { identifier, password }),
  },
  license: {
    getStatus: () => ipcRenderer.invoke('dgyard:license:getStatus'),
    getHardwareCode: () => ipcRenderer.invoke('dgyard:license:getHardwareCode'),
    syncPublicKey: (publicKeyPem) =>
      ipcRenderer.invoke('dgyard:license:syncPublicKey', publicKeyPem),
    activateOffline: (signedToken, publicKeyPem) =>
      ipcRenderer.invoke('dgyard:license:activateOffline', { signedToken, publicKeyPem }),
    clear: () => ipcRenderer.invoke('dgyard:license:clear'),
  },
  dataCenter: {
    getInfo: () => ipcRenderer.invoke('dgyard:dataPath:getInfo'),
    listCompanies: () => ipcRenderer.invoke('dgyard:companies:list'),
    createCompany: (payload) => ipcRenderer.invoke('dgyard:companies:create', payload),
    switchCompany: (companyId) => ipcRenderer.invoke('dgyard:companies:switch', companyId),
    browseDataPath: () => ipcRenderer.invoke('dgyard:dataPath:browse'),
    openDataFolder: () => ipcRenderer.invoke('dgyard:dataPath:openFolder'),
    saveEncryptedBackup: (payload, password, businessName) =>
      ipcRenderer.invoke('dgyard:backup:saveEncrypted', { payload, password, businessName }),
    saveQuickBackup: (payload, password, businessName) =>
      ipcRenderer.invoke('dgyard:backup:saveQuick', { payload, password, businessName }),
    pickAndDecryptBackup: (password) =>
      ipcRenderer.invoke('dgyard:backup:pickAndDecrypt', { password }),
    readBackupFile: (filePath, password) =>
      ipcRenderer.invoke('dgyard:backup:readFile', { filePath, password }),
  },
  dsc: {
    listCerts: () => ipcRenderer.invoke('dgyard:dsc:listCerts'),
    exportSignedPdf: (payload) => ipcRenderer.invoke('dgyard:dsc:exportSignedPdf', payload),
  },
  pdf: {
    prepareShare: (payload) => ipcRenderer.invoke('dgyard:pdf:prepareShare', payload),
  },
  windowControls: {
    getMeta: () => ipcRenderer.invoke('dgyard:window:getMeta'),
    minimize: () => ipcRenderer.invoke('dgyard:window:minimize'),
    maximizeToggle: () => ipcRenderer.invoke('dgyard:window:maximizeToggle'),
    close: () => ipcRenderer.invoke('dgyard:window:close'),
    onMaximizedChanged: (callback) => {
      const handler = (_event, isMax) => callback(Boolean(isMax));
      ipcRenderer.on('dgyard:window:maximizedChanged', handler);
      return () => ipcRenderer.removeListener('dgyard:window:maximizedChanged', handler);
    },
  },
  ota: {
    getStatus: () => ipcRenderer.invoke('dgyard:ota:getStatus'),
    checkNow: () => ipcRenderer.invoke('dgyard:ota:checkNow'),
    applyAndReload: () => ipcRenderer.invoke('dgyard:ota:applyAndReload'),
    onUpdateReady: (callback) => {
      const handler = (_event, status) => callback(status);
      ipcRenderer.on('dgyard:desktop:otaReady', handler);
      return () => ipcRenderer.removeListener('dgyard:desktop:otaReady', handler);
    },
  },
});
