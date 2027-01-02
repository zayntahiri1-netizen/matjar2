"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { DICT, LANGS, type Lang } from "./dict";
import { CURRENCIES, currencyInfo, detectFromHeaders, detectInBrowser, FX } from "./geo";
import { UNIT_MAP, setMoneyUnit } from "@/lib/units";

type I18nState = {
  lang: Lang;
  locale: string;
  dir: "rtl" | "ltr";
  currency: string;
  secondaryCurrency: string | null;
  fxRate: number;
  numbering: "latin" | "arabic";
  detected: { lang: string; country: string | null; currency: string } | null;
  onboarded: boolean;
  t: (key: string, vars?: Record<string, string | number>) => string;
  money: (v: number, opts?: { currency?: string; sign?: boolean }) => string;
  num: (v: number, digits?: number) => string;
  qtyNum: (v: number) => string;
  pct: (v: number, digits?: number) => string;
  date: (iso: string, style?: "short" | "full" | "time" | "datetime") => string;
  setLang: (l: Lang) => void;
  setCurrency: (c: string) => void;
  setSecondaryCurrency: (c: string | null) => void;
  setFxRate: (r: number) => void;
  setNumbering: (n: "latin" | "arabic") => void;
  setOnboarded: (v: boolean) => void;
  applyDetected: (d: { lang: string; country: string | null; currency: string }) => void;
  unitName: (id: string) => string;
  currencyName: (code: string) => string;
  currencySymbol: (code: string) => string;
};

const Ctx = createContext<I18nState | null>(null);

const LS_KEY = "tahiro.i18n.v1";

