"use client";

import { useRouter } from "next/navigation";
import React, { useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { useStore } from "@/lib/store";
import { buildAlerts, SEVERITY_TONE, type Alert } from "@/lib/alerts";
import { Badge, Button, EmptyState, Icon, Sheet, cx } from "./ui";

/** Bell + smart-alert centre: the shop's autonomous advisor. */
export function Notifications() {
  const { t, money, num } = useI18n();
  const { snap, pending, status, syncNow } = useStore();
  const [open, setOpen] = useState(false);
  const router = useRouter();

  const alerts = useMemo(() => {
    if (!snap) return [];
    const openShifts = snap.shifts.filter((s) => !s.closedAt).length;
    return buildAlerts(snap, pending.length, openShifts);
  }, [snap, pending.length]);

  const critical = alerts.filter((a) => a.severity === "critical").length;
  const warn = alerts.filter((a) => a.severity === "warn").length;
  const count = critical + warn;

  const detail = (a: Alert): string => {
    const v = a.value ?? 0;
    switch (a.id) {
      case "liquidity": return `${t("kpi.drawer")}: ${money(v)}`;
      case "safety": return `${num(v, 1)}% · ${t("dash.safety")} ${snap?.shop.debtSafetyRatio ?? 0}%`;
      case "overdue": return money(v);
      case "overlimit": return `${num(v, 0)} ${t("led.customers")}`;
      case "lowstock": return `${num(v, 0)} ${t("common.product")}`;
      case "expiry": return `${num(v, 0)} ${t("common.product")}`;
      case "dead": return money(v);
      case "suppliers": return money(v);
      case "shift": return `${num(v, 0)} ${t("staff.shift")}`;
      case "sync": return t("status.pending", { n: num(v, 0) });
      case "reorder": return `${num(v, 0)} ${t("common.product")}`;
      case "profit": return money(v);
      default: return "";
    }
  };

  const go = (a: Alert) => {
    setOpen(false);
    if (a.id === "sync") void syncNow();
    router.push(a.href);
  };

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        title={t("notif.title")}
        aria-label={t("notif.title")}
        className={cx(
          "relative grid size-9 place-items-center rounded-xl border transition",
          critical ? "border-rose-300 bg-rose-50 text-rose-600 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300"
            : "border-ink-200 bg-white text-ink-600 hover:border-brand-400 dark:border-white/12 dark:bg-white/5 dark:text-ink-200",
        )}
      >
        <Icon name="alert" size={16} />
        {count > 0 ? (
          <span className={cx("absolute -top-1 -end-1 grid min-w-4 place-items-center rounded-full px-1 text-[9px] font-extrabold text-white", critical ? "bg-rose-600 anim-pulse-ring" : "bg-amber-500")}>
            {count}
          </span>
        ) : (
          <span className="absolute -top-0.5 -end-0.5 size-2 rounded-full bg-mint-500" />
        )}
      </button>

      <Sheet open={open} onClose={() => setOpen(false)} title={t("notif.title")} sub={t("notif.sub")}
        footer={
          <>
            <Button variant="outline" icon="refresh" onClick={() => { void syncNow(); setOpen(false); }}>
              {t("set.syncNow")} · {status}
            </Button>
            <Button icon="dashboard" onClick={() => { setOpen(false); router.push("/"); }}>{t("nav.dashboard")}</Button>
          </>
        }>
        {alerts.length === 0 ? (
          <EmptyState icon="shield" title={t("notif.empty")} hint={t("notif.sub")} />
        ) : (
          <div className="space-y-2">
            {alerts.map((a) => (
              <button key={a.id} onClick={() => go(a)}
                className={cx(
                  "flex w-full items-start gap-2.5 rounded-2xl border p-3 text-start transition hover:-translate-y-0.5 hover:shadow-card",
                  a.severity === "critical" ? "border-rose-200 bg-rose-50/70 dark:border-rose-500/25 dark:bg-rose-500/[0.08]"
                    : a.severity === "warn" ? "border-amber-200 bg-amber-50/70 dark:border-amber-500/25 dark:bg-amber-500/[0.08]"
                    : a.severity === "ok" ? "border-emerald-200 bg-emerald-50/70 dark:border-emerald-500/25 dark:bg-emerald-500/[0.08]"
                    : "border-ink-100 bg-white dark:border-white/[0.07] dark:bg-white/[0.03]",
                )}>
                <span className={cx("grid size-9 shrink-0 place-items-center rounded-xl bg-white shadow-sm dark:bg-ink-900",
                  a.severity === "critical" ? "text-rose-600" : a.severity === "warn" ? "text-amber-600" : a.severity === "ok" ? "text-emerald-600" : "text-brand-600")}>
                  <Icon name={a.icon} size={17} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[12.5px] font-extrabold text-ink-900 dark:text-white">{t(a.titleKey)}</span>
                    <Badge tone={SEVERITY_TONE[a.severity]}>
                      {t(a.severity === "critical" ? "notif.critical" : a.severity === "warn" ? "notif.warn" : a.severity === "ok" ? "notif.ok" : "notif.info")}
                    </Badge>
                  </span>
                  <span className="tnum mt-0.5 block text-[11.5px] font-extrabold text-ink-600 dark:text-ink-200">{detail(a)}</span>
                </span>
                <span className="shrink-0 self-center text-[10.5px] font-extrabold text-brand-600 dark:text-brand-300">{t("notif.fix")} ›</span>
              </button>
            ))}
          </div>
        )}
      </Sheet>
    </>
  );
}
