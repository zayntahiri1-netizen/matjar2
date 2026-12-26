"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import React, { useEffect, useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { LANGS } from "@/lib/i18n/dict";
import { CURRENCIES } from "@/lib/i18n/geo";
import { useStore, DEVICE_ICON } from "@/lib/store";
import { useTenant } from "@/lib/tenant";
import { storeHref } from "@/lib/site";
import { BillingBar } from "./Billing";
import type { Perms } from "@/lib/types";
import { capital } from "@/lib/metrics";
import { AccountSheet, ShopSwitcher } from "./AccountMenu";
import { Notifications } from "./Notifications";
import { CommandPalette } from "./CommandPalette";
import { Icon, type IconName } from "./Icon";
import { Logo, Wordmark } from "./Logo";
import { Badge, Button, IconButton, Keypad, Modal, Segmented, Sheet, cx } from "./ui";

/** `perm`: a worker sees the page only with that permission; `owner`: never for workers. */
type NavItem = { href: string; key: string; icon: IconName; tone?: string; perm?: keyof Perms; owner?: boolean; platform?: boolean };

const NAV: NavItem[] = [
  { href: "/", key: "nav.dashboard", icon: "dashboard" },
  { href: "/pos", key: "nav.pos", icon: "cart" },
  { href: "/recall", key: "nav.recall", icon: "tag" },
  { href: "/sales", key: "dash.sales", icon: "receipt" },
  { href: "/inventory", key: "nav.inventory", icon: "box", perm: "canManageStock" },
  { href: "/purchases", key: "nav.purchases", icon: "truck", perm: "canPurchase" },
  { href: "/ledger", key: "nav.ledger", icon: "book", perm: "canManageDebt" },
  { href: "/staff", key: "nav.staff", icon: "users", owner: true },
  { href: "/shops", key: "nav.shops", icon: "store", owner: true },
  { href: "/reports", key: "nav.reports", icon: "chart", owner: true },
  { href: "/expenses", key: "nav.expenses", icon: "wallet", perm: "canExpense" },
  { href: "/invoice", key: "nav.invoice", icon: "receipt", owner: true },
  { href: "/settings", key: "nav.settings", icon: "settings", owner: true },
  { href: "/audit", key: "nav.audit", icon: "shield", owner: true },
  { href: "/platform", key: "nav.platform", icon: "crown", owner: true, platform: true },
];

const navAllowed = (n: NavItem, isOwner: boolean, can: (p: keyof Perms) => boolean) =>
  isOwner || (!n.owner && (!n.perm || can(n.perm)));

/** The page of a path ("/inventory/x" → inventory); undefined for pages outside the menu. */
const navFor = (path: string) => NAV.filter((n) => n.href !== "/").find((n) => path === n.href || path.startsWith(`${n.href}/`));

