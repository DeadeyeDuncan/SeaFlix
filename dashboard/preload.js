const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('engineRoom', {
  startServer: () => ipcRenderer.send('start-server'),
  stopServer: () => ipcRenderer.send('stop-server'),
  restartServer: () => ipcRenderer.send('restart-server'),
  getPort: () => ipcRenderer.invoke('get-server-port'),
  checkServerNow: () => ipcRenderer.invoke('check-server-now'),
  onServerStatus: (callback) => {
    ipcRenderer.removeAllListeners('server-status');
    ipcRenderer.on('server-status', (_event, up) => callback(up));
  },
  setTitle: (title) => ipcRenderer.send('set-title', title),
});
