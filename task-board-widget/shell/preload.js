// The only things the UI pages can ask the widget to do. Kept small and stable,
// so new UI versions from GitHub keep working with this same shell.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('widget', {
  shell: 5,
  onState: cb => ipcRenderer.on('state', (_e, s) => cb(s)),
  ready: () => ipcRenderer.send('ready'),
  open: url => ipcRenderer.send('open', String(url)),       // https links only, in your normal browser
  login: () => ipcRenderer.send('login'),
  refresh: () => ipcRenderer.send('refresh'),
  menu: () => ipcRenderer.send('menu'),
  fit: h => ipcRenderer.send('fit', +h),
  set: (key, value) => ipcRenderer.send('set', String(key), value), // ticks, notes, view choices
  openBoard: () => ipcRenderer.send('open-board'),
  close: () => ipcRenderer.send('close'),
  minimize: () => ipcRenderer.send('minimize'),
  maximize: () => ipcRenderer.send('maximize')
});
