"use client";

import React, { useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { useStore } from "@/lib/store";
import { PageBody, PageHead, SectionCard } from "@/components/Page";
import { Badge, Button, Card, EmptyState, Field, Icon, Input, Progress, Segmented, StatTile, TD, TH, TableWrap, cx } from "@/components/ui";
import { BarChart, Donut, RatioBar, TrendChart } from "@/components/charts";
import { balanceSheet, capital, cashFlow, dailySeries, deadStock, inRange, isOpenCategory, kpis, monthlySeries, peakDays, peakHours, productStats, rangeFor, ratios, staffStats, toCSV, type Range } from "@/lib/metrics";
import { purchasesByDepartment } from "@/lib/departments";
import { download } from "@/lib/download";
import { unitSymbol } from "@/lib/units";
import { isAdHoc } from "@/lib/cart";
import { sum2 } from "@/lib/money";
import { SummaryPanel } from "@/components/Summary";
import { printNow } from "@/lib/print";
import { staffLabel } from "@/lib/seller";

type Preset = "today" | "week" | "month" | "year" | "custom";

export default function ReportsPage() {
  const { t, money, num, pct, date, lang } = useI18n();
  const { snap, notify } = useStore();
  const [preset, setPreset] = useState<Preset>("month");
  const [from, setFrom] = useState(() => new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10));
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [chart, setChart] = useState<"daily" | "monthly">("daily");
  const [tab, setTab] = useState<"movement" | "staff" | "category">("movement");

  const range: Range = useMemo(() => {
    if (preset === "custom") {
      const f = new Date(`${from}T00:00:00`).getTime();
      const tt = new Date(`${to}T23:59:59`).getTime();
      return { from: f, to: tt, label: "custom" };
    }
    return rangeFor(preset);
  }, [preset, from, to]);

  const data = useMemo(() => {
    if (!snap) return null;
    const k = kpis(snap, range);
    const rt = ratios(snap, range);
    const cap = capital(snap);
    const stats = productStats(snap, range);
    const days = Math.max(1, Math.round((range.to - range.from) / 86400000));
    return {
      k, rt, cap, stats, days,
      free: (() => {
        const ids = new Set(snap.sales.filter((s) => inRange(s, range)).map((s) => s.id));
        const items = snap.saleItems.filter((i) => ids.has(i.saleId) && isAdHoc(i.productId));
        return { count: items.length, total: sum2(items.map((i) => i.total)) };
      })(),
      bs: balanceSheet(snap),
      cf: cashFlow(snap, range),
      hours: peakHours(snap, range),
      weekdays: peakDays(snap, range, lang === "ar" ? "ar" : "en"),
      staff: staffStats(snap, range),
      series: chart === "daily" ? dailySeries(snap, Math.min(60, days)) : monthlySeries(snap, 6),
      best: [...stats].filter((s) => s.soldQty > 0).sort((a, b) => b.soldValue - a.soldValue).slice(0, 8),
      worst: [...stats].filter((s) => s.product.stock > 0).sort((a, b) => a.soldQty - b.soldQty).slice(0, 8),
      dead: deadStock(snap, days),
      byCategory: (() => {
        // what each department sold, earned and holds, and what was bought for it (a mixed invoice counts in each)
        const bought = purchasesByDepartment(snap, range);
        const rows = snap.categories.map((c) => {
          const catStats = stats.filter((s) => s.product.categoryId === c.id);
          return {
            id: c.id, name: isOpenCategory(c.id) ? t("dept.open") : c.name, emoji: isOpenCategory(c.id) ? "💵" : c.emoji, color: c.color,
            sold: catStats.reduce((a, s) => a + s.soldValue, 0),
            profit: catStats.reduce((a, s) => a + s.profit, 0),
            stockValue: catStats.reduce((a, s) => a + s.stockValue, 0),
            products: catStats.length,
            bought: bought.get(c.id) ?? 0,
          };
        });
        const known = new Set(snap.categories.map((c) => c.id));
        const other = sum2([...bought.entries()].filter(([id]) => !known.has(id)).map(([, v]) => v));
        if (other > 0) rows.push({ id: "", name: t("dept.none"), emoji: "📦", color: "#64748b", sold: 0, profit: 0, stockValue: 0, products: 0, bought: other });
        return rows.filter((c) => c.sold > 0 || c.stockValue > 0 || c.bought > 0).sort((a, b) => b.sold - a.sold || b.bought - a.bought);
      })(),
    };
  }, [snap, range, chart, t, lang]);

  if (!snap || !data) return <div className="grid h-full place-items-center text-sm font-bold text-ink-400">{t("common.loading")}</div>;

  const { k, rt, cap } = data;

  const exportCSV = () => {
    const rows: (string | number)[][] = [
      ["Tahiro POS", snap.shop.name, `${date(new Date(range.from).toISOString())} → ${date(new Date(range.to).toISOString())}`],
      [],
      [t("rep.revenue"), k.revenue], [t("rep.cogs"), k.cogs], [t("rep.grossProfit"), k.grossProfit],
      [t("kpi.expenses"), k.expenses], [t("rep.netProfit"), k.netProfit], [t("rep.marginPct"), (k.margin * 100).toFixed(1)],
      [t("kpi.invoices"), k.invoices], [t("kpi.avgBasket"), k.avgBasket],
      [t("rep.cashSales"), k.cashSales], [t("pos.card"), k.cardSales], [t("rep.creditSales"), k.creditSales],
      [t("pur.title"), k.purchases], [t("led.remaining"), cap.payables], [t("led.totalOwed"), cap.receivables],
      [t("kpi.liquidity"), cap.liquidity], [t("kpi.stockValue"), cap.stockValue], [t("kpi.capital"), cap.capital],
      [],
      ["product", "soldQty", "unit", "soldValue", "profit", "purchasedQty", "sellThrough", "stock", "stockValue"],
      ...data.stats.map((s) => [s.product.name, s.soldQty, unitSymbol(s.product.baseUnit), s.soldValue, s.profit, s.purchasedQty, (s.sellThrough * 100).toFixed(1) + "%", s.product.stock, s.stockValue]),
    ];
    download(`tahiro-report-${preset}.csv`, toCSV(rows));
    notify(t("rep.export"));
  };

  return (
    <div className="flex h-full flex-col">
      <PageHead icon="chart" title={t("rep.title")}
        sub={`${t("rep.range")}: ${date(new Date(range.from).toISOString())} → ${date(new Date(Math.min(range.to, Date.now())).toISOString())}`}
        actions={
          <>
            <Button variant="outline" size="sm" icon="printer" onClick={() => printNow()}>{t("rep.print")}</Button>
            <Button variant="outline" size="sm" icon="download" onClick={exportCSV}>{t("rep.export")}</Button>
          </>
        } />
      <PageBody>
        <SummaryPanel className="mb-3" />
        <Card className="mb-3 flex flex-wrap items-center gap-2 p-2.5">
          <Segmented size="sm" value={preset} onChange={(v) => setPreset(v)}
            options={[
              { value: "today", label: t("rep.today") },
              { value: "week", label: t("rep.week") },
              { value: "month", label: t("rep.month") },
              { value: "year", label: t("rep.year") },
              { value: "custom", label: t("rep.custom"), icon: "calendar" },
            ]} />
          {preset === "custom" ? (
            <div className="flex items-center gap-2">
              <Field label={t("common.from")}><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 w-40" /></Field>
              <Field label={t("common.to")}><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 w-40" /></Field>
            </div>
          ) : null}
          <span className="ms-auto flex items-center gap-1.5 rounded-xl bg-ink-50 px-2.5 py-1.5 text-[11px] font-extrabold text-ink-500 dark:bg-white/5 dark:text-ink-300">
            <Icon name="clock" size={13} /> {num(data.days, 0)} {t("common.days")}
          </span>
        </Card>

        <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
          <StatTile big icon="trend" tone="mint" label={t("rep.netProfit")} value={money(k.netProfit)} sub={`${t("rep.marginPct")} ${pct(k.margin)}`} />
          <StatTile big icon="cash" tone="teal" label={t("rep.revenue")} value={money(k.revenue)} sub={`${k.invoices} ${t("kpi.invoices")} · ${t("kpi.avgBasket")} ${money(k.avgBasket)}`} />
          <StatTile big icon="truck" tone="indigo" label={t("pur.title")} value={money(k.purchases)} sub={`${t("led.remaining")} ${money(k.purchaseCredit)}`} />
          <StatTile big icon="bank" tone="gold" label={t("kpi.capital")} value={money(cap.capital)} sub={`${t("kpi.liquidity")} ${money(cap.liquidity)}`} />
        </div>

        {/* P&L */}
        <SectionCard className="mt-3" icon="receipt" title={t("rep.profitLoss")} sub={`${t("rep.daily")} / ${t("rep.monthly")}`}>
          <div className="grid gap-3 lg:grid-cols-2">
            <div className="space-y-1.5">
              <PLRow label={t("rep.revenue")} value={money(k.revenue)} />
              <PLRow label={`− ${t("rep.cogs")}`} value={money(k.cogs)} />
              <PLRow label={`= ${t("rep.grossProfit")}`} value={money(k.grossProfit)} bold tone="mint" />
              <PLRow label={`− ${t("kpi.expenses")}`} value={money(k.expenses)} />
              <PLRow label={`= ${t("rep.netProfit")}`} value={money(k.netProfit)} bold tone={k.netProfit >= 0 ? "mint" : "rose"} big />
              <div className="mt-2 grid grid-cols-3 gap-2">
                <Mini label={t("rep.marginPct")} value={pct(k.margin)} />
                <Mini label={t("rep.customersServed")} value={num(k.customersServed, 0)} />
                <Mini label={t("kpi.avgBasket")} value={money(k.avgBasket)} />
              </div>
            </div>
            <div className="space-y-3">
              <div>
                <p className="mb-1.5 text-[11px] font-extrabold text-ink-500 dark:text-ink-300">{t("rep.salesByMethod")}</p>
                <RatioBar format={(v) => money(v)} markerPct={snap.shop.debtSafetyRatio} markerLabel={`${t("rep.safetyLine")} ${snap.shop.debtSafetyRatio}%`}
                  segments={[
                    { label: t("rep.cashSales"), value: k.cashSales, color: "#14b8a6" },
                    { label: t("pos.card"), value: k.cardSales, color: "#0ea5e9" },
                    { label: t("rep.creditSales"), value: k.creditSales, color: "#f59e0b" },
                  ]} />
              </div>
              <div>
                <p className="mb-1.5 text-[11px] font-extrabold text-ink-500 dark:text-ink-300">{t("rep.purchasesByMethod")}</p>
                <RatioBar format={(v) => money(v)}
                  segments={[
                    { label: t("pos.cash"), value: k.purchaseCash, color: "#6366f1" },
                    { label: t("led.bank"), value: k.purchaseBank, color: "#8b5cf6" },
                    { label: t("pos.credit"), value: k.purchaseCredit, color: "#ef4444" },
                  ]} />
              </div>
              <div>
                <p className="mb-1.5 text-[11px] font-extrabold text-ink-500 dark:text-ink-300">{t("rep.sellThroughRatio")}</p>
                <RatioBar format={(v) => v.toFixed(2)}
                  segments={[
                    { label: t("inv.sold"), value: rt.sellThrough, color: "#14b8a6" },
                    { label: t("led.remaining"), value: Math.max(0, 1 - rt.sellThrough), color: "#e2e8f0" },
                  ]} />
              </div>
            </div>
          </div>
        </SectionCard>

        <div className="mt-3 grid gap-3 lg:grid-cols-3">
          <SectionCard className="lg:col-span-2" icon="chart" title={t("dash.trend")} sub={chart === "daily" ? t("rep.daily") : t("rep.monthly")}
            action={<Segmented size="sm" value={chart} onChange={(v) => setChart(v)} options={[{ value: "daily", label: t("rep.daily") }, { value: "monthly", label: t("rep.monthly") }]} />}>
            <TrendChart
              points={data.series.map((p) => ({ label: p.label, values: { sales: p.sales, profit: p.profit, purchases: p.purchases, credit: p.credit } }))}
              series={[
                { key: "sales", color: "#0ea5e9", label: t("dash.sales"), fill: true },
                { key: "profit", color: "#14b8a6", label: t("dash.profit"), fill: true },
                { key: "purchases", color: "#6366f1", label: t("pur.title"), dashed: true },
                { key: "credit", color: "#f59e0b", label: t("rep.creditSales"), dashed: true },
              ]}
              format={(v) => money(v)}
              height={220}
            />
          </SectionCard>
          <SectionCard icon="wallet" title={t("rep.salesByMethod")} sub={money(k.revenue)}>
            <Donut size={160}
              center={<div><p className="tnum text-sm font-extrabold">{pct(rt.cashPct + rt.cardPct)}</p><p className="text-[10px] font-bold text-ink-400">{t("kpi.cashRatio")}</p></div>}
              segments={[
                { label: t("rep.cashSales"), value: k.cashSales, color: "#14b8a6" },
                { label: t("pos.card"), value: k.cardSales, color: "#0ea5e9" },
                { label: t("rep.creditSales"), value: k.creditSales, color: "#f59e0b" },
              ]} />
            {rt.safetyBreached ? (
              <p className="mt-3 flex items-center gap-2 rounded-xl bg-rose-50 px-3 py-2 text-[11px] font-extrabold text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">
                <Icon name="alert" size={13} /> {t("dash.safetyWarn")}
              </p>
            ) : (
              <p className="mt-3 flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-[11px] font-extrabold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
                <Icon name="shield" size={13} /> {t("dash.safety")} {snap.shop.debtSafetyRatio}% · OK
              </p>
            )}
          </SectionCard>
        </div>

        <div className="mt-3 grid gap-3 lg:grid-cols-2">
          <SectionCard icon="flame" title={t("rep.best")} sub={t("rep.movement")}>
            {data.best.length === 0 ? <EmptyState icon="chart" title={t("dash.noData")} /> : (
              <div className="space-y-1.5">
                {data.best.map((s, i) => (
                  <div key={s.product.id} className="flex items-center gap-2">
                    <span className="tnum grid size-6 shrink-0 place-items-center rounded-lg bg-ink-100 text-[11px] font-extrabold text-ink-500 dark:bg-white/10">{i + 1}</span>
                    <span className="text-lg">{s.product.emoji}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12px] font-extrabold">{s.product.name}</span>
                      <span className="tnum block text-[10px] font-bold text-ink-400">
                        {num(s.soldQty, 2)} {unitSymbol(s.product.baseUnit)} · {t("kpi.sellThrough")} {pct(s.sellThrough)} · {t("rep.grossProfit")} {money(s.profit)}
                      </span>
                    </span>
                    <span className="tnum text-[12.5px] font-extrabold">{money(s.soldValue)}</span>
                  </div>
                ))}
              </div>
            )}
          </SectionCard>
          <SectionCard icon="alert" title={t("rep.worst")} sub={`${t("dash.dead")} · ${money(data.worst.reduce((a, s) => a + s.stockValue, 0))}`}>
            {data.worst.length === 0 ? <EmptyState icon="box" title={t("dash.noData")} /> : (
              <div className="space-y-1.5">
                {data.worst.map((s) => (
                  <div key={s.product.id} className="flex items-center gap-2 rounded-xl bg-rose-50/60 p-1.5 dark:bg-rose-500/[0.07]">
                    <span className="text-lg">{s.product.emoji}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12px] font-extrabold">{s.product.name}</span>
                      <span className="tnum block text-[10px] font-bold text-ink-400">
                        {num(s.product.stock, 2)} {unitSymbol(s.product.baseUnit)} · {t("inv.value")} {money(s.stockValue)} · {s.soldQty === 0 ? t("inv.dead") : `${num(s.soldQty, 1)} ${t("inv.sold")}`}
                      </span>
                    </span>
                    <Badge tone={s.soldQty === 0 ? "rose" : "amber"}>{pct(s.sellThrough)}</Badge>
                  </div>
                ))}
              </div>
            )}
          </SectionCard>
        </div>

        <SectionCard className="mt-3" icon="list" title={t("rep.movement")} sub={t("inv.sellThrough")}
          action={<Segmented size="sm" value={tab} onChange={(v) => setTab(v)} options={[{ value: "movement", label: t("common.product") }, { value: "staff", label: t("rep.byStaff") }, { value: "category", label: t("rep.byCategory") }]} />}>
          {tab === "movement" ? (
            <TableWrap className="max-h-[28rem]">
              <thead>
                <tr>
                  <TH>{t("common.product")}</TH><TH align="end">{t("inv.purchased")}</TH><TH align="end">{t("inv.sold")}</TH>
                  <TH align="end">{t("kpi.sellThrough")}</TH><TH align="end">{t("inv.stock")}</TH><TH align="end">{t("inv.value")}</TH><TH align="end">{t("rep.grossProfit")}</TH>
                </tr>
              </thead>
              <tbody>
                {[...data.stats].sort((a, b) => b.soldValue - a.soldValue).map((s) => (
                  <tr key={s.product.id} className="transition hover:bg-brand-50/40 dark:hover:bg-white/[0.03]">
                    <TD>
                      <span className="flex items-center gap-2">
                        <span className="text-base">{s.product.emoji}</span>
                        <span className="min-w-0">
                          <span className="block truncate text-[12px] font-extrabold">{s.product.name}</span>
                          <span className="block text-[10px] font-bold text-ink-400">{unitSymbol(s.product.baseUnit)}{s.product.conversions.length ? ` · ${s.product.conversions.map((c) => `${unitSymbol(c.unit)}=${num(c.factor, 2)}`).join(" ")}` : ""}</span>
                        </span>
                      </span>
                    </TD>
                    <TD align="end" className="tnum text-[11.5px] font-bold text-ink-500">{num(s.purchasedQty, 2)}<span className="block text-[10px] text-ink-400">{money(s.purchasedValue)}</span></TD>
                    <TD align="end" className="tnum text-[11.5px] font-extrabold">{num(s.soldQty, 2)}<span className="block text-[10px] font-bold text-ink-400">{money(s.soldValue)}</span></TD>
                    <TD align="end">
                      <span className={cx("tnum text-[12px] font-extrabold", s.sellThrough > 0.7 ? "text-emerald-600" : s.sellThrough > 0.3 ? "text-amber-600" : "text-rose-600")}>{pct(s.sellThrough)}</span>
                      <Progress className="mt-1 w-16" height={4} value={Math.min(100, s.sellThrough * 100)} tone={s.sellThrough > 0.7 ? "mint" : s.sellThrough > 0.3 ? "gold" : "rose"} />
                    </TD>
                    <TD align="end" className="tnum text-[11.5px] font-bold">{num(s.product.stock, 2)} {unitSymbol(s.product.baseUnit)}</TD>
                    <TD align="end" className="tnum text-[11.5px] font-bold text-ink-500">{money(s.stockValue)}</TD>
                    <TD align="end" className="tnum text-[12px] font-extrabold text-emerald-600 dark:text-emerald-400">{money(s.profit)}</TD>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          ) : tab === "staff" ? (
            <TableWrap>
              <thead>
                <tr><TH>{t("common.staff")}</TH><TH align="end">{t("staff.soldCash")}</TH><TH align="end">{t("staff.soldCredit")}</TH><TH align="end">{t("kpi.invoices")}</TH><TH align="end">{t("kpi.avgBasket")}</TH><TH align="end">{t("staff.purchased")}</TH><TH align="end">{t("staff.commission")}</TH></tr>
              </thead>
              <tbody>
                {data.staff.map((s) => (
                  <tr key={s.id}>
                    <TD><span className="flex items-center gap-2"><span className="text-base">{s.emoji ?? "👤"}</span><span className="text-[12px] font-extrabold">{staffLabel(s.name, t("wk.owner"))}</span></span></TD>
                    <TD align="end" className="tnum text-[12px] font-extrabold text-emerald-600">{money(s.soldCash + s.soldCard)}</TD>
                    <TD align="end" className="tnum text-[12px] font-extrabold text-amber-600">{money(s.soldCredit)}</TD>
                    <TD align="end" className="tnum text-[12px]">{num(s.invoices, 0)}</TD>
                    <TD align="end" className="tnum text-[12px]">{money(s.avgBasket)}</TD>
                    <TD align="end" className="tnum text-[12px] text-indigo-600">{money(s.purchasedAmount)}</TD>
                    <TD align="end" className="tnum text-[12px] font-extrabold">{money(s.commission)}</TD>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          ) : (
            <div className="space-y-3">
              {data.byCategory.map((c) => {
                const max = data.byCategory[0]?.sold || 1;
                return (
                  <div key={c.id}>
                    <div className="mb-1 flex items-center gap-2 text-[12px]">
                      <span>{c.emoji}</span>
                      <span className="font-extrabold">{c.name}</span>
                      <span className="tnum text-[10.5px] font-bold text-ink-400">{c.products} {t("common.product")}</span>
                      <span className="tnum ms-auto font-extrabold">{money(c.sold)}</span>
                      <span className="tnum text-[11px] font-extrabold text-emerald-600">{money(c.profit)}</span>
                      {c.bought > 0 ? <span className="tnum text-[11px] font-extrabold text-indigo-600 dark:text-indigo-300">{t("rep.bought")} {money(c.bought)}</span> : null}
                    </div>
                    <Progress value={(c.sold / max) * 100} height={7} tone="teal" />
                  </div>
                );
              })}
              {data.byCategory.length === 0 ? <EmptyState icon="chart" title={t("dash.noData")} /> : null}
            </div>
          )}
        </SectionCard>

        {/* ── balance sheet + cash flow ── */}
        <div className="mt-3 grid gap-3 lg:grid-cols-2">
          <SectionCard icon="bank" title={t("bs.title")} sub={`${t("bs.working")}: ${money(data.bs.workingCapital)}`}>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <p className="text-[11px] font-extrabold tracking-wide text-brand-700 uppercase dark:text-brand-300">{t("bs.assets")}</p>
                <PLRow label={t("bs.cashBank")} value={money(data.bs.drawer + data.bs.bank)} />
                <PLRow label={t("bs.inventory")} value={money(data.bs.inventory)} />
                <PLRow label={t("bs.receivables")} value={money(data.bs.receivables)} />
                <PLRow label={t("bs.total")} value={money(data.bs.totalAssets)} bold big />
              </div>
              <div className="space-y-1.5">
                <p className="text-[11px] font-extrabold tracking-wide text-rose-700 uppercase dark:text-rose-300">{t("bs.liabilities")} + {t("bs.equity")}</p>
                <PLRow label={t("bs.payables")} value={money(data.bs.payables)} />
                <PLRow label={t("bs.paidIn")} value={money(data.bs.paidInCapital)} />
                <PLRow label={t("bs.retained")} value={money(data.bs.retainedEarnings)} />
                {Math.abs(data.bs.adjustments) >= 0.01 ? <PLRow label={t("bs.adjustments")} value={money(data.bs.adjustments)} /> : null}
                <PLRow label={t("bs.total")} value={money(data.bs.liabilitiesAndEquity)} bold big />
              </div>
            </div>
            <p className={cx("mt-2.5 flex items-center gap-2 rounded-xl px-3 py-2 text-[11.5px] font-extrabold",
              data.bs.balanced ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300" : "bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-200")}>
              <Icon name={data.bs.balanced ? "shield" : "alert"} size={14} />
              {data.bs.balanced ? t("bs.balanced") : `${t("bs.adjustmentsNote")}: ${money(data.bs.adjustments)}`}
              <span className="tnum ms-auto">{t("bs.inventory")} @ {t("inv.sell")}: {money(data.bs.retailValue)}</span>
            </p>
          </SectionCard>

          <SectionCard icon="wallet" title={t("bs.cashflow")} sub={`${date(new Date(range.from).toISOString())} → ${date(new Date(Math.min(range.to, Date.now())).toISOString())}`}>
            <div className="space-y-1.5">
              <PLRow label={t("bs.opening")} value={money(data.cf.opening)} />
              <div className="rounded-2xl bg-emerald-50/70 p-2 dark:bg-emerald-500/[0.08]">
                <p className="mb-1 text-[10.5px] font-extrabold text-emerald-700 dark:text-emerald-300">+ {t("bs.inflows")}</p>
                <PLRow label={t("bs.salesIn")} value={money(data.cf.cashSales)} />
                <PLRow label={t("led.collect")} value={money(data.cf.collected)} />
              </div>
              <div className="rounded-2xl bg-rose-50/70 p-2 dark:bg-rose-500/[0.08]">
                <p className="mb-1 text-[10.5px] font-extrabold text-rose-700 dark:text-rose-300">− {t("bs.outflows")}</p>
                <PLRow label={t("bs.purchasesOut")} value={money(data.cf.cashPurchases)} />
                <PLRow label={t("act.paySupplier")} value={money(data.cf.paidToSuppliers)} />
                <PLRow label={t("exp.title")} value={money(data.cf.expenses)} />
                {data.cf.refunds > 0 ? <PLRow label={t("bs.refunds")} value={money(data.cf.refunds)} /> : null}
              </div>
              <PLRow label={t("bs.closing")} value={money(data.cf.closing)} bold big tone={data.cf.net >= 0 ? "mint" : "rose"} />
              <p className="tnum text-[10.5px] font-bold text-ink-400">
                {t("led.bank")}: +{money(data.cf.bankIn)} / −{money(data.cf.bankOut)} · {t("bs.cashflow")} = {money(data.cf.net)}
              </p>
            </div>
          </SectionCard>
        </div>

        {/* ── peak hours heatmap ── */}
        <SectionCard className="mt-3" icon="clock" title={t("peak.title")} sub={t("peak.sub")}
          action={<Badge tone="teal">{t("peak.best")}: {data.hours.reduce((a, b) => (b.sales > a.sales ? b : a), data.hours[0]).label}</Badge>}>
          <div className="space-y-3">
            <div>
              <p className="mb-1.5 text-[11px] font-extrabold text-ink-500 dark:text-ink-300">{t("peak.byHour")}</p>
              <div className="flex gap-[3px] overflow-x-auto pb-1">
                {data.hours.map((h) => {
                  const max = Math.max(1, ...data.hours.map((x) => x.sales));
                  const intensity = h.sales / max;
                  return (
                    <div key={h.index} className="group relative flex min-w-[18px] flex-1 flex-col items-center gap-1">
                      <div className="flex h-16 w-full items-end overflow-hidden rounded-md bg-ink-100 dark:bg-white/[0.06]">
                        <div className="w-full rounded-md bg-gradient-to-t from-brand-600 to-mint-400 transition-all duration-500"
                          style={{ height: `${Math.max(2, intensity * 100)}%`, opacity: intensity > 0 ? 0.35 + intensity * 0.65 : 0.15 }} />
                      </div>
                      <span className="text-[8.5px] font-bold text-ink-400">{h.index % 3 === 0 ? h.index : ""}</span>
                      <span className="pointer-events-none absolute -top-7 z-10 hidden whitespace-nowrap rounded-lg bg-ink-950 px-2 py-1 text-[10px] font-extrabold text-white group-hover:block dark:bg-white dark:text-ink-950">
                        {h.label} · {money(h.sales)} · {h.invoices}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
            <div>
              <p className="mb-1.5 text-[11px] font-extrabold text-ink-500 dark:text-ink-300">{t("peak.byDay")}</p>
              <BarChart items={data.weekdays.map((d) => ({ label: d.label, value: d.sales }))} format={(v) => money(v)} height={130} tone="teal" />
            </div>
          </div>
        </SectionCard>

        <div className="mt-3 grid gap-3 lg:grid-cols-2">
          <SectionCard icon="chart" title={t("rep.monthly")} sub={`${t("dash.sales")} vs ${t("pur.title")}`}>
            <BarChart items={monthlySeries(snap, 6).map((m) => ({ label: m.label, value: m.sales }))}
              compare={monthlySeries(snap, 6).map((m) => m.purchases)} compareLabel={t("pur.title")} format={(v) => money(v)} height={190} />
          </SectionCard>
          <SectionCard icon="bank" title={t("dash.equation")} sub={t("dash.equationHint")}>
            <div className="space-y-1.5">
              <PLRow label={`${t("kpi.drawer")} + ${t("led.bank")}`} value={money(cap.liquidity)} />
              <PLRow label={`+ ${t("kpi.stockValue")}`} value={money(cap.stockValue)} />
              <PLRow label={`+ ${t("kpi.receivables")}`} value={money(cap.receivables)} />
              <PLRow label={`− ${t("kpi.payables")}`} value={money(cap.payables)} />
              <PLRow label={`= ${t("kpi.capital")}`} value={money(cap.capital)} bold big tone="mint" />
              <p className="pt-1 text-[10.5px] font-bold text-ink-400">
                {lang === "ar" ? "قيمة السلع بسعر البيع (ربح محتمل): " : "Stock at retail (potential profit): "}{money(cap.retailValue)}
              </p>
            </div>
          </SectionCard>
        </div>
      </PageBody>
    </div>
  );
}

function PLRow({ label, value, bold, big, tone }: { label: string; value: string; bold?: boolean; big?: boolean; tone?: "mint" | "rose" }) {
  return (
    <div className={cx("flex items-center justify-between gap-2 rounded-xl px-3 py-2", bold ? "bg-ink-50 dark:bg-white/[0.05]" : "", big && "bg-ink-950 text-white dark:bg-white dark:text-ink-950")}>
      <span className={cx("font-bold", bold ? "text-[13px] font-extrabold" : "text-[12px] text-ink-600 dark:text-ink-300", big && "text-white dark:text-ink-950")}>{label}</span>
      <span className={cx("tnum font-extrabold", big ? "text-lg" : bold ? "text-[14px]" : "text-[13px]",
        !big && (tone === "mint" ? "text-emerald-600 dark:text-emerald-400" : tone === "rose" ? "text-rose-600 dark:text-rose-400" : ""))}>{value}</span>
    </div>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-ink-50 p-2 text-center dark:bg-white/[0.04]">
      <p className="truncate text-[9.5px] font-extrabold text-ink-400">{label}</p>
      <p className="tnum amount text-[13px] font-extrabold leading-tight">{value}</p>
    </div>
  );
}
