"use client";

import { decimalInput, round2, sum2 } from "@/lib/money";
import React, { useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { useStore } from "@/lib/store";
import { Badge, Button, Field, Icon, Input, Modal, cx } from "./ui";
import { capital, kpis, productStats, rangeFor, staffStats } from "@/lib/metrics";
import { unitSymbol } from "@/lib/units";
import { printNow } from "@/lib/print";
import { staffLabel } from "@/lib/seller";

/**
 * End-of-day "Z" report — the printable daily closing every retail counter needs:
 * tender breakdown, returns, voids, purchases, expenses, drawer expectation and variance.
 */
export function ZReport({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, money, num, pct, date } = useI18n();
  const { snap, currentStaffId, device } = useStore();
  const [counted, setCounted] = useState("");

  const data = useMemo(() => {
    if (!snap) return null;
    const r = rangeFor("today");
    const sales = snap.sales.filter((s) => new Date(s.createdAt).getTime() >= r.from && new Date(s.createdAt).getTime() < r.to);
    const normal = sales.filter((s) => s.status !== "void" && s.status !== "return");
    const returns = sales.filter((s) => s.status === "return");
    const voids = sales.filter((s) => s.status === "void");
    const k = kpis(snap, r);
    const purchases = snap.purchases.filter((p) => new Date(p.createdAt).getTime() >= r.from);
    const expenses = snap.expenses.filter((e) => new Date(e.createdAt).getTime() >= r.from);
    const payments = snap.payments.filter((p) => new Date(p.createdAt).getTime() >= r.from);
    return {
      r, k, sales, normal, returns, voids, purchases, expenses, payments,
      cap: capital(snap),
      top: productStats(snap, r).filter((s) => s.soldQty > 0).sort((a, b) => b.soldValue - a.soldValue).slice(0, 6),
      staff: staffStats(snap, r).filter((s) => s.invoices > 0 || s.purchasedAmount > 0),
      cashSales: normal.reduce((a, s) => a + s.paidCash, 0),
      cardSales: normal.reduce((a, s) => a + s.paidCard, 0),
      creditSales: normal.reduce((a, s) => a + s.paidCredit, 0),
      refunds: Math.abs(returns.reduce((a, s) => a + s.paidCash, 0)),
      collected: payments.filter((p) => p.direction === "in" && p.method !== "outside").reduce((a, p) => a + p.amount, 0),
      paidOut: payments.filter((p) => p.direction === "out" && p.method !== "outside").reduce((a, p) => a + p.amount, 0),
      // only cash payments move the drawer (bank transfers are counted in the bank)
      collectedCash: sum2(payments.filter((p) => p.direction === "in" && p.method === "cash").map((p) => p.amount)),
      paidOutCash: sum2(payments.filter((p) => p.direction === "out" && p.method === "cash").map((p) => p.amount)),
      cashPurchases: purchases.reduce((a, p) => a + p.paidCash, 0),
      bankPurchases: purchases.reduce((a, p) => a + p.paidBank, 0),
      creditPurchases: purchases.reduce((a, p) => a + p.paidCredit, 0),
      expCash: expenses.filter((e) => e.method === "cash").reduce((a, e) => a + e.amount, 0),
      expBank: expenses.filter((e) => e.method === "bank").reduce((a, e) => a + e.amount, 0),
    };
  }, [snap]);

  if (!open || !snap || !data) return null;

  const me = snap.staff.find((s) => s.id === currentStaffId) ?? null;
  const drawerMovement = round2(
    data.cashSales + data.collectedCash - data.cashPurchases - data.paidOutCash - data.expCash - data.refunds);
  const countedNum = Number(counted || 0);
  const variance = counted ? round2(countedNum - data.cap.drawer) : 0;

  return (
    <Modal open onClose={onClose} size="md" icon="printer" title={t("z.title")} sub={`${date(new Date().toISOString(), "full")} · ${snap.shop.name}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{t("common.close")}</Button>
          <Button icon="printer" onClick={() => printNow()}>{t("z.print")}</Button>
        </>
      }>
      <div className="print-area space-y-3">
        <div className="no-print">
          <Field label={t("z.cashCounted")} hint={`${t("kpi.drawer")}: ${money(data.cap.drawer)}`}>
            <Input value={counted} inputMode="decimal" onChange={(e) => setCounted(decimalInput(e.target.value))} className="tnum text-lg font-extrabold" placeholder="0.00" />
          </Field>
          {counted ? (
            <p className={cx("mt-2 rounded-xl px-3 py-2 text-[12px] font-extrabold", Math.abs(variance) < 0.5 ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300" : variance < 0 ? "bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300" : "bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-200")}>
              {t("staff.variance")}: {money(variance)} · {variance < -0.5 ? t("staff.shortage") : variance > 0.5 ? t("staff.overage") : "OK"}
            </p>
          ) : null}
        </div>

        <div className="rounded-2xl border border-ink-200 bg-white p-4 font-mono text-[11.5px] text-ink-900 dark:border-white/15">
          <p className="text-center text-[14px] font-extrabold">{snap.shop.name}</p>
          <p className="text-center">{t("z.title")} — {date(new Date().toISOString(), "datetime")}</p>
          <p className="text-center text-[10px]">{snap.shop.address ?? ""} {snap.shop.phone ?? ""}</p>
          <Hr />

          <p className="font-extrabold">{t("z.summary")}</p>
          <L l={`${t("kpi.invoices")} (${data.normal.length})`} r={money(data.k.revenue)} />
          <L l={`${t("z.returns")} (${data.returns.length})`} r={`− ${money(Math.abs(data.returns.reduce((a, s) => a + s.total, 0)))}`} />
          <L l={`${t("z.voids")} (${data.voids.length})`} r="—" />
          <L l={t("rep.cogs")} r={money(data.k.cogs)} />
          <L l={t("rep.grossProfit")} r={money(data.k.grossProfit)} bold />
          <L l={t("kpi.expenses")} r={money(data.k.expenses)} />
          <L l={t("rep.netProfit")} r={money(data.k.netProfit)} bold />
          <Hr />

          <p className="font-extrabold">{t("rep.salesByMethod")}</p>
          <L l={t("pos.cash")} r={`${money(data.cashSales)} (${num(data.k.revenue ? (data.cashSales / data.k.revenue) * 100 : 0, 0)}%)`} />
          <L l={t("pos.card")} r={`${money(data.cardSales)} (${num(data.k.revenue ? (data.cardSales / data.k.revenue) * 100 : 0, 0)}%)`} />
          <L l={t("pos.credit")} r={`${money(data.creditSales)} (${num(data.k.revenue ? (data.creditSales / data.k.revenue) * 100 : 0, 0)}%)`} />
          <L l={t("bs.refunds")} r={`− ${money(data.refunds)}`} />
          <Hr />

          <p className="font-extrabold">{t("pur.title")} ({data.purchases.length})</p>
          <L l={t("pos.cash")} r={money(data.cashPurchases)} />
          <L l={t("led.bank")} r={money(data.bankPurchases)} />
          <L l={t("pos.credit")} r={money(data.creditPurchases)} />
          <Hr />

          <p className="font-extrabold">{t("led.title")}</p>
          <L l={t("led.collect")} r={money(data.collected)} />
          <L l={t("act.paySupplier")} r={money(data.paidOut)} />
          <L l={`${t("led.totalOwed")} (${t("common.balance")})`} r={money(data.cap.receivables)} />
          <L l={`${t("led.totalWeOwe")} (${t("common.balance")})`} r={money(data.cap.payables)} />
          <Hr />

          <p className="font-extrabold">{t("kpi.drawer")}</p>
          <L l={t("bs.opening")} r={money(data.cap.drawer - drawerMovement)} />
          <L l={`+ ${t("rep.cashSales")} + ${t("led.collect")}`} r={money(data.cashSales + data.collected)} />
          <L l={`− ${t("pur.title")} − ${t("act.paySupplier")} − ${t("exp.title")} − ${t("bs.refunds")}`} r={money(data.cashPurchases + data.paidOut + data.expCash + data.refunds)} />
          <L l={t("kpi.drawer")} r={money(data.cap.drawer)} bold />
          {counted ? <L l={t("z.cashCounted")} r={money(countedNum)} /> : null}
          {counted ? <L l={t("staff.variance")} r={money(variance)} bold /> : null}
          <L l={`${t("led.bank")} (${t("common.balance")})`} r={money(data.cap.bank)} />
          <L l={t("kpi.capital")} r={money(data.cap.capital)} bold />
          <Hr />

          {data.top.length ? (
            <>
              <p className="font-extrabold">{t("dash.top")}</p>
              {data.top.map((p) => (
                <L key={p.product.id} l={`${p.product.name} · ${num(p.soldQty, 2)}${unitSymbol(p.product.baseUnit)}`} r={money(p.soldValue)} />
              ))}
              <Hr />
            </>
          ) : null}

          {data.staff.length ? (
            <>
              <p className="font-extrabold">{t("z.byStaff")}</p>
              {data.staff.map((s) => (
                <L key={s.id} l={`${staffLabel(s.name, t("wk.owner"))} · ${num(s.invoices, 0)} ${t("kpi.invoices")}`} r={`${money(s.soldCash + s.soldCard + s.soldCredit)} / ${t("pos.credit")} ${money(s.soldCredit)}`} />
              ))}
              <Hr />
            </>
          ) : null}

          <p className="text-center text-[10px]">
            {t("z.generated")}: {staffLabel(me?.name, t("wk.owner")) || "—"} · {device} · {snap.shop.currency}
          </p>
          <p className="text-center text-[10px]">Tahiro POS · {t("app.specialty")}</p>
          <p className="mt-1 text-center text-[10px]">------------------------------------------</p>
        </div>

        <div className="no-print flex flex-wrap gap-1.5">
          <Badge tone="mint">{t("kpi.invoices")} {num(data.normal.length, 0)}</Badge>
          <Badge tone="teal">{t("kpi.avgBasket")} {money(data.k.avgBasket)}</Badge>
          <Badge tone="amber">{t("rep.creditSales")} {pct(data.k.revenue ? data.creditSales / data.k.revenue : 0)}</Badge>
          <Badge tone="indigo">{t("z.returns")} {num(data.returns.length, 0)}</Badge>
          <Badge tone="rose">{t("kpi.expenses")} {money(data.k.expenses)}</Badge>
          <span className="ms-auto flex items-center gap-1 text-[10.5px] font-bold text-ink-400">
            <Icon name="printer" size={12} /> {snap.shop.printWidth}mm / A4
          </span>
        </div>
      </div>
    </Modal>
  );
}

const Hr = () => <p className="my-1 text-center">------------------------------------------</p>;

function L({ l, r, bold }: { l: string; r: string; bold?: boolean }) {
  return (
    <p className={cx("flex justify-between gap-3", bold && "font-extrabold")}>
      <span className="min-w-0 flex-1 truncate">{l}</span>
      <span className="tnum shrink-0">{r}</span>
    </p>
  );
}
