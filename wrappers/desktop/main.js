/**
 * Tahiro POS — desktop shell (Windows / macOS / Linux).
 * Loads the same Next.js origin as the website and the mobile apps, so every device
 * shares one database, and falls back to the local service-worker cache when offline.
 */
const { app, BrowserWindow, Menu, dialog, ipcMain, shell, session } = require("electron");
const path = require("node:path");

const TAHIRO_URL = process.env.TAHIRO_URL || "https://matjar1-a6721.web.app/";
const isDev = !app.isPackaged;

let win = null;

const single = app.requestSingleInstanceLock();
if (!single) app.quit();
app.on("second-instance", () => { if (win) { win.show(); win.focus(); } });

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 380,
    minHeight: 640,
    title: "Tahiro POS · طاهيرو تاجر",
    backgroundColor: "#060f1d",
    autoHideMenuBar: true,
    show: false,
    icon: path.join(__dirname, "build", process.platform === "win32" ? "icon.ico" : "icon.png"),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false, // keep the sync engine + clock alive
    },
  });

  win.once("ready-to-show", () => win.show());
  win.webContents.on("did-fail-load", (_e, code, _desc, url, isMainFrame) => {
    // offline cold start → the service worker cache answers; if it cannot, retry
    if (isMainFrame && code !== -3) setTimeout(() => win && win.loadURL(url || TAHIRO_URL), 1200);
  });
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: "deny" }; });
  win.webContents.on("will-navigate", (e, url) => {
    if (!url.startsWith(TAHIRO_URL) && !url.startsWith("http://localhost") && !url.startsWith("http://127.0.0.1")) {
      e.preventDefault(); shell.openExternal(url);
    }
  });

  win.loadURL(TAHIRO_URL);
  if (isDev) win.webContents.openDevTools({ mode: "detach" });
}

/* ── native capabilities exposed to the web app as window.TahiroDesktop ── */
ipcMain.handle("tahiro:version", () => app.getVersion());
ipcMain.handle("tahiro:platform", () => process.platform);
ipcMain.handle("tahiro:online", () => !require("node:os").networkInterfaces || true);
ipcMain.handle("tahiro:print", () => win && win.webContents.print({ silent: false, printBackground: true }));
ipcMain.handle("tahiro:print-silent", (_e, deviceName) =>
  win && win.webContents.print({ silent: true, printBackground: true, deviceName: deviceName || undefined }));
ipcMain.handle("tahiro:printers", async () => (await win.webContents.getPrintersAsync?.()) ?? []);
ipcMain.handle("tahiro:share", async (_e, text) => {
  if (navigator?.share) return;
  const { clipboard } = require("electron");
  clipboard.writeText(text);
  return "copied";
});
ipcMain.handle("tahiro:save-file", async (_e, { name, data }) => {
  const { filePath } = await dialog.showSaveDialog(win, { defaultPath: name });
  if (!filePath) return null;
  require("node:fs").writeFileSync(filePath, data, "utf8");
  return filePath;
});
ipcMain.handle("tahiro:open-file", async () => {
  const r = await dialog.showOpenDialog(win, { properties: ["openFile"], filters: [{ name: "CSV/JSON", extensions: ["csv", "json"] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  return { name: path.basename(r.filePaths[0]), data: require("node:fs").readFileSync(r.filePaths[0], "utf8") };
});

app.whenReady().then(() => {
  // persist the offline cache + localStorage exactly like a browser profile
  session.defaultSession.setPermissionRequestHandler((_wc, _p, cb) => cb(true));
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: "Tahiro POS",
        submenu: [
          { label: "بيع · New sale", accelerator: "F2", click: () => win && win.webContents.send("tahiro:nav", "/pos") },
          { label: "ثمن حرّ · Open amount", accelerator: "F6", click: () => win && win.webContents.send("tahiro:nav", "/pos?free=1") },
          { label: "استدعاء بالرمز · Recall", accelerator: "F3", click: () => win && win.webContents.send("tahiro:nav", "/recall") },
          { type: "separator" },
          { label: "Print receipt", accelerator: "CmdOrCtrl+P", click: () => win && win.webContents.print({ printBackground: true }) },
          { label: "Reload", accelerator: "CmdOrCtrl+R", click: () => win && win.webContents.reload() },
          { label: "Toggle offline cache", click: () => win && win.webContents.session.clearCache().then(() => win.reload()) },
          { type: "separator" },
          { role: "quit" },
        ],
      },
      { role: "editMenu" },
      { role: "viewMenu" },
      { role: "windowMenu" },
    ]),
  );
  createWindow();
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
