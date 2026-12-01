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
});
