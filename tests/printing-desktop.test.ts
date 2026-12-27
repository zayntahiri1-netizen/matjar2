/**
 * The printer settings (lib/printer-settings.ts) and the Windows program's sender
 * (wrappers/desktop/raw-print.js): a real network print to a local port, the order of the Windows
 * spooler calls, and what is refused (the internet, other ports, unknown printers).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import net from "node:net";
import { DEFAULT_PRINTER, isLocalPrinterHost, normalizePrinter } from "../src/lib/printer-settings";

const require = createRequire(import.meta.url);
const raw = require("../wrappers/desktop/raw-print.js") as {
  isLocalHost: (h: string) => boolean;
  sendNetwork: (host: string, port: number, bytes: Buffer, timeoutMs?: number) => Promise<void>;
  sendWindows: (name: string, bytes: Buffer, api: unknown) => number;
  send: (target: unknown, bytes: Buffer, api?: unknown) => Promise<void>;
};

test("settings: anything saved or typed becomes valid settings", () => {
  assert.deepEqual(normalizePrinter(null), DEFAULT_PRINTER);
  const s = normalizePrinter({ mode: "escpos", via: "network", host: " 192.168.1.50 ", port: "80", paper: "58", dots: 390, copies: 9, feed: -3, darkness: "x", command: "column", cut: false });
  assert.equal(s.mode, "escpos");
  assert.equal(s.host, "192.168.1.50");
  assert.equal(s.port, 9100, "ports outside 9100–9109 come back to 9100");
  assert.equal(s.dots, 384, "dots are whole bytes");
  assert.equal(s.copies, 5);
  assert.equal(s.feed, 0);
  assert.equal(s.darkness, "normal");
  assert.equal(s.command, "column");
  assert.equal(s.cut, false);
  assert.equal(normalizePrinter({ paper: "58" }).dots, 384);
  assert.equal(normalizePrinter({ paper: "80", dots: 512 }).dots, 512);
});

test("printer addresses: the shop's network only, in both the app and the program", () => {
  for (const ok of ["192.168.1.100", "10.0.0.7", "172.20.1.2", "169.254.3.4", "127.0.0.1", "printer", "wd8280.local"]) {
    assert.equal(isLocalPrinterHost(ok), true, ok);
    assert.equal(raw.isLocalHost(ok), true, ok);
  }
  for (const bad of ["8.8.8.8", "172.32.0.1", "192.169.1.1", "300.1.1.1", "example.com", "a.b.c", "", "http://192.168.1.1"]) {
    assert.equal(isLocalPrinterHost(bad), false, bad);
    assert.equal(raw.isLocalHost(bad), false, bad);
  }
});

test("network printing: every byte reaches the printer's port, then the connection closes", async () => {
  const got: Buffer[] = [];
  const server = net.createServer((socket) => socket.on("data", (d) => got.push(d)));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as net.AddressInfo).port;
  const bytes = Buffer.from(Array.from({ length: 50_000 }, (_, i) => i & 0xff));
  await raw.sendNetwork("127.0.0.1", port, bytes);
  await new Promise((r) => setTimeout(r, 100));
  server.close();
  assert.equal(Buffer.concat(got).equals(bytes), true);
});

test("network printing: a printer that does not answer gives a clear error", async () => {
  const server = net.createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as net.AddressInfo).port;
  server.close();
  await assert.rejects(raw.sendNetwork("127.0.0.1", port, Buffer.from([1]), 3000), /127\.0\.0\.1:\d+ — ECONNREFUSED/);
});

test("refused: the internet, other ports, an empty job, no printer", async () => {
  const one = Buffer.from([0x1b, 0x40]);
  await assert.rejects(raw.send({ kind: "network", host: "8.8.8.8", port: 9100 }, one), /own network/);
  await assert.rejects(raw.send({ kind: "network", host: "192.168.1.9", port: 22 }, one), /9100/);
  await assert.rejects(raw.send({ kind: "network", host: "192.168.1.9", port: 9100 }, Buffer.alloc(0)), /nothing to print/);
  await assert.rejects(raw.send({ kind: "windows", name: "" }, one, {}), /choose a printer/);
  await assert.rejects(raw.send(null, one), /no printer chosen/);
});

/** the spooler's functions, recording every call */
function fakeSpooler(opts: { open?: boolean; job?: number; write?: number | null } = {}) {
  const calls: string[] = [];
  const api = {
    OpenPrinterW: (name: string, out: unknown[]) => { calls.push(`open ${name}`); if (opts.open === false) return 0; out[0] = { h: 1 }; return 1; },
    StartDocPrinterW: (_h: unknown, level: number, info: { pDatatype: string }) => { calls.push(`doc ${level} ${info.pDatatype}`); return opts.job ?? 7; },
    StartPagePrinter: () => { calls.push("page"); return 1; },
    WritePrinter: (_h: unknown, buf: Buffer, n: number, written: number[]) => { calls.push(`write ${n}`); written[0] = opts.write ?? n; return buf.length === n ? 1 : 0; },
    EndPagePrinter: () => { calls.push("end page"); return 1; },
    EndDocPrinter: () => { calls.push("end doc"); return 1; },
    ClosePrinter: () => { calls.push("close"); return 1; },
  };
  return { api, calls };
}

test("Windows printing: one RAW job, every step closed even when one fails", async () => {
  const ok = fakeSpooler();
  assert.equal(raw.sendWindows("Generic / Text Only", Buffer.from([1, 2, 3]), ok.api), 7);
  assert.deepEqual(ok.calls, ["open Generic / Text Only", "doc 1 RAW", "page", "write 3", "end page", "end doc", "close"]);

  const missing = fakeSpooler({ open: false });
  assert.throws(() => raw.sendWindows("Nope", Buffer.from([1]), missing.api), /printer not found: Nope/);
  assert.deepEqual(missing.calls, ["open Nope"]);

  const refused = fakeSpooler({ job: 0 });
  assert.throws(() => raw.sendWindows("P", Buffer.from([1]), refused.api), /did not accept the print job/);
  assert.deepEqual(refused.calls, ["open P", "doc 1 RAW", "close"]);

  const short = fakeSpooler({ write: 1 });
  assert.throws(() => raw.sendWindows("P", Buffer.from([1, 2]), short.api), /1 of 2 bytes sent/);
  assert.deepEqual(short.calls.slice(-3), ["end page", "end doc", "close"]);

  await raw.send({ kind: "windows", name: "WD8280" }, Buffer.from([1]), fakeSpooler().api);
});
