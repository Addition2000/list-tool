const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('qdDesktop', {
  getSettings: () => ipcRenderer.invoke('get-settings'),
  setSettings: patch => ipcRenderer.invoke('set-settings', patch),
  saveFile: (name, content) => ipcRenderer.invoke('save-file', name, content),
  show: () => ipcRenderer.send('show'),
  http: req => ipcRenderer.invoke('http', req),
  openExternal: url => ipcRenderer.invoke('open-external', url),
  oauthStart: () => ipcRenderer.invoke('oauth-start'),
  oauthWait: (port, ms) => ipcRenderer.invoke('oauth-wait', port, ms),
  vault: (op, ...args) => ipcRenderer.invoke('vault', op, ...args),
  onVaultChanged: cb => ipcRenderer.on('vault-changed', () => cb()),
  update: {
    kind: () => ipcRenderer.invoke('update-kind'),
    download: (url, name) => ipcRenderer.invoke('update-download', url, name),
    cancel: () => ipcRenderer.invoke('update-cancel'),
    install: file => ipcRenderer.invoke('update-install', file),
    show: file => ipcRenderer.invoke('update-show', file),
    onProgress: cb => { const h = (e, p) => cb(p); ipcRenderer.on('update-progress', h); return () => ipcRenderer.removeListener('update-progress', h); },
  },
});
