/**
 * How this device prints receipts. Kept on the device (not in the shop's data): each computer has its
 * own printer. Three ways:
 *  • "dialog": the print window, a printer chosen each time (any printer with a driver);
 *  • "driver": straight to one chosen Windows printer through its driver, no window (A4, or a receipt
 *    printer whose maker's driver is installed) — Windows program only;
 *  • "escpos": the receipt as a picture in ESC/POS, to a receipt printer through Windows in RAW mode
 *    (USB, Bluetooth, serial; works with "Generic / Text Only") or straight to its network address —
 *    Windows program only.
 */
import { DARKNESS, PAPER_DOTS, type Darkness, type EscPosCommand } from "@/lib/escpos";

export type PrintMode = "dialog" | "driver" | "escpos";

export type PrinterSettings = {
  mode: PrintMode;
  /** the Windows printer ("" = Windows' default printer) */
  printer: string;
  /** ESC/POS: through a Windows printer, or straight to a network printer */
  via: "windows" | "network";
  host: string;
  port: number;
  paper: "58" | "80";
  /** dots in a line: 384 / 576 for most printers */
  dots: number;
  command: EscPosCommand;
  darkness: Darkness;
  cut: boolean;
  drawer: boolean;
  copies: number;
  feed: number;
};

export const DEFAULT_PRINTER: PrinterSettings = {
  mode: "dialog", printer: "", via: "windows", host: "", port: 9100, paper: "80", dots: PAPER_DOTS["80"],
  command: "raster", darkness: "normal", cut: true, drawer: false, copies: 1, feed: 4,
};

export const PRINTER_KEY = "tahiro.printer.v1";

const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  (allowed as readonly unknown[]).includes(v) ? (v as T) : fallback;
const int = (v: unknown, min: number, max: number, fallback: number) => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : fallback;
};

/** A printer address on the shop's own network: a private IPv4 address or a local name. */
export function isLocalPrinterHost(host: string): boolean {
  const h = host.trim().toLowerCase();
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (v4) {
    const n = v4.slice(1).map(Number);
    if (n.some((x) => x > 255)) return false;
    return n[0] === 10 || (n[0] === 172 && n[1] >= 16 && n[1] <= 31) || (n[0] === 192 && n[1] === 168) || (n[0] === 169 && n[1] === 254) || n[0] === 127;
  }
  return /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.local)?$/.test(h);
}

/** Whatever was saved (or typed), as valid settings. */
export function normalizePrinter(x: unknown): PrinterSettings {
  const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  const d = DEFAULT_PRINTER;
  const paper = pick(o.paper, ["58", "80"] as const, d.paper);
  return {
    mode: pick(o.mode, ["dialog", "driver", "escpos"] as const, d.mode),
    printer: typeof o.printer === "string" ? o.printer.slice(0, 260) : d.printer,
    via: pick(o.via, ["windows", "network"] as const, d.via),
    host: typeof o.host === "string" ? o.host.trim().slice(0, 253) : d.host,
    port: int(o.port, 9100, 9109, d.port),
    paper,
    dots: int(o.dots, 200, 1024, PAPER_DOTS[paper]) & ~7, // whole bytes
    command: pick(o.command, ["raster", "column"] as const, d.command),
    darkness: pick(o.darkness, Object.keys(DARKNESS) as Darkness[], d.darkness),
    cut: typeof o.cut === "boolean" ? o.cut : d.cut,
    drawer: typeof o.drawer === "boolean" ? o.drawer : d.drawer,
    copies: int(o.copies, 1, 5, d.copies),
    feed: int(o.feed, 0, 12, d.feed),
  };
}

/** The saved settings, or the defaults (receipt width from the shop's setting) the first time. */
export function loadPrinter(shopWidth?: string): PrinterSettings {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(PRINTER_KEY) : null;
    if (raw) return normalizePrinter(JSON.parse(raw));
  } catch { /* unreadable: defaults */ }
  const paper = shopWidth === "58" ? "58" : "80";
  return { ...DEFAULT_PRINTER, paper, dots: PAPER_DOTS[paper] };
}

export function savePrinter(next: PrinterSettings): PrinterSettings {
  const clean = normalizePrinter(next);
  try { localStorage.setItem(PRINTER_KEY, JSON.stringify(clean)); } catch { /* private mode: this session only */ }
  return clean;
}
