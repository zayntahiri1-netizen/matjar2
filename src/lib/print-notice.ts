/**
 * A short notice at the bottom of the screen after a print ("Sent to the printer", or why it failed).
 * Printing runs outside React (lib/native.ts), so this is plain DOM, in the app's saved language.
 */
import { DICT } from "@/lib/i18n/dict";

function savedLang(): string {
  try {
    const s = JSON.parse(localStorage.getItem("tahiro.i18n.v1") || "{}") as { lang?: string };
    return s.lang && DICT[s.lang] ? s.lang : "ar";
  } catch {
    return "ar";
  }
}

/** The app's words for `key`, outside React (same fallback as the app: language → English → key). */
export function printText(key: string, vars?: Record<string, string | number>): string {
  const lang = savedLang();
  let s = DICT[lang]?.[key] ?? DICT.en[key] ?? key;
  if (vars) for (const k of Object.keys(vars)) s = s.replace(`{${k}}`, String(vars[k]));
  return s;
}

let timer: ReturnType<typeof setTimeout> | null = null;

export function printNotice(text: string, tone: "ok" | "error" = "ok"): void {
  if (typeof document === "undefined") return;
  let el = document.getElementById("print-notice");
  if (!el) {
    el = document.createElement("div");
    el.id = "print-notice";
    el.setAttribute("role", "status");
    el.className = "no-print";
    document.body.appendChild(el);
  }
  el.textContent = text;
  el.dir = document.documentElement.dir || "rtl";
  el.style.cssText = [
    "position:fixed", "z-index:2147483000", "left:50%", "bottom:24px", "transform:translateX(-50%)",
    "max-width:min(92vw,30rem)", "padding:10px 16px", "border-radius:14px", "font:700 13px/1.6 system-ui,'Segoe UI',Tahoma,sans-serif",
    "box-shadow:0 8px 30px rgba(0,0,0,.25)", "text-align:center",
    tone === "ok" ? "background:#0f766e;color:#fff" : "background:#be123c;color:#fff",
  ].join(";");
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => el?.remove(), tone === "ok" ? 3000 : 7000);
}
