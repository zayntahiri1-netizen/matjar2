import type { Snapshot, Sale, SaleItem, Product, Customer, Supplier, Purchase, Payment, Expense } from "@/lib/types";
import { allocate, round2, round3, sum2 } from "@/lib/money";
import { unitDef } from "@/lib/units";

/** Catalogue bucket that holds "open amount" items (free price, no pre-existing product). */
export const OPEN_CATEGORY_ID = "cat-open-items";
export const OPEN_CATEGORY_NAME = "أصناف حرة · Open items";
/** Every shop has its own open-items category: the first shop "cat-open-items", the others "cat-open-items-<shop>". */
export const isOpenCategory = (id: string | null | undefined) => !!id && (id === OPEN_CATEGORY_ID || id.startsWith(`${OPEN_CATEGORY_ID}-`));
export const openCategoryId = (shopId: string, homeShopId: string | null) => (!homeShopId || shopId === homeShopId ? OPEN_CATEGORY_ID : `${OPEN_CATEGORY_ID}-${shopId}`);

export const DAY = 86400000;
export const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
export const ts = (iso: string) => new Date(iso).getTime();

export type Range = { from: number; to: number; label: string };

/** Rolling periods ("7 days", "30 days") used by the report presets. */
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

/** Calendar periods: today, this week (since Monday) and this month (since the 1st). */
export type Period = "today" | "thisWeek" | "thisMonth";
export function calendarRange(kind: Period, now = new Date()): Range {
  const today = startOfDay(now);
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
  if (kind === "today") return { from: today, to: tomorrow, label: kind };
  if (kind === "thisWeek") {
    const sinceMonday = (now.getDay() + 6) % 7;
    return { from: new Date(now.getFullYear(), now.getMonth(), now.getDate() - sinceMonday).getTime(), to: tomorrow, label: kind };
  }
  return { from: new Date(now.getFullYear(), now.getMonth(), 1).getTime(), to: tomorrow, label: kind };
}

export const inRange = (s: { createdAt: string; status?: string | null }, r: Range) => {
  const t = ts(s.createdAt);
  return t >= r.from && t < r.to && s.status !== "void";
};

export const isReturn = (s: { status: string }) => s.status === "return";

type Rows = Pick<Snapshot, "sales" | "saleItems">;

/**
 * What each sold line really brought in, WITHOUT VAT and AFTER the invoice discount.
 * A 3% discount on an invoice lowers the revenue (and profit) of each of its lines;
 * before, products and staff were credited with the full line price.
 */
export function lineRevenue(snap: Rows, sales: Sale[]): Map<string, number> {
  const ids = new Set(sales.map((s) => s.id));
  const bySale = new Map<string, SaleItem[]>();
  for (const i of snap.saleItems) {
    if (!ids.has(i.saleId)) continue;
    const l = bySale.get(i.saleId);
    if (l) l.push(i); else bySale.set(i.saleId, [i]);
  }
  const out = new Map<string, number>();
  for (const s of sales) {
    const items = bySale.get(s.id);
    if (!items?.length) continue;
    const paid = items.every((i) => typeof i.net === "number") ? items.map((i) => i.net as number) : allocate(s.total, items.map((i) => i.total));
    const exTax = s.tax ? allocate(round2(s.total - s.tax), paid) : paid;
    items.forEach((it, k) => out.set(it.id, exTax[k]));
  }
  return out;
}

/* ─────────────────────────── Money engine ─────────────────────────── */

export type KPIs = {
  revenue: number; tax: number; cogs: number; grossProfit: number; expenses: number; netProfit: number;
  invoices: number; avgBasket: number; cashSales: number; cardSales: number; creditSales: number;
  purchases: number; purchaseCash: number; purchaseBank: number; purchaseCredit: number;
  customersServed: number; collected: number; paidOut: number; margin: number;
};

