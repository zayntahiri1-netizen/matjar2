"use client";

import Link from "next/link";
import React, { useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { useStore } from "@/lib/store";
import { PageBody, PageHead, SectionCard } from "@/components/Page";
import { Badge, Button, Card, EmptyState, Icon, Progress, Select, StatTile, cx } from "@/components/ui";
import { BarChart, Donut, RatioBar, Sparkline, TrendChart } from "@/components/charts";
import { capital, dailySeries, deadStock, expirySoon, kpis, lowStock, monthlySeries, periodSummary, productStats, rangeFor, ratios, staffStats } from "@/lib/metrics";
import { unitSymbol } from "@/lib/units";
import { InvoiceSheet } from "@/components/InvoiceSheet";
import { buildAlerts, SEVERITY_TONE } from "@/lib/alerts";
import { ZReport } from "@/components/ZReport";
import { SummaryPanel } from "@/components/Summary";
import { scopeOf, viewOf } from "@/lib/shops";
import { inRange } from "@/lib/metrics";
import { sum2 } from "@/lib/money";
import type { Snapshot, Staff } from "@/lib/types";
import { staffLabel } from "@/lib/seller";
import { comparisons, type Comparison } from "@/lib/compare";

/** The board adds up every shop and every seller unless one is picked. The pick lasts until the app is closed: it opens on everything again. */
const ALL = "all";
const PICK_KEY = "tahiro.dash.v1";
type DashPick = { shop: string; staff: string };
function readPick(): DashPick {
  try {
    const v = JSON.parse(sessionStorage.getItem(PICK_KEY) || "null") as Partial<DashPick> | null;
    return { shop: typeof v?.shop === "string" ? v.shop : ALL, staff: typeof v?.staff === "string" ? v.staff : "" };
  } catch {
    return { shop: ALL, staff: "" };
  }
}

/** The sellers of a scope: the owner first, then whoever is active or sold something in it. */
function sellersOf(v: Snapshot): Staff[] {
  const sold = new Set(v.sales.map((x) => x.staffId).filter(Boolean) as string[]);
  return v.staff
    .filter((x) => x.active !== false || sold.has(x.id))
    .sort((a, b) => Number(b.role === "owner") - Number(a.role === "owner") || a.name.localeCompare(b.name, "ar"));
}

/** Cash that came in and went out in a period (sales, debts collected / paid, purchases, expenses). */
function cashMoves(v: Snapshot, r: { from: number; to: number; label: string }) {
  const sales = v.sales.filter((x) => inRange(x, r));
  const pays = v.payments.filter((x) => inRange(x, r) && x.method === "cash");
  const income = sum2([...sales.map((x) => x.paidCash), ...pays.filter((x) => x.direction === "in").map((x) => x.amount)]);
  const out = sum2([
    ...v.purchases.filter((x) => inRange(x, r)).map((x) => x.paidCash),
    ...pays.filter((x) => x.direction === "out").map((x) => x.amount),
    ...v.expenses.filter((x) => inRange(x, r) && x.method === "cash").map((x) => x.amount),
  ]);
  const collected = sum2(v.payments.filter((x) => inRange(x, r) && x.direction === "in" && x.method !== "outside").map((x) => x.amount));
  const paidOut = sum2(v.payments.filter((x) => inRange(x, r) && x.direction === "out" && x.method !== "outside").map((x) => x.amount));
  return { income, out, net: sum2([income, -out]), collected, paidOut };
}

export default function DashboardPage() {
  const { t, money, num, pct, date } = useI18n();
  const { snap, lists, shops, setShopId, notify, session, can } = useStore();
  const [period, setPeriod] = useState<"today" | "week" | "month">("today");
  const [chartMode, setChartMode] = useState<"daily" | "monthly">("daily");
  const [invoiceId, setInvoiceId] = useState<string | null>(null);
  const [zOpen, setZOpen] = useState(false);

  /* what the board adds up: every shop and every seller, or the one picked */
  const [pick, setPick] = useState<DashPick>(readPick);
  const choose = (next: DashPick) => {
    setPick(next);
    try { sessionStorage.setItem(PICK_KEY, JSON.stringify(next)); } catch { /* private mode: this screen only */ }
  };
  const many = Boolean(lists) && shops.length > 1;
  const pickShop = many && pick.shop !== ALL && shops.some((x) => x.id === pick.shop) ? pick.shop : ALL;
  /** the shops picked, every seller: stock, debts, cash and capital */
  const shopScope = useMemo(() => (lists ? scopeOf(lists, pickShop === ALL ? null : [pickShop]) : snap), [lists, snap, pickShop]);
  const people = useMemo(() => (shopScope ? sellersOf(shopScope) : []), [shopScope]);
  const pickStaff = pick.staff && people.some((x) => x.id === pick.staff) ? pick.staff : "";
  /** the same, limited to the seller picked: what he sold, bought, collected and spent */
  const scope = useMemo(() => (lists && pickStaff ? scopeOf(lists, pickShop === ALL ? null : [pickShop], pickStaff) : shopScope),
    [lists, pickShop, pickStaff, shopScope]);
  const seller = pickStaff ? people.find((x) => x.id === pickStaff) ?? null : null;
  const shopName = (id: string | null | undefined) => shops.find((x) => x.id === id)?.name ?? "";
  const tagShops = many && pickShop === ALL;
  /** the summary table: one shop, or each shop for the per-shop lines */
  const summaryViews = useMemo(() => {
    if (!lists || !snap) return snap ? [snap] : [];
    const ids = pickShop === ALL ? shops.map((x) => x.id) : [pickShop];
    return ids.map((id) => viewOf(lists, id)).filter((v): v is Snapshot => Boolean(v));
  }, [lists, snap, shops, pickShop]);

  const alerts = useMemo(() => {
    if (!shopScope || pickStaff) return [];
    return buildAlerts(shopScope, 0, shopScope.shifts.filter((x) => !x.closedAt).length).filter((a) => a.severity !== "ok");
  }, [shopScope, pickStaff]);

  const data = useMemo(() => {
    if (!scope || !shopScope) return null;
    const r = rangeFor(period);
    const prev = rangeFor(period === "today" ? "week" : "month");
    const k = kpis(scope, r);
    const kPrev = kpis(scope, { from: prev.from - (prev.to - prev.from), to: prev.from, label: "" });
    const bySaleDate = [...scope.sales].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    const byPayDate = [...scope.payments].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    return {
      r, k, kPrev,
      // the same period before, and a month (30 days: a year) earlier; money and capital only for whole shops
      cmp: comparisons(scope, pickStaff ? null : shopScope, period),
      flow: periodSummary(scope, r),
      cash: cashMoves(scope, r),
      cap: capital(shopScope),
      ratio: ratios(scope, r),
      series: chartMode === "daily" ? dailySeries(scope, period === "today" ? 14 : 30) : monthlySeries(scope, 6),
      months: monthlySeries(scope, 6),
      profitMonth: kpis(scope, rangeFor("month")).netProfit,
      top: productStats(scope, r).filter((s) => s.soldQty > 0).sort((a, b) => b.soldValue - a.soldValue).slice(0, 6),
      // stock belongs to the shop, whoever sold
      low: lowStock(shopScope).slice(0, 6),
      exp: expirySoon(shopScope, 30).slice(0, 5),
      dead: deadStock(shopScope, 30).slice(0, 5),
      staff: staffStats(scope, r).filter((s) => s.invoices > 0).sort((a, b) => b.soldCash + b.soldCredit - (a.soldCash + a.soldCredit)),
      recent: [
        ...bySaleDate.slice(0, 6).map((s) => ({ id: s.id, shopId: s.shopId, at: s.createdAt, kind: "sale" as const, icon: "cart" as const, title: `${s.ref} · ${s.customerName ?? t("pos.walkIn")}`, value: s.total, tone: s.paidCredit > 0 ? ("amber" as const) : ("mint" as const), sub: `${staffLabel(s.staffName, t("wk.owner"))} · ${s.status}` })),
        ...byPayDate.slice(0, 3).map((p) => ({ id: p.id, shopId: p.shopId, at: p.createdAt, kind: "pay" as const, icon: "wallet" as const, title: `${p.direction === "in" ? t("led.collect") : t("led.pay")} · ${p.partyName}`, value: p.amount, tone: ("teal" as const), sub: p.method })),
      ].sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 8),
    };
  }, [scope, shopScope, period, chartMode, t, pickStaff]);

  // a worker's device holds only his own invoices: his home is his own summary
  if (session?.kind === "worker" && snap) return <WorkerHome name={session.member.name} can={can} />;

  if (!snap || !data || !scope || !shopScope) {
    return (
      <div className="grid h-full place-items-center">
        <div className="w-full max-w-md space-y-3 p-6">
          <div className="h-9 w-52 animate-pulse rounded-xl bg-ink-100 dark:bg-white/10" />
          <div className="grid grid-cols-2 gap-3">
            {[0, 1, 2, 3].map((i) => <div key={i} className="h-28 animate-pulse rounded-2xl bg-ink-100 dark:bg-white/10" />)}
          </div>
          <p className="text-center text-xs font-bold text-ink-400">{t("common.loading")}</p>
        </div>
      </div>
    );
  }

  const { k, cap, ratio, series, flow, cash } = data;
  const periodName = t(`rep.${period}`);
  const scopeName = [pickShop === ALL ? (many ? t("dash.allShops") : snap.shop.name) : shopName(pickShop), seller ? staffLabel(seller.name, t("wk.owner")) : null].filter(Boolean).join(" · ");
  // the profit against the period before, up to the same hour (no basis for a percentage: no badge rather than 0%)
  const profitRow = data.cmp.rows.find((x) => x.key === "profit");
  const trendPct = profitRow && profitRow.pct !== null && (profitRow.now !== 0 || profitRow.prev !== 0) ? profitRow.pct : undefined;

  return (
    <div className="flex h-full flex-col">
      <PageHead
        icon="dashboard"
        title={`${t("nav.dashboard")} · ${scopeName}`}
        sub={`${date(new Date().toISOString(), "full")} · ${t("common.device")}`}
        actions={
          <>
            <div className="flex rounded-xl border border-ink-200 bg-white p-0.5 dark:border-white/10 dark:bg-white/5">
              {(["today", "week", "month"] as const).map((p) => (
                <button key={p} onClick={() => setPeriod(p)}
                  className={cx("rounded-[10px] px-2.5 py-1.5 text-[11px] font-extrabold transition", period === p ? "bg-brand-600 text-white" : "text-ink-500 hover:text-ink-800 dark:text-ink-300")}>
                  {t(`rep.${p === "week" ? "week" : p === "month" ? "month" : "today"}`)}
                </button>
              ))}
            </div>
            <Button size="sm" variant="outline" icon="printer" onClick={() => setZOpen(true)}>{t("z.title")}</Button>
            <Link href="/pos"><Button size="sm" icon="cart">{t("act.newSale")}</Button></Link>
          </>
        }
      />

      <PageBody>
        {/* what the board shows: every shop and every seller added up, or one shop, or one seller */}
        {many || people.length > 1 ? (
          <Card className="mb-3 flex flex-wrap items-center gap-2 p-2.5">
            <span className="flex items-center gap-1.5 text-[12px] font-extrabold text-ink-600 dark:text-ink-200"><Icon name="filter" size={14} />{t("dash.show")}</span>
            {many ? (
              <div className="min-w-36 flex-1 sm:max-w-60">
                <Select className="h-9 py-0 text-[12px] font-extrabold" value={pickShop} aria-label={t("shops.shop")}
                  onChange={(e) => choose({ shop: e.target.value, staff: "" })}>
                  <option value={ALL}>{t("dash.allShops")}</option>
                  {shops.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </Select>
              </div>
            ) : null}
            <div className="min-w-36 flex-1 sm:max-w-60">
              <Select className="h-9 py-0 text-[12px] font-extrabold" value={pickStaff} aria-label={t("pos.seller")}
                onChange={(e) => choose({ shop: pickShop, staff: e.target.value })}>
                <option value="">{t("dash.allSellers")}</option>
                {people.map((x) => <option key={x.id} value={x.id}>{x.emoji ?? "👤"} {staffLabel(x.name, t("wk.owner"))}{tagShops && x.role !== "owner" ? ` · ${shopName(x.shopId)}` : ""}</option>)}
              </Select>
            </div>
            {pickShop !== ALL || pickStaff ? (
              <Button size="sm" variant="ghost" icon="x" onClick={() => choose({ shop: ALL, staff: "" })}>{t("dash.showAll")}</Button>
            ) : null}
            <span className="ms-auto hidden text-[11px] font-bold text-ink-400 sm:block">{seller ? t("dash.sellerHint", { name: staffLabel(seller.name, t("wk.owner")) }) : t("dash.allHint")}</span>
          </Card>
        ) : null}

        {/* KPI row: profit and cash, then what was sold and bought in the period (total · cash · credit) */}
        <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-3">
          <StatTile big icon="trend" tone="mint" label={period === "today" ? t("kpi.profitToday") : t("kpi.profitMonth")}
            value={money(k.netProfit)} trend={trendPct}
            sub={`${t("rep.revenue")} ${money(k.revenue)} · ${t("kpi.invoices")} ${num(k.invoices, 0)}`} />
          {seller ? (
            <StatTile big icon="wallet" tone="teal" label={t("dash.cashNet")} value={money(cash.net)}
              sub={t("dash.cashNetSub", { in: money(cash.income), out: money(cash.out) })} />
          ) : (
            <StatTile big icon="wallet" tone="teal" label={t("kpi.liquidity")} value={money(cap.liquidity)}
              sub={`${t("kpi.drawer")} ${money(cap.drawer)} · ${t("kpi.bank")} ${money(cap.bank)}`} />
          )}
          <FlowTile icon="cart" tone="sky" href="/sales"
            label={period === "today" ? t("dash.salesToday") : t("dash.salesIn", { p: periodName })}
            total={flow.sales.total} count={flow.sales.invoices}
            parts={[
              { label: t("dash.partCash"), value: flow.sales.cash, color: "#10b981" },
              { label: t("pos.card"), value: flow.sales.card, color: "#0ea5e9", optional: true },
              { label: t("dash.partCredit"), value: flow.sales.credit, color: "#f59e0b" },
            ]} />
          <FlowTile icon="truck" tone="indigo" href="/purchases"
            label={period === "today" ? t("dash.purchasesToday") : t("dash.purchasesIn", { p: periodName })}
            total={flow.purchases.total} count={flow.purchases.invoices}
            parts={[
              { label: t("dash.partCash"), value: flow.purchases.cash, color: "#10b981" },
              { label: t("dash.partBank"), value: flow.purchases.bank, color: "#6366f1", optional: true },
              { label: t("dash.partCredit"), value: flow.purchases.credit, color: "#f43f5e" },
            ]} />
          {seller ? (
            <>
              <StatTile big icon="book" tone="gold" label={t("dash.collected")} value={money(cash.collected)}
                sub={t("dash.collectedSub", { x: money(cash.paidOut) })} />
              <StatTile big icon="receipt" tone="indigo" label={t("kpi.avgBasket")} value={money(k.avgBasket)}
                sub={t("dash.avgSub", { c: num(k.customersServed, 0), n: num(k.invoices, 0) })} />
            </>
          ) : (
            <>
              <StatTile big icon="bank" tone="indigo" label={t("kpi.capital")} value={money(cap.capital)}
                sub={`${t("kpi.stockValue")} ${money(cap.stockValue)}`} />
              <StatTile big icon="book" tone={cap.netDebt >= 0 ? "gold" : "rose"} label={t("kpi.netDebt")} value={money(cap.netDebt)}
                sub={`${t("kpi.receivables")} ${money(cap.receivables)} − ${t("kpi.payables")} ${money(cap.payables)}`} />
            </>
          )}
        </div>

        <CompareCard className="mt-3" cmp={data.cmp} />

        <SummaryPanel className="mt-3" views={summaryViews} staffId={pickStaff || null} />

        {/* smart alerts strip */}
        {alerts.length ? (
          <div className="thin-scroll mt-3 flex gap-2 overflow-x-auto pb-1">
            {alerts.slice(0, 5).map((a) => (
              <Link key={a.id} href={a.href}
                className={cx("flex shrink-0 items-center gap-2 rounded-2xl border px-3 py-2 transition hover:-translate-y-0.5 hover:shadow-card",
                  a.severity === "critical" ? "border-rose-200 bg-rose-50/80 dark:border-rose-500/25 dark:bg-rose-500/[0.08]"
                    : a.severity === "warn" ? "border-amber-200 bg-amber-50/80 dark:border-amber-500/25 dark:bg-amber-500/[0.08]"
                    : "border-ink-100 bg-white dark:border-white/[0.07] dark:bg-ink-900/70")}>
                <Icon name={a.icon} size={16} className={a.severity === "critical" ? "text-rose-600" : a.severity === "warn" ? "text-amber-600" : "text-brand-600"} />
                <span className="min-w-0">
                  <span className="block max-w-[15rem] truncate text-[11.5px] font-extrabold">{t(a.titleKey)}</span>
                  <span className="tnum block text-[10.5px] font-bold text-ink-400">
                    {a.value ? (a.id === "safety" ? `${num(a.value, 1)}%` : a.id === "overlimit" || a.id === "lowstock" || a.id === "expiry" || a.id === "reorder" || a.id === "shift" || a.id === "sync" ? `${num(a.value, 0)} ${t("common.product")}` : money(a.value)) : ""} · {t("notif.fix")} ›
                  </span>
                </span>
                <Badge tone={SEVERITY_TONE[a.severity]}>{t(a.severity === "critical" ? "notif.critical" : a.severity === "warn" ? "notif.warn" : "notif.info")}</Badge>
              </Link>
            ))}
          </div>
        ) : null}

        {/* live capital equation (the shops', so not shown for one seller) */}
        {!seller ? <Card className="mt-3 overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 px-3.5 py-2.5 dark:border-white/[0.07]">
            <Icon name="layers" size={16} className="text-brand-600" />
            <h3 className="text-[13.5px] font-extrabold text-ink-900 dark:text-white">{t("dash.equation")}</h3>
            <p className="ms-auto hidden text-[11px] font-bold text-ink-400 sm:block">{t("dash.equationHint")}</p>
          </div>
          <div className="grid grid-cols-2 items-stretch gap-2 p-3 sm:grid-cols-5">
            <EqTile label={t("kpi.liquidity")} value={money(cap.liquidity)} detail={`${t("kpi.drawer")} ${money(cap.drawer)} + ${t("kpi.bank")} ${money(cap.bank)}`} sign="" tone="teal" icon="wallet" />
            <EqTile label={t("kpi.stockValue")} value={money(cap.stockValue)} detail={`${shopScope.products.length} ${t("common.product")} · ${t("rep.revenue")} ${money(cap.retailValue)}`} sign="+" tone="indigo" icon="box" />
            <EqTile label={t("kpi.receivables")} value={money(cap.receivables)} detail={`${shopScope.customers.filter((c) => c.balance > 0).length} ${t("led.customers")}`} sign="+" tone="gold" icon="users" />
            <EqTile label={t("kpi.payables")} value={money(cap.payables)} detail={`${shopScope.suppliers.filter((s) => s.balance > 0).length} ${t("led.suppliers")}`} sign="−" tone="rose" icon="truck" />
            <EqTile label={t("kpi.capital")} value={money(cap.capital)} detail={`${t("inv.margin")} ${pct(k.margin)}`} sign="=" tone="mint" icon="bank" big />
          </div>
        </Card> : null}

        {/* cash vs credit + safety */}
        <div className="mt-3 grid gap-3 lg:grid-cols-3">
          <SectionCard title={t("dash.cashVsCredit")} sub={t("rep.cashCreditRatio")} icon="percent" className="lg:col-span-2">
            <div className="space-y-4">
              <div>
                <p className="mb-1.5 text-[11px] font-extrabold text-ink-500 dark:text-ink-300">{t("rep.salesByMethod")}</p>
                <RatioBar
                  format={(v) => money(v)}
                  markerPct={scope.shop.debtSafetyRatio}
                  markerLabel={`${t("dash.safety")} ${scope.shop.debtSafetyRatio}%`}
                  segments={[
                    { label: t("pos.cash"), value: k.cashSales, color: "#14b8a6" },
                    { label: t("pos.card"), value: k.cardSales, color: "#0ea5e9" },
                    { label: t("pos.credit"), value: k.creditSales, color: "#f59e0b" },
                  ]}
                />
              </div>
              <div>
                <p className="mb-1.5 text-[11px] font-extrabold text-ink-500 dark:text-ink-300">{t("rep.purchasesByMethod")}</p>
                <RatioBar
                  format={(v) => money(v)}
                  segments={[
                    { label: t("pos.cash"), value: data.k.purchaseCash, color: "#6366f1" },
                    { label: t("led.bank"), value: data.k.purchaseBank, color: "#8b5cf6" },
                    { label: t("pos.credit"), value: data.k.purchaseCredit, color: "#ef4444" },
                  ]}
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <MiniStat label={t("kpi.cashRatio")} value={`${num(ratio.cashPct + ratio.cardPct, 0)}%`} tone="mint" />
                <MiniStat label={t("rep.creditSales")} value={`${num(ratio.creditPct, 0)}%`} tone={ratio.safetyBreached ? "rose" : "gold"} />
                <MiniStat label={t("kpi.sellThrough")} value={pct(ratio.sellThrough)} tone="teal" />
              </div>
              {ratio.safetyBreached ? (
                <p className="flex items-center gap-2 rounded-xl bg-rose-50 px-3 py-2 text-[11.5px] font-extrabold text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">
                  <Icon name="alert" size={14} /> {t("dash.safetyWarn")}
                </p>
              ) : null}
            </div>
          </SectionCard>

          <SectionCard title={t("dash.quick")} sub={t("app.specialty")} icon="sparkle">
            <div className="grid grid-cols-2 gap-2">
              {[
                { href: "/pos", icon: "cart" as const, label: t("act.newSale"), tone: "from-brand-600 to-mint-500 text-white" },
                { href: "/purchases", icon: "truck" as const, label: t("act.newPurchase"), tone: "from-indigo-600 to-indigo-400 text-white" },
                { href: "/purchases?scan=1", icon: "camera" as const, label: t("scan.short"), tone: "from-sky-600 to-sky-400 text-white" },
                { href: "/pos?free=1", icon: "cash" as const, label: t("free.sale"), tone: "from-gold-500 to-amber-300 text-ink-900" },
                { href: "/ledger", icon: "book" as const, label: t("act.collect"), tone: "from-amber-500 to-amber-300 text-ink-900" },
                { href: "/expenses", icon: "wallet" as const, label: t("act.expense"), tone: "from-rose-600 to-rose-400 text-white" },
                { href: "/inventory", icon: "box" as const, label: t("act.product"), tone: "from-ink-800 to-ink-600 text-white" },
                { href: "/staff", icon: "clock" as const, label: t("act.shift"), tone: "from-emerald-600 to-emerald-400 text-white" },
              ].map((a) => (
                <Link key={a.href + a.label} href={a.href}
                  className={cx("flex flex-col items-start gap-1.5 rounded-2xl bg-gradient-to-br p-3 text-[11.5px] font-extrabold shadow-card transition hover:-translate-y-0.5 hover:shadow-pop", a.tone)}>
                  <Icon name={a.icon} size={18} />
                  {a.label}
                </Link>
              ))}
            </div>
            <div className="mt-3 rounded-2xl border border-ink-100 p-3 dark:border-white/10">
              <p className="text-[11px] font-extrabold text-ink-500 dark:text-ink-300">{t("kpi.avgBasket")}</p>
              <p className="tnum text-lg font-extrabold text-ink-900 dark:text-white">{money(k.avgBasket)}</p>
              <Progress className="mt-2" value={Math.min(100, (k.avgBasket / Math.max(1, k.revenue)) * 100 * k.invoices)} tone="teal" />
              <p className="mt-1.5 text-[10.5px] font-bold text-ink-400">{t("rep.customersServed")}: {num(k.customersServed, 0)} · {t("kpi.invoices")}: {num(k.invoices, 0)}</p>
            </div>
          </SectionCard>
        </div>

        {/* trend + donut */}
        <div className="mt-3 grid gap-3 lg:grid-cols-3">
          <SectionCard className="lg:col-span-2" icon="chart" title={t("dash.trend")} sub={`${t("rep.range")}: ${t(`rep.${period === "today" ? "today" : period}`)}`}
            action={
              <div className="flex rounded-lg border border-ink-200 p-0.5 dark:border-white/10">
                {(["daily", "monthly"] as const).map((m) => (
                  <button key={m} onClick={() => setChartMode(m)} className={cx("rounded-md px-2 py-1 text-[10.5px] font-extrabold transition", chartMode === m ? "bg-ink-900 text-white dark:bg-white dark:text-ink-900" : "text-ink-500")}>
                    {t(m === "daily" ? "rep.daily" : "rep.monthly")}
                  </button>
                ))}
              </div>
            }>
            <TrendChart
              points={series.map((p) => ({ label: p.label, values: { sales: p.sales, profit: p.profit, credit: p.credit } }))}
              series={[
                { key: "sales", color: "#0ea5e9", label: t("dash.sales"), fill: true },
                { key: "profit", color: "#14b8a6", label: t("dash.profit"), fill: true },
                { key: "credit", color: "#f59e0b", label: t("pos.credit"), dashed: true },
              ]}
              format={(v) => money(v)}
            />
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <MiniStat label={t("rep.revenue")} value={money(k.revenue)} />
              <MiniStat label={t("rep.cogs")} value={money(k.cogs)} />
              <MiniStat label={t("rep.grossProfit")} value={money(k.grossProfit)} tone="mint" />
              <MiniStat label={t("kpi.expenses")} value={money(k.expenses)} tone="rose" />
            </div>
          </SectionCard>

          <SectionCard icon="wallet" title={t("dash.cashVsCredit")} sub={t("rep.salesByMethod")}>
            <Donut
              size={160}
              center={
                <div>
                  <p className="text-[10px] font-extrabold text-ink-400">{t("pos.total")}</p>
                  <p className="tnum text-sm font-extrabold text-ink-900 dark:text-white">{money(k.revenue)}</p>
                </div>
              }
              segments={[
                { label: t("pos.cash"), value: k.cashSales, color: "#14b8a6" },
                { label: t("pos.card"), value: k.cardSales, color: "#0ea5e9" },
                { label: t("pos.credit"), value: k.creditSales, color: "#f59e0b" },
              ]}
            />
            <div className="mt-3 space-y-2 border-t border-ink-100 pt-3 dark:border-white/[0.07]">
              <MiniRow label={t("kpi.profitMonth")} value={money(data.profitMonth)} />
              <MiniRow label={t("led.totalOwed")} value={money(cap.receivables)} tone="gold" />
              <MiniRow label={t("led.totalWeOwe")} value={money(cap.payables)} tone="rose" />
            </div>
            <div className="mt-3">
              <p className="mb-1 text-[10.5px] font-extrabold text-ink-400">{t("dash.trend")}</p>
              <Sparkline values={series.map((s) => s.sales)} width={220} height={34} />
            </div>
          </SectionCard>
        </div>

        {/* products / alerts */}
        <div className="mt-3 grid gap-3 lg:grid-cols-3">
          <SectionCard icon="flame" title={t("dash.top")} sub={t("rep.best")} className="lg:col-span-2"
            action={<Link href="/reports" className="text-[11px] font-extrabold text-brand-600 hover:underline">{t("dash.viewAll")}</Link>}>
            {data.top.length === 0 ? <EmptyState icon="chart" title={t("dash.noData")} /> : (
              <div className="space-y-2">
                {data.top.map((s, i) => {
                  const max = data.top[0].soldValue || 1;
                  return (
                    <div key={s.product.id} className="flex items-center gap-2.5">
                      <span className="tnum grid size-6 shrink-0 place-items-center rounded-lg bg-ink-100 text-[11px] font-extrabold text-ink-500 dark:bg-white/10">{i + 1}</span>
                      <span className="grid size-9 shrink-0 place-items-center rounded-xl text-lg" style={{ background: `${s.product.color}1f` }}>{s.product.emoji}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12.5px] font-extrabold text-ink-900 dark:text-white">{s.product.name}</span>
                        <span className="tnum block text-[10.5px] font-bold text-ink-400">
                          {num(s.soldQty, 2)} {unitSymbol(s.product.baseUnit)} · {t("kpi.sellThrough")} {pct(s.sellThrough)} · {t("rep.grossProfit")} {money(s.profit)}{tagShops ? ` · ${shopName(s.product.shopId)}` : ""}
                        </span>
                        <Progress className="mt-1" height={5} value={(s.soldValue / max) * 100} tone={i === 0 ? "mint" : "teal"} />
                      </span>
                      <span className="tnum shrink-0 text-[12.5px] font-extrabold text-ink-900 dark:text-white">{money(s.soldValue)}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </SectionCard>

          <SectionCard icon="alert" title={t("dash.lowStock")} sub={`${data.low.length} · ${t("inv.stockAlert")}`}
            action={<Link href="/inventory" className="text-[11px] font-extrabold text-brand-600 hover:underline">{t("dash.viewAll")}</Link>}>
            <div className="space-y-1.5">
              {data.low.length === 0 ? <p className="py-6 text-center text-[11px] font-bold text-ink-400">{t("led.noDebt")}</p> : null}
              {data.low.map((p) => (
                <div key={p.id} className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/60 p-2 dark:border-amber-500/20 dark:bg-amber-500/[0.07]">
                  <span className="text-lg">{p.emoji}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12px] font-extrabold text-ink-800 dark:text-ink-100">{p.name}</span>
                    <span className="tnum block text-[10px] font-bold text-amber-700 dark:text-amber-300">
                      {num(p.stock, 2)} / {num(p.minStock, 0)} {unitSymbol(p.baseUnit)}{tagShops ? ` · ${shopName(p.shopId)}` : ""}
                    </span>
                  </span>
                  <Badge tone="amber">{t("inv.lowStock")}</Badge>
                </div>
              ))}
            </div>
          </SectionCard>
        </div>

        <div className="mt-3 grid gap-3 lg:grid-cols-3">
          <SectionCard icon="calendar" title={t("dash.expiry")} sub={t("inv.expiry")}>
            <div className="space-y-1.5">
              {data.exp.length === 0 ? <p className="py-6 text-center text-[11px] font-bold text-ink-400">{t("common.noResults")}</p> : null}
              {data.exp.map((e) => (
                <div key={e.product.id} className="flex items-center gap-2 rounded-xl border border-ink-100 p-2 dark:border-white/10">
                  <span className="text-lg">{e.product.emoji}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12px] font-extrabold">{e.product.name}</span>
                    <span className="tnum block text-[10px] font-bold text-ink-400">{date(e.product.expiryDate ?? "")}{tagShops ? ` · ${shopName(e.product.shopId)}` : ""}</span>
                  </span>
                  <Badge tone={e.daysLeft < 0 ? "rose" : e.daysLeft < 10 ? "amber" : "slate"}>
                    {e.daysLeft < 0 ? t("inv.expired") : `${num(e.daysLeft, 0)} ${t("common.days")}`}
                  </Badge>
                </div>
              ))}
            </div>
          </SectionCard>

          <SectionCard icon="box" title={t("dash.dead")} sub={`${t("rep.worst")} · ${money(data.dead.reduce((a, d) => a + d.stockValue, 0))}`}>
            <div className="space-y-1.5">
              {data.dead.length === 0 ? <p className="py-6 text-center text-[11px] font-bold text-ink-400">{t("common.noResults")}</p> : null}
              {data.dead.map((d) => (
                <div key={d.product.id} className="flex items-center gap-2 rounded-xl bg-ink-50 p-2 dark:bg-white/[0.04]">
                  <span className="text-lg">{d.product.emoji}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12px] font-extrabold">{d.product.name}</span>
                    <span className="tnum block text-[10px] font-bold text-ink-400">{num(d.product.stock, 2)} {unitSymbol(d.product.baseUnit)}{tagShops ? ` · ${shopName(d.product.shopId)}` : ""}</span>
                  </span>
                  <span className="tnum text-[11.5px] font-extrabold text-rose-600">{money(d.stockValue)}</span>
                </div>
              ))}
            </div>
          </SectionCard>

          <SectionCard icon="users" title={t("staff.performance")} sub={t("staff.sellThrough")}
            action={<Link href="/staff" className="text-[11px] font-extrabold text-brand-600 hover:underline">{t("dash.viewAll")}</Link>}>
            <div className="space-y-2">
              {data.staff.length === 0 ? <p className="py-6 text-center text-[11px] font-bold text-ink-400">{t("dash.noData")}</p> : null}
              {data.staff.map((s) => (
                <div key={s.id} className="flex items-center gap-2">
                  <span className="grid size-8 shrink-0 place-items-center rounded-xl text-base" style={{ background: `${s.color}22` }}>{s.emoji ?? "👤"}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12px] font-extrabold">{staffLabel(s.name, t("wk.owner"))}</span>
                    <span className="tnum block text-[10px] font-bold text-ink-400">
                      {num(s.invoices, 0)} {t("kpi.invoices")} · {t("pos.credit")} {pct(s.soldCredit / Math.max(1, s.soldCash + s.soldCard + s.soldCredit))}
                    </span>
                  </span>
                  <span className="tnum text-[12px] font-extrabold text-emerald-600 dark:text-emerald-400">{money(s.soldCash + s.soldCard + s.soldCredit)}</span>
                </div>
              ))}
            </div>
          </SectionCard>
        </div>

        {/* activity + monthly bars */}
        <div className="mt-3 grid gap-3 lg:grid-cols-3">
          <SectionCard icon="clock" title={t("dash.recent")} sub={t("audit.title")} className="lg:col-span-2"
            action={<Link href="/audit" className="text-[11px] font-extrabold text-brand-600 hover:underline">{t("dash.viewAll")}</Link>}>
            <div className="divide-y divide-ink-100 dark:divide-white/[0.06]">
              {data.recent.map((r) => (
                <button key={r.id} onClick={() => {
                  if (r.kind !== "sale") return;
                  if (r.shopId && r.shopId !== snap.shop.id) setShopId(r.shopId);
                  setInvoiceId(r.id);
                }}
                  className={cx("flex w-full items-center gap-2.5 py-2 text-start transition", r.kind === "sale" && "hover:bg-brand-50/60 dark:hover:bg-white/[0.03] rounded-xl px-1 -mx-1")}>
                  <span className={cx("grid size-8 shrink-0 place-items-center rounded-xl",
                    r.tone === "mint" ? "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15" :
                    r.tone === "amber" ? "bg-amber-50 text-amber-600 dark:bg-amber-500/15" : "bg-brand-50 text-brand-600 dark:bg-brand-500/15")}>
                    <Icon name={r.icon} size={15} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12.5px] font-extrabold text-ink-900 dark:text-white">{r.title}</span>
                    <span className="block truncate text-[10.5px] font-bold text-ink-400">{r.sub} · {date(r.at, "datetime")}{tagShops ? ` · ${shopName(r.shopId)}` : ""}</span>
                  </span>
                  <span className="tnum shrink-0 text-[12.5px] font-extrabold">{money(r.value)}</span>
                  {r.kind === "sale" ? <Icon name="chevronLeft" size={14} className="shrink-0 text-ink-300 rtl:rotate-0 ltr:rotate-180" /> : null}
                </button>
              ))}
            </div>
          </SectionCard>

          <SectionCard icon="chart" title={t("rep.monthly")} sub={t("rep.revenue")}>
            <BarChart
              items={data.months.map((m) => ({ label: m.label, value: m.sales }))}
              compare={data.months.map((m) => m.purchases)}
              compareLabel={t("nav.purchases")}
              format={(v) => money(v)}
              height={170}
            />
          </SectionCard>
        </div>

        <InvoiceSheet saleId={invoiceId} onClose={() => setInvoiceId(null)} />
        <ZReport open={zOpen} onClose={() => setZOpen(false)} />

        <p className="mt-4 text-center text-[10.5px] font-bold text-ink-400" onClick={() => notify(t("app.free"))}>
          Tahiro POS · {t("app.specialty")} · {t("app.free")}
        </p>
      </PageBody>
    </div>
  );
}

/**
 * The period against the one before it and against the same period a month earlier (30 days: a
 * year earlier): sales, purchases and profit over each window, money and capital at its end.
 */
function CompareCard({ cmp, className }: { cmp: Comparison; className?: string }) {
  const { t, money, date, num } = useI18n();
  const heads = cmp.period === "today" ? ["cmp.h.yesterday", "cmp.h.monthDay"] : cmp.period === "week" ? ["cmp.h.prevWeek", "cmp.h.monthWeek"] : ["cmp.h.prev30", "cmp.h.year"];
  const iso = (ms: number) => new Date(ms).toISOString();
  const day = (ms: number) => date(iso(ms));
  // a window's last moment is just before its end (the current one ends at midnight)
  const span = (r: { from: number; to: number }) => (cmp.period === "today" ? day(r.from) : `${day(r.from)} – ${day(r.to - 1)}`);
  const until = date(iso(cmp.now), "time");
  const curHead = t(cmp.period === "today" ? "cmp.h.today" : cmp.period === "week" ? "cmp.h.week" : "cmp.h.month");
  const toneOf = (p: number | null, good: boolean | null) => {
    const up = p !== null && p > 0.05, down = p !== null && p < -0.05;
    return p === null ? "text-ink-400" : !up && !down ? "text-ink-500 dark:text-ink-300"
      : good === null ? "text-indigo-600 dark:text-indigo-300" : up === good ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400";
  };
  const pctText = (p: number | null) => (p === null ? t("cmp.new") : `${p > 0.05 ? "▲" : p < -0.05 ? "▼" : "•"} ${num(Math.abs(p), 1)}%`);
  // purchases going up is neither good nor bad by itself
  const goodOf = (key: string) => (key === "purchases" ? null : true);
  return (
    <SectionCard className={className} icon="trend" title={t("cmp.title")}
      sub={t(cmp.period === "today" ? "cmp.sub.today" : cmp.period === "week" ? "cmp.sub.week" : "cmp.sub.month", { h: until })}>
      {/* phone: one block per figure, the two comparisons side by side */}
      <ul className="divide-y divide-ink-100 dark:divide-white/[0.06] sm:hidden">
        {cmp.rows.map((r) => (
          <li key={r.key} className="px-3 py-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-[12.5px] font-extrabold text-ink-800 dark:text-ink-100">
                {t(`cmp.${r.key}`)} <span className="text-[10px] font-bold text-ink-400">{t(r.point ? "cmp.atEnd" : "cmp.inPeriod")}</span>
              </p>
              <p className="tnum text-[13.5px] font-extrabold text-ink-900 dark:text-white">{money(r.now)}</p>
            </div>
            <div className="mt-1.5 grid grid-cols-2 gap-1.5">
              {([[heads[0], r.prev, r.pct], [heads[1], r.prevB, r.pctB]] as const).map(([h, v, p]) => (
                <div key={h} className="rounded-xl bg-ink-50 px-2 py-1.5 dark:bg-white/[0.04]">
                  <p className="truncate text-[9.5px] font-extrabold text-ink-400">{t(h)}</p>
                  <p className="tnum truncate text-[11px] font-bold text-ink-600 dark:text-ink-300">{money(v)}</p>
                  <p className={cx("tnum text-[12px] font-extrabold", toneOf(p, goodOf(r.key)))}>{pctText(p)}</p>
                </div>
              ))}
            </div>
          </li>
        ))}
      </ul>
      {/* wider screens: a table */}
      <div className="thin-scroll hidden overflow-x-auto sm:block">
        <table className="w-full text-[12px]">
          <thead>
            <tr className="text-[10.5px] font-extrabold text-ink-400">
              <th className="px-3 py-2 text-start" />
              <th className="px-2 py-2 text-end">{curHead}<span className="tnum block font-bold">{span(cmp.cur)}</span></th>
              <th className="px-2 py-2 text-end">{t(heads[0])}<span className="tnum block font-bold">{span(cmp.prev)}</span></th>
              <th className="px-3 py-2 text-end">{t(heads[1])}<span className="tnum block font-bold">{span(cmp.prevB)}</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100 dark:divide-white/[0.06]">
            {cmp.rows.map((r) => (
              <tr key={r.key}>
                <td className="px-3 py-2">
                  <p className="text-[12.5px] font-extrabold text-ink-800 dark:text-ink-100">{t(`cmp.${r.key}`)}</p>
                  <p className="text-[10px] font-bold text-ink-400">{t(r.point ? "cmp.atEnd" : "cmp.inPeriod")}</p>
                </td>
                <td className="tnum px-2 py-2 text-end text-[13px] font-extrabold text-ink-900 dark:text-white">{money(r.now)}</td>
                {([[r.prev, r.pct], [r.prevB, r.pctB]] as const).map(([v, p], i) => (
                  <td key={i} className={cx("py-2 text-end", i ? "px-3" : "px-2")}>
                    <p className="tnum text-[11.5px] font-bold text-ink-500 dark:text-ink-300">{money(v)}</p>
                    <p className={cx("tnum text-[12px] font-extrabold", toneOf(p, goodOf(r.key)))}>{pctText(p)}</p>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </SectionCard>
  );
}

/**
 * Sales or purchases of the period: the total, then how it was paid (cash, card / bank, credit)
 * as a bar and as amounts. Opens the sales or purchases page.
 */
function FlowTile({ icon, tone, label, total, count, parts, href }: {
  icon: "cart" | "truck"; tone: "sky" | "indigo"; label: string; total: number; count: number; href: string;
  parts: { label: string; value: number; color: string; optional?: boolean }[];
}) {
  const { t, money, num } = useI18n();
  const shown = parts.filter((x) => !x.optional || Math.abs(x.value) > 0.004);
  const sumAbs = shown.reduce((a, x) => a + Math.max(0, x.value), 0);
  const tones = {
    sky: "from-sky-500/15 to-sky-500/5 text-sky-700 dark:text-sky-300",
    indigo: "from-indigo-500/15 to-indigo-500/5 text-indigo-700 dark:text-indigo-300",
  };
  return (
    <Link href={href}
      className="group relative block overflow-hidden rounded-2xl border border-ink-100 bg-white p-3.5 text-start shadow-card transition hover:-translate-y-0.5 hover:shadow-pop dark:border-white/[0.07] dark:bg-ink-900/70">
      <div className={cx("absolute inset-x-0 top-0 h-16 bg-gradient-to-b opacity-70", tones[tone])} />
      <div className="relative flex items-start justify-between gap-2">
        <span className={cx("grid size-11 place-items-center rounded-xl bg-white/80 shadow-sm dark:bg-ink-900/80", tones[tone])}>
          <Icon name={icon} size={22} />
        </span>
        <span className="tnum rounded-lg bg-white/80 px-1.5 py-0.5 text-[11px] font-bold text-ink-500 dark:bg-ink-900/80 dark:text-ink-300">{t("dash.invoicesN", { n: num(count, 0) })}</span>
      </div>
      <p className="relative mt-2.5 truncate text-[11px] font-bold tracking-wide text-ink-500 dark:text-ink-300">{label}</p>
      <p className="relative tnum mt-0.5 text-2xl font-extrabold text-ink-900 sm:text-3xl dark:text-white">{money(total)}</p>
      <div className="relative mt-2 flex h-1.5 w-full overflow-hidden rounded-full bg-ink-100 dark:bg-white/10" aria-hidden>
        {sumAbs > 0 ? shown.map((x) => (x.value > 0 ? <span key={x.label} style={{ width: `${(x.value / sumAbs) * 100}%`, background: x.color }} /> : null)) : null}
      </div>
      <div className="relative mt-1.5 space-y-0.5">
        {shown.map((x) => (
          <p key={x.label} className="flex items-center gap-1.5 text-[11.5px]">
            <span className="size-2 shrink-0 rounded-full" style={{ background: x.color }} />
            <span className="min-w-0 flex-1 truncate font-bold text-ink-500 dark:text-ink-300">{x.label}</span>
            <span className="tnum shrink-0 font-extrabold text-ink-900 dark:text-white">{money(x.value)}</span>
          </p>
        ))}
      </div>
    </Link>
  );
}

function EqTile({ label, value, detail, sign, tone, icon, big }: { label: string; value: string; detail: string; sign: string; tone: string; icon: "wallet" | "box" | "users" | "truck" | "bank"; big?: boolean }) {
  const tones: Record<string, string> = {
    teal: "border-brand-200 bg-brand-50/70 text-brand-800 dark:border-brand-500/25 dark:bg-brand-500/10 dark:text-brand-200",
    indigo: "border-indigo-200 bg-indigo-50/70 text-indigo-800 dark:border-indigo-500/25 dark:bg-indigo-500/10 dark:text-indigo-200",
    gold: "border-amber-200 bg-amber-50/70 text-amber-800 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-200",
    rose: "border-rose-200 bg-rose-50/70 text-rose-800 dark:border-rose-500/25 dark:bg-rose-500/10 dark:text-rose-200",
    mint: "border-emerald-300 bg-gradient-to-br from-emerald-500 to-mint-400 text-white",
  };
  return (
    <div className={cx("relative flex items-center gap-2 rounded-2xl border p-2.5", tones[tone], big && "col-span-2 sm:col-span-1")}>
      {sign ? <span className="absolute -start-2 top-1/2 hidden -translate-y-1/2 text-lg font-black text-ink-300 sm:block">{sign}</span> : null}
      <Icon name={icon} size={18} className="shrink-0 opacity-80" />
      <div className="min-w-0">
        <p className="truncate text-[10px] font-extrabold tracking-wide uppercase opacity-75">{label}</p>
        <p className={cx("tnum amount font-extrabold leading-tight", big ? "text-base sm:text-lg" : "text-[13px]")}>{value}</p>
        <p className="truncate text-[9.5px] font-bold opacity-60">{detail}</p>
      </div>
    </div>
  );
}

function MiniStat({ label, value, tone }: { label: string; value: string; tone?: "mint" | "rose" | "gold" | "teal" }) {
  return (
    <div className={cx("rounded-xl border p-2",
      tone === "mint" ? "border-emerald-200 bg-emerald-50/60 dark:border-emerald-500/20 dark:bg-emerald-500/10" :
      tone === "rose" ? "border-rose-200 bg-rose-50/60 dark:border-rose-500/20 dark:bg-rose-500/10" :
      tone === "gold" ? "border-amber-200 bg-amber-50/60 dark:border-amber-500/20 dark:bg-amber-500/10" : "border-ink-100 bg-ink-50/60 dark:border-white/10 dark:bg-white/[0.04]")}>
      <p className="truncate text-[10px] font-extrabold text-ink-500 dark:text-ink-300">{label}</p>
      <p className="tnum amount text-[14px] font-extrabold leading-tight text-ink-900 dark:text-white">{value}</p>
    </div>
  );
}

function MiniRow({ label, value, tone }: { label: string; value: string; tone?: "gold" | "rose" | "mint" }) {
  return (
    <div className="flex items-center justify-between gap-2 text-[12px]">
      <span className="font-bold text-ink-500 dark:text-ink-300">{label}</span>
      <span className={cx("tnum font-extrabold", tone === "gold" ? "text-amber-600" : tone === "rose" ? "text-rose-600" : tone === "mint" ? "text-emerald-600" : "text-ink-900 dark:text-white")}>{value}</span>
    </div>
  );
}


function WorkerHome({ name, can }: { name: string; can: (p: "canPurchase" | "canManageDebt" | "canManageStock" | "canExpense") => boolean }) {
  const { t, date } = useI18n();
  const { snap } = useStore();
  const links: { href: string; icon: "cart" | "receipt" | "truck" | "book" | "box" | "wallet" | "camera"; label: string; show: boolean }[] = [
    { href: "/pos", icon: "cart", label: t("nav.pos"), show: true },
    { href: "/sales", icon: "receipt", label: t("dash.sales"), show: true },
    { href: "/purchases", icon: "truck", label: t("nav.purchases"), show: can("canPurchase") },
    { href: "/purchases?scan=1", icon: "camera", label: t("scan.short"), show: can("canPurchase") },
    { href: "/ledger", icon: "book", label: t("nav.ledger"), show: can("canManageDebt") },
    { href: "/inventory", icon: "box", label: t("nav.inventory"), show: can("canManageStock") },
    { href: "/expenses", icon: "wallet", label: t("nav.expenses"), show: can("canExpense") },
  ];
  return (
    <div className="flex h-full flex-col">
      <PageHead icon="dashboard" title={`${t("wk.hello")} ${name}`} sub={`${snap?.shop.name ?? ""} · ${date(new Date().toISOString(), "full")}`}
        actions={<Link href="/pos"><Button size="sm" icon="cart">{t("act.newSale")}</Button></Link>} />
      <PageBody>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {links.filter((l) => l.show).map((l) => (
            <Link key={l.href} href={l.href} className="flex flex-col items-center gap-1.5 rounded-2xl border border-ink-100 bg-white p-4 text-center shadow-card transition hover:border-brand-400 dark:border-white/[0.07] dark:bg-ink-900/70">
              <Icon name={l.icon} size={22} className="text-brand-600 dark:text-brand-300" />
              <span className="text-[12px] font-extrabold">{l.label}</span>
            </Link>
          ))}
        </div>
        <SummaryPanel className="mt-3" />
      </PageBody>
    </div>
  );
}
