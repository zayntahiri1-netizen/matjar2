import type { Snapshot, Sale, Product, Customer, Supplier } from "@/lib/types";

/** Catalogue bucket that holds "open amount" items (free price, no pre-existing product). */
export const OPEN_CATEGORY_ID = "cat-open-items";
export const OPEN_CATEGORY_NAME = "أصناف حرة · Open items";
import { unitDef } from "@/lib/units";

export const DAY = 86400000;
export const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
export const ts = (iso: string) => new Date(iso).getTime();

export type Range = { from: number; to: number; label: string };

export function rangeFor(kind: "today" | "week" | "month" | "year" | "all"): Range {
  const now = new Date();
  const todayStart = startOfDay(now);
  switch (kind) {
    case "today":
      return { from: todayStart, to: todayStart + DAY, label: "today" };
    case "week":
      return { from: todayStart - 6 * DAY, to: todayStart + DAY, label: "week" };
    case "month":
      return { from: todayStart - 29 * DAY, to: todayStart + DAY, label: "month" };
    case "year":
      return { from: new Date(now.getFullYear(), 0, 1).getTime(), to: todayStart + DAY, label: "year" };
    default:
      return { from: 0, to: Number.MAX_SAFE_INTEGER, label: "all" };
  }
}

export const inRange = (s: { createdAt: string; status?: string | null }, r: Range) => {
  const t = ts(s.createdAt);
  return t >= r.from && t < r.to && s.status !== "void";
};

/* ─────────────────────────── Money engine ─────────────────────────── */

export type KPIs = {
  revenue: number; cogs: number; grossProfit: number; expenses: number; netProfit: number;
  invoices: number; avgBasket: number; cashSales: number; cardSales: number; creditSales: number;
  purchases: number; purchaseCash: number; purchaseBank: number; purchaseCredit: number;
  customersServed: number; collected: number; paidOut: number; margin: number;
};

export function kpis(snap: Snapshot, r: Range): KPIs {
  const sales = snap.sales.filter((s) => inRange(s, r));
  const saleIds = new Set(sales.map((s) => s.id));
  const items = snap.saleItems.filter((i) => saleIds.has(i.saleId));
  const revenue = sales.reduce((a, s) => a + s.total, 0);
  const cogs = items.reduce((a, i) => a + i.qty * i.cost, 0);
  const grossProfit = revenue - cogs;
  const expenses = snap.expenses.filter((e) => inRange(e, r)).reduce((a, e) => a + e.amount, 0);
  const purs = snap.purchases.filter((p) => inRange(p, r));
  const payments = snap.payments.filter((p) => inRange(p, r));
  const cashSales = sales.reduce((a, s) => a + s.paidCash, 0);
  const cardSales = sales.reduce((a, s) => a + s.paidCard, 0);
  const creditSales = sales.reduce((a, s) => a + s.paidCredit, 0);
  return {
    revenue: round2(revenue), cogs: round2(cogs), grossProfit: round2(grossProfit),
    expenses: round2(expenses), netProfit: round2(grossProfit - expenses),
    invoices: sales.length, avgBasket: sales.length ? round2(revenue / sales.length) : 0,
    cashSales: round2(cashSales), cardSales: round2(cardSales), creditSales: round2(creditSales),
    purchases: round2(purs.reduce((a, p) => a + p.total, 0)),
    purchaseCash: round2(purs.reduce((a, p) => a + p.paidCash, 0)),
    purchaseBank: round2(purs.reduce((a, p) => a + p.paidBank, 0)),
    purchaseCredit: round2(purs.reduce((a, p) => a + p.paidCredit, 0)),
    customersServed: new Set(sales.map((s) => s.customerId ?? `walk-${s.id}`)).size,
    collected: round2(payments.filter((p) => p.direction === "in").reduce((a, p) => a + p.amount, 0)),
    paidOut: round2(payments.filter((p) => p.direction === "out").reduce((a, p) => a + p.amount, 0)),
    margin: revenue > 0 ? grossProfit / revenue : 0,
  };
}

/**
 * THE live capital equation:
 * Capital = Liquidity (drawer + bank) + Stock at cost + Receivables − Payables
 */