export function kpis(snap: Snapshot, r: Range): KPIs {
  const sales = snap.sales.filter((s) => inRange(s, r));
  const saleIds = new Set(sales.map((s) => s.id));
  const items = snap.saleItems.filter((i) => saleIds.has(i.saleId));
  const revenue = sum2(sales.map((s) => s.total));
  const tax = sum2(sales.map((s) => s.tax || 0));
  const cogs = round2(items.reduce((a, i) => a + i.qty * i.cost, 0));
  const grossProfit = round2(revenue - tax - cogs);
  const expenses = sum2(snap.expenses.filter((e) => inRange(e, r)).map((e) => e.amount));
  const purs = snap.purchases.filter((p) => inRange(p, r));
  const payments = snap.payments.filter((p) => inRange(p, r));
  const invoices = sales.filter((s) => !isReturn(s)).length;
  return {
    revenue, tax, cogs, grossProfit,
    expenses, netProfit: round2(grossProfit - expenses),
    invoices, avgBasket: invoices ? round2(sum2(sales.filter((s) => !isReturn(s)).map((s) => s.total)) / invoices) : 0,
    cashSales: sum2(sales.map((s) => s.paidCash)),
    cardSales: sum2(sales.map((s) => s.paidCard)),
    creditSales: sum2(sales.map((s) => s.paidCredit)),
    purchases: sum2(purs.map((p) => p.total)),
    purchaseCash: sum2(purs.map((p) => p.paidCash)),
    purchaseBank: sum2(purs.map((p) => p.paidBank)),
    purchaseCredit: sum2(purs.map((p) => p.paidCredit)),
    customersServed: new Set(sales.map((s) => s.customerId ?? `walk-${s.id}`)).size,
    collected: sum2(payments.filter((p) => p.direction === "in").map((p) => p.amount)),
    paidOut: sum2(payments.filter((p) => p.direction === "out").map((p) => p.amount)),
    margin: revenue - tax > 0 ? grossProfit / (revenue - tax) : 0,
  };
}

/* ─────────────────────────── Period summary (today / week / month) ─────────────────────────── */

export type PeriodSummary = {
  sales: { total: number; cash: number; card: number; credit: number; invoices: number; returns: number };
  purchases: { total: number; cash: number; bank: number; credit: number; invoices: number };
  /** debts collected from customers / paid to suppliers in the period (cash + bank) */
  collected: number;
  paidSuppliers: number;
  expenses: number;
};

/**
 * Sales and purchases of a period, split into what was paid in cash, by card/bank and what
 * stayed as debt. `by` limits it to one account (a worker), `staffId` to one staff member.
 */
export function periodSummary(
  snap: Pick<Snapshot, "sales" | "purchases" | "payments" | "expenses">,
  r: Range,
  filter: { by?: string | null; staffId?: string | null } = {},
): PeriodSummary {
  const who = (row: { by?: string | null; staffId?: string | null }) =>
    (!filter.by || row.by === filter.by) && (!filter.staffId || row.staffId === filter.staffId);
  const sales = snap.sales.filter((s) => inRange(s, r) && who(s));
  const purs = (snap.purchases as Purchase[]).filter((p) => inRange(p, r) && who(p));
  const pays = (snap.payments as Payment[]).filter((p) => inRange(p, r) && who(p));
  const exps = (snap.expenses as Expense[]).filter((e) => inRange(e, r) && who(e));
  const real = sales.filter((s) => !isReturn(s));
  return {
    sales: {
      total: sum2(sales.map((s) => s.total)),
      cash: sum2(sales.map((s) => s.paidCash)),
      card: sum2(sales.map((s) => s.paidCard)),
      credit: sum2(sales.map((s) => s.paidCredit)),
      invoices: real.length,
      returns: Math.abs(sum2(sales.filter(isReturn).map((s) => s.total))),
    },
    purchases: {
      total: sum2(purs.map((p) => p.total)),
      cash: sum2(purs.map((p) => p.paidCash)),
      bank: sum2(purs.map((p) => p.paidBank)),
      credit: sum2(purs.map((p) => p.paidCredit)),
      invoices: purs.length,
    },
    collected: sum2(pays.filter((p) => p.direction === "in" && p.method !== "outside").map((p) => p.amount)),
    paidSuppliers: sum2(pays.filter((p) => p.direction === "out" && p.method !== "outside").map((p) => p.amount)),
    expenses: sum2(exps.map((e) => e.amount)),
  };
}

