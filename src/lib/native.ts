/**
 * Native bridges — one API for every packaging target:
 *  • Android / Huawei WebView wrapper  → window.TahiroAndroid
 *  • Desktop (Electron/Tauri) wrapper  → window.TahiroDesktop
 *  • Plain browser / installed PWA     → standard web APIs (print, share, clipboard)
 * Plus a hardware barcode-scanner listener (USB/Bluetooth HID + scanner intents).
 */
import { useEffect } from "react";
import { preparePrint, topPrintArea } from "@/lib/print";
import { loadPrinter } from "@/lib/printer-settings";
import { printNotice, printText } from "@/lib/print-notice";
import type { PrintResult } from "@/lib/printing";

/**
 * What a wrapper gives for its version, platform and device:
 *  • Android (addJavascriptInterface): a method that returns a string. Such a method must be called on
 *    the bridge itself and with exactly its own arguments, else WebView throws "Method not found".
 *  • Desktop (Electron preload): a method that returns a Promise.
 *  • older or other wrappers: the string itself.
 */
type BridgeValue = string | (() => unknown);

export type NativeBridge = {
  print?: (html?: string) => void;
  share?: (text: string, title?: string) => void;
  scan?: () => void;
  toast?: (message: string) => void;
  keepAwake?: (on: boolean) => void;
  version?: BridgeValue;
  platform?: BridgeValue;
  deviceId?: BridgeValue;
};

declare global {
  interface Window {
    TahiroAndroid?: NativeBridge;
    TahiroDesktop?: NativeBridge;
  }
}

export const bridge = (): NativeBridge | null =>
  typeof window === "undefined" ? null : window.TahiroAndroid ?? window.TahiroDesktop ?? null;

export const isNative = () => Boolean(bridge());

/** A string the wrapper answers at once for `key`, or "" (a Promise, nothing, or an error). */
function bridgeString(key: "version" | "platform" | "deviceId"): string {
  const b = bridge();
  if (!b) return "";
  try {
    const v = b[key];
    const r = typeof v === "function" ? v.call(b) : v;
    return typeof r === "string" ? r : "";
  } catch {
    return "";
  }
}

export const nativeVersion = (): string => bridgeString("version") || "1.0.0";

export const nativePlatform = (): string => {
  const p = bridgeString("platform");
  if (p) return p;
  if (typeof navigator === "undefined") return "server";
  const ua = navigator.userAgent;
  if (/HarmonyOS|HUAWEI|Honor/i.test(ua)) return "huawei";
  if (/Android/i.test(ua)) return "android";
  if (/iPhone|iPad|iPod/i.test(ua)) return "ios";
  if (/Windows/i.test(ua)) return "windows";
  if (/Mac OS X/i.test(ua)) return "macos";
  if (/Linux/i.test(ua)) return "linux";
  return "web";
};

export const isStandalone = (): boolean => {
  if (typeof window === "undefined") return false;
  if (bridge()) return true;
  const nav = navigator as Navigator & { standalone?: boolean };
  return Boolean(nav.standalone) || window.matchMedia?.("(display-mode: standalone)").matches === true;
};

/** The outcome of a print without the print window, as a notice at the bottom of the screen. */
function report(r: PrintResult): void {
  if (r.ok) printNotice(printText("prn.sent"));
  else printNotice(printText("prn.failed", { e: r.error }), "error");
}

/**
 * Prints what is on screen. A receipt follows this device's printer settings (lib/printer-settings.ts):
 * straight to a receipt printer in ESC/POS, or to one printer through its driver, in the Windows program;
 * everything else (and every other device) goes through the print window.
 */
export function nativePrint(html?: string): boolean {
  preparePrint();
  const area = topPrintArea();
  const receipt = area?.closest(".receipt-58, .receipt-80") ? area : null;
  const desk = typeof window !== "undefined"
    ? (window as unknown as { TahiroDesktop?: { printRaw?: unknown; printSilent?: unknown } }).TahiroDesktop
    : undefined;
  const s = receipt ? loadPrinter() : null;
  if (receipt && s?.mode === "escpos" && typeof desk?.printRaw === "function") {
    void import("@/lib/printing")
      .then((p) => p.printEscPos(receipt, s))
      .then(report, (e: unknown) => report({ ok: false, error: e instanceof Error ? e.message : String(e) }));
    return true;
  }
  if (receipt && s?.mode === "driver" && typeof desk?.printSilent === "function") {
    void import("@/lib/printing")
      .then((p) => p.printDriver(s))
      .then(report, (e: unknown) => report({ ok: false, error: e instanceof Error ? e.message : String(e) }));
    return true;
  }
  const b = bridge();
  if (b?.print) {
    try { b.print(html); return true; } catch { /* fall through */ }
  }
  if (typeof window !== "undefined") window.print();
  return false;
}

/** Shares through the native bridge → Web Share API → clipboard (works everywhere). */
export async function nativeShare(text: string, title?: string): Promise<"native" | "shared" | "copied" | "failed"> {
  const b = bridge();
  if (b?.share) {
    try { b.share(text, title); return "native"; } catch { /* fall through */ }
  }
  try {
    if (typeof navigator !== "undefined" && navigator.share) {
      await navigator.share({ text, title });
      return "shared";
    }
  } catch { /* user cancelled */ }
  try {
    await navigator.clipboard.writeText(text);
    return "copied";
  } catch {
    return "failed";
  }
}

/** Asks the wrapper to fire its hardware scanner (laser/imager) once. */
export function nativeScan() {
  bridge()?.scan?.();
  window.dispatchEvent(new CustomEvent("tahiro:scan-requested"));
}

export function nativeKeepAwake(on: boolean) {
  bridge()?.keepAwake?.(on);
}

export function nativeToast(message: string) {
  bridge()?.toast?.(message);
}

/**
 * Hardware barcode scanner support:
 *  1. scanner intents forwarded by the Android/Huawei wrapper (`tahiro:barcode` CustomEvent)
 *  2. HID scanners (USB/Bluetooth) that type the code + Enter anywhere on the page
 */
export function useBarcodeScanner(onCode: (code: string) => void) {
  useEffect(() => {
    let buf = "";
    let last = 0;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && /input|textarea|select/i.test(el.tagName)) return; // focused field handles it
      const now = Date.now();
      if (now - last > 150) buf = "";
      last = now;
      if (e.key === "Enter") {
        if (buf.length >= 4) { e.preventDefault(); onCode(buf); }
        buf = "";
        return;
      }
      if (/^[0-9A-Za-z-]$/.test(e.key)) buf += e.key;
    };
    const onNative = (e: Event) => {
      const detail = (e as CustomEvent<{ code?: string }>).detail;
      if (detail?.code) onCode(String(detail.code));
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("tahiro:barcode", onNative as EventListener);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("tahiro:barcode", onNative as EventListener);
    };
  }, [onCode]);
}
