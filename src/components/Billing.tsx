"use client";

/**
 * What a subscriber sees of his subscription inside the app:
 *   • preview (never paid) — a bar "this is a preview", and a window when he tries to change anything
 *   • the last days        — a window once a day "N days left: pay now", and a thin bar for everyone
 * The full stop at the end of the month is the gate's screen (AuthGate → LockScreen).
 */
import React, { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { useStore } from "@/lib/store";
import { useTenant } from "@/lib/tenant";
import { dayKey, reminderDue } from "@/lib/billing";
import { Button, Icon, Modal, cx } from "./ui";

const REMIND_KEY = (storeId: string) => `tahiro.remind.v1.${storeId}`;

/** "200 درهم" — the dirham amounts the pages show (PayPal charges the USD amounts). */
export function useMad() {
  const { lang, num } = useI18n();
  return (v: number) => `${num(v, 2)} ${lang === "ar" ? "درهم" : "MAD"}`;
}

/** "20 USD" kept in reading order inside Arabic text (a left-to-right island). */
export const ltr = (s: string) => `\u2066${s}\u2069`;

/**
 * A counted word in the language's own plural form: «يوم واحد، يومان، 3 أيام، 11 يومًا»,
 * "1 day, 3 days", « 1 jour, 3 jours » (dictionary keys count.<what>.<zero|one|two|few|many|other>).
 */
export function useCount() {
  const { t, lang, num } = useI18n();
  return (what: "days" | "months" | "payments" | "changes", n: number) => {
    let cat = "other";
    try { cat = new Intl.PluralRules(lang).select(n); } catch { /* old browser */ }
    const k = `count.${what}.${cat}`;
    const s = t(k);
    return (s === k ? t(`count.${what}.other`) : s).replace("{n}", num(n, 0));
  };
}

/** The bar above every page: preview, or the last days of the month. */
export function BillingBar() {
  const { t, date } = useI18n();
  const tenant = useTenant();
  const store = useStore();
  const mad = useMad();
  const count = useCount();
  const b = tenant.billing;
  const [busy, setBusy] = useState(false);
  const pay = () => { setBusy(true); void tenant.openPayment().finally(() => setTimeout(() => setBusy(false), 4000)); };
  const owner = store.session?.kind === "owner";

  if (store.billingMode === "preview") {
    return (
      <div className="no-print flex shrink-0 flex-wrap items-center justify-center gap-x-3 gap-y-1.5 bg-gradient-to-r from-amber-500 via-amber-400 to-gold-400 px-3 py-2 text-center text-ink-950">
        <p className="flex items-center gap-1.5 text-[12px] font-extrabold">
          <Icon name="eye" size={15} /> {t("bill.preview.bar")}
        </p>
        <button type="button" onClick={pay} disabled={busy}
          className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-ink-950 px-3 text-[12px] font-extrabold text-white transition hover:bg-ink-800 disabled:opacity-60">
          <Icon name="crown" size={14} /> {t("bill.preview.cta", { price: mad(tenant.config.firstMad) })}
        </button>
      </div>
    );
  }
  if (b.kind === "active" && b.daysLeft <= tenant.config.remindDays) {
    return (
      <div className={cx("no-print flex shrink-0 flex-wrap items-center justify-center gap-x-3 gap-y-1 px-3 py-1.5 text-center",
        b.daysLeft <= 1 ? "bg-rose-600 text-white" : "bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-200")}>
        <p className="flex items-center gap-1.5 text-[11.5px] font-extrabold">
          <Icon name="clock" size={14} />
          {t("bill.banner", { days: count("days", b.daysLeft) })} · {t("bill.remind.until", { date: date(new Date(b.until).toISOString(), "short") })}
        </p>
        {owner ? (
          <button type="button" onClick={pay} disabled={busy}
            className={cx("inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-[11.5px] font-extrabold transition disabled:opacity-60",
              b.daysLeft <= 1 ? "bg-white text-rose-700 hover:bg-rose-50" : "bg-amber-600 text-white hover:bg-amber-700")}>
            <Icon name="card" size={13} /> {t("bill.banner.pay")}
          </button>
        ) : null}
      </div>
    );
  }
  return null;
}

/** Windows: "this is only a preview" (a refused change) and the reminder before the end of the month. */
export function BillingWindows() {
  const { t, date } = useI18n();
  const tenant = useTenant();
  const store = useStore();
  const mad = useMad();
  const count = useCount();
  const [busy, setBusy] = useState(false);
  const [remind, setRemind] = useState(false);
  const b = tenant.billing;
  const owner = store.session?.kind === "owner";
  const storeId = tenant.storeId;

  // once a day, in the last days of the month (owner only: he is the one who pays)
  useEffect(() => {
    if (!owner || !storeId || !tenant.now) return;
    let last: string | null = null;
    try { last = localStorage.getItem(REMIND_KEY(storeId)); } catch { /* ignore */ }
    if (reminderDue(b, tenant.config, last, tenant.now)) queueMicrotask(() => setRemind(true));
  }, [owner, storeId, b, tenant.config, tenant.now]);

  const closeReminder = () => {
    if (storeId) { try { localStorage.setItem(REMIND_KEY(storeId), dayKey(tenant.now || Date.now())); } catch { /* ignore */ } }
    setRemind(false);
  };
  const pay = () => { setBusy(true); void tenant.openPayment().finally(() => setTimeout(() => setBusy(false), 4000)); };

  return (
    <>
      <Modal open={store.paywall && store.billingMode === "preview"} onClose={() => store.setPaywall(false)} size="sm" icon="crown"
        title={t("bill.paywall.title")} sub={t("bill.paywall.sub")}
        footer={
          <div className="flex w-full flex-col gap-2 sm:flex-row-reverse">
            <Button size="lg" icon="crown" className="flex-1" loading={busy} onClick={pay}>{t("bill.paywall.pay")}</Button>
            <Button size="lg" variant="ghost" onClick={() => store.setPaywall(false)}>{t("bill.paywall.later")}</Button>
          </div>
        }>
        <div className="space-y-3">
          <div className="overflow-hidden rounded-2xl bg-gradient-to-br from-ink-950 via-brand-800 to-mint-600 p-4 text-white">
            <p className="text-[11px] font-extrabold tracking-wide text-mint-200">{t("bill.paywall.firstLabel")}</p>
            <p className="tnum mt-1 text-3xl font-black">{mad(tenant.config.firstMad)}</p>
            <p className="mt-1 text-[12px] font-bold text-ink-100">{t("bill.paywall.then", { price: mad(tenant.config.monthlyMad) })}</p>
          </div>
          <ul className="space-y-1.5">
            {["bill.paywall.i1", "bill.paywall.i2", "bill.paywall.i3", "bill.paywall.i4"].map((k) => (
              <li key={k} className="flex items-start gap-2 text-[12.5px] font-bold text-ink-700 dark:text-ink-200">
                <Icon name="check" size={15} className="mt-0.5 shrink-0 text-mint-500" /> {t(k)}
              </li>
            ))}
          </ul>
          <p className="flex items-center gap-1.5 rounded-xl bg-ink-50 p-2.5 text-[11.5px] font-bold text-ink-500 dark:bg-white/[0.04] dark:text-ink-300">
            <Icon name="shield" size={14} className="shrink-0" /> {t("bill.paywall.payWith")}
          </p>
        </div>
      </Modal>

      <Modal open={remind && b.kind === "active"} onClose={closeReminder} size="sm" icon="clock"
        title={t("bill.remind.title", { days: count("days", b.kind === "active" ? b.daysLeft : 0) })}
        sub={b.kind === "active" ? t("bill.remind.until", { date: date(new Date(b.until).toISOString(), "full") }) : undefined}
        footer={
          <div className="flex w-full flex-col gap-2 sm:flex-row-reverse">
            <Button size="lg" icon="card" className="flex-1" loading={busy} onClick={() => { closeReminder(); pay(); }}>
              {t("bill.remind.pay", { price: mad(tenant.config.monthlyMad) })}
            </Button>
            <Button size="lg" variant="ghost" onClick={closeReminder}>{t("bill.remind.later")}</Button>
          </div>
        }>
        <div className="space-y-3">
          <p className="text-[13px] leading-relaxed font-bold text-ink-700 dark:text-ink-200">{t("bill.remind.sub")}</p>
          <p className="flex items-start gap-2 rounded-xl bg-mint-50 p-2.5 text-[12px] font-bold text-emerald-800 dark:bg-mint-500/10 dark:text-mint-200">
            <Icon name="check" size={15} className="mt-0.5 shrink-0" /> {t("bill.remind.noLoss")}
          </p>
        </div>
      </Modal>
    </>
  );
}
