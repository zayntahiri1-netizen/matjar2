/**
 * Tahiro POS — desktop shell (Windows / macOS / Linux).
 * Loads the same Next.js origin as the website and the mobile apps, so every device
 * shares one database, and falls back to the local service-worker cache when offline.
 *
 * A window that turns dark (its page stopped drawing) comes back by itself:
 *  • the page crashed or was killed (out of memory…) → it is loaded again;
 *  • the graphics card's process crashed (old graphics drivers, often after sleep) → the program
 *    restarts once and from then on draws without the graphics card (Menu → Graphics card);
 *  • the page hangs → after 10 seconds the program offers to reload it;
 *  • after sleep or unlocking the screen → the window is redrawn, and reloaded if its page died.
 * F5 (or Ctrl+R) reloads by hand. Every such event is written to a small log (Menu → Program log).
 */
const { app, BrowserWindow, Menu, dialog, ipcMain, shell, session, powerMonitor } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const rawPrint = require("./raw-print");

const TAHIRO_URL = process.env.TAHIRO_URL || "https://matjar1-a6721.web.app/";
const isDev = !app.isPackaged;

/* ── settings and log in the user's own folder (they survive updates) ── */
const USER_DIR = app.getPath("userData");
const SETTINGS_FILE = path.join(USER_DIR, "tahiro-desktop.json");
const LOG_DIR = path.join(USER_DIR, "logs");
const LOG_FILE = path.join(LOG_DIR, "tahiro-desktop.log");

function readSettings() {
  try { return JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf8")) || {}; } catch { return {}; }
}
function saveSettings(patch) {
  const next = { ...readSettings(), ...patch };
  try {
    fs.mkdirSync(USER_DIR, { recursive: true });
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(next, null, 2));
  } catch { /* read-only profile: the choice lasts this run only */ }
  return next;
}
function log(...parts) {
  const line = `${new Date().toISOString()} ${parts.map((p) => (typeof p === "string" ? p : JSON.stringify(p))).join(" ")}\n`;
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    try { if (fs.statSync(LOG_FILE).size > 512 * 1024) fs.renameSync(LOG_FILE, `${LOG_FILE}.1`); } catch { /* no log yet */ }
    fs.appendFileSync(LOG_FILE, line);
  } catch { /* never let the log stop the program */ }
}

let settings = readSettings();
// a computer whose graphics card already broke the window draws without it (set by restartWithoutGpu)
if (settings.softwareRendering) app.disableHardwareAcceleration();

let win = null;
let hangTimer = null;
let killedOnPurpose = false;
const crashes = [];

const single = app.requestSingleInstanceLock();
if (!single) app.quit();
app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });

/** Restarts the program, drawing without the graphics card from now on. */
function restartWithoutGpu(why) {
  settings = saveSettings({ softwareRendering: true, softwareSince: new Date().toISOString(), softwareWhy: String(why) });
  log("restart without the graphics card:", why);
  app.relaunch();
  app.exit(0);
}

/** The page stopped (crashed, killed, or dead after sleep): load it again, with a guard against loops. */
function recover(why, countIt = true) {
  if (!win || win.isDestroyed()) return;
  const now = Date.now();
  if (countIt) crashes.push(now);
  while (crashes.length && now - crashes[0] > 120000) crashes.shift();
  log("recover:", why, `(${crashes.length} in 2 min)`);
  // the page keeps dying with the graphics card on: draw without it
  if (crashes.length >= 3 && !settings.softwareRendering) return restartWithoutGpu(`page stopped ${crashes.length} times: ${why}`);
  if (crashes.length >= 6) {
    crashes.length = 0;
    dialog.showMessageBox(win, {
      type: "error", title: "Tahiro POS", buttons: ["إعادة تشغيل البرنامج · Restart", "إغلاق · Close"], defaultId: 0, cancelId: 1,
      message: "الصفحة تتوقف مرة بعد مرة.",
      detail: "أعد تشغيل البرنامج. إن تكرر ذلك فأعد تشغيل الحاسوب، وأرسل ملف السجل (القائمة ← سجل البرنامج).\nThe page keeps stopping. Restart the program; if it happens again, restart the computer.",
    }).then(({ response }) => { if (response === 0) { app.relaunch(); app.exit(0); } else app.quit(); });
    return;
  }
  setTimeout(() => {
    if (!win || win.isDestroyed()) return;
    if (win.webContents.isCrashed()) win.webContents.reload();
    else win.loadURL(TAHIRO_URL);
  }, 500);
}

