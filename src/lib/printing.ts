/**
 * Printing without the print window (Windows program), loaded only when used:
 *  • ESC/POS: the receipt on screen → a black-and-white picture exactly as wide as the printer's line →
 *    printer commands (lib/escpos.ts) → the program sends them through Windows in RAW mode or to the
 *    printer's network address (wrappers/desktop/raw-print.js);
 *  • driver: the page straight to one chosen printer through its driver.
 */
import { toCanvas } from "html-to-image";
import { DARKNESS, fitWidth, receiptBytes, toBase64, toMono, trimRows, type Mono } from "@/lib/escpos";
import type { PrinterSettings } from "@/lib/printer-settings";
import { printText } from "@/lib/print-notice";

export type RawTarget = { kind: "windows"; name: string } | { kind: "network"; host: string; port: number };
export type PrintResult = { ok: true } | { ok: false; error: string };
export type SystemPrinter = { name: string; displayName?: string; isDefault?: boolean; status?: number };

/** What the Windows program offers for printing (older programs: only the print window). */
type DesktopPrinting = {
  printRaw?: (target: RawTarget, base64: string) => Promise<PrintResult | undefined>;
  printSilent?: (deviceName?: string) => Promise<PrintResult | undefined>;
  printers?: () => Promise<SystemPrinter[]>;
};

export function desktopPrinting(): DesktopPrinting | null {
  if (typeof window === "undefined") return null;
  return (window as unknown as { TahiroDesktop?: DesktopPrinting }).TahiroDesktop ?? null;
}

export async function systemPrinters(): Promise<SystemPrinter[]> {
  try {
    const list = await desktopPrinting()?.printers?.();
    return Array.isArray(list) ? list.filter((p) => p && typeof p.name === "string") : [];
  } catch {
    return [];
  }
}

/** The printable width in CSS pixels: `dots` at 203 dpi (8 dots a millimetre). */
export const cssWidthFor = (dots: number) => Math.round(((dots / 8) * 96) / 25.4);

/**
 * Barcodes (the coupon's, drawn by JsBarcode as SVG bars) with every bar a whole number of printer dots.
 * At the receipt's own size one bar is 2.5 dots, so it would print 2 dots wide and the next 3, which
 * scanners misread: each barcode is resized so that its narrowest bar is a whole number of dots (2 or
 * more when the paper is wide enough), and drawn without smoothing.
 */
function crispBarcodes(root: HTMLElement, scale: number): void {
  for (const svg of root.querySelectorAll<SVGSVGElement>("svg")) {
    const box = svg.viewBox?.baseVal;
    const bars = [...svg.querySelectorAll<SVGRectElement>("g rect")].map((r) => r.width.baseVal.value).filter((v) => v > 0);
    const shown = svg.getBoundingClientRect().width;
    const parent = svg.parentElement;
    if (!box?.width || !box.height || bars.length < 10 || !shown || !parent) continue;
    const css = getComputedStyle(parent);
    const room = (parent.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight)) * scale; // dots
    const modules = box.width / Math.min(...bars); // the barcode's width, margins included, in narrowest bars
    let k = Math.max(2, Math.round((Math.min(...bars) * shown * scale) / box.width));
    while (k > 1 && modules * k > room) k -= 1;
    const width = (modules * k) / scale;
    svg.style.width = `${width}px`;
    svg.style.height = `${(box.height * width) / box.width}px`;
    svg.style.maxWidth = "none";
    svg.setAttribute("shape-rendering", "crispEdges");
  }
}

/**
 * `area` drawn as a picture `dots` wide, then black and white. It is drawn from a copy laid out at the
 * printable width (styles of .escpos-render in globals.css: black on white, no frame), at a scale that
 * gives exactly `dots` pixels, so letters are drawn sharp rather than enlarged.
 */