/**
 * THE live capital equation:
 * Capital = Liquidity (drawer + bank) + Stock at cost + Receivables − Payables
 * A customer who paid in advance (negative balance) is something we owe; a supplier
 * we paid in advance is something owed to us.
 */
export type Capital = {
  drawer: number; bank: number; liquidity: number; stockValue: number;
  receivables: number; payables: number; netDebt: number; capital: number; retailValue: number;
};

export function capital(snap: Snapshot): Capital {
  const s = snap.shop;
  const sales = snap.sales.filter((x) => x.status !== "void");
  const drawer =
    s.openingCash +
    sum2(sales.map((x) => x.paidCash)) -
    sum2(snap.purchases.map((x) => x.paidCash)) -
    sum2(snap.expenses.filter((e) => e.method === "cash").map((e) => e.amount)) +
    sum2(snap.payments.filter((p) => p.direction === "in" && p.method === "cash").map((p) => p.amount)) -
    sum2(snap.payments.filter((p) => p.direction === "out" && p.method === "cash").map((p) => p.amount));
  const bank =
    s.bankCash +
    sum2(sales.map((x) => x.paidCard)) -
    sum2(snap.purchases.map((x) => x.paidBank)) -
    sum2(snap.expenses.filter((e) => e.method === "bank").map((e) => e.amount)) +
    sum2(snap.payments.filter((p) => p.direction === "in" && p.method === "bank").map((p) => p.amount)) -
    sum2(snap.payments.filter((p) => p.direction === "out" && p.method === "bank").map((p) => p.amount));
  const stockValue = round2(snap.products.reduce((a, p) => a + Math.max(0, p.stock) * p.costPrice, 0));
  const retailValue = round2(snap.products.reduce((a, p) => a + Math.max(0, p.stock) * p.sellPrice, 0));
  const receivables = sum2([...snap.customers.map((c) => Math.max(0, c.balance)), ...snap.suppliers.map((x) => Math.max(0, -x.balance))]);
  const payables = sum2([...snap.suppliers.map((x) => Math.max(0, x.balance)), ...snap.customers.map((c) => Math.max(0, -c.balance))]);
  const liquidity = round2(drawer + bank);
  return {
    drawer: round2(drawer), bank: round2(bank), liquidity,
    stockValue, receivables, payables,
    netDebt: round2(receivables - payables), capital: round2(liquidity + stockValue + receivables - payables),
    retailValue,
  };
}

export type Ratios = { cashPct: number; cardPct: number; creditPct: number; purchaseCashPct: number; purchaseCreditPct: number; sellThrough: number; safetyBreached: boolean };

