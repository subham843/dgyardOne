const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('dgyardDesktop', {
  isDesktop: true,
  platform: process.platform,
});
