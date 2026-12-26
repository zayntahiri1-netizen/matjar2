"use client";

/**
 * Sales and purchases of today, this week (since Monday) and this month (since the 1st):
 * total, paid in cash, by card / bank, and left as debt. For the current shop, all shops
 * together (owner) or one worker; a worker's device only holds his own invoices, so he sees his own.
 */
import Link from "next/link";
import React, { useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { useStore } from "@/lib/store";
import { calendarRange, periodSummary, type Period, type PeriodSummary } from "@/lib/metrics";
import { sum2 } from "@/lib/money";
import { viewOf } from "@/lib/shops";
import type { Snapshot } from "@/lib/types";
import { SectionCard } from "./Page";
import { Icon, Segmented, Select, TD, TH, TableWrap, cx } from "./ui";

const PERIODS: Period[] = ["today", "thisWeek", "thisMonth"];

function add(a: PeriodSummary, b: PeriodSummary): PeriodSummary {
  return {
    sales: {
      total: sum2([a.sales.total, b.sales.total]), cash: sum2([a.sales.cash, b.sales.cash]), card: sum2([a.sales.card, b.sales.card]),
      credit: sum2([a.sales.credit, b.sales.credit]), invoices: a.sales.invoices + b.sales.invoices, returns: sum2([a.sales.returns, b.sales.returns]),
    },
    purchases: {
      total: sum2([a.purchases.total, b.purchases.total]), cash: sum2([a.purchases.cash, b.purchases.cash]), bank: sum2([a.purchases.bank, b.purchases.bank]),
      credit: sum2([a.purchases.credit, b.purchases.credit]), invoices: a.purchases.invoices + b.purchases.invoices,
    },
    collected: sum2([a.collected, b.collected]), paidSuppliers: sum2([a.paidSuppliers, b.paidSuppliers]), expenses: sum2([a.expenses, b.expenses]),
  };
}

export function SummaryPanel({ className, compact }: { className?: string; compact?: boolean }) {
  const { t, money, num } = useI18n();
  const { snap, lists, shops, isOwner, session } = useStore();
  const [scope, setScope] = useState<"shop" | "all">("shop");
  const [who, setWho] = useState<string>("");
  // on a phone one period at a time (three columns of amounts do not fit)
  const [period, setPeriod] = useState<Period>("today");

  const views: Snapshot[] = useMemo(() => {
    if (!snap) return [];
    if (scope === "all" && lists && isOwner) return shops.map((s) => viewOf(lists, s.id)).filter((v): v is Snapshot => Boolean(v));
    return [snap];
  }, [snap, lists, shops, scope, isOwner]);

  const people = useMemo(() => {
    if (!snap || !isOwner) return [];
    const ids = new Set(views.flatMap((v) => v.sales.map((s) => s.staffId)).filter(Boolean) as string[]);
    return (lists?.staff ?? snap.staff).filter((s) => ids.has(s.id) || s.uid);
  }, [snap, lists, views, isOwner]);

  const rows = useMemo(() => {
    return PERIODS.map((p) => {
      const r = calendarRange(p);
      return views.map((v) => periodSummary(v, r, { staffId: who || null })).reduce(add);
    });
  }, [views, who]);

  if (!snap || !rows.length) return null;
  const s = rows.map((r) => r.sales);
  const pu = rows.map((r) => r.purchases);
  const mine = session?.kind === "worker";
  const table = (cols: number[]) => {
    const line = (label: string, values: number[], opts: { tone?: string; count?: boolean; bold?: boolean } = {}) => (
      <tr className={cx(opts.bold && "bg-ink-50/70 dark:bg-white/[0.03]")}>
        <TD className={cx("text-[12px]", opts.bold ? "font-extrabold" : "font-bold text-ink-600 dark:text-ink-300")}>{label}</TD>
        {cols.map((i) => (
          <TD key={i} align="end" className={cx("tnum text-[12.5px]", opts.bold ? "font-extrabold" : "font-bold", opts.tone)}>
            {opts.count ? num(values[i], 0) : money(values[i])}
          </TD>
        ))}
      </tr>
    );
    const group = (icon: "cart" | "truck" | "book", label: string, tone: string) => (
      <tr><TD className={cx("pt-3 text-[11px] font-extrabold", tone)}><Icon name={icon} size={13} className="me-1 inline" />{label}</TD>{cols.map((i) => <TD key={i} />)}</tr>
    );
    return (
      <TableWrap>
        <thead>
          <tr>
            <TH>{" "}</TH>
            {cols.map((i) => <TH key={i} align="end">{t(`sum.${PERIODS[i]}`)}</TH>)}
          </tr>
        </thead>
        <tbody>
          {group("cart", t("sum.sales"), "text-brand-700 dark:text-brand-300")}
          {line(t("sum.total"), s.map((x) => x.total), { bold: true })}
          {line(t("pos.cash"), s.map((x) => x.cash), { tone: "text-emerald-600 dark:text-emerald-400" })}
          {s.some((x) => x.card) ? line(t("pos.card"), s.map((x) => x.card)) : null}
          {line(t("sum.credit"), s.map((x) => x.credit), { tone: "text-amber-600 dark:text-amber-400" })}
          {!compact ? line(t("kpi.invoices"), s.map((x) => x.invoices), { count: true }) : null}
          {s.some((x) => x.returns) ? line(t("sum.returns"), s.map((x) => x.returns), { tone: "text-rose-600" }) : null}
          {group("truck", t("sum.purchases"), "text-indigo-700 dark:text-indigo-300")}
          {line(t("sum.total"), pu.map((x) => x.total), { bold: true })}
          {line(t("pos.cash"), pu.map((x) => x.cash), { tone: "text-emerald-600 dark:text-emerald-400" })}
          {pu.some((x) => x.bank) ? line(t("led.bank"), pu.map((x) => x.bank)) : null}
          {line(t("sum.credit"), pu.map((x) => x.credit), { tone: "text-rose-600 dark:text-rose-400" })}
          {!compact && rows.some((r) => r.collected || r.paidSuppliers) ? (
            <>
              {group("book", t("sum.debts"), "text-ink-500")}
              {line(t("sum.collected"), rows.map((r) => r.collected))}
              {line(t("sum.paidSuppliers"), rows.map((r) => r.paidSuppliers))}
            </>
          ) : null}
        </tbody>
      </TableWrap>
    );
  };
  return (
    <SectionCard icon="chart" className={className}
      title={mine ? t("sum.mine") : t("sum.title")}
      sub={mine ? t("sum.mineSub") : scope === "all" ? t("sum.allShops", { n: views.length }) : snap.shop.name}
      action={isOwner ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {shops.length > 1 ? (
            <Select className="h-8 w-auto py-0 text-[11px]" value={scope} onChange={(e) => setScope(e.target.value === "all" ? "all" : "shop")}>
              <option value="shop">{snap.shop.name}</option>
              <option value="all">{t("sum.allShopsShort")}</option>
            </Select>
          ) : null}
          {people.length ? (
            <Select className="h-8 w-auto py-0 text-[11px]" value={who} onChange={(e) => setWho(e.target.value)}>
              <option value="">{t("sum.everyone")}</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          ) : null}
        </div>
      ) : undefined}>
      <div className="sm:hidden">
        <Segmented className="mb-2 w-full [&>button]:flex-1 [&>button]:justify-center" size="sm" value={period} onChange={setPeriod}
          options={PERIODS.map((p) => ({ value: p, label: t(`sum.${p}`) }))} />
        {table([PERIODS.indexOf(period)])}
      </div>
      <div className="hidden sm:block">{table([0, 1, 2])}</div>
      <p className="mt-2 text-[10.5px] font-bold text-ink-400">{t("sum.note")}{isOwner ? <> · <Link className="underline" href="/reports">{t("rep.title")}</Link></> : null}</p>
    </SectionCard>
  );
}