export type Capital = {
  drawer: number; bank: number; liquidity: number; stockValue: number;
  receivables: number; payables: number; netDebt: number; capital: number; retailValue: number;
};

export function capital(snap: Snapshot): Capital {
  const s = snap.shop;
  const drawer =
    s.openingCash +
    snap.sales.filter((x) => x.status !== "void").reduce((a, x) => a + x.paidCash, 0) -
    snap.purchases.reduce((a, x) => a + x.paidCash, 0) -
    snap.expenses.filter((e) => e.method === "cash").reduce((a, e) => a + e.amount, 0) +
    snap.payments.filter((p) => p.direction === "in" && p.method === "cash").reduce((a, p) => a + p.amount, 0) -
    snap.payments.filter((p) => p.direction === "out" && p.method === "cash").reduce((a, p) => a + p.amount, 0);
  const bank =
    s.bankCash +
    snap.sales.filter((x) => x.status !== "void").reduce((a, x) => a + x.paidCard, 0) -
    snap.purchases.reduce((a, x) => a + x.paidBank, 0) -
    snap.expenses.filter((e) => e.method === "bank").reduce((a, e) => a + e.amount, 0) +
    snap.payments.filter((p) => p.direction === "in" && p.method === "bank").reduce((a, p) => a + p.amount, 0) -
    snap.payments.filter((p) => p.direction === "out" && p.method === "bank").reduce((a, p) => a + p.amount, 0);
  const stockValue = snap.products.reduce((a, p) => a + Math.max(0, p.stock) * p.costPrice, 0);
  const retailValue = snap.products.reduce((a, p) => a + Math.max(0, p.stock) * p.sellPrice, 0);
  const receivables = snap.customers.reduce((a, c) => a + Math.max(0, c.balance), 0);
  const payables = snap.suppliers.reduce((a, x) => a + Math.max(0, x.balance), 0);
  const liquidity = drawer + bank;
  return {
    drawer: round2(drawer), bank: round2(bank), liquidity: round2(liquidity),
    stockValue: round2(stockValue), receivables: round2(receivables), payables: round2(payables),
    netDebt: round2(receivables - payables), capital: round2(liquidity + stockValue + receivables - payables),
    retailValue: round2(retailValue),
  };
}

export type Ratios = { cashPct: number; cardPct: number; creditPct: number; purchaseCashPct: number; purchaseCreditPct: number; sellThrough: number; safetyBreached: boolean };

export function ratios(snap: Snapshot, r: Range): Ratios {
  const k = kpis(snap, r);
  const base = k.cashSales + k.cardSales + k.creditSales || 1;
  const pbase = k.purchaseCash + k.purchaseBank + k.purchaseCredit || 1;
  const sold = snap.saleItems.filter((i) => {
    const s = snap.sales.find((x) => x.id === i.saleId);
    return s && inRange(s, r);
  }).reduce((a, i) => a + i.qty, 0);
  const bought = snap.purchaseItems.filter((i) => {
    const p = snap.purchases.find((x) => x.id === i.purchaseId);
    return p && inRange(p, r);
  }).reduce((a, i) => a + i.qty, 0);
  const creditPct = (k.creditSales / base) * 100;
  return {
    cashPct: (k.cashSales / base) * 100,
    cardPct: (k.cardSales / base) * 100,
    creditPct,
    purchaseCashPct: ((k.purchaseCash + k.purchaseBank) / pbase) * 100,
    purchaseCreditPct: (k.purchaseCredit / pbase) * 100,
    sellThrough: bought > 0 ? sold / bought : 0,
    safetyBreached: creditPct > snap.shop.debtSafetyRatio,
  };
}

/* ─────────────────────────── Series & rankings ─────────────────────────── */

export type Point = { date: string; label: string; sales: number; profit: number; cash: number; credit: number; purchases: number };

