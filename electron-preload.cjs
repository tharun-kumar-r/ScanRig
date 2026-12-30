const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('scanrigDesktop', {
  isDesktop: true,
  platform: process.platform,
  injectScan: (opts) => ipcRenderer.invoke('scanrig:inject', opts),
  minimizeToTray: () => ipcRenderer.invoke('scanrig:hide-to-tray'),
  quitApp: () => ipcRenderer.invoke('scanrig:quit'),
  onToggleSimulation: (cb) => {
    const handler = () => cb();
    ipcRenderer.on('scanrig:toggle-sim', handler);
    return () => ipcRenderer.removeListener('scanrig:toggle-sim', handler);
  },
  onShutdown: (cb) => {
    const handler = () => cb();
    ipcRenderer.once('scanrig:shutdown', handler);
    return () => ipcRenderer.removeListener('scanrig:shutdown', handler);
  },
});