export function ratios(snap: Snapshot, r: Range): Ratios {
  const k = kpis(snap, r);
  const base = k.cashSales + k.cardSales + k.creditSales || 1;
  const pbase = k.purchaseCash + k.purchaseBank + k.purchaseCredit || 1;
  const saleIds = new Set(snap.sales.filter((s) => inRange(s, r)).map((s) => s.id));
  const purIds = new Set(snap.purchases.filter((p) => inRange(p, r)).map((p) => p.id));
  const sold = snap.saleItems.filter((i) => saleIds.has(i.saleId)).reduce((a, i) => a + i.qty, 0);
  const bought = snap.purchaseItems.filter((i) => purIds.has(i.purchaseId)).reduce((a, i) => a + i.qty, 0);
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

function pointFor(snap: Snapshot, r: Range) {
  const sales = snap.sales.filter((s) => inRange(s, r));
  const ids = new Set(sales.map((s) => s.id));
  const cogs = snap.saleItems.filter((x) => ids.has(x.saleId)).reduce((a, x) => a + x.qty * x.cost, 0);
  const total = sum2(sales.map((s) => s.total));
  const tax = sum2(sales.map((s) => s.tax || 0));
  return {
    sales: total,
    profit: round2(total - tax - cogs),
    cash: sum2(sales.map((s) => s.paidCash + s.paidCard)),
    credit: sum2(sales.map((s) => s.paidCredit)),
    purchases: sum2(snap.purchases.filter((p) => inRange(p, r)).map((p) => p.total)),
  };
}

export function dailySeries(snap: Snapshot, days: number): Point[] {
  const out: Point[] = [];
  const now = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const from = d.getTime();
    const to = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime(); // a DST day is 23 or 25 h
    out.push({
      date: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`,
      label: `${d.getDate()}/${d.getMonth() + 1}`,
      ...pointFor(snap, { from, to, label: "" }),
    });
  }
  return out;
}

export function monthlySeries(snap: Snapshot, months = 6): Point[] {
  const out: Point[] = [];
  const now = new Date();
  for (let i = months - 1; i >= 0; i--) {
    const fromD = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const from = fromD.getTime();
    const to = new Date(now.getFullYear(), now.getMonth() - i + 1, 1).getTime();
    out.push({
      date: `${fromD.getFullYear()}-${String(fromD.getMonth() + 1).padStart(2, "0")}`,
      label: new Intl.DateTimeFormat("en", { month: "short" }).format(fromD),
      ...pointFor(snap, { from, to, label: "" }),
    });
  }
  return out;
}

export type ProductStat = {
  product: Product; soldQty: number; soldValue: number; profit: number; purchasedQty: number;
  purchasedValue: number; sellThrough: number; stockValue: number; days: number;
};

export function productStats(snap: Snapshot, r: Range): ProductStat[] {
  const sales = snap.sales.filter((s) => inRange(s, r));
  const salesIds = new Set(sales.map((s) => s.id));
  const revenue = lineRevenue(snap, sales);
  const purIds = new Set(snap.purchases.filter((p) => inRange(p, r)).map((p) => p.id));
  const map = new Map<string, ProductStat>();
  for (const p of snap.products) {
    map.set(p.id, { product: p, soldQty: 0, soldValue: 0, profit: 0, purchasedQty: 0, purchasedValue: 0, sellThrough: 0, stockValue: round2(Math.max(0, p.stock) * p.costPrice), days: 0 });
  }
  for (const i of snap.saleItems) {
    if (!salesIds.has(i.saleId)) continue;
    const st = map.get(i.productId);
    if (!st) continue;
    const rev = revenue.get(i.id) ?? i.total;
    st.soldQty += i.qty;
    st.soldValue += rev;
    st.profit += rev - i.qty * i.cost;
  }
  for (const i of snap.purchaseItems) {
    if (!purIds.has(i.purchaseId)) continue;
    const st = map.get(i.productId);
    if (!st) continue;
    st.purchasedQty += i.qty;
    st.purchasedValue += i.total;
  }
  const spanDays = Math.max(1, (Math.min(r.to, Date.now() + DAY) - Math.max(r.from, 0)) / DAY);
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
  return snap.products.filter((p) => p.active && !isOpenCategory(p.categoryId) && p.stock <= p.minStock);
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
    .filter((s) => s.soldQty === 0 && s.product.stock > 0 && !isOpenCategory(s.product.categoryId))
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
  const revenue = lineRevenue(snap, sales);
  const saleStaff = new Map(sales.map((s) => [s.id, s.staffId]));
  const purStaff = new Map(purs.map((p) => [p.id, p.staffId]));
  return snap.staff.map((m) => {
    const ms = sales.filter((s) => s.staffId === m.id);
    const mp = purs.filter((p) => p.staffId === m.id);
    const mi = snap.saleItems.filter((i) => saleStaff.get(i.saleId) === m.id && saleStaff.has(i.saleId));
    const mpi = snap.purchaseItems.filter((i) => purStaff.get(i.purchaseId) === m.id && purStaff.has(i.purchaseId));
    const byProduct = new Map<string, { name: string; qty: number; unit: string; total: number; profit: number }>();
    let profit = 0;
    for (const i of mi) {
      const rev = revenue.get(i.id) ?? i.total;
      const cur = byProduct.get(i.productId) ?? { name: i.name, qty: 0, unit: i.unit, total: 0, profit: 0 };
      cur.qty += i.qty; cur.total += rev; cur.profit += rev - i.qty * i.cost;
      profit += rev - i.qty * i.cost;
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
    const soldTotal = sum2(ms.map((s) => s.total));
    const invoices = ms.filter((s) => !isReturn(s)).length;
    return {
      id: m.id, name: m.name, role: m.role, color: m.color, emoji: m.emoji,
      soldCash: sum2(ms.map((s) => s.paidCash)),
      soldCard: sum2(ms.map((s) => s.paidCard)),
      soldCredit: sum2(ms.map((s) => s.paidCredit)),
      invoices,
      avgBasket: invoices ? round2(sum2(ms.filter((s) => !isReturn(s)).map((s) => s.total)) / invoices) : 0,
      profitGenerated: round2(profit),
      purchasedAmount: sum2(mp.map((p) => p.total)),
      purchaseInvoices: mp.length,
      commission: round2((soldTotal * m.commissionPct) / 100),
      productsSold: [...byProduct.values()].map((x) => ({ ...x, qty: round3(x.qty), total: round2(x.total), profit: round2(x.profit) })).sort((a, b) => b.total - a.total),
      productsBought: [...byBought.values()].map((x) => ({ ...x, qty: round3(x.qty), total: round2(x.total) })).sort((a, b) => b.total - a.total),
      sellThrough: boughtQty > 0 ? soldQty / boughtQty : 0,
    };
  });
}

/**
 * Shift close: expected drawer vs counted cash. Only what this staff member did since the
 * shift opened counts — his cash sales and refunds, the debts he collected in cash, and the
 * cash he paid out (supplier debts, purchases, expenses).
 */
export function shiftExpectation(snap: Snapshot, staffId: string, openedAt: string, openingCash: number, closedAt?: string | null) {
  const from = ts(openedAt);
  const to = closedAt ? ts(closedAt) : Number.MAX_SAFE_INTEGER;
  const within = (iso: string) => { const t = ts(iso); return t >= from && t <= to; };
  const mine = snap.sales.filter((s) => within(s.createdAt) && s.staffId === staffId && s.status !== "void");
  const cashIn = sum2(mine.map((s) => s.paidCash));
  const expenses = sum2(snap.expenses.filter((e) => within(e.createdAt) && e.staffId === staffId && e.method === "cash").map((e) => e.amount));
  const purchases = sum2(snap.purchases.filter((p) => within(p.createdAt) && p.staffId === staffId).map((p) => p.paidCash));
  const payOut = sum2(snap.payments.filter((p) => within(p.createdAt) && p.staffId === staffId && p.direction === "out" && p.method === "cash").map((p) => p.amount));
  const payIn = sum2(snap.payments.filter((p) => within(p.createdAt) && p.staffId === staffId && p.direction === "in" && p.method === "cash").map((p) => p.amount));
  const cashOut = round2(expenses + purchases + payOut);
  return {
    cashIn, cashOut, payIn,
    invoices: mine.filter((s) => !isReturn(s)).length,
    expected: round2(openingCash + cashIn + payIn - cashOut),
    creditGiven: sum2(mine.map((s) => s.paidCredit)),
    cardGiven: sum2(mine.map((s) => s.paidCard)),
  };
}

/* ─────────────────────────── Debt ageing ─────────────────────────── */

export type Ageing = { current: number; d30: number; d60: number; over60: number; total: number };

export function ageingFor(snap: Snapshot, partyType: "customer" | "supplier", partyId: string): Ageing {
  const buckets = { current: 0, d30: 0, d60: 0, over60: 0, total: 0 };
  const docs: { createdAt: string; paidCredit: number; status: string }[] =
    partyType === "customer"
      ? snap.sales.filter((s) => s.customerId === partyId && s.status !== "void")
      : snap.purchases.filter((p) => p.supplierId === partyId && p.status !== "void");
  for (const inv of docs.filter((d) => d.paidCredit > 0)) {
    const age = Math.floor((Date.now() - ts(inv.createdAt)) / DAY);
    const amount = inv.paidCredit;
    if (age <= 30) buckets.current += amount;
    else if (age <= 60) buckets.d30 += amount;
    else if (age <= 90) buckets.d60 += amount;
    else buckets.over60 += amount;
    buckets.total += amount;
  }
  // payments (and returns taken off the debt) reduce the oldest buckets first (FIFO)
  let paid = snap.payments
    .filter((p) => p.partyType === partyType && p.partyId === partyId)
    .reduce((a, p) => a + p.amount, 0) + docs.filter((d) => d.paidCredit < 0).reduce((a, d) => a - d.paidCredit, 0);
  for (const key of ["over60", "d60", "d30", "current"] as const) {
    const take = Math.min(paid, buckets[key]);
    buckets[key] -= take;
    paid -= take;
  }
  const left = round2(buckets.current + buckets.d30 + buckets.d60 + buckets.over60);
  return { current: round2(buckets.current), d30: round2(buckets.d30), d60: round2(buckets.d60), over60: round2(buckets.over60), total: left };
}

export type PartyStatement = { date: string; ref: string; label: string; debit: number; credit: number; balance: number; kind: "sale" | "purchase" | "payment" | "opening" };

/**
 * Account statement. Each invoice shows its full amount as debit and what was paid on the
 * spot as credit, so only the unpaid part moves the balance (a cash sale nets to zero —
 * before, it lowered the customer's balance by its whole amount). Voided invoices are left out.
 */
export function statementFor(snap: Snapshot, partyType: "customer" | "supplier", partyId: string, openingLabel: string): PartyStatement[] {
  const rows: { t: number; date: string; ref: string; label: string; debit: number; credit: number; kind: PartyStatement["kind"] }[] = [];
  rows.push({ t: 0, date: "", ref: "—", label: openingLabel, debit: 0, credit: 0, kind: "opening" });
  if (partyType === "customer") {
    for (const s of snap.sales.filter((x) => x.customerId === partyId && x.status !== "void"))
      rows.push({ t: ts(s.createdAt), date: s.createdAt, ref: s.ref, label: `${isReturn(s) ? "مرتجع" : "فاتورة بيع"} · ${s.staffName ?? ""}`, debit: s.total, credit: round2(s.paidCash + s.paidCard), kind: "sale" });
  } else {
    for (const p of snap.purchases.filter((x) => x.supplierId === partyId && x.status !== "void"))
      rows.push({ t: ts(p.createdAt), date: p.createdAt, ref: p.ref, label: `فاتورة شراء · ${p.staffName ?? ""}`, debit: p.total, credit: round2(p.paidCash + p.paidBank), kind: "purchase" });
  }
  for (const pay of snap.payments.filter((x) => x.partyType === partyType && x.partyId === partyId))
    rows.push({ t: ts(pay.createdAt), date: pay.createdAt, ref: pay.ref ?? "PAY", label: `${pay.direction === "in" ? "قبض" : "تسديد"} (${pay.method})`, debit: 0, credit: pay.amount, kind: "payment" });
  rows.sort((a, b) => a.t - b.t);
  // the opening line carries what no invoice or payment explains (a balance typed in when the
  // account was created, or one kept from an earlier version), so the last line = the account
  const party = (partyType === "customer" ? snap.customers : snap.suppliers).find((x) => x.id === partyId);
  if (party) {
    const moved = round2(rows.reduce((a, r) => a + r.debit - r.credit, 0));
    const opening = round2(party.balance - moved);
    if (opening > 0) rows[0].debit = opening;
    else if (opening < 0) rows[0].credit = -opening;
  }
  let bal = 0;
  return rows.map((r) => {
    bal = round2(bal + r.debit - r.credit);
    return { ...r, balance: bal };
  });
}

export function partyTotals(snap: Snapshot, partyType: "customer" | "supplier", partyId: string) {
  const pays = snap.payments.filter((p) => p.partyType === partyType && p.partyId === partyId);
  if (partyType === "customer") {
    const list = snap.sales.filter((s) => s.customerId === partyId && s.status !== "void");
    return {
      invoices: list.filter((s) => !isReturn(s)).length,
      total: sum2(list.map((s) => s.total)),
      paidCash: sum2(list.map((s) => s.paidCash + s.paidCard)),
      credit: sum2(list.map((s) => s.paidCredit)),
      collected: sum2(pays.map((p) => p.amount)),
      last: list.map((s) => s.createdAt).sort().pop() ?? null,
    };
  }
  const list = snap.purchases.filter((p) => p.supplierId === partyId && p.status !== "void");
  return {
    invoices: list.length,
    total: sum2(list.map((p) => p.total)),
    paidCash: sum2(list.map((p) => p.paidCash + p.paidBank)),
    credit: sum2(list.map((p) => p.paidCredit)),
    collected: sum2(pays.map((p) => p.amount)),
    last: list.map((p) => p.createdAt).sort().pop() ?? null,
  };
}

/* ─────────────────────────── helpers ─────────────────────────── */

// exact decimal rounding (see money.ts) — the old Math.round((v + EPSILON) * 100) / 100 turned 1234.565 into 1234.56
export { round2, round3, round6 } from "@/lib/money";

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
  paidInCapital: number; retainedEarnings: number;
  /** stock entered without a purchase (opening stock, counts, corrections): the part of equity no invoice explains */
  adjustments: number;
  totalEquity: number;
  liabilitiesAndEquity: number; balanced: boolean; workingCapital: number; retailValue: number;
};

/**
 * Assets = Liabilities + Equity — the shop's one-page balance sheet. Equity is what the
 * assets leave after the debts; it is split into paid-in capital, profit since the start and
 * stock adjustments (stock typed in or corrected by hand changes the assets without any
 * sale or purchase), so the two sides always agree.
 */
export function balanceSheet(snap: Snapshot): BalanceSheet {
  const cap = capital(snap);
  const k = kpis(snap, rangeFor("all"));
  const paidInCapital = round2(snap.shop.openingCash + snap.shop.bankCash);
  const retained = k.netProfit;
  const totalAssets = round2(cap.drawer + cap.bank + cap.stockValue + cap.receivables);
  const totalLiabilities = cap.payables;
  const totalEquity = round2(totalAssets - totalLiabilities);
  const adjustments = round2(totalEquity - paidInCapital - retained);
  return {
    drawer: cap.drawer, bank: cap.bank, inventory: cap.stockValue, receivables: cap.receivables,
    totalAssets, payables: totalLiabilities, totalLiabilities,
    paidInCapital, retainedEarnings: retained, adjustments, totalEquity,
    liabilitiesAndEquity: round2(totalLiabilities + totalEquity),
    balanced: Math.abs(adjustments) < 1,
    workingCapital: round2(cap.drawer + cap.bank + cap.receivables - cap.payables),
    retailValue: cap.retailValue,
  };
}

export type CashFlow = {
  opening: number;
  /** money received from sales (cash + card) and debts collected (cash + bank) */
  cashSales: number; collected: number;
  /** money paid for purchases, supplier debts, expenses and refunds (cash + bank) */
  cashPurchases: number; expenses: number; paidToSuppliers: number; refunds: number;
  closing: number;
  /** the bank part of the money in / out above */
  bankIn: number; bankOut: number; net: number;
};

/** Money that actually moved in/out of the drawer AND the bank during the period. */
export function cashFlow(snap: Snapshot, r: Range): CashFlow {
  const opening = liquidityIn(snap, { from: 0, to: r.from, label: "" }, true);
  const sales = snap.sales.filter((s) => inRange(s, r));
  const payments = snap.payments.filter((p) => inRange(p, r) && p.method !== "outside");
  const expenses = snap.expenses.filter((e) => inRange(e, r));
  const purchases = snap.purchases.filter((p) => inRange(p, r));
  const sold = sales.filter((s) => !isReturn(s));
  const returns = sales.filter(isReturn);
  const cashSales = sum2(sold.map((s) => s.paidCash + s.paidCard));
  const refunds = Math.abs(sum2(returns.map((s) => s.paidCash + s.paidCard)));
  const collected = sum2(payments.filter((p) => p.direction === "in").map((p) => p.amount));
  const cashPurchases = sum2(purchases.map((p) => p.paidCash + p.paidBank));
  const paidToSuppliers = sum2(payments.filter((p) => p.direction === "out").map((p) => p.amount));
  const expAll = sum2(expenses.map((e) => e.amount));
  const bankIn = round2(sum2(sold.map((s) => s.paidCard)) + sum2(payments.filter((p) => p.direction === "in" && p.method === "bank").map((p) => p.amount)));
  const bankOut = round2(
    sum2(purchases.map((p) => p.paidBank)) + sum2(expenses.filter((e) => e.method === "bank").map((e) => e.amount)) +
    sum2(payments.filter((p) => p.direction === "out" && p.method === "bank").map((p) => p.amount)) + Math.abs(sum2(returns.map((s) => s.paidCard))),
  );
  const net = round2(cashSales + collected - cashPurchases - paidToSuppliers - expAll - refunds);
  return {
    opening, cashSales, collected, cashPurchases, expenses: expAll, paidToSuppliers, refunds,
    closing: round2(opening + net), bankIn, bankOut, net,
  };
}

/** Drawer + bank money that moved in a range (with the shop's opening balances when `withOpening`). */
function liquidityIn(snap: Snapshot, r: Range, withOpening: boolean): number {
  const sales = snap.sales.filter((s) => inRange(s, r));
  const purchases = snap.purchases.filter((p) => inRange(p, r));
  const payments = snap.payments.filter((p) => inRange(p, r) && p.method !== "outside");
  const expenses = snap.expenses.filter((e) => inRange(e, r));
  return round2(
    (withOpening ? snap.shop.openingCash + snap.shop.bankCash : 0) +
    sum2(sales.map((s) => s.paidCash + s.paidCard)) -
    sum2(purchases.map((p) => p.paidCash + p.paidBank)) -
    sum2(expenses.map((e) => e.amount)) +
    sum2(payments.filter((p) => p.direction === "in").map((p) => p.amount)) -
    sum2(payments.filter((p) => p.direction === "out").map((p) => p.amount)),
  );
}

/* ─────────────────────────── Peak hours & days ─────────────────────────── */

export type Bucket = { index: number; label: string; sales: number; invoices: number; profit: number };

export function peakHours(snap: Snapshot, r: Range): Bucket[] {
  const buckets: Bucket[] = Array.from({ length: 24 }, (_, i) => ({ index: i, label: `${String(i).padStart(2, "0")}:00`, sales: 0, invoices: 0, profit: 0 }));
  const ids = new Map<string, number>();
  const sales = snap.sales.filter((s) => inRange(s, r));
  for (const s of sales) {
    const h = new Date(s.createdAt).getHours();
    buckets[h].sales += s.total;
    if (!isReturn(s)) buckets[h].invoices += 1;
    ids.set(s.id, h);
  }
  const revenue = lineRevenue(snap, sales);
  for (const i of snap.saleItems) {
    const h = ids.get(i.saleId);
    if (h === undefined) continue;
    buckets[h].profit += (revenue.get(i.id) ?? i.total) - i.qty * i.cost;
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
    if (!isReturn(s)) buckets[d].invoices += 1;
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
    if (isOpenCategory(p.categoryId)) continue; // services / open amounts are never "reordered"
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
