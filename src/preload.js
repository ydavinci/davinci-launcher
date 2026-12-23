const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('slop', {
  call: (name, ...args) => ipcRenderer.invoke('api', name, ...args),
  onState: (cb) => ipcRenderer.on('state', (_e, s) => cb(s)),
  onOpen: (cb) => ipcRenderer.on('open', (_e, id) => cb(id)),
  onQuick: (cb) => ipcRenderer.on('quick', (_e, on) => cb(on)),
  onToast: (cb) => ipcRenderer.on('toast', (_e, t) => cb(t)),
  pathForFile: (file) => webUtils.getPathForFile(file),
});
