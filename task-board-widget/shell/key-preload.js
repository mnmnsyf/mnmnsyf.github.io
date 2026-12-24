// Only for the "设置 GitHub 钥匙" window.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('keyApi', {
  state: () => ipcRenderer.invoke('key-state'),
  save: t => ipcRenderer.invoke('key-save', String(t)),
  remove: () => ipcRenderer.invoke('key-remove'),
  openPage: () => ipcRenderer.send('key-open-page')
});