/** Redraws the window (after sleep, unlock, restore); reloads it when its page died meanwhile. */
function repaint(why) {
  if (!win || win.isDestroyed()) return;
  if (win.webContents.isCrashed()) return recover(`${why}: the page had stopped`);
  win.webContents.invalidate();
}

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
  let retry = 1200;
  win.webContents.on("did-fail-load", (_e, code, desc, url, isMainFrame) => {
    // offline cold start → the service worker cache answers; if it cannot, try again (slower each time)
    if (!isMainFrame || code === -3) return;
    log("load failed:", code, desc);
    setTimeout(() => win && !win.isDestroyed() && win.loadURL(url || TAHIRO_URL), retry);
    retry = Math.min(retry * 2, 15000);
  });
  win.webContents.on("did-finish-load", () => { retry = 1200; });
  win.webContents.on("render-process-gone", (_e, d) => {
    log("page process gone:", d.reason, d.exitCode);
    clearTimeout(hangTimer);
    if (d.reason === "clean-exit") return;
    const onPurpose = killedOnPurpose;
    killedOnPurpose = false;
    recover(`page ${d.reason}`, !onPurpose);
  });
  win.webContents.on("unresponsive", () => {
    log("page not responding");
    clearTimeout(hangTimer);
    hangTimer = setTimeout(async () => {
      if (!win || win.isDestroyed()) return;
      const { response } = await dialog.showMessageBox(win, {
        type: "warning", title: "Tahiro POS", buttons: ["إعادة التحميل · Reload", "انتظار · Wait"], defaultId: 0, cancelId: 1,
        message: "البرنامج لا يستجيب.",
        detail: "إعادة التحميل لا تمحو شيئًا: المبيعات المسجّلة محفوظة على هذا الحاسوب.\nThe page is not responding. Reloading keeps every recorded sale: they are saved on this computer.",
      });
      if (response === 0 && win && !win.isDestroyed()) {
        log("reload of a hung page (asked)");
        killedOnPurpose = true;
        win.webContents.forcefullyCrashRenderer();
      }
    }, 10000);
  });
  win.webContents.on("responsive", () => { clearTimeout(hangTimer); hangTimer = null; });
  // F5 reloads, like a browser (Ctrl+R is in the menu)
  win.webContents.on("before-input-event", (e, input) => {
    if (input.type === "keyDown" && input.key === "F5" && !input.control && !input.alt && !input.meta) {
      e.preventDefault();
      log("reload (F5)");
      win.webContents.reload();
    }
  });
  win.on("restore", () => repaint("restore"));
  win.on("show", () => repaint("show"));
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
// the preload reads the version once, as a plain string (window.TahiroDesktop.version)
ipcMain.on("tahiro:version-sync", (e) => { e.returnValue = app.getVersion(); });
ipcMain.handle("tahiro:platform", () => process.platform);
ipcMain.handle("tahiro:online", () => !require("node:os").networkInterfaces || true);

/* printing: each call answers { ok } or { ok: false, error } once the job is handed over */
const printed = (start) => new Promise((resolve) => {
  try {
    start((ok, reason) => resolve(ok ? { ok: true } : { ok: false, error: reason || "failed" }));
  } catch (err) {
    resolve({ ok: false, error: String((err && err.message) || err) });
  }
});
const printers = async () => (win ? (await win.webContents.getPrintersAsync?.()) ?? [] : []);
/** only printers installed on this computer (never a network share given by the page) */
const isInstalled = async (name) => (await printers()).some((p) => p.name === name);

ipcMain.handle("tahiro:print", () =>
  win ? printed((done) => win.webContents.print({ silent: false, printBackground: true }, done)) : { ok: false, error: "no window" });