export function dailySeries(snap: Snapshot, days: number): Point[] {
  const out: Point[] = [];
  const today = startOfDay(new Date());
  for (let i = days - 1; i >= 0; i--) {
    const from = today - i * DAY;
    const r: Range = { from, to: from + DAY, label: "" };
    const sales = snap.sales.filter((s) => inRange(s, r));
    const ids = new Set(sales.map((s) => s.id));
    const items = snap.saleItems.filter((x) => ids.has(x.saleId));
    const cogs = items.reduce((a, x) => a + x.qty * x.cost, 0);
    const d = new Date(from);
    out.push({
      date: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`,
      label: `${d.getDate()}/${d.getMonth() + 1}`,
      sales: round2(sales.reduce((a, s) => a + s.total, 0)),
      profit: round2(sales.reduce((a, s) => a + s.total, 0) - cogs),
      cash: round2(sales.reduce((a, s) => a + s.paidCash + s.paidCard, 0)),
      credit: round2(sales.reduce((a, s) => a + s.paidCredit, 0)),
      purchases: round2(snap.purchases.filter((p) => inRange(p, r)).reduce((a, p) => a + p.total, 0)),
    });
  }
  return out;
}

export function monthlySeries(snap: Snapshot, months = 6): Point[] {
  const out: Point[] = [];
  const now = new Date();
  for (let i = months - 1; i >= 0; i--) {
    const from = new Date(now.getFullYear(), now.getMonth() - i, 1).getTime();
    const to = new Date(now.getFullYear(), now.getMonth() - i + 1, 1).getTime();
    const r: Range = { from, to, label: "" };
    const sales = snap.sales.filter((s) => inRange(s, r));
    const ids = new Set(sales.map((s) => s.id));
    const cogs = snap.saleItems.filter((x) => ids.has(x.saleId)).reduce((a, x) => a + x.qty * x.cost, 0);
    out.push({
      date: new Date(from).toISOString().slice(0, 7),
      label: new Intl.DateTimeFormat("en", { month: "short" }).format(new Date(from)),
      sales: round2(sales.reduce((a, s) => a + s.total, 0)),
      profit: round2(sales.reduce((a, s) => a + s.total, 0) - cogs),
      cash: round2(sales.reduce((a, s) => a + s.paidCash + s.paidCard, 0)),
      credit: round2(sales.reduce((a, s) => a + s.paidCredit, 0)),
      purchases: round2(snap.purchases.filter((p) => inRange(p, r)).reduce((a, p) => a + p.total, 0)),
    });
  }
  return out;
}

export type ProductStat = {
  product: Product; soldQty: number; soldValue: number; profit: number; purchasedQty: number;
  purchasedValue: number; sellThrough: number; stockValue: number; days: number;
};

export function productStats(snap: Snapshot, r: Range): ProductStat[] {
  const salesIds = new Set(snap.sales.filter((s) => inRange(s, r)).map((s) => s.id));
  const purIds = new Set(snap.purchases.filter((p) => inRange(p, r)).map((p) => p.id));
  const map = new Map<string, ProductStat>();
  for (const p of snap.products) {
    map.set(p.id, { product: p, soldQty: 0, soldValue: 0, profit: 0, purchasedQty: 0, purchasedValue: 0, sellThrough: 0, stockValue: round2(p.stock * p.costPrice), days: 0 });
  }
  for (const i of snap.saleItems) {
    if (!salesIds.has(i.saleId)) continue;
    const st = map.get(i.productId);
    if (!st) continue;
    st.soldQty += i.qty;
    st.soldValue += i.total;
    st.profit += i.total - i.qty * i.cost;
  }
  for (const i of snap.purchaseItems) {
    if (!purIds.has(i.purchaseId)) continue;
    const st = map.get(i.productId);
    if (!st) continue;
    st.purchasedQty += i.qty;
    st.purchasedValue += i.total;
  }
  const spanDays = Math.max(1, (r.to - r.from) / DAY);
  for (const st of map.values()) {
    st.sellThrough = st.purchasedQty > 0 ? st.soldQty / st.purchasedQty : st.soldQty > 0 ? 1 : 0;
    st.days = st.soldQty > 0 ? Math.round(st.product.stock / (st.soldQty / spanDays)) : 999;
    st.soldQty = round3(st.soldQty); st.purchasedQty = round3(st.purchasedQty);
    st.soldValue = round2(st.soldValue); st.profit = round2(st.profit); st.purchasedValue = round2(st.purchasedValue);
  }
  return [...map.values()];
}

export function lowStock(snap: Snapshot): Product[] {
  // "open items" (free-price services) are not stock-managed, so they never trigger alerts
  return snap.products.filter((p) => p.active && p.categoryId !== OPEN_CATEGORY_ID && p.stock <= p.minStock);
}
export function expirySoon(snap: Snapshot, days = 30): { product: Product; daysLeft: number }[] {
  return snap.products
    .filter((p) => p.trackExpiry && p.expiryDate)
    .map((p) => ({ product: p, daysLeft: Math.ceil((ts(p.expiryDate!) - Date.now()) / DAY) }))
    .filter((x) => x.daysLeft <= days)
    .sort((a, b) => a.daysLeft - b.daysLeft);
}
export function deadStock(snap: Snapshot, days = 30): ProductStat[] {
  const r = { from: Date.now() - days * DAY, to: Date.now() + DAY, label: "" };
  return productStats(snap, r)
    .filter((s) => s.soldQty === 0 && s.product.stock > 0 && s.product.categoryId !== OPEN_CATEGORY_ID)
    .sort((a, b) => b.stockValue - a.stockValue);
}

/* ─────────────────────────── Staff performance ─────────────────────────── */

export type StaffStat = {
  id: string; name: string; role: string; color: string; emoji: string | null;
  soldCash: number; soldCard: number; soldCredit: number; invoices: number; avgBasket: number;
  profitGenerated: number; purchasedAmount: number; purchaseInvoices: number;
  commission: number; productsSold: { name: string; qty: number; unit: string; total: number; profit: number }[];
  productsBought: { name: string; qty: number; unit: string; total: number }[];
  sellThrough: number;
};

export function staffStats(snap: Snapshot, r: Range): StaffStat[] {
  const sales = snap.sales.filter((s) => inRange(s, r));
  const purs = snap.purchases.filter((p) => inRange(p, r));
  const items = snap.saleItems.filter((i) => sales.some((s) => s.id === i.saleId));
  const pitems = snap.purchaseItems.filter((i) => purs.some((p) => p.id === i.purchaseId));
  return snap.staff.map((m) => {
    const ms = sales.filter((s) => s.staffId === m.id);
    const mp = purs.filter((p) => p.staffId === m.id);
    const mi = items.filter((i) => ms.some((s) => s.id === i.saleId));
    const mpi = pitems.filter((i) => mp.some((p) => p.id === i.purchaseId));
    const byProduct = new Map<string, { name: string; qty: number; unit: string; total: number; profit: number }>();
    for (const i of mi) {
      const cur = byProduct.get(i.productId) ?? { name: i.name, qty: 0, unit: i.unit, total: 0, profit: 0 };
      cur.qty += i.qty; cur.total += i.total; cur.profit += i.total - i.qty * i.cost;
      byProduct.set(i.productId, cur);
    }
    const byBought = new Map<string, { name: string; qty: number; unit: string; total: number }>();
    for (const i of mpi) {
      const cur = byBought.get(i.productId) ?? { name: i.name, qty: 0, unit: i.unit, total: 0 };
      cur.qty += i.qty; cur.total += i.total;
      byBought.set(i.productId, cur);
    }
    const soldQty = mi.reduce((a, i) => a + i.qty, 0);
    const boughtQty = mpi.reduce((a, i) => a + i.qty, 0);
    const soldTotal = ms.reduce((a, s) => a + s.total, 0);
    return {
      id: m.id, name: m.name, role: m.role, color: m.color, emoji: m.emoji,
      soldCash: round2(ms.reduce((a, s) => a + s.paidCash, 0)),
      soldCard: round2(ms.reduce((a, s) => a + s.paidCard, 0)),
      soldCredit: round2(ms.reduce((a, s) => a + s.paidCredit, 0)),
      invoices: ms.length,
      avgBasket: ms.length ? round2(soldTotal / ms.length) : 0,
      profitGenerated: round2(mi.reduce((a, i) => a + (i.total - i.qty * i.cost), 0)),
      purchasedAmount: round2(mp.reduce((a, p) => a + p.total, 0)),
      purchaseInvoices: mp.length,
      commission: round2((soldTotal * m.commissionPct) / 100),
      productsSold: [...byProduct.values()].map((x) => ({ ...x, qty: round3(x.qty), total: round2(x.total), profit: round2(x.profit) })).sort((a, b) => b.total - a.total),
      productsBought: [...byBought.values()].map((x) => ({ ...x, qty: round3(x.qty), total: round2(x.total) })).sort((a, b) => b.total - a.total),
      sellThrough: boughtQty > 0 ? soldQty / boughtQty : 0,
    };
  });
}

/** Shift close: expected drawer vs actual counted cash. */
export function shiftExpectation(snap: Snapshot, staffId: string, openedAt: string, openingCash: number) {
  const from = ts(openedAt);
  const mine = snap.sales.filter((s) => ts(s.createdAt) >= from && s.staffId === staffId && s.status !== "void");
  const cashIn = mine.reduce((a, s) => a + s.paidCash, 0);
  const cashOut = snap.expenses.filter((e) => ts(e.createdAt) >= from && e.method === "cash").reduce((a, e) => a + e.amount, 0);
  const payOut = snap.payments.filter((p) => ts(p.createdAt) >= from && p.direction === "out" && p.method === "cash").reduce((a, p) => a + p.amount, 0);
  const payIn = snap.payments.filter((p) => ts(p.createdAt) >= from && p.direction === "in" && p.method === "cash").reduce((a, p) => a + p.amount, 0);
  return {
    cashIn: round2(cashIn), cashOut: round2(cashOut + payOut), payIn: round2(payIn),
    invoices: mine.length,
    expected: round2(openingCash + cashIn + payIn - cashOut - payOut),
    creditGiven: round2(mine.reduce((a, s) => a + s.paidCredit, 0)),
    cardGiven: round2(mine.reduce((a, s) => a + s.paidCard, 0)),
  };
}

/* ─────────────────────────── Debt ageing ─────────────────────────── */

export type Ageing = { current: number; d30: number; d60: number; over60: number; total: number };

export function ageingFor(snap: Snapshot, partyType: "customer" | "supplier", partyId: string): Ageing {
  const buckets = { current: 0, d30: 0, d60: 0, over60: 0, total: 0 };
  const invoices =
    partyType === "customer"
      ? snap.sales.filter((s) => s.customerId === partyId && s.paidCredit > 0)
      : snap.purchases.filter((p) => p.supplierId === partyId && p.paidCredit > 0);
  for (const inv of invoices) {
    const age = Math.floor((Date.now() - ts(inv.createdAt)) / DAY);
    const amount = inv.paidCredit;
    if (age <= 30) buckets.current += amount;
    else if (age <= 60) buckets.d30 += amount;
    else if (age <= 90) buckets.d60 += amount;
    else buckets.over60 += amount;
    buckets.total += amount;
  }
  // payments reduce the oldest buckets first (FIFO)
  let paid = snap.payments
    .filter((p) => p.partyType === partyType && p.partyId === partyId)
    .reduce((a, p) => a + p.amount, 0);
  for (const key of ["over60", "d60", "d30", "current"] as const) {
    const take = Math.min(paid, buckets[key]);
    buckets[key] -= take;
    paid -= take;
  }
  return { current: round2(buckets.current), d30: round2(buckets.d30), d60: round2(buckets.d60), over60: round2(buckets.over60), total: round2(buckets.total) };
}

export type PartyStatement = { date: string; ref: string; label: string; debit: number; credit: number; balance: number; kind: "sale" | "purchase" | "payment" | "opening" };

export function statementFor(snap: Snapshot, partyType: "customer" | "supplier", partyId: string, openingLabel: string): PartyStatement[] {
  const rows: { t: number; date: string; ref: string; label: string; debit: number; credit: number; kind: PartyStatement["kind"] }[] = [];
  rows.push({ t: 0, date: "", ref: "—", label: openingLabel, debit: 0, credit: 0, kind: "opening" });
  if (partyType === "customer") {
    for (const s of snap.sales.filter((x) => x.customerId === partyId))
      rows.push({ t: ts(s.createdAt), date: s.createdAt, ref: s.ref, label: `فاتورة بيع · ${s.staffName ?? ""}`, debit: s.paidCredit, credit: s.paidCash + s.paidCard, kind: "sale" });
  } else {
    for (const p of snap.purchases.filter((x) => x.supplierId === partyId))
      rows.push({ t: ts(p.createdAt), date: p.createdAt, ref: p.ref, label: `فاتورة شراء · ${p.staffName ?? ""}`, debit: p.total, credit: p.paidCash + p.paidBank, kind: "purchase" });
  }
  for (const pay of snap.payments.filter((x) => x.partyType === partyType && x.partyId === partyId))
    rows.push({ t: ts(pay.createdAt), date: pay.createdAt, ref: "PAY", label: `${pay.direction === "in" ? "قبض" : "تسديد"} (${pay.method})`, debit: 0, credit: pay.amount, kind: "payment" });
  rows.sort((a, b) => a.t - b.t);
  let bal = 0;
  return rows.map((r) => {
    bal = round2(bal + r.debit - r.credit);
    return { ...r, balance: bal };
  });
}

export function partyTotals(snap: Snapshot, partyType: "customer" | "supplier", partyId: string) {
  if (partyType === "customer") {
    const list = snap.sales.filter((s) => s.customerId === partyId);
    return {
      invoices: list.length,
      total: round2(list.reduce((a, s) => a + s.total, 0)),
      paidCash: round2(list.reduce((a, s) => a + s.paidCash + s.paidCard, 0)),
      credit: round2(list.reduce((a, s) => a + s.paidCredit, 0)),
      collected: round2(snap.payments.filter((p) => p.partyId === partyId).reduce((a, p) => a + p.amount, 0)),
      last: list.map((s) => s.createdAt).sort().pop() ?? null,
    };
  }
  const list = snap.purchases.filter((p) => p.supplierId === partyId);
  return {
    invoices: list.length,
    total: round2(list.reduce((a, p) => a + p.total, 0)),
    paidCash: round2(list.reduce((a, p) => a + p.paidCash + p.paidBank, 0)),
    credit: round2(list.reduce((a, p) => a + p.paidCredit, 0)),
    collected: round2(snap.payments.filter((p) => p.partyId === partyId).reduce((a, p) => a + p.amount, 0)),
    last: list.map((p) => p.createdAt).sort().pop() ?? null,
  };
}

/* ─────────────────────────── helpers ─────────────────────────── */

export const round2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
export const round3 = (v: number) => Math.round((v + Number.EPSILON) * 1000) / 1000;

export function displayStock(p: Product, unit: string): number {
  const f = unitDef(unit).factor / unitDef(p.baseUnit).factor;
  return f === 0 ? p.stock : p.stock / f;
}

export function stockLabel(p: Product, unit: string): string {
  const v = displayStock(p, unit);
  return `${round3(v)} ${unitDef(unit).symbol}`;
}

export function partyName(snap: Snapshot, partyType: "customer" | "supplier", id: string | null): string {
  if (!id) return "—";
  const list: (Customer | Supplier)[] = partyType === "customer" ? snap.customers : snap.suppliers;
  return list.find((x) => x.id === id)?.name ?? "—";
}

export function saleById(snap: Snapshot, id: string): Sale | undefined {
  return snap.sales.find((s) => s.id === id);
}

export function csvEscape(v: unknown): string {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCSV(rows: (string | number)[][]): string {
  return rows.map((r) => r.map(csvEscape).join(",")).join("\n");
}

/* ─────────────────────────── Statements (balance sheet / cash flow) ─────────────────────────── */

export type BalanceSheet = {
  drawer: number; bank: number; inventory: number; receivables: number;
  totalAssets: number; payables: number; totalLiabilities: number;
  paidInCapital: number; retainedEarnings: number; totalEquity: number;
  liabilitiesAndEquity: number; balanced: boolean; workingCapital: number; retailValue: number;
};

/** Assets = Liabilities + Equity — the shop's one-page balance sheet. */
export function balanceSheet(snap: Snapshot): BalanceSheet {
  const cap = capital(snap);
  const all = rangeFor("all");
  const k = kpis(snap, all);
  const paidInCapital = round2(snap.shop.openingCash + snap.shop.bankCash);
  const retained = round2(k.netProfit);
  const totalAssets = round2(cap.drawer + cap.bank + cap.stockValue + cap.receivables);
  const totalLiabilities = round2(cap.payables);
  const totalEquity = round2(paidInCapital + retained);
  return {
    drawer: cap.drawer, bank: cap.bank, inventory: cap.stockValue, receivables: cap.receivables,
    totalAssets, payables: totalLiabilities, totalLiabilities,
    paidInCapital, retainedEarnings: retained, totalEquity,
    liabilitiesAndEquity: round2(totalLiabilities + totalEquity),
    balanced: Math.abs(totalAssets - (totalLiabilities + totalEquity)) < 1,
    workingCapital: round2(cap.drawer + cap.bank + cap.receivables - cap.payables),
    retailValue: cap.retailValue,
  };
}

export type CashFlow = {
  opening: number; cashSales: number; collected: number; cashPurchases: number;
  expenses: number; paidToSuppliers: number; refunds: number; closing: number;
  bankIn: number; bankOut: number; net: number;
};

/** Money that actually moved in/out of the drawer + bank during the period. */
export function cashFlow(snap: Snapshot, r: Range): CashFlow {
  const before: Range = { from: 0, to: r.from, label: "" };
  const opening = capitalAt(snap, before);
  const sales = snap.sales.filter((s) => inRange(s, r) && s.status !== "void");
  const payments = snap.payments.filter((p) => inRange(p, r));
  const expenses = snap.expenses.filter((e) => inRange(e, r));
  const purchases = snap.purchases.filter((p) => inRange(p, r));
  const returns = sales.filter((s) => s.status === "return");
  const cashSales = round2(sales.filter((s) => s.status !== "return").reduce((a, s) => a + s.paidCash, 0));
  const refunds = round2(Math.abs(returns.reduce((a, s) => a + s.paidCash, 0)));
  const collected = round2(payments.filter((p) => p.direction === "in" && p.method !== "outside").reduce((a, p) => a + p.amount, 0));
  const cashPurchases = round2(purchases.reduce((a, p) => a + p.paidCash, 0));
  const paidToSuppliers = round2(payments.filter((p) => p.direction === "out" && p.method !== "outside").reduce((a, p) => a + p.amount, 0));
  const expCash = round2(expenses.reduce((a, e) => a + e.amount, 0));
  const bankIn = round2(sales.reduce((a, s) => a + s.paidCard, 0) + payments.filter((p) => p.direction === "in" && p.method === "bank").reduce((a, p) => a + p.amount, 0));
  const bankOut = round2(purchases.reduce((a, p) => a + p.paidBank, 0) + expenses.filter((e) => e.method === "bank").reduce((a, e) => a + e.amount, 0));
  const net = round2(cashSales + collected - cashPurchases - paidToSuppliers - expCash - refunds);
  return {
    opening, cashSales, collected, cashPurchases, expenses: expCash, paidToSuppliers, refunds,
    closing: round2(opening + net), bankIn, bankOut, net,
  };
}

/** Liquidity generated up to (but excluding) a range. */
function capitalAt(snap: Snapshot, r: Range): number {
  const sales = snap.sales.filter((s) => inRange(s, r) && s.status !== "void");
  const purchases = snap.purchases.filter((p) => inRange(p, r));
  const payments = snap.payments.filter((p) => inRange(p, r));
  const expenses = snap.expenses.filter((e) => inRange(e, r));
  const drawer =
    snap.shop.openingCash +
    sales.reduce((a, s) => a + s.paidCash, 0) -
    purchases.reduce((a, p) => a + p.paidCash, 0) -
    expenses.filter((e) => e.method === "cash").reduce((a, e) => a + e.amount, 0) +
    payments.filter((p) => p.direction === "in" && p.method === "cash").reduce((a, p) => a + p.amount, 0) -
    payments.filter((p) => p.direction === "out" && p.method === "cash").reduce((a, p) => a + p.amount, 0);
  const bank =
    snap.shop.bankCash +
    sales.reduce((a, s) => a + s.paidCard, 0) -
    purchases.reduce((a, p) => a + p.paidBank, 0) -
    expenses.filter((e) => e.method === "bank").reduce((a, e) => a + e.amount, 0) +
    payments.filter((p) => p.direction === "in" && p.method === "bank").reduce((a, p) => a + p.amount, 0) -
    payments.filter((p) => p.direction === "out" && p.method === "bank").reduce((a, p) => a + p.amount, 0);
  return round2(drawer + bank);
}

/* ─────────────────────────── Peak hours & days ─────────────────────────── */

export type Bucket = { index: number; label: string; sales: number; invoices: number; profit: number };

export function peakHours(snap: Snapshot, r: Range): Bucket[] {
  const buckets: Bucket[] = Array.from({ length: 24 }, (_, i) => ({ index: i, label: `${String(i).padStart(2, "0")}:00`, sales: 0, invoices: 0, profit: 0 }));
  const ids = new Map<string, number>();
  for (const s of snap.sales) {
    if (!inRange(s, r)) continue;
    const h = new Date(s.createdAt).getHours();
    buckets[h].sales += s.total;
    buckets[h].invoices += 1;
    ids.set(s.id, h);
  }
  for (const i of snap.saleItems) {
    const h = ids.get(i.saleId);
    if (h === undefined) continue;
    buckets[h].profit += i.total - i.qty * i.cost;
  }
  return buckets.map((b) => ({ ...b, sales: round2(b.sales), profit: round2(b.profit) }));
}

export function peakDays(snap: Snapshot, r: Range, locale = "en"): Bucket[] {
  const buckets: Bucket[] = Array.from({ length: 7 }, (_, i) => ({
    index: i,
    label: new Intl.DateTimeFormat(locale, { weekday: "short" }).format(new Date(2024, 0, 7 + i)),
    sales: 0, invoices: 0, profit: 0,
  }));
  for (const s of snap.sales) {
    if (!inRange(s, r)) continue;
    const d = new Date(s.createdAt).getDay();
    buckets[d].sales = round2(buckets[d].sales + s.total);
    buckets[d].invoices += 1;
  }
  return buckets;
}

/* ─────────────────────────── Reorder suggestions ─────────────────────────── */

export type Reorder = { product: Product; soldPerDay: number; daysCover: number; suggested: number; cost: number; bestUnit: string; factor: number; reason: string };

/** What to buy next, in which unit, and how much — driven by real consumption. */
export function reorderSuggestions(snap: Snapshot, days = 30): Reorder[] {
  const r: Range = { from: Date.now() - days * DAY, to: Date.now() + DAY, label: "" };
  const stats = productStats(snap, r);
  const out: Reorder[] = [];
  for (const st of stats) {
    const p = st.product;
    if (p.categoryId === OPEN_CATEGORY_ID) continue; // services / open amounts are never "reordered"
    const soldPerDay = st.soldQty / days;
    const daysCover = soldPerDay > 0 ? p.stock / soldPerDay : 999;
    const needs = p.stock <= p.minStock || (soldPerDay > 0 && daysCover <= 14);
    if (!needs) continue;
    // target: 30 days of cover + reorder level
    const targetBase = Math.max(0, soldPerDay * 30 + p.minStock - p.stock);
    if (targetBase <= 0) continue;
    // pick the biggest declared unit that keeps the order sensible
    let bestUnit = p.baseUnit;
    let factor = 1;
    for (const c of p.conversions) {
      if (c.factor > 1 && targetBase / c.factor >= 1) { bestUnit = c.unit; factor = c.factor; }
    }
    const suggested = round3(Math.ceil((targetBase / factor) * 10) / 10);
    out.push({
      product: p, soldPerDay: round3(soldPerDay), daysCover: daysCover >= 999 ? 999 : Math.round(daysCover),
      suggested, cost: round2(suggested * factor * p.costPrice), bestUnit, factor,
      reason: p.stock <= 0 ? "out" : p.stock <= p.minStock ? "min" : "cover",
    });
  }
  return out.sort((a, b) => a.daysCover - b.daysCover);
}

export const isReturn = (s: { status: string }) => s.status === "return";
