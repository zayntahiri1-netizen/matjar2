/**
 * Direct printing: bytes (ESC/POS, made by the web app's lib/escpos.ts) to a receipt printer as they are.
 *  • Through a Windows printer in RAW mode: the print spooler hands the bytes to the printer's port
 *    unchanged, whatever its driver ("Generic / Text Only" or the maker's), over USB, Bluetooth or a
 *    serial port. Windows' spooler (winspool.drv) is called through koffi, loaded the first time.
 *  • Straight to a network printer's port 9100 (LAN), on the shop's own network only.
 */
"use strict";
const net = require("node:net");

const MAX_BYTES = 8 * 1024 * 1024;

/** A printer address on the shop's own network: a private IPv4 address or a local name, never the internet. */
function isLocalHost(host) {
  if (typeof host !== "string") return false;
  const h = host.trim().toLowerCase();
  if (!h || h.length > 253) return false;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (v4) {
    const n = v4.slice(1).map(Number);
    if (n.some((x) => x > 255)) return false;
    return n[0] === 10 || (n[0] === 172 && n[1] >= 16 && n[1] <= 31) || (n[0] === 192 && n[1] === 168) || (n[0] === 169 && n[1] === 254) || n[0] === 127;
  }
  return /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.local)?$/.test(h);
}

/** All bytes to host:port, then the connection closed; fails if nothing answers within `timeoutMs`. */
function sendNetwork(host, port, bytes, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    let done = false;
    const socket = net.connect({ host, port });
    const finish = (err) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      socket.destroy();
      if (err) reject(err);
      else resolve();
    };
    const timer = setTimeout(() => finish(new Error(`no answer from ${host}:${port}`)), timeoutMs);
    socket.once("error", (e) => finish(new Error(`${host}:${port} — ${e.code || e.message}`)));
    socket.once("connect", () => {
      socket.end(bytes, () => setTimeout(() => finish(), 200));
    });
  });
}

let spooler = null;

/** winspool.drv's functions for a RAW print job (the same on 64-bit and 32-bit Windows). */
function winspool() {
  if (spooler) return spooler;
  const koffi = require("koffi");
  const lib = koffi.load("winspool.drv");
  const HANDLE = koffi.pointer("TAHIRO_PRINTER_HANDLE", koffi.opaque());
  const DOC_INFO_1W = koffi.struct("TAHIRO_DOC_INFO_1W", { pDocName: "str16", pOutputFile: "str16", pDatatype: "str16" });
  spooler = {
    OpenPrinterW: lib.func("__stdcall", "OpenPrinterW", "int", ["str16", koffi.out(koffi.pointer(HANDLE)), "void *"]),
    StartDocPrinterW: lib.func("__stdcall", "StartDocPrinterW", "uint32", [HANDLE, "uint32", koffi.pointer(DOC_INFO_1W)]),
    StartPagePrinter: lib.func("__stdcall", "StartPagePrinter", "int", [HANDLE]),
    WritePrinter: lib.func("__stdcall", "WritePrinter", "int", [HANDLE, "void *", "uint32", koffi.out(koffi.pointer("uint32"))]),
    EndPagePrinter: lib.func("__stdcall", "EndPagePrinter", "int", [HANDLE]),
    EndDocPrinter: lib.func("__stdcall", "EndDocPrinter", "int", [HANDLE]),
    ClosePrinter: lib.func("__stdcall", "ClosePrinter", "int", [HANDLE]),
  };
  return spooler;
}

/** One RAW job on the Windows printer `name`; returns the job number. */
function sendWindows(name, bytes, api = winspool()) {
  const handle = [null];
  if (!api.OpenPrinterW(name, handle, null) || !handle[0]) throw new Error(`printer not found: ${name}`);
  const h = handle[0];
  try {
    const job = api.StartDocPrinterW(h, 1, { pDocName: "Tahiro POS", pOutputFile: null, pDatatype: "RAW" });
    if (!job) throw new Error(`${name} did not accept the print job`);
    try {
      if (!api.StartPagePrinter(h)) throw new Error(`${name} did not accept the page`);
      const written = [0];
      const ok = api.WritePrinter(h, bytes, bytes.length, written);
      api.EndPagePrinter(h);
      if (!ok || written[0] !== bytes.length) throw new Error(`${name}: ${written[0] || 0} of ${bytes.length} bytes sent`);
    } finally {
      api.EndDocPrinter(h);
    }
    return job;
  } finally {
    api.ClosePrinter(h);
  }
}

/** `target`: { kind: "windows", name } or { kind: "network", host, port }. */
async function send(target, bytes, api) {
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > MAX_BYTES) throw new Error("nothing to print");
  if (target && target.kind === "network") {
    const port = Number(target.port) || 9100;
    if (!isLocalHost(target.host)) throw new Error("only printers on the shop's own network (a private address such as 192.168.1.50)");
    if (!Number.isInteger(port) || port < 9100 || port > 9109) throw new Error("the printer's port is 9100 (9100–9109)");
    await sendNetwork(target.host.trim(), port, bytes);
    return;
  }
  if (target && target.kind === "windows") {
    if (typeof target.name !== "string" || !target.name || target.name.length > 260) throw new Error("choose a printer");
    if (!api && process.platform !== "win32") throw new Error("Windows printers can only be reached on Windows");
    sendWindows(target.name, bytes, api);
    return;
  }
  throw new Error("no printer chosen");
}

module.exports = { isLocalHost, sendNetwork, sendWindows, send, MAX_BYTES };