ipcMain.handle("tahiro:print-silent", async (_e, deviceName) => {
  if (!win) return { ok: false, error: "no window" };
  const name = typeof deviceName === "string" ? deviceName : "";
  if (name && !(await isInstalled(name))) return { ok: false, error: `printer not found: ${name}` };
  return printed((done) => win.webContents.print({ silent: true, printBackground: true, deviceName: name || undefined }, done));
});
ipcMain.handle("tahiro:printers", printers);
// direct printing (ESC/POS): RAW through a Windows printer, or straight to a network printer
ipcMain.handle("tahiro:print-raw", async (_e, target, base64) => {
  try {
    if (typeof base64 !== "string" || !base64 || base64.length > Math.ceil(rawPrint.MAX_BYTES / 3) * 4) throw new Error("nothing to print");
    if (target && target.kind === "windows" && !(await isInstalled(target.name))) throw new Error(`printer not found: ${target.name}`);
    await rawPrint.send(target, Buffer.from(base64, "base64"));
    return { ok: true };
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err) };
  }
});
// "share" on a computer = copy the text (the main process has no share sheet)
ipcMain.handle("tahiro:share", async (_e, text) => {
  const { clipboard } = require("electron");
  clipboard.writeText(String(text ?? ""));
  return "copied";
});
ipcMain.handle("tahiro:save-file", async (_e, { name, data }) => {
  const { filePath } = await dialog.showSaveDialog(win, { defaultPath: name });
  if (!filePath) return null;
  fs.writeFileSync(filePath, data, "utf8");
  return filePath;
});
ipcMain.handle("tahiro:open-file", async () => {
  const r = await dialog.showOpenDialog(win, { properties: ["openFile"], filters: [{ name: "CSV/JSON", extensions: ["csv", "json"] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  return { name: path.basename(r.filePaths[0]), data: fs.readFileSync(r.filePaths[0], "utf8") };
});

/* the graphics card's process crashed: restart once without it (a black window otherwise stays black) */
app.on("child-process-gone", (_e, d) => {
  log("process gone:", d.type, d.reason, d.exitCode, d.name || "");
  if (d.type !== "GPU" || d.reason === "clean-exit") return;
  if (!settings.softwareRendering) return restartWithoutGpu(`graphics process ${d.reason}`);
  for (const w of BrowserWindow.getAllWindows()) w.webContents.invalidate();
});

app.whenReady().then(() => {
  log("start", `v${app.getVersion()}`, process.platform, process.arch, settings.softwareRendering ? "drawing without the graphics card" : "graphics card on");
  // persist the offline cache + localStorage exactly like a browser profile
  session.defaultSession.setPermissionRequestHandler((_wc, _p, cb) => cb(true));
  powerMonitor.on("resume", () => { log("resume after sleep"); setTimeout(() => repaint("resume"), 800); });
  powerMonitor.on("unlock-screen", () => repaint("unlock"));
  // every half minute: a page that died silently, or an error page left by a failed start, is loaded again
  setInterval(() => {
    if (!win || win.isDestroyed()) return;
    if (win.webContents.isCrashed()) return recover("found stopped");
    const url = win.webContents.getURL();
    if (!url || url.startsWith("chrome-error://")) { log("blank or error page:", url || "(none)"); win.loadURL(TAHIRO_URL); }
  }, 30000);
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
          { label: "إعادة التحميل · Reload (F5)", accelerator: "CmdOrCtrl+R", click: () => win && win.webContents.reload() },
          { label: "Toggle offline cache", click: () => win && win.webContents.session.clearCache().then(() => win.reload()) },
          { type: "separator" },
          {
            label: "الرسم بالبطاقة الرسومية · Graphics card", type: "checkbox", checked: !settings.softwareRendering,
            click: async (item) => {
              settings = saveSettings({ softwareRendering: !item.checked });
              log("graphics card set by hand:", item.checked ? "on" : "off");
              const { response } = await dialog.showMessageBox(win, {
                type: "info", title: "Tahiro POS", buttons: ["إعادة التشغيل الآن · Restart now", "لاحقًا · Later"], defaultId: 0, cancelId: 1,
                message: "يسري هذا بعد إعادة تشغيل البرنامج.",
                detail: "أطفئه إن صارت النافذة سوداء أحيانًا؛ شغّله إن صار البرنامج بطيئًا.\nTurn it off if the window sometimes turns black; on if the program feels slow.",
              });
              if (response === 0) { app.relaunch(); app.exit(0); }
            },
          },
          { label: "سجل البرنامج · Program log", click: () => { fs.mkdirSync(LOG_DIR, { recursive: true }); shell.openPath(LOG_DIR); } },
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
