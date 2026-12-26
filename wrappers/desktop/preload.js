/** Exposes the desktop bridge as window.TahiroDesktop (same shape as window.TahiroAndroid). */
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("TahiroDesktop", {
  version: () => ipcRenderer.invoke("tahiro:version"),
  platform: () => ipcRenderer.invoke("tahiro:platform"),
  online: () => navigator.onLine,
  print: () => ipcRenderer.invoke("tahiro:print"),
  printSilent: (deviceName) => ipcRenderer.invoke("tahiro:print-silent", deviceName),
  printers: () => ipcRenderer.invoke("tahiro:printers"),
  share: (text) => ipcRenderer.invoke("tahiro:share", text),
  saveFile: (name, data) => ipcRenderer.invoke("tahiro:save-file", { name, data }),
  openFile: () => ipcRenderer.invoke("tahiro:open-file"),
  toast: () => undefined,
  keepAwake: () => undefined,
  scan: () => undefined,
  onNavigate: (cb) => ipcRenderer.on("tahiro:nav", (_e, path) => cb(path)),
});
