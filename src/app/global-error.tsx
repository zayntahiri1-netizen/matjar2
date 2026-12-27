"use client";

/**
 * Takes the place of Next's default "This page couldn't load" screen (website, Android app and Windows
 * program): in the shop's language, with the reason in small print to send to support, and one
 * reload by itself when the app's own files failed to arrive (lib/load-error.ts).
 * It replaces the whole page, so it has its own <html> and plain inline styles.
 */
import { useEffect, useState } from "react";
import { AUTO_RELOAD_KEY, errorReason, isLoadError, shouldAutoReload } from "@/lib/load-error";

type Lang = "ar" | "fr" | "en";

const TEXT: Record<Lang, { title: string; sub: string; reload: string; home: string; reloading: string; reason: string }> = {
  ar: {
    title: "تعذّر فتح هذه الصفحة",
    sub: "أعد التحميل لتحاول مرة أخرى. إن تكرّر هذا، فصوّر هذه الشاشة وأرسلها إلى الدعم.",
    reload: "أعد التحميل",
    home: "الصفحة الرئيسية",
    reloading: "جارٍ إعادة التحميل…",
    reason: "السبب",
  },
  fr: {
    title: "Cette page n'a pas pu s'ouvrir",
    sub: "Rechargez pour réessayer. Si cela se répète, photographiez cet écran et envoyez-le au support.",
    reload: "Recharger",
    home: "Accueil",
    reloading: "Rechargement…",
    reason: "Raison",
  },
  en: {
    title: "This page couldn't open",
    sub: "Reload to try again. If this happens again, take a picture of this screen and send it to support.",
    reload: "Reload",
    home: "Home",
    reloading: "Reloading…",
    reason: "Reason",
  },
};

/** the app's language as the app saved it (lib/i18n), else the device's */
function savedLang(): Lang {
  try {
    const s = JSON.parse(localStorage.getItem("tahiro.i18n.v1") || "{}") as { lang?: string };
    const l = String(s.lang || navigator.language || "ar").slice(0, 2);
    return l === "ar" ? "ar" : l === "fr" ? "fr" : "en";
  } catch {
    return "ar";
  }
}

/** when the page last reloaded by itself (0: never in this tab) */
function lastAutoReload(): number {
  try { return Number(sessionStorage.getItem(AUTO_RELOAD_KEY) || 0); } catch { return 0; }
}

export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  const [lang] = useState<Lang>(savedLang);
  const [reloading] = useState(() => isLoadError(error) && shouldAutoReload(Date.now(), lastAutoReload()));

  useEffect(() => {
    console.error(error);
    if (!reloading) return;
    try { sessionStorage.setItem(AUTO_RELOAD_KEY, String(Date.now())); } catch { /* private mode */ }
    window.location.reload();
  }, [error, reloading]);

  const t = TEXT[lang];
  const reason = errorReason(error);
  const button = { height: 46, padding: "0 22px", borderRadius: 14, fontSize: 15, fontWeight: 800, cursor: "pointer", fontFamily: "inherit" } as const;

  return (
    <html lang={lang} dir={lang === "ar" ? "rtl" : "ltr"}>
      <head>
        <title>{t.title}</title>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
      </head>
      <body style={{ margin: 0, minHeight: "100vh", display: "grid", placeItems: "center", background: "#060f1d", color: "#e6eefb", fontFamily: "system-ui, 'Segoe UI', Tahoma, Arial, sans-serif" }}>
        <main style={{ width: "min(30rem, calc(100% - 2.5rem))", padding: "2rem 1.75rem", borderRadius: 24, background: "#0d1b30", border: "1px solid rgba(255,255,255,0.1)", textAlign: "center" }}>
          <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="#5eead4" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ display: "block", margin: "0 auto" }}>
            <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
            <path d="M12 9v4M12 17h.01" />
          </svg>
          <h1 style={{ margin: "1rem 0 0.5rem", fontSize: 22, fontWeight: 900 }}>{t.title}</h1>
          <p style={{ margin: 0, fontSize: 15, lineHeight: 1.8, color: "#a9bcd6" }}>{reloading ? t.reloading : t.sub}</p>
          <div style={{ marginTop: "1.5rem", display: "flex", flexWrap: "wrap", gap: 10, justifyContent: "center" }}>
            <button type="button" onClick={() => window.location.reload()} style={{ ...button, border: 0, background: "#14b8a6", color: "#04101f" }}>
              {t.reload}
            </button>
            {/* eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full page load, not the router (which is what failed): the app starts again from its home page */}
            <button type="button" onClick={() => window.location.assign(`${window.location.origin}/`)} style={{ ...button, border: "1px solid rgba(255,255,255,0.18)", background: "transparent", color: "#e6eefb" }}>
              {t.home}
            </button>
          </div>
          {reason && (
            <div style={{ marginTop: "1.5rem", fontSize: 12, lineHeight: 1.6, color: "#7d93b2" }}>
              <p style={{ margin: 0, fontWeight: 700 }}>{t.reason}</p>
              <p dir="ltr" style={{ margin: "0.2rem 0 0", wordBreak: "break-word", fontFamily: "ui-monospace, Consolas, monospace" }}>{reason}</p>
            </div>
          )}
        </main>
      </body>
    </html>
  );
}