export function Shell({ children }: { children: React.ReactNode }) {
  const { t, lang, dir, setLang, currency, setCurrency, numbering, setNumbering, onboarded, setOnboarded, detected, applyDetected, money } = useI18n();
  const { status, pending, lastSync, device, setDevice, snap, currentStaffId, setCurrentStaff, syncNow, notify, isOwner, can, session } = useStore();
  const path = usePathname();
  const [accountOpen, setAccountOpen] = useState(false);
  const tenant = useTenant();
  const platform = tenant.role === "platform";
  const nav = useMemo(() => NAV.filter((n) => navAllowed(n, isOwner, can) && (!n.platform || platform)), [isOwner, can, platform]);
  const here = navFor(path);
  const blocked = Boolean(here && (!navAllowed(here, isOwner, can) || (here.platform && !platform)));
  const [moreOpen, setMoreOpen] = useState(false);
  const [langOpen, setLangOpen] = useState(false);
  const [staffOpen, setStaffOpen] = useState(false);
  const [pinFor, setPinFor] = useState<string | null>(null);
  const [pin, setPin] = useState("");
  const [pinError, setPinError] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [viewMode, setViewMode] = useState<"auto" | "phone" | "tablet" | "desktop">("auto");
  const [paletteOpen, setPaletteOpen] = useState(false);

  useEffect(() => {
    const stored = typeof localStorage !== "undefined" ? localStorage.getItem("tahiro.theme") : null;
    const initial = stored === "dark" || stored === "light" ? (stored as "dark" | "light")
      : window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    setTheme(initial);
    document.documentElement.classList.toggle("dark", initial === "dark");
    document.documentElement.style.colorScheme = initial;
  }, []);

  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.classList.toggle("dark", next === "dark");
    document.documentElement.style.colorScheme = next;
    try { localStorage.setItem("tahiro.theme", next); } catch { /* ignore */ }
  };

  const staff = useMemo(
    () => snap?.staff.find((s) => s.id === currentStaffId) ?? (session?.kind === "worker" ? null : snap?.staff.find((s) => s.role === "owner") ?? snap?.staff[0]) ?? null,
    [snap, currentStaffId, session],
  );
  const who = session?.kind === "worker" ? { name: session.member.name, role: session.member.role, emoji: staff?.emoji ?? "🧑‍💼", color: staff?.color ?? "#0ea5a4" }
    : staff ? { name: staff.name, role: staff.role, emoji: staff.emoji ?? "👤", color: staff.color } : null;
  const isPos = path === "/pos";

  const statusPill = (
    <button
      onClick={() => { void syncNow(); notify(status === "online" ? t("status.online") : t("status.syncing")); }}
      className={cx(
        "inline-flex h-9 items-center gap-1.5 rounded-xl border px-2.5 text-[11px] font-extrabold transition",
        status === "online" && "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/25 dark:bg-emerald-500/10 dark:text-emerald-300",
        status === "syncing" && "border-brand-200 bg-brand-50 text-brand-700 dark:border-brand-500/25 dark:bg-brand-500/10 dark:text-brand-300",
        status === "booting" && "border-ink-200 bg-ink-50 text-ink-500 dark:border-white/10 dark:bg-white/5",
        status === "offline" && "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-300",
      )}
      title={`${t("set.sync")} · ${lastSync ? new Date(lastSync).toLocaleTimeString() : "—"}`}
    >
      {status === "syncing" ? <Icon name="refresh" size={13} className="anim-spin" /> : status === "offline" ? <Icon name="wifiOff" size={13} /> : <Icon name="wifi" size={13} />}
      <span className="hidden sm:inline">
        {status === "online" ? t("status.online") : status === "offline" ? t("status.offline") : status === "syncing" ? t("status.syncing") : t("common.loading")}
      </span>
      {pending.length ? (
        <span className={cx("rounded-md px-1.5 py-0.5 text-[10px]", status === "offline" ? "bg-amber-500 text-white" : "bg-brand-600 text-white")}>
          {pending.length}
        </span>
      ) : null}
    </button>
  );

  /* ── device preview frame (phone / tablet / desktop parity demo) ── */
  const frame = viewMode === "auto" ? "" : viewMode === "phone" ? "mx-auto w-full max-w-[412px]" : viewMode === "tablet" ? "mx-auto w-full max-w-[900px]" : "mx-auto w-full max-w-[1400px]";
  const frameChrome = viewMode !== "auto";

  // public storefront and the payment page: no workspace chrome, no onboarding gate
  if (path === "/store" || path === "/store/" || path === "/subscribe" || path.startsWith("/subscribe/")) {
    return (
      <div className="min-h-dvh bg-[#f5f7fb] text-ink-900 dark:bg-ink-950 dark:text-ink-50">
        {children}
        <ToastHost />
      </div>
    );
  }

  return (
    <div className="flex h-dvh min-h-0 overflow-hidden bg-[#f5f7fb] text-ink-900 dark:bg-ink-950 dark:text-ink-50">
      {/* ── Sidebar (desktop + tablet) ───────────────────────────── */}
      <aside className="no-print sticky top-0 hidden h-dvh w-[248px] shrink-0 flex-col border-e border-white/10 bg-ink-950 lg:flex xl:w-[268px]">
        <div className="flex h-16 items-center px-4">
          <Link href="/" className="flex items-center gap-2.5">
            <Wordmark />
          </Link>
        </div>
        <nav className="thin-scroll flex-1 space-y-0.5 overflow-y-auto px-2.5 pb-4">
          {nav.map((n) => {
            const active = n.href === "/" ? path === "/" : path.startsWith(n.href);
            return (
              <Link
                key={n.href}
                href={n.href}
                className={cx(
                  "group relative flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13px] font-bold transition",
                  active ? "bg-gradient-to-r from-brand-600/25 to-mint-500/10 text-white" : "text-ink-300 hover:bg-white/[0.06] hover:text-white",
                )}
              >
                {active ? <span className="absolute inset-y-1.5 start-0 w-1 rounded-full bg-gradient-to-b from-brand-400 to-mint-400" /> : null}
                <Icon name={n.icon} size={18} className={active ? "text-brand-300" : "text-ink-400 group-hover:text-brand-300"} />
                <span className="truncate">{t(n.key)}</span>
                {n.href === "/pos" ? <span className="ms-auto rounded-md bg-mint-500/20 px-1.5 py-0.5 text-[10px] text-mint-400">F2</span> : null}
                {n.href === "/ledger" && snap ? (
                  <span className="ms-auto tnum rounded-md bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-extrabold text-rose-300">
                    {snap.customers.reduce((a, c) => a + Math.max(0, c.balance), 0) > 0 ? "!" : ""}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-3">
          <div className="rounded-2xl bg-gradient-to-br from-white/[0.08] to-white/[0.02] p-3">
            <div className="flex items-center gap-2">
              <Icon name="cloud" size={16} className="text-brand-300" />
              <p className="text-[11px] font-extrabold text-white">{t("set.sync")}</p>
              <span className={cx("ms-auto size-2 rounded-full", status === "online" ? "bg-emerald-400 anim-pulse-ring" : status === "syncing" ? "bg-brand-400 animate-pulse" : "bg-amber-400")} />
            </div>
            <p className="mt-1.5 text-[10px] leading-relaxed text-ink-300">{t("set.offlineInfo")}</p>
            <div className="mt-2 flex items-center gap-1.5 text-[10px] font-bold text-ink-300">
              <span>{DEVICE_ICON[device] ?? "🖥️"} {device}</span>
              <span className="text-ink-500">·</span>
              <span className="truncate">{lastSync ? new Date(lastSync).toLocaleTimeString() : "—"}</span>
            </div>
          </div>
          <button
            onClick={() => setAccountOpen(true)}
            className="mt-2.5 flex w-full items-center gap-2.5 rounded-xl border border-white/10 bg-white/[0.04] p-2 text-start transition hover:bg-white/[0.08]"
          >
            <span className="grid size-9 shrink-0 place-items-center rounded-lg text-lg" style={{ background: `${who?.color ?? "#0ea5a4"}22` }}>
              {who?.emoji ?? "👤"}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[12px] font-extrabold text-white">{who?.name ?? t("pos.selectStaff")}</span>
              <span className="block truncate text-[10px] text-ink-300">{who ? `${t(`staff.${who.role}`)} · ${snap?.shop.name ?? ""}` : t("pos.enterPin")}</span>
            </span>
            <Icon name="logout" size={15} className="text-ink-400" />
          </button>
        </div>
      </aside>

      {/* ── Main column ──────────────────────────────────────────── */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-40 flex h-14 items-center gap-2 border-b border-ink-100 bg-white/85 px-2.5 glass sm:px-4 dark:border-white/[0.07] dark:bg-ink-950/80 lg:h-16">
          <Link href="/" className="flex items-center gap-2 lg:hidden">
            <Logo size={30} rounded={9} />
          </Link>
          <div className="hidden min-w-0 lg:block">
            <h1 className="truncate text-[15px] font-extrabold text-ink-900 dark:text-white">
              {snap?.shop.name ?? t("app.name")}
            </h1>
            <p className="truncate text-[11px] font-semibold text-ink-400">
              {t("app.specialty")} · {currency} {snap?.shop.secondaryCurrency ? `/ ${snap.shop.secondaryCurrency}` : ""}
            </p>
          </div>

          <button
            onClick={() => setPaletteOpen(true)}
            className="ms-auto hidden h-9 items-center gap-2 rounded-xl border border-ink-200 bg-ink-50/70 px-3 text-[11.5px] font-bold text-ink-500 transition hover:border-brand-400 hover:text-brand-700 md:flex xl:w-72 dark:border-white/10 dark:bg-white/[0.04] dark:text-ink-300"
          >
            <Icon name="search" size={15} />
            <span className="truncate">{t("cmd.title")}</span>
            <kbd className="ms-auto hidden rounded-md border border-ink-200 px-1.5 py-0.5 text-[10px] font-extrabold text-ink-400 xl:block dark:border-white/15">⌘K</kbd>
          </button>

          <div className="ms-auto flex items-center gap-1.5 md:ms-2">
            <IconButton icon="search" label={t("cmd.title")} variant="outline" size={36} className="md:hidden" onClick={() => setPaletteOpen(true)} />
            {/* a full page load: the store page is built apart from the app (its own language and look) */}
            <a href={storeHref(lang)} title={t("store.nav.store")} className="hidden h-9 items-center gap-1.5 rounded-xl border border-ink-200 bg-white px-2.5 text-[11px] font-extrabold text-ink-600 transition hover:border-brand-400 hover:text-brand-700 lg:inline-flex dark:border-white/12 dark:bg-white/5 dark:text-ink-200">
              <Icon name="sparkle" size={14} /> {t("store.nav.store")}
            </a>
            <Notifications />
            <div className="hidden xl:block">
              <Segmented
                size="sm"
                value={viewMode}
                onChange={(v) => setViewMode(v)}
                options={[
                  { value: "auto", label: "Auto", icon: "layers" },
                  { value: "phone", label: "", icon: "phone" },
                  { value: "tablet", label: "", icon: "tablet" },
                  { value: "desktop", label: "", icon: "desktop" },
                ]}
              />
            </div>
            {statusPill}
            <IconButton icon={theme === "dark" ? "sun" : "moon"} label={t("set.theme")} onClick={toggleTheme} variant="outline" size={36} />
            <button
              onClick={() => setLangOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-ink-200 bg-white px-2.5 text-[11px] font-extrabold text-ink-700 transition hover:border-brand-400 dark:border-white/12 dark:bg-white/5 dark:text-ink-100"
            >
              <Icon name="globe" size={14} />
              <span className="uppercase">{lang}</span>
              <span className="hidden sm:inline text-ink-400">·</span>
              <span className="hidden sm:inline">{currency}</span>
            </button>
            <div className="hidden md:block"><ShopSwitcher /></div>
            <div className="md:hidden"><ShopSwitcher compact /></div>
            <button onClick={() => setAccountOpen(true)} className="flex h-9 items-center gap-2 rounded-xl border border-ink-200 bg-white px-2 dark:border-white/12 dark:bg-white/5" title={t("wk.account")}>
              <span className="grid size-6 place-items-center rounded-md text-sm" style={{ background: `${who?.color ?? "#0ea5a4"}22` }}>{who?.emoji ?? "👤"}</span>
              <span className="hidden max-w-24 truncate text-[11px] font-extrabold text-ink-700 sm:inline dark:text-ink-100">{who?.name.split(" ")[0] ?? "—"}</span>
            </button>
          </div>
        </header>

        <BillingBar />
        <main className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className={cx("flex min-h-0 flex-1 flex-col overflow-hidden", frame, frameChrome && "my-3 rounded-[28px] border-8 border-ink-900 bg-white shadow-pop dark:border-black dark:bg-ink-950")}>
            <div className="min-h-0 flex-1 overflow-hidden">{blocked ? <NoAccess /> : children}</div>
          </div>
        </main>

        {/* ── Mobile bottom bar ──────────────────────────────────── */}
        <nav className="no-print sticky bottom-0 z-40 flex items-stretch justify-around border-t border-ink-100 bg-white/95 px-1 pt-1.5 pb-1 glass safe-bottom lg:hidden dark:border-white/[0.07] dark:bg-ink-950/95">
          {(isOwner ? ["/", "/inventory", "/ledger", "/reports"] : ["/", "/sales", "/ledger", "/inventory"])
            .map((h) => nav.find((n) => n.href === h)).filter((n): n is NavItem => Boolean(n)).slice(0, 4).map((n) => {
            const active = n.href === "/" ? path === "/" : path.startsWith(n.href);
            return (
              <Link key={n.href} href={n.href} className={cx("flex flex-1 flex-col items-center gap-0.5 rounded-xl py-1.5 text-[10px] font-extrabold transition", active ? "text-brand-600 dark:text-brand-300" : "text-ink-400")}>
                <Icon name={n.icon} size={20} strokeWidth={active ? 2.3 : 1.8} />
                {t(n.key)}
              </Link>
            );
          })}
          <Link href="/pos" className="relative -mt-6 flex flex-1 flex-col items-center gap-0.5 text-[10px] font-extrabold text-white">
            <span className={cx("grid size-14 place-items-center rounded-2xl bg-gradient-to-br from-brand-600 to-mint-500 shadow-[0_12px_28px_-10px_rgba(6,182,212,.95)] transition active:scale-95", isPos && "ring-4 ring-mint-400/40")}>
              <Icon name="cart" size={24} strokeWidth={2.2} />
            </span>
            <span className={isPos ? "text-brand-600 dark:text-brand-300" : "text-ink-500"}>{t("nav.pos")}</span>
          </Link>
          <button onClick={() => setMoreOpen(true)} className="flex flex-1 flex-col items-center gap-0.5 rounded-xl py-1.5 text-[10px] font-extrabold text-ink-400">
            <Icon name="grid" size={20} />
            {t("nav.more")}
          </button>
        </nav>
      </div>

      {/* ── More sheet (mobile) ──────────────────────────────────── */}
      <Sheet open={moreOpen} onClose={() => setMoreOpen(false)} title={t("nav.menu")} sub={t("app.specialty")}>
        <div className="grid grid-cols-3 gap-2">
          {nav.map((n) => (
            <Link key={n.href} href={n.href} onClick={() => setMoreOpen(false)}
              className={cx("flex flex-col items-center gap-1.5 rounded-2xl border p-3 text-center transition", path.startsWith(n.href) && n.href !== "/" ? "border-brand-400 bg-brand-50 text-brand-700 dark:bg-brand-500/10" : "border-ink-100 bg-white text-ink-700 dark:border-white/10 dark:bg-white/[0.03] dark:text-ink-100")}>
              <Icon name={n.icon} size={22} />
              <span className="text-[11px] font-extrabold">{t(n.key)}</span>
            </Link>
          ))}
        </div>
        <div className="mt-4 rounded-2xl border border-ink-100 p-3 dark:border-white/10">
          <p className="text-xs font-extrabold text-ink-700 dark:text-ink-100">{t("status.device")}</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {["phone", "tablet", "desktop", "web"].map((d) => (
              <button key={d} onClick={() => { setDevice(d); notify(`${DEVICE_ICON[d]} ${d}`); }}
                className={cx("inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold transition", device === d ? "border-brand-400 bg-brand-50 text-brand-700 dark:bg-brand-500/10 dark:text-brand-300" : "border-ink-200 text-ink-500 dark:border-white/10")}>
                {DEVICE_ICON[d]} {d}
              </button>
            ))}
          </div>
        </div>
      </Sheet>

      {/* ── Language / region / currency sheet ───────────────────── */}
      <Sheet open={langOpen} onClose={() => setLangOpen(false)} title={t("set.language")} sub={t("onb.sub")}>
        <div className="space-y-4">
          {detected ? (
            <div className="flex items-center gap-2 rounded-xl border border-brand-200 bg-brand-50 p-2.5 text-[11px] font-bold text-brand-800 dark:border-brand-500/25 dark:bg-brand-500/10 dark:text-brand-200">
              <Icon name="pin" size={14} />
              {t("onb.country")}: <span className="font-extrabold">{detected.country ?? detected.lang.toUpperCase() ?? "—"}</span>
              <button className="ms-auto underline" onClick={() => { applyDetected(detected); notify(t("set.saved")); }}>
                {t("onb.auto")}
              </button>
            </div>
          ) : null}
          <div>
            <p className="mb-2 text-xs font-extrabold text-ink-600 dark:text-ink-200">{t("onb.language")}</p>
            <div className="grid grid-cols-2 gap-2">
              {LANGS.map((l) => (
                <button key={l.id} onClick={() => { setLang(l.id as typeof lang); notify(l.label); }}
                  className={cx("flex items-center gap-2 rounded-xl border p-2.5 text-start transition", lang === l.id ? "border-brand-500 bg-brand-50 dark:bg-brand-500/10" : "border-ink-200 hover:border-brand-300 dark:border-white/10")}>
                  <span className="text-lg">{l.flag}</span>
                  <span className="min-w-0">
                    <span className="block truncate text-[12px] font-extrabold text-ink-800 dark:text-ink-100">{l.label}</span>
                    <span className="block text-[10px] font-bold uppercase text-ink-400">{l.id} · {l.dir}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="mb-2 text-xs font-extrabold text-ink-600 dark:text-ink-200">{t("onb.currency")}</p>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {CURRENCIES.map((c) => (
                <button key={c.code} onClick={() => { setCurrency(c.code); notify(`${c.code} ${c.symbol}`); }}
                  className={cx("flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] font-bold transition", currency === c.code ? "border-mint-500 bg-mint-500/10 text-mint-700 dark:text-mint-400" : "border-ink-200 text-ink-500 dark:border-white/10 dark:text-ink-300")}>
                  <span className="tnum">{c.symbol}</span>
                  <span>{c.code}</span>
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="mb-2 text-xs font-extrabold text-ink-600 dark:text-ink-200">{t("set.numbers")}</p>
            <Segmented value={numbering} onChange={(v) => setNumbering(v)} options={[{ value: "latin", label: t("set.numbersLatin") }, { value: "arabic", label: t("set.numbersArabic") }]} />
            <p className="tnum mt-2 text-2xl font-extrabold text-ink-900 dark:text-white">{money(1234567.89)}</p>
          </div>
        </div>
      </Sheet>

      {/* ── Staff picker ─────────────────────────────────────────── */}
      <Modal open={staffOpen && isOwner} onClose={() => setStaffOpen(false)} title={t("pos.selectStaff")} sub={t("staff.ownerNote")} size="sm" icon="users">
        <div className="space-y-2">
          {(snap?.staff ?? []).filter((s) => s.active !== false && !s.uid).map((s) => (
            <button key={s.id} onClick={() => { setStaffOpen(false); setPinFor(s.id); setPin(""); setPinError(false); }}
              className={cx("flex w-full items-center gap-3 rounded-2xl border p-3 text-start transition hover:border-brand-400", s.id === currentStaffId ? "border-brand-500 bg-brand-50 dark:bg-brand-500/10" : "border-ink-200 dark:border-white/10")}>
              <span className="grid size-11 place-items-center rounded-xl text-xl" style={{ background: `${s.color}22` }}>{s.emoji ?? "👤"}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-extrabold text-ink-900 dark:text-white">{s.name}</span>
                <span className="block text-[11px] font-bold text-ink-400">{t(`staff.${s.role}`)} · PIN ••••</span>
              </span>
              {s.id === currentStaffId ? <Badge tone="mint" icon="check">{t("staff.active")}</Badge> : <Icon name="lock" size={16} className="text-ink-300" />}
            </button>
          ))}
        </div>
      </Modal>

      {/* ── PIN pad ──────────────────────────────────────────────── */}
      <Modal open={Boolean(pinFor)} onClose={() => setPinFor(null)} title={t("pos.enterPin")} size="sm" icon="lock">
        <div className="mx-auto max-w-[280px]">
          <div className="mb-4 flex justify-center gap-2.5">
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className={cx("size-3.5 rounded-full border-2 transition", pin.length > i ? "border-brand-500 bg-brand-500 scale-110" : "border-ink-300 dark:border-white/20")} />
            ))}
          </div>
          {pinError ? <p className="mb-3 text-center text-xs font-extrabold text-rose-600">{t("pos.wrongPin")}</p> : null}
          <Keypad
            enterLabel={t("pos.confirm")}
            onKey={(k) => { setPinError(false); setPin((p) => (p.length < 4 ? p + k : p)); }}
            onBack={() => setPin((p) => p.slice(0, -1))}
            onEnter={() => {
              const s = snap?.staff.find((x) => x.id === pinFor);
              if (s && s.pin === pin) {
                setCurrentStaff(s.id);
                setPinFor(null);
                notify(`${s.emoji ?? ""} ${s.name}`);
              } else {
                setPinError(true);
                setPin("");
              }
            }}
          />
        </div>
      </Modal>

      <AccountSheet open={accountOpen} onClose={() => setAccountOpen(false)} onPickStaff={() => setStaffOpen(true)} />

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />

      {/* ── Zero-setup onboarding ────────────────────────────────── */}
      {!onboarded ? <Onboarding /> : null}

      {/* ── Toast ────────────────────────────────────────────────── */}
      <ToastHost />
    </div>
  );
}

function NoAccess() {
  const { t } = useI18n();
  return (
    <div className="grid h-full place-items-center p-6">
      <div className="max-w-sm rounded-3xl border border-ink-100 bg-white p-6 text-center shadow-card dark:border-white/10 dark:bg-ink-900">
        <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-300"><Icon name="lock" size={22} /></span>
        <h2 className="mt-3 text-base font-extrabold">{t("wk.noAccess")}</h2>
        <p className="mt-1 text-[12.5px] font-bold text-ink-500 dark:text-ink-300">{t("wk.noAccessSub")}</p>
        <Link href="/pos" className="mt-4 inline-flex h-10 items-center gap-2 rounded-xl bg-ink-900 px-4 text-[13px] font-bold text-white dark:bg-white dark:text-ink-900">
          <Icon name="cart" size={16} /> {t("nav.pos")}
        </Link>
      </div>
    </div>
  );
}

function ToastHost() {
  const { toast } = useStore();
  if (!toast) return null;
  return (
    <div className="no-print pointer-events-none fixed inset-x-0 bottom-24 z-[95] flex justify-center px-4 lg:bottom-8">
      <div className={cx(
        "anim-pop pointer-events-auto flex items-center gap-2 rounded-2xl px-4 py-2.5 text-[13px] font-extrabold text-white shadow-pop",
        toast.tone === "err" ? "bg-rose-600" : toast.tone === "warn" ? "bg-amber-500" : "bg-ink-900",
      )}>
        <Icon name={toast.tone === "err" ? "alert" : toast.tone === "warn" ? "alert" : "check"} size={16} />
        {toast.msg}
      </div>
    </div>
  );
}

function Onboarding() {
  const { t, lang, setLang, currency, setCurrency, detected, onboarded: _o, setOnboarded, money } = useI18n();
  const { snap } = useStore();
  const [step, setStep] = useState(0);
  useEffect(() => {
    const iv = setInterval(() => setStep((s) => (s < 3 ? s + 1 : s)), 620);
    return () => clearInterval(iv);
  }, []);

  return (
    <div className="fixed inset-0 z-[100] overflow-y-auto bg-ink-950 text-white">
      <div className="pointer-events-none absolute inset-0 grid-paper opacity-40" />
      <div className="pointer-events-none absolute -top-40 start-1/4 size-[520px] rounded-full bg-brand-600/25 blur-[120px]" />
      <div className="pointer-events-none absolute -bottom-52 end-1/4 size-[520px] rounded-full bg-mint-500/20 blur-[130px]" />

      <div className="relative mx-auto flex min-h-dvh w-full max-w-6xl flex-col gap-8 px-5 py-8 lg:flex-row lg:items-center lg:gap-14 lg:py-14">
        <div className="flex-1">
          <div className="flex items-center gap-3">
            <Logo size={56} rounded={16} className="shadow-pop" />
            <div>
              <p className="text-2xl font-extrabold tracking-tight">
                {lang === "ar" ? "طاهيرو" : "Tahiro"} <span className="text-gradient">{lang === "ar" ? "تاجر" : "POS"}</span>
              </p>
              <p className="text-[11px] font-bold tracking-wide text-ink-300 uppercase">{t("app.specialty")}</p>
            </div>
          </div>

          <h1 className="mt-7 text-3xl leading-tight font-extrabold sm:text-5xl">
            {t("onb.title")}
            <span className="mt-2 block text-base leading-relaxed font-bold text-ink-300 sm:text-lg">{t("onb.sub")}</span>
          </h1>

          <ul className="mt-7 space-y-2.5">
            {[t("onb.f1"), t("onb.f2"), t("onb.f3")].map((f, i) => (
              <li key={i} className={cx("flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.04] px-3.5 py-3 text-sm font-bold transition-all duration-500", step > i ? "opacity-100" : "opacity-40")}>
                <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-500 to-mint-500 text-white">
                  <Icon name={i === 0 ? "scan" : i === 1 ? "book" : "cloud"} size={16} />
                </span>
                {f}
                {step > i ? <Icon name="check" size={16} className="ms-auto text-mint-400" /> : null}
              </li>
            ))}
          </ul>

          <div className="mt-7 flex flex-wrap items-center gap-2">
            <Badge tone="mint" icon="sparkle">{t("app.free")}</Badge>
            <Badge tone="teal" icon="wifiOff">Offline-first</Badge>
            <Badge tone="indigo" icon="layers">{t("common.device")}</Badge>
          </div>
        </div>

        <div className="w-full max-w-md flex-1">
          <div className="rounded-3xl border border-white/12 bg-white/[0.05] p-5 shadow-pop glass">
            <div className="flex items-center gap-2 text-[11px] font-extrabold text-brand-300">
              <Icon name="pin" size={14} />
              {t("onb.detecting")}
            </div>

            <div className="mt-4 rounded-2xl border border-white/10 bg-ink-950/60 p-4">
              <p className="text-[11px] font-bold text-ink-300">{t("onb.country")}</p>
              <p className="mt-0.5 text-lg font-extrabold">{detected?.country ?? detected?.lang?.toUpperCase() ?? "…"}</p>
              <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-white/[0.05] p-2">
                  <p className="text-[10px] font-bold text-ink-400">{t("onb.language")}</p>
                  <p className="text-sm font-extrabold uppercase">{lang}</p>
                </div>
                <div className="rounded-xl bg-white/[0.05] p-2">
                  <p className="text-[10px] font-bold text-ink-400">{t("onb.currency")}</p>
                  <p className="text-sm font-extrabold">{currency}</p>
                </div>
                <div className="rounded-xl bg-white/[0.05] p-2">
                  <p className="text-[10px] font-bold text-ink-400">{t("kpi.capital")}</p>
                  <p className="tnum amount text-sm font-extrabold leading-tight text-mint-400">{snap ? money(capital(snap).capital) : "—"}</p>
                </div>
              </div>
            </div>

            <div className="mt-4">
              <p className="mb-2 text-[11px] font-extrabold text-ink-300">{t("onb.language")}</p>
              <div className="grid grid-cols-3 gap-1.5">
                {LANGS.map((l) => (
                  <button key={l.id} onClick={() => setLang(l.id as typeof lang)}
                    className={cx("rounded-xl border px-2 py-2 text-[11px] font-extrabold transition", lang === l.id ? "border-mint-400 bg-mint-500/20 text-white" : "border-white/10 bg-white/[0.03] text-ink-300 hover:border-white/25")}>
                    <span className="me-1">{l.flag}</span>{l.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-4">
              <p className="mb-2 text-[11px] font-extrabold text-ink-300">{t("onb.currency")}</p>
              <div className="flex flex-wrap gap-1.5">
                {CURRENCIES.slice(0, 12).map((c) => (
                  <button key={c.code} onClick={() => setCurrency(c.code)}
                    className={cx("rounded-lg border px-2 py-1 text-[11px] font-bold transition", currency === c.code ? "border-brand-400 bg-brand-500/25 text-white" : "border-white/10 text-ink-300 hover:border-white/25")}>
                    {c.code}
                  </button>
                ))}
              </div>
            </div>

            <Button size="lg" block className="mt-5" icon="cart" onClick={() => setOnboarded(true)}>
              {t("onb.continue")}
            </Button>
            <a href={storeHref(lang)} className="mt-2 flex items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.05] py-2.5 text-[11.5px] font-extrabold text-ink-200 transition hover:bg-white/10">
              <Icon name="sparkle" size={13} /> {t("store.nav.store")} · {t("store.platforms.title")}
            </a>
            <p className="mt-2.5 text-center text-[10px] font-bold text-ink-400">
              {t("app.free")} · {snap ? `${snap.products.length} ${t("common.product")}` : t("common.loading")}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
