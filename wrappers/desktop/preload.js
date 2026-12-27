/** Exposes the desktop bridge as window.TahiroDesktop (same shape as window.TahiroAndroid). */
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("TahiroDesktop", {
  /** a plain string (programs before 1.1.0: a function answering a Promise) */
  version: ipcRenderer.sendSync("tahiro:version-sync"),
  platform: () => ipcRenderer.invoke("tahiro:platform"),
  online: () => navigator.onLine,
  print: () => ipcRenderer.invoke("tahiro:print"),
  printSilent: (deviceName) => ipcRenderer.invoke("tahiro:print-silent", deviceName),
  printers: () => ipcRenderer.invoke("tahiro:printers"),
  /** direct printing: ESC/POS bytes (base64) to { kind: "windows", name } or { kind: "network", host, port } */
  printRaw: (target, base64) => ipcRenderer.invoke("tahiro:print-raw", target, base64),
  share: (text) => ipcRenderer.invoke("tahiro:share", text),
  saveFile: (name, data) => ipcRenderer.invoke("tahiro:save-file", { name, data }),
  openFile: () => ipcRenderer.invoke("tahiro:open-file"),
  toast: () => undefined,
  keepAwake: () => undefined,
  scan: () => undefined,
  onNavigate: (cb) => ipcRenderer.on("tahiro:nav", (_e, path) => cb(path)),
});
