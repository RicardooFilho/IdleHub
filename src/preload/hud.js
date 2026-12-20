// Ponte do Mini-HUD (src/renderer/hud.html): só recebe o resumo e pede abrir uma conta, fechar ou mudar a altura.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('hud', {
  onData: (cb) => ipcRenderer.on('hud', (_e, d) => cb(d)),
  focus: (key) => ipcRenderer.send('hud:focus', String(key)),
  close: () => ipcRenderer.send('hud:close'),
  height: (h) => ipcRenderer.send('hud:height', Number(h) || 0),
});
