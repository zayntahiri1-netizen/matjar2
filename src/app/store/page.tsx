"use client";

import Link from "next/link";
import React, { useState } from "react";
import { useI18n } from "@/lib/i18n";
import { LANGS } from "@/lib/i18n/dict";
import { CURRENCIES } from "@/lib/i18n/geo";
import { SHOP_TYPES, UNITS, unitSymbol } from "@/lib/units";
import { InstallButton, usePWA } from "@/components/PWA";
import { DesktopMock, Faq, PhoneMock, PlatformCards, TabletMock } from "@/components/StoreMockups";
import { Logo } from "@/components/Logo";
import { Badge, Button, Icon, cx } from "@/components/ui";
import type { IconName } from "@/components/Icon";

const FEATURES: { key: string; icon: IconName; tone: string }[] = [
  { key: "f1", icon: "layers", tone: "from-brand-600 to-mint-500" },
  { key: "f2", icon: "cash", tone: "from-amber-500 to-yellow-300" },
  { key: "f3", icon: "book", tone: "from-rose-600 to-rose-400" },
  { key: "f4", icon: "bank", tone: "from-indigo-600 to-indigo-400" },
  { key: "f5", icon: "scale", tone: "from-emerald-600 to-emerald-400" },
  { key: "f6", icon: "users", tone: "from-sky-600 to-sky-400" },
  { key: "f7", icon: "chart", tone: "from-violet-600 to-violet-400" },
  { key: "f8", icon: "tag", tone: "from-teal-600 to-teal-400" },
  { key: "f9", icon: "wifiOff", tone: "from-ink-800 to-ink-600" },
  { key: "f10", icon: "shield", tone: "from-fuchsia-600 to-fuchsia-400" },
];

