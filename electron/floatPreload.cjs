const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('lzsFloatAreas', areas => ipcRenderer.send('lzs:float-areas',areas));