export async function renderMono(area: HTMLElement, dots: number, threshold: number): Promise<Mono> {
  const holder = document.createElement("div");
  holder.className = `escpos-render ${dots >= 500 ? "receipt-80" : "receipt-58"}`;
  holder.dir = area.closest<HTMLElement>("[dir]")?.dir || document.documentElement.dir || "rtl";
  holder.setAttribute("aria-hidden", "true");
  holder.style.cssText = `position:fixed;left:-20000px;top:0;width:${cssWidthFor(dots)}px;background:#fff`;
  const copy = area.cloneNode(true) as HTMLElement;
  holder.appendChild(copy);
  document.body.appendChild(holder);
  try {
    if (document.fonts?.ready) await document.fonts.ready;
    const width = copy.offsetWidth || cssWidthFor(dots);
    crispBarcodes(copy, dots / width);
    const canvas = await toCanvas(copy, { pixelRatio: dots / width, backgroundColor: "#ffffff", skipFonts: true, cacheBust: false });
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx || !canvas.width || !canvas.height) throw new Error("empty picture");
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return fitWidth(trimRows(toMono(img.data, canvas.width, canvas.height, threshold)), dots);
  } finally {
    holder.remove();
  }
}

/** The printer commands for `area` with these settings (also used by the tests and the test page). */
export async function escPosBytes(area: HTMLElement, s: PrinterSettings): Promise<Uint8Array> {
  const mono = await renderMono(area, s.dots, DARKNESS[s.darkness]);
  if (!mono.height) throw new Error(printText("prn.empty"));
  return receiptBytes(mono, { command: s.command, feed: s.feed, cut: s.cut, drawer: s.drawer, copies: s.copies });
}

async function windowsPrinter(s: PrinterSettings): Promise<string> {
  if (s.printer) return s.printer;
  const list = await systemPrinters();
  return list.find((p) => p.isDefault)?.name ?? "";
}

export async function printEscPos(area: HTMLElement, s: PrinterSettings): Promise<PrintResult> {
  const d = desktopPrinting();
  if (typeof d?.printRaw !== "function") return { ok: false, error: printText("prn.updateApp") };
  let target: RawTarget;
  if (s.via === "network") {
    if (!s.host) return { ok: false, error: printText("prn.noHost") };
    target = { kind: "network", host: s.host, port: s.port };
  } else {
    const name = await windowsPrinter(s);
    if (!name) return { ok: false, error: printText("prn.noPrinter") };
    target = { kind: "windows", name };
  }
  const bytes = await escPosBytes(area, s);
  return (await d.printRaw(target, toBase64(bytes))) ?? { ok: false, error: printText("prn.noAnswer") };
}

/** The page (its print copy, lib/print.ts) to the chosen printer through its driver, no window. */
export async function printDriver(s: PrinterSettings): Promise<PrintResult> {
  const d = desktopPrinting();
  if (typeof d?.printSilent !== "function") return { ok: false, error: printText("prn.updateApp") };
  return (await d.printSilent(s.printer || undefined)) ?? { ok: true }; // older programs answer nothing
}

/** A test receipt to check a printer: the three languages, digits, both edges of the paper, the settings. */
export function testReceipt(s: PrinterSettings): HTMLElement {
  const el = document.createElement("div");
  el.className = "print-area font-mono text-[12px] leading-relaxed";
  const line = (text: string, cls = "") => {
    const p = document.createElement("p");
    if (cls) p.className = cls;
    p.dir = "auto"; // each line in its own direction: Arabic from the right, the others and the digits from the left
    p.textContent = text;
    el.appendChild(p);
  };
  const rule = () => {
    const d = document.createElement("div");
    d.className = "rcp-line my-1.5";
    el.appendChild(d);
  };
  line("Tahiro POS", "text-center text-[14px] font-extrabold");
  line(printText("prn.testTitle"), "text-center font-extrabold");
  rule();
  line("العربية: أهلًا بكم في محلّنا");
  line("Français : bienvenue dans notre boutique");
  line("English: welcome to our shop");
  line("0123456789 · 1,645.00 · 55.00");
  rule();
  const edges = document.createElement("p");
  edges.className = "flex justify-between";
  for (const t of ["|", printText("prn.edges"), "|"]) {
    const span = document.createElement("span");
    span.textContent = t;
    edges.appendChild(span);
  }
  el.appendChild(edges);
  rule();
  line(`${s.paper} mm · ${s.dots} · ${s.command === "column" ? "ESC *" : "GS v 0"} · ${printText(`prn.${s.darkness}`)}`, "text-center");
  line(new Date().toLocaleString(), "text-center");
  return el;
}