export default function StorePage() {
  const { t, lang, setLang, currency, setCurrency, money, num } = useI18n();
  const { standalone, platform } = usePWA();
  const [langOpen, setLangOpen] = useState(false);

  const nav = [
    ["#features", "store.nav.features"], ["#platforms", "store.nav.platforms"],
    ["#segments", "store.nav.segments"], ["#pricing", "store.nav.pricing"], ["#faq", "store.nav.faq"],
  ] as const;

  return (
    <div className="min-h-dvh bg-[#f5f7fb] text-ink-900 dark:bg-ink-950 dark:text-ink-50">
      {/* ── public nav ── */}
      <header className="sticky top-0 z-50 border-b border-white/10 bg-ink-950/85 glass">
        <div className="mx-auto flex h-14 w-full max-w-7xl items-center gap-3 px-3 sm:px-5">
          <Link href="/" className="flex items-center gap-2.5">
            <Logo size={32} rounded={9} />
            <span className="hidden text-[14px] font-extrabold text-white sm:block">
              {lang === "ar" ? "طاهيرو" : "Tahiro"} <span className="text-brand-300">{lang === "ar" ? "تاجر" : "POS"}</span>
            </span>
          </Link>
          <nav className="thin-scroll mx-2 hidden flex-1 items-center gap-1 overflow-x-auto md:flex">
            {nav.map(([href, key]) => (
              <a key={href} href={href} className="whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[12px] font-bold text-ink-300 transition hover:bg-white/10 hover:text-white">
                {t(key)}
              </a>
            ))}
          </nav>
          <div className="ms-auto flex items-center gap-1.5">
            <div className="relative">
              <button onClick={() => setLangOpen(!langOpen)} className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-2.5 text-[11px] font-extrabold text-white transition hover:bg-white/12">
                <Icon name="globe" size={14} /> <span className="uppercase">{lang}</span> · {currency}
              </button>
              {langOpen ? (
                <div className="anim-pop absolute end-0 top-11 z-50 w-56 rounded-2xl border border-ink-100 bg-white p-2 shadow-pop dark:border-white/10 dark:bg-ink-900">
                  <div className="grid grid-cols-2 gap-1">
                    {LANGS.map((l) => (
                      <button key={l.id} onClick={() => { setLang(l.id as typeof lang); setLangOpen(false); }}
                        className={cx("flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-extrabold transition", lang === l.id ? "bg-brand-600 text-white" : "text-ink-600 hover:bg-ink-50 dark:text-ink-200 dark:hover:bg-white/[0.06]")}>
                        <span>{l.flag}</span>{l.label}
                      </button>
                    ))}
                  </div>
                  <p className="mt-2 px-1 text-[10px] font-extrabold text-ink-400">{t("onb.currency")}</p>
                  <div className="thin-scroll mt-1 flex max-h-28 flex-wrap gap-1 overflow-y-auto">
                    {CURRENCIES.slice(0, 14).map((c) => (
                      <button key={c.code} onClick={() => setCurrency(c.code)}
                        className={cx("rounded-md border px-1.5 py-0.5 text-[10px] font-extrabold transition", currency === c.code ? "border-mint-500 bg-mint-500/15 text-mint-700 dark:text-mint-300" : "border-ink-200 text-ink-500 dark:border-white/10 dark:text-ink-300")}>
                        {c.code}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
            <Link href="/" className="hidden sm:block"><Button size="sm" icon="cart">{t("store.nav.open")}</Button></Link>
            <Link href="/" className="sm:hidden"><Button size="sm" icon="cart">↗</Button></Link>
          </div>
        </div>
      </header>

      {/* ── hero ── */}
      <section className="relative overflow-hidden bg-ink-950 text-white">
        <div className="pointer-events-none absolute inset-0 grid-paper opacity-30" />
        <div className="pointer-events-none absolute -top-40 start-1/4 size-[560px] rounded-full bg-brand-600/25 blur-[130px]" />
        <div className="pointer-events-none absolute -bottom-56 end-1/5 size-[520px] rounded-full bg-mint-500/20 blur-[130px]" />
        <div className="relative mx-auto grid w-full max-w-7xl items-center gap-10 px-4 py-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-8 lg:py-20">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.07] px-3 py-1.5 text-[11px] font-extrabold text-brand-200">
              <Icon name="sparkle" size={13} /> {t("store.badge")}
            </span>
            <p className="mt-5 text-[12px] font-extrabold tracking-[0.22em] text-brand-300 uppercase">{t("store.hero.kicker")}</p>
            <h1 className="mt-2 text-4xl leading-[1.08] font-black tracking-tight sm:text-6xl">
              {t("store.hero.title1")}
              <span className="mt-1 block bg-gradient-to-r from-brand-300 via-mint-300 to-brand-200 bg-clip-text text-transparent">{t("store.hero.title2")}</span>
            </h1>
            <p className="mt-5 max-w-2xl text-[13.5px] leading-relaxed font-bold text-ink-200 sm:text-[15px]">{t("store.hero.sub")}</p>

            <div className="mt-7 flex flex-wrap items-center gap-2.5">
              <Link href="/"><Button size="lg" icon="cart">{t("store.hero.cta1")}</Button></Link>
              <InstallButton className="h-12 rounded-2xl border border-white/20 bg-white/[0.08] px-5 text-[15px] text-white hover:bg-white/[0.14]" />
              <Link href="#platforms"><Button size="lg" variant="ghost" icon="download" className="text-white hover:bg-white/10">{t("store.hero.cta2")}</Button></Link>
            </div>
            <p className="mt-3 text-[11.5px] font-bold text-ink-300">
              <Icon name="pin" size={12} className="me-1 inline" />{t("store.hero.note")}
            </p>

            <div className="mt-7 flex flex-wrap gap-1.5">
              <Badge tone="mint" icon="scan">{t("store.hero.speed")}</Badge>
              <Badge tone="teal" icon="wifiOff">Offline-first</Badge>
              <Badge tone="indigo" icon="layers">{t("common.device")}</Badge>
              <Badge tone="amber" icon="percent">{t("free.margin")} 6.5–30%</Badge>
              <Badge tone="slate" icon="shield">Audit log</Badge>
            </div>

            {standalone ? (
              <p className="mt-5 inline-flex items-center gap-2 rounded-xl bg-emerald-500/15 px-3 py-2 text-[11.5px] font-extrabold text-emerald-300">
                <Icon name="check" size={14} /> {t("app.installed")} · {platform}
              </p>
            ) : null}
          </div>

          {/* device previews */}
          <div className="relative">
            <div className="hidden justify-center gap-4 lg:flex">
              <div className="pt-10"><PhoneMock /></div>
              <div className="-mt-2"><TabletMock /></div>
            </div>
            <div className="flex justify-center lg:hidden"><PhoneMock /></div>
            <div className="mt-14 hidden lg:block"><DesktopMock /></div>
          </div>
        </div>

        {/* stats strip */}
        <div className="relative border-t border-white/10 bg-white/[0.03]">
          <div className="mx-auto grid w-full max-w-7xl grid-cols-2 gap-3 px-4 py-5 sm:grid-cols-5">
            {[
              [num(LANGS.length, 0), t("store.stats.langs")],
              [num(UNITS.length, 0), t("store.stats.units")],
              [num(CURRENCIES.length, 0), t("store.stats.currencies")],
              ["4+", t("store.stats.platforms")],
              [money(0), t("store.stats.price")],
            ].map(([v, l], i) => (
              <div key={i} className="text-center">
                <p className="tnum text-2xl font-black text-white sm:text-3xl">{v}</p>
                <p className="mt-0.5 text-[10.5px] font-extrabold tracking-wide text-ink-300 uppercase">{l}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── features ── */}
      <section id="features" className="mx-auto w-full max-w-7xl px-4 py-14">
        <div className="mb-8 text-center">
          <h2 className="text-2xl font-black tracking-tight sm:text-4xl">{t("store.features.title")}</h2>
          <p className="mx-auto mt-2 max-w-2xl text-[13px] font-bold text-ink-500 dark:text-ink-300">{t("store.features.sub")}</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f) => (
            <article key={f.key} className="group relative overflow-hidden rounded-3xl border border-ink-100 bg-white p-5 shadow-card transition hover:-translate-y-1 hover:shadow-pop dark:border-white/[0.07] dark:bg-ink-900/70">
              <span className={cx("grid size-11 place-items-center rounded-2xl bg-gradient-to-br text-white shadow-card transition group-hover:scale-110", f.tone)}>
                <Icon name={f.icon} size={20} />
              </span>
              <h3 className="mt-3.5 text-[15px] font-extrabold">{t(`store.${f.key}.t`)}</h3>
              <p className="mt-1.5 text-[12.5px] leading-relaxed font-semibold text-ink-500 dark:text-ink-300">{t(`store.${f.key}.s`)}</p>
              <span className="pointer-events-none absolute -bottom-10 -end-10 size-28 rounded-full bg-brand-500/[0.07] blur-xl transition group-hover:bg-brand-500/15" />
            </article>
          ))}
        </div>
      </section>

      {/* ── platforms ── */}
      <section id="platforms" className="border-y border-ink-100 bg-white py-14 dark:border-white/[0.07] dark:bg-ink-900/40">
        <div className="mx-auto w-full max-w-7xl px-4">
          <div className="mb-8 text-center">
            <h2 className="text-2xl font-black tracking-tight sm:text-4xl">{t("store.platforms.title")}</h2>
            <p className="mx-auto mt-2 max-w-2xl text-[13px] font-bold text-ink-500 dark:text-ink-300">{t("store.platforms.sub")}</p>
          </div>
          <PlatformCards />
          <div className="mt-6 grid gap-3 sm:grid-cols-3">
            {[
              ["cloud", t("set.sync"), t("set.offlineInfo")],
              ["printer", t("pos.print"), "58mm · 80mm · Bluetooth · USB · network"],
              ["scan", t("pos.scan"), "Zebra · Honeywell · Newland · HID · camera"],
            ].map(([icon, title, sub]) => (
              <div key={title} className="flex items-start gap-2.5 rounded-2xl border border-ink-100 bg-ink-50/60 p-3.5 dark:border-white/[0.07] dark:bg-white/[0.03]">
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-white text-brand-700 shadow-sm dark:bg-ink-900 dark:text-brand-300">
                  <Icon name={icon as IconName} size={17} />
                </span>
                <div>
                  <p className="text-[13px] font-extrabold">{title}</p>
                  <p className="mt-0.5 text-[11px] font-bold leading-relaxed text-ink-500 dark:text-ink-300">{sub}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── segments ── */}
      <section id="segments" className="mx-auto w-full max-w-7xl px-4 py-14">
        <div className="mb-8 text-center">
          <h2 className="text-2xl font-black tracking-tight sm:text-4xl">{t("store.segments.title")}</h2>
          <p className="mx-auto mt-2 max-w-2xl text-[13px] font-bold text-ink-500 dark:text-ink-300">{t("store.segments.sub")}</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {SHOP_TYPES.map((s) => (
            <div key={s.id} className="rounded-3xl border border-ink-100 bg-white p-4 shadow-card transition hover:-translate-y-1 hover:border-brand-300 dark:border-white/[0.07] dark:bg-ink-900/70">
              <div className="flex items-center gap-3">
                <span className="grid size-12 place-items-center rounded-2xl bg-brand-50 text-2xl dark:bg-brand-500/15">{s.emoji}</span>
                <div>
                  <p className="text-[15px] font-extrabold">{s.n[lang] ?? s.n.en}</p>
                  <p className="tnum text-[10.5px] font-bold text-ink-400">{s.units.map(unitSymbol).join(" · ")}</p>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-1">
                {s.units.slice(0, 5).map((u) => <Badge key={u} tone="teal">{unitSymbol(u)}</Badge>)}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ── pricing ── */}
      <section id="pricing" className="border-y border-ink-100 bg-white py-14 dark:border-white/[0.07] dark:bg-ink-900/40">
        <div className="mx-auto w-full max-w-5xl px-4">
          <div className="overflow-hidden rounded-[32px] bg-gradient-to-br from-ink-950 via-brand-800 to-mint-600 p-1 shadow-pop">
            <div className="rounded-[28px] bg-ink-950/92 p-6 text-white sm:p-9">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <h2 className="text-3xl font-black tracking-tight sm:text-5xl">{t("store.pricing.title")}</h2>
                  <p className="mt-2 max-w-xl text-[13px] font-bold text-ink-200">{t("store.pricing.sub")}</p>
                </div>
                <div className="text-end">
                  <p className="tnum text-5xl font-black text-mint-400 sm:text-6xl">{money(0)}</p>
                  <p className="text-[11px] font-extrabold tracking-wide text-ink-300 uppercase">{t("app.free")}</p>
                </div>
              </div>
              <div className="mt-7 grid gap-2 sm:grid-cols-2">
                {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
                  <p key={i} className="flex items-start gap-2 rounded-2xl bg-white/[0.06] px-3.5 py-2.5 text-[12.5px] font-bold">
                    <Icon name="check" size={15} className="mt-0.5 shrink-0 text-mint-400" />
                    {t(`store.pricing.i${i}`)}
                  </p>
                ))}
              </div>
              <p className="mt-6 rounded-2xl border border-white/12 bg-white/[0.04] p-4 text-[12.5px] font-bold leading-relaxed text-ink-200">
                {t("store.pricing.why")}
              </p>
              <p className="mt-3 text-[11.5px] font-extrabold text-mint-300">✓ {t("store.pricing.noAds")}</p>
              <div className="mt-6 flex flex-wrap gap-2">
                <Link href="/"><Button size="lg" icon="cart">{t("store.cta.button")}</Button></Link>
                <InstallButton className="h-12 rounded-2xl border border-white/20 bg-white/[0.08] px-5 text-[15px] text-white hover:bg-white/[0.14]" />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── faq ── */}
      <section id="faq" className="mx-auto w-full max-w-7xl px-4 py-14">
        <div className="mb-8 text-center">
          <h2 className="text-2xl font-black tracking-tight sm:text-4xl">{t("store.faq.title")}</h2>
        </div>
        <Faq />
      </section>

      {/* ── final cta ── */}
      <section className="relative overflow-hidden bg-ink-950 py-16 text-white">
        <div className="pointer-events-none absolute inset-0 grid-paper opacity-25" />
        <div className="pointer-events-none absolute -top-24 start-1/3 size-96 rounded-full bg-mint-500/25 blur-[110px]" />
        <div className="relative mx-auto max-w-3xl px-4 text-center">
          <Logo size={64} rounded={18} className="mx-auto shadow-pop" />
          <h2 className="mt-5 text-2xl font-black tracking-tight sm:text-4xl">{t("store.cta.title")}</h2>
          <p className="mx-auto mt-3 max-w-xl text-[13px] font-bold text-ink-200">{t("store.cta.sub")}</p>
          <div className="mt-7 flex flex-wrap justify-center gap-2.5">
            <Link href="/"><Button size="xl" icon="cart">{t("store.cta.button")}</Button></Link>
            <Link href="/inventory"><Button size="xl" variant="ghost" icon="box" className="text-white hover:bg-white/10">{t("store.cta.secondary")}</Button></Link>
          </div>
          <div className="mt-6 flex flex-wrap justify-center gap-1.5">
            <Badge tone="mint" icon="check">{t("store.p.available")}</Badge>
            <Badge tone="teal" icon="globe">{LANGS.length} {t("store.stats.langs")}</Badge>
            <Badge tone="indigo" icon="layers">{t("common.device")}</Badge>
          </div>
        </div>
      </section>

      {/* ── footer ── */}
      <footer className="border-t border-ink-100 bg-white py-8 dark:border-white/[0.07] dark:bg-ink-900/60">
        <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center gap-4 px-4">
          <div className="flex items-center gap-2.5">
            <Logo size={34} rounded={10} />
            <div>
              <p className="text-[13px] font-extrabold">{lang === "ar" ? "طاهيرو تاجر" : "Tahiro POS"}</p>
              <p className="text-[10.5px] font-bold text-ink-400">{t("app.specialty")}</p>
            </div>
          </div>
          <p className="text-[11px] font-bold text-ink-400">{t("store.footer.made")}</p>
          <div className="ms-auto flex flex-wrap items-center gap-2 text-[11px] font-extrabold text-ink-500 dark:text-ink-300">
            <span>{t("store.footer.version")} 1.0.0</span>
            <span className="text-ink-300">·</span>
            <Link href="/" className="hover:text-brand-600">{t("store.nav.open")}</Link>
            <span className="text-ink-300">·</span>
            <Link href="/settings" className="hover:text-brand-600">{t("app.targets")}</Link>
            <span className="text-ink-300">·</span>
            <span>© {new Date().getFullYear()} Tahiro — {t("store.footer.rights")}</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
