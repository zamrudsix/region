const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
  saveFile: (payload) => ipcRenderer.invoke('file:save', payload),
  pickAudio: () => ipcRenderer.invoke('audio:pick'),
  exportVideo: (payload) => ipcRenderer.invoke('export:run', payload),
  reveal: (p) => ipcRenderer.invoke('file:reveal', p),
  onProgress: (cb) => ipcRenderer.on('export:progress', (_e, p) => cb(p)),
  openExternal: (url) => ipcRenderer.invoke('open:external', url)
});
