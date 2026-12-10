const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
  saveFile: (p) => ipcRenderer.invoke('file:save', p),
  pickAudio: () => ipcRenderer.invoke('audio:pick'),
  exportVideo: (p) => ipcRenderer.invoke('export:run', p),
  reveal: (p) => ipcRenderer.invoke('file:reveal', p),
  onProgress: (cb) => ipcRenderer.on('export:progress', (_e, p) => cb(p)),
  keysStatus: () => ipcRenderer.invoke('keys:status'),
  keysSet: (p) => ipcRenderer.invoke('keys:set', p),
  keysTest: (provider) => ipcRenderer.invoke('keys:test', provider),
  keysDelete: (provider) => ipcRenderer.invoke('keys:delete', provider),
  aiGenerate: (p) => ipcRenderer.invoke('ai:generate', p),
  aiCancel: () => ipcRenderer.invoke('ai:cancel'),
  onAiStatus: (cb) => ipcRenderer.on('ai:status', (_e, t) => cb(t)),
  uninstall: () => ipcRenderer.invoke('app:uninstall')
});