function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const m = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : null;
}

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>("en");
  const [currency, setCurrencyState] = useState("USD");
  // the money unit (top-up credit) is named after the currency, before anything below draws it
  useMemo(() => {
    const info = currencyInfo(currency);
    setMoneyUnit(info.symbol, { ar: info.ar, en: info.en });
  }, [currency]);
  const [secondaryCurrency, setSecondary] = useState<string | null>(null);
  const [fxRate, setFxRateState] = useState(1);
  const [numbering, setNumberingState] = useState<"latin" | "arabic">("latin");
  const [onboarded, setOnboardedState] = useState(false);
  const [detected, setDetected] = useState<I18nState["detected"]>(null);
  const [ready, setReady] = useState(false);

  // 1) instant boot from the inline pre-hydration script / localStorage
  useEffect(() => {
    try {
      const raw = localStorage.getItem(LS_KEY);
      const w = window as unknown as { __tahiroBoot?: Partial<Record<string, string>> };
      if (raw) {
        const s = JSON.parse(raw) as Record<string, unknown>;
        if (typeof s.lang === "string") setLangState(s.lang as Lang);
        if (typeof s.currency === "string") setCurrencyState(s.currency);
        if (typeof s.secondaryCurrency === "string") setSecondary(s.secondaryCurrency);
        if (typeof s.fxRate === "number") setFxRateState(s.fxRate);
        if (s.numbering === "arabic" || s.numbering === "latin") setNumberingState(s.numbering);
        if (typeof s.onboarded === "boolean") setOnboardedState(s.onboarded);
      } else if (w.__tahiroBoot?.lang) {
        setLangState(w.__tahiroBoot.lang as Lang);
      }
    } catch {
      /* storage disabled — keep defaults */
    }
    setReady(true);
  }, []);

  // 2) zero-setup geo detection (country / language / currency) — in the browser, no server needed
  useEffect(() => {
    let alive = true;
    Promise.resolve()
      .then(() => {
        const raw = readCookie("tahiro_lang");
        const d = detectInBrowser();
        return { ...d, lang: raw ?? d.lang };
      })
      .then((d: { lang: string; country: string | null; currency: string }) => {
        if (!alive) return;
        setDetected(d);
        const raw = typeof localStorage !== "undefined" ? localStorage.getItem(LS_KEY) : null;
        if (!raw) {
          const l = (LANGS.some((x) => x.id === d.lang) ? d.lang : "en") as Lang;
          setLangState(l);
          setCurrencyState(d.currency);
          const ci = currencyInfo(d.currency);
          setNumberingState(l === "ar" ? (ci.code === "MAD" || ci.code === "DZD" ? "latin" : "arabic") : "latin");
          persist({ lang: l, currency: d.currency, numbering, onboarded: false, fxRate: 1, secondaryCurrency: null });
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const persist = useCallback(
    (patch: Record<string, unknown>) => {
      try {
        const raw = localStorage.getItem(LS_KEY);
        const cur = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
        const next = { ...cur, ...patch };
        localStorage.setItem(LS_KEY, JSON.stringify(next));
        document.cookie = `tahiro_lang=${next.lang ?? "en"};path=/;max-age=31536000;samesite=lax`;
      } catch {
        /* ignore */
      }
    },
    [],
  );

  const dir: "rtl" | "ltr" = lang === "ar" ? "rtl" : "ltr";

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = dir;
  }, [lang, dir]);

  const locale = useMemo(() => {
    if (lang === "ar") return numbering === "arabic" ? "ar-EG-u-nu-arab" : "ar-MA-u-nu-latn";
    return lang === "en" ? "en-US" : lang === "fr" ? "fr-FR" : lang === "es" ? "es-ES" : lang === "pt" ? "pt-BR" : "tr-TR";
  }, [lang, numbering]);

  const t = useCallback(
    (key: string, vars?: Record<string, string | number>) => {
      const d = DICT[lang] ?? DICT.en;
      let s = d[key] ?? DICT.en[key] ?? key;
      if (vars) for (const k of Object.keys(vars)) s = s.replace(`{${k}}`, String(vars[k]));
      return s;
    },
    [lang],
  );

  const money = useCallback(
    (v: number, opts?: { currency?: string; sign?: boolean }) => {
      const code = opts?.currency ?? currency;
      const info = currencyInfo(code);
      const nf = new Intl.NumberFormat(numbering === "arabic" && lang === "ar" ? "ar-EG-u-nu-arab" : "en-US", {
        minimumFractionDigits: info.decimals > 2 ? 2 : info.decimals,
        maximumFractionDigits: info.decimals > 2 ? 2 : info.decimals,
      });
      const val = nf.format(Math.abs(v));
      const sign = v < 0 ? "−" : opts?.sign && v > 0 ? "+" : "";
      return `${sign}${val} ${lang === "ar" ? info.symbol : info.symbol}`;
    },
    [currency, numbering, lang],
  );

  const num = useCallback(
    (v: number, digits = 2) =>
      new Intl.NumberFormat(numbering === "arabic" && lang === "ar" ? "ar-EG-u-nu-arab" : "en-US", {
        minimumFractionDigits: 0,
        maximumFractionDigits: digits,
      }).format(v),
    [numbering, lang],
  );

  const qtyNum = useCallback(
    (v: number) =>
      new Intl.NumberFormat(numbering === "arabic" && lang === "ar" ? "ar-EG-u-nu-arab" : "en-US", {
        maximumFractionDigits: 3,
      }).format(v),
    [numbering, lang],
  );

  const pct = useCallback((v: number, digits = 0) => `${num(v * 100, digits)}%`, [num]);

  const date = useCallback(
    (iso: string, style: "short" | "full" | "time" | "datetime" = "short") => {
      if (!iso) return "—";
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return "—";
      const opt: Intl.DateTimeFormatOptions =
        style === "time"
          ? { hour: "2-digit", minute: "2-digit" }
          : style === "full"
            ? { weekday: "long", day: "numeric", month: "long", year: "numeric" }
            : style === "datetime"
              ? { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }
              : { day: "2-digit", month: "2-digit", year: "numeric" };
      try {
        return new Intl.DateTimeFormat(locale, opt).format(d);
      } catch {
        return d.toISOString().slice(0, 10);
      }
    },
    [locale],
  );

  const setLang = useCallback(
    (l: Lang) => {
      setLangState(l);
      persist({ lang: l });
    },
    [persist],
  );

  const setCurrency = useCallback(
    (c: string) => {
      setCurrencyState(c);
      persist({ currency: c });
    },
    [persist],
  );

  const setNumbering = useCallback(
    (n: "latin" | "arabic") => {
      setNumberingState(n);
      persist({ numbering: n });
    },
    [persist],
  );

  const setOnboarded = useCallback(
    (v: boolean) => {
      setOnboardedState(v);
      persist({ onboarded: v });
    },
    [persist],
  );

  const setSecondaryCurrency = useCallback(
    (c: string | null) => {
      setSecondary(c);
      persist({ secondaryCurrency: c });
    },
    [persist],
  );

  const setFxRate = useCallback(
    (r: number) => {
      setFxRateState(r);
      persist({ fxRate: r });
    },
    [persist],
  );

  const applyDetected = useCallback(
    (d: { lang: string; country: string | null; currency: string }) => {
      const l = (LANGS.some((x) => x.id === d.lang) ? d.lang : "en") as Lang;
      setLangState(l);
      setCurrencyState(d.currency);
      persist({ lang: l, currency: d.currency });
    },
    [persist],
  );

  const unitName = useCallback(
    (id: string) => {
      const u = UNIT_MAP[id] ?? UNIT_MAP.piece;
      return u.n[lang] ?? u.n.en;
    },
    [lang],
  );

  const currencyName = useCallback(
    (code: string) => {
      const c = currencyInfo(code);
      return lang === "ar" ? `${c.ar} (${code})` : `${c.en} (${code})`;
    },
    [lang],
  );

  const value: I18nState = {
    lang,
    locale,
    dir,
    currency,
    secondaryCurrency,
    fxRate,
    numbering,
    detected,
    onboarded,
    t,
    money,
    num,
    qtyNum,
    pct,
    date,
    setLang,
    setCurrency,
    setSecondaryCurrency,
    setFxRate,
    setNumbering,
    setOnboarded,
    applyDetected,
    unitName,
    currencyName,
    currencySymbol: (code: string) => currencyInfo(code).symbol,
  };

  if (!ready) return null;
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n(): I18nState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useI18n must be used inside I18nProvider");
  return v;
}

export { LANGS, CURRENCIES, FX, detectFromHeaders, currencyInfo };
