/**
 * The shop's own intelligence, worked out on this device from its sales, purchases, stock, debts and
 * expenses — no internet, nothing leaves the phone. Each function answers one question of a tool in
 * the AI center (when will it run out, what to buy, what sleeps on the shelves, which prices lose
 * money, what looks wrong…). Every function takes `now`, so the tests can fix the date.
 */
import type { Customer, Product, Purchase, PurchaseItem, Sale, Snapshot } from "@/lib/types";
import { DAY, ageingFor, capital, isOpenCategory, isReturn, lineRevenue, ts } from "@/lib/metrics";
import { isAdHoc } from "@/lib/cart";
import { round2, round3, sum2 } from "@/lib/money";
import { looseKey, nameSimilarity } from "@/lib/ai/smartline";
import { unitDef } from "@/lib/units";

const dayStart = (t: number) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
const live = (s: Sale) => s.status !== "void";
const realSale = (s: Sale) => s.status !== "void" && !isReturn(s);
const stocked = (p: Product) => p.active && !isOpenCategory(p.categoryId);
const daysBetween = (a: number, b: number) => Math.max(0, (a - b) / DAY);

/* ───────────────────────── demand ───────────────────────── */

export type Demand = { d7: number; d28: number; perDay: number; lastSold: number | null };

/** Base units sold per day (returns taken off): 60 % the last week, 40 % the last four weeks. */
export function demand(snap: Snapshot, now = Date.now()): Map<string, Demand> {
  const out = new Map<string, Demand>();
  const when = new Map<string, number>();
  for (const s of snap.sales) if (live(s)) when.set(s.id, ts(s.createdAt));
  for (const i of snap.saleItems) {
    const t = when.get(i.saleId);
    if (t === undefined || isAdHoc(i.productId)) continue;
    const d = out.get(i.productId) ?? { d7: 0, d28: 0, perDay: 0, lastSold: null };
    const age = (now - t) / DAY;
    if (age < 28) d.d28 += i.qty;
    if (age < 7) d.d7 += i.qty;
    if (i.qty > 0 && (d.lastSold === null || t > d.lastSold)) d.lastSold = t;
    out.set(i.productId, d);
  }
  for (const d of out.values()) {
    d.d7 = round3(d.d7); d.d28 = round3(d.d28);
    d.perDay = round3(Math.max(0, 0.6 * (d.d7 / 7) + 0.4 * (d.d28 / 28)));
  }
  return out;
}

/* ───────────────────────── 1. when will it run out ───────────────────────── */

export type StockoutRow = { product: Product; perDay: number; daysLeft: number; runsOutAt: number };

export function stockouts(snap: Snapshot, now = Date.now(), withinDays = 30): StockoutRow[] {
  const dm = demand(snap, now);
  const rows: StockoutRow[] = [];
  for (const p of snap.products) {
    if (!stocked(p)) continue;
    const d = dm.get(p.id);
    if (!d || d.perDay <= 0) continue;
    const daysLeft = p.stock > 0 ? p.stock / d.perDay : 0;
    if (daysLeft > withinDays) continue;
    rows.push({ product: p, perDay: d.perDay, daysLeft: Math.round(daysLeft * 10) / 10, runsOutAt: now + daysLeft * DAY });
  }
  return rows.sort((a, b) => a.daysLeft - b.daysLeft);
}

/* ───────────────────────── 2. what to buy ───────────────────────── */

export type ReorderLine = { product: Product; unit: string; factor: number; qty: number; cost: number; daysLeft: number };
export type ReorderGroup = { supplierId: string | null; supplierName: string; phone: string | null; lines: ReorderLine[]; total: number };

function lastPurchaseOf(snap: Snapshot): Map<string, { item: PurchaseItem; purchase: Purchase }> {
  const byId = new Map(snap.purchases.map((p) => [p.id, p]));
  const out = new Map<string, { item: PurchaseItem; purchase: Purchase; at: number }>();
  for (const i of snap.purchaseItems) {
    const pur = byId.get(i.purchaseId);
    if (!pur || isAdHoc(i.productId)) continue;
    const at = ts(pur.createdAt);
    const had = out.get(i.productId);
    if (!had || at > had.at) out.set(i.productId, { item: i, purchase: pur, at });
  }
  return out;
}

/** Enough for `days` days plus three days of safety, in the pack it is usually bought in, per supplier. */
export function reorderPlan(snap: Snapshot, days = 14, now = Date.now()): ReorderGroup[] {
  const dm = demand(snap, now);
  const last = lastPurchaseOf(snap);
  const groups = new Map<string, ReorderGroup>();
  for (const p of snap.products) {
    if (!stocked(p)) continue;
    const d = dm.get(p.id);
    const perDay = d?.perDay ?? 0;
    const need = Math.max(perDay * (days + 3), perDay > 0 ? 0 : p.minStock) - Math.max(0, p.stock);
    if (need <= 0 || (perDay <= 0 && p.stock > p.minStock)) continue;
    const lp = last.get(p.id);
    // the unit it was bought in last time, else its biggest pack that the need fills
    let unit = p.baseUnit, factor = 1;
    if (lp && lp.item.factor > 1) { unit = lp.item.unit; factor = lp.item.factor; }
    else for (const c of p.conversions) if (c.factor > factor && need / c.factor >= 0.8) { unit = c.unit; factor = c.factor; }
    // packs and pieces are whole; a weight or a volume to the half
    const whole = factor > 1 || unitDef(unit).family === "count";
    const qty = whole ? Math.max(1, Math.ceil(need / factor - 0.15)) : Math.ceil(need * 2) / 2;
    const unitCost = lp ? lp.item.total / Math.max(0.001, lp.item.qty) : p.costPrice;
    const sup = lp?.purchase.supplierId ? snap.suppliers.find((s) => s.id === lp.purchase.supplierId) ?? null : null;
    const key = sup?.id ?? "-";
    const g = groups.get(key) ?? { supplierId: sup?.id ?? null, supplierName: sup?.name ?? lp?.purchase.supplierName ?? "", phone: sup?.phone ?? null, lines: [], total: 0 };
    const cost = round2(qty * factor * unitCost);
    g.lines.push({ product: p, unit, factor, qty: round3(qty), cost, daysLeft: perDay > 0 ? Math.round(Math.max(0, p.stock) / perDay) : 0 });
    g.total = round2(g.total + cost);
    groups.set(key, g);
  }
  for (const g of groups.values()) g.lines.sort((a, b) => a.daysLeft - b.daysLeft);
  return [...groups.values()].sort((a, b) => b.total - a.total);
}

/* ───────────────────────── 3. what sleeps on the shelves ───────────────────────── */

export type DeadRow = { product: Product; idleDays: number; value: number; margin: number; discountPct: number };

export function deadStockRows(snap: Snapshot, days = 60, now = Date.now()): { rows: DeadRow[]; value: number; share: number } {
  const dm = demand(snap, now);
  const last = lastPurchaseOf(snap);
  const rows: DeadRow[] = [];
  for (const p of snap.products) {
    if (!stocked(p) || p.stock <= 0) continue;
    const sold = dm.get(p.id)?.lastSold ?? null;
    const since = sold ?? (last.get(p.id) ? ts(last.get(p.id)!.purchase.createdAt) : ts(p.updatedAt));
    const idle = Math.floor(daysBetween(now, since));
    if (idle < days) continue;
    const margin = p.sellPrice > 0 ? (p.sellPrice - p.costPrice) / p.sellPrice : 0;
    // half the margin, by 5 %, between 5 and 30 %: it still earns something
    const discountPct = margin > 0.06 ? Math.min(30, Math.max(5, Math.round((margin * 50) / 5) * 5)) : 0;
    rows.push({ product: p, idleDays: idle, value: round2(p.stock * p.costPrice), margin, discountPct });
  }
  rows.sort((a, b) => b.value - a.value);
  const value = round2(sum2(rows.map((r) => r.value)));
  const all = capital(snap).stockValue;
  return { rows, value, share: all > 0 ? value / all : 0 };
}

/* ───────────────────────── 4. ABC: the products that make the money ───────────────────────── */

export type AbcRow = { product: Product; revenue: number; profit: number; share: number; cls: "A" | "B" | "C" };

export function abc(snap: Snapshot, days = 90, now = Date.now()) {
  const from = now - days * DAY;
  const sales = snap.sales.filter((s) => live(s) && ts(s.createdAt) >= from);
  const rev = lineRevenue(snap, sales);
  const ids = new Set(sales.map((s) => s.id));
  const by = new Map<string, { revenue: number; profit: number }>();
  for (const i of snap.saleItems) {
    if (!ids.has(i.saleId) || isAdHoc(i.productId)) continue;
    const r = rev.get(i.id) ?? i.total;
    const g = by.get(i.productId) ?? { revenue: 0, profit: 0 };
    g.revenue += r; g.profit += r - i.qty * i.cost;
    by.set(i.productId, g);
  }
  const total = sum2([...by.values()].map((g) => Math.max(0, g.revenue)));
  const rows: AbcRow[] = [];
  let cum = 0;
  for (const [id, g] of [...by.entries()].sort((a, b) => b[1].revenue - a[1].revenue)) {
    const product = snap.products.find((p) => p.id === id);
    if (!product || g.revenue <= 0) continue;
    const share = total > 0 ? g.revenue / total : 0;
    const cls = cum < 0.8 ? "A" : cum < 0.95 ? "B" : "C";
    cum += share;
    rows.push({ product, revenue: round2(g.revenue), profit: round2(g.profit), share, cls });
  }
  const unsold = snap.products.filter((p) => stocked(p) && !by.has(p.id)).length;
  const count = (c: "A" | "B" | "C") => rows.filter((r) => r.cls === c).length;
  const revOf = (c: "A" | "B" | "C") => round2(sum2(rows.filter((r) => r.cls === c).map((r) => r.revenue)));
  return { rows, total: round2(total), unsold, counts: { A: count("A"), B: count("B"), C: count("C") }, revenue: { A: revOf("A"), B: revOf("B"), C: revOf("C") } };
}

/* ───────────────────────── 5. next week's sales ───────────────────────── */

export type ForecastDay = { day: number; revenue: number; profit: number };

export function forecast(snap: Snapshot, days = 7, now = Date.now()) {
  const today = dayStart(now);
  const span = 56;
  const daily = new Array(span).fill(0) as number[];
  let profitSum = 0, revSum = 0;
  const recent = snap.sales.filter((s) => live(s) && ts(s.createdAt) >= today - (span - 1) * DAY && ts(s.createdAt) < today + DAY);
  for (const s of recent) {
    const k = Math.round((today - dayStart(ts(s.createdAt))) / DAY);
    if (k >= 0 && k < span) daily[k] += s.total - (s.tax ?? 0);
  }
  const rev = lineRevenue(snap, recent.filter((s) => ts(s.createdAt) >= today - 27 * DAY));
  for (const i of snap.saleItems) {
    const r = rev.get(i.id);
    if (r === undefined) continue;
    revSum += r; profitSum += r - i.qty * i.cost;
  }
  const marginRatio = revSum > 0 ? profitSum / revSum : 0;
  // day k = k days ago (0 = today, which is not over: left out of the averages)
  const past = daily.slice(1);
  const activeDays = past.filter((v) => v > 0).length;
  const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
  const overall = avg(past);
  const weekday = (k: number) => new Date(today - k * DAY).getDay();
  const factor = Array.from({ length: 7 }, (_, w) => {
    const same = past.filter((_, k) => weekday(k + 1) === w);
    const f = overall > 0 && same.length ? avg(same) / overall : 1;
    return Math.min(2.5, Math.max(0.3, f || 1));
  });
  const last14 = past.slice(0, 14);
  const prev14 = past.slice(14, 28);
  const level = avg(last14.map((v, k) => v / (factor[weekday(k + 1)] || 1)));
  const trend = (avg(last14) - avg(prev14)) / 14 / 2;
  const out: ForecastDay[] = [];
  for (let k = 1; k <= days; k++) {
    const t = today + k * DAY;
    const r = Math.max(0, (level + trend * k) * factor[new Date(t).getDay()]);
    out.push({ day: t, revenue: round2(r), profit: round2(r * marginRatio) });
  }
  const lastWeek = round2(sum2(past.slice(0, 7)));
  const total = round2(sum2(out.map((d) => d.revenue)));
  return {
    days: out, total, profit: round2(sum2(out.map((d) => d.profit))), lastWeek,
    change: lastWeek > 0 ? (total - lastWeek) / lastWeek : 0,
    confidence: activeDays >= 28 ? "good" : activeDays >= 10 ? "fair" : "low",
  } as const;
}

/* ───────────────────────── 6. busy hours ───────────────────────── */

export function peakMap(snap: Snapshot, days = 28, now = Date.now()) {
  const grid = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => ({ invoices: 0, revenue: 0 })));
  for (const s of snap.sales) {
    if (!realSale(s) || ts(s.createdAt) < now - days * DAY) continue;
    const d = new Date(s.createdAt);
    const cell = grid[d.getDay()][d.getHours()];
    cell.invoices += 1; cell.revenue += s.total;
  }
  const cells = grid.flatMap((row, day) => row.map((c, hour) => ({ day, hour, invoices: c.invoices, revenue: round2(c.revenue) })));
  const open = cells.filter((c) => c.invoices > 0);
  const top = [...open].sort((a, b) => b.revenue - a.revenue).slice(0, 3);
  const hours = Array.from({ length: 24 }, (_, h) => ({ hour: h, invoices: sum2(grid.map((r) => r[h].invoices)), revenue: round2(sum2(grid.map((r) => r[h].revenue))) }));
  const usedHours = hours.filter((h) => h.invoices > 0);
  const quiet = [...usedHours].sort((a, b) => a.revenue - b.revenue).slice(0, 2);
  const max = Math.max(1, ...cells.map((c) => c.revenue));
  return { grid: cells, top, quiet, max, hours };
}

/* ───────────────────────── 7. sold together ───────────────────────── */

export type PairRow = { a: Product; b: Product; together: number; confidence: number; lift: number };

export function basketPairs(snap: Snapshot, days = 90, now = Date.now(), limit = 12): { pairs: PairRow[]; baskets: number } {
  const ids = new Set(snap.sales.filter((s) => realSale(s) && ts(s.createdAt) >= now - days * DAY).map((s) => s.id));
  const bySale = new Map<string, Set<string>>();
  const prodOk = new Set(snap.products.filter(stocked).map((p) => p.id));
  for (const i of snap.saleItems) {
    if (!ids.has(i.saleId) || !prodOk.has(i.productId)) continue;
    const set = bySale.get(i.saleId) ?? new Set<string>();
    set.add(i.productId);
    bySale.set(i.saleId, set);
  }
  const baskets = [...bySale.values()].filter((s) => s.size >= 1);
  const n = baskets.length;
  const single = new Map<string, number>();
  const pair = new Map<string, number>();
  for (const b of baskets) {
    const list = [...b].sort();
    for (const x of list) single.set(x, (single.get(x) ?? 0) + 1);
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const k = `${list[i]}|${list[j]}`;
      pair.set(k, (pair.get(k) ?? 0) + 1);
    }
  }
  const rows: PairRow[] = [];
  for (const [k, together] of pair) {
    if (together < 2) continue;
    const [x, y] = k.split("|");
    const cx = single.get(x)!, cy = single.get(y)!;
    const confidence = Math.max(together / cx, together / cy);
    const lift = n > 0 ? together / ((cx / n) * (cy / n) * n) : 0;
    if (lift < 1.2) continue;
    const a = snap.products.find((p) => p.id === x)!, b = snap.products.find((p) => p.id === y)!;
    rows.push({ a, b, together, confidence, lift: Math.round(lift * 10) / 10 });
  }
  return { pairs: rows.sort((p, q) => q.together * q.lift - p.together * p.lift).slice(0, limit), baskets: n };
}

/* ───────────────────────── 8. prices that lose money ───────────────────────── */

/** Rounded up to a price people like: 0.25 under 5, 0.50 under 20, 1 under 100, 5 under 500, else 10. */
export function nicePrice(x: number): number {
  const step = x < 5 ? 0.25 : x < 20 ? 0.5 : x < 100 ? 1 : x < 500 ? 5 : 10;
  return round2(Math.ceil((x - 1e-9) / step) * step);
}

export type PriceRow = { product: Product; cost: number; sell: number; margin: number; kind: "below" | "thin" | "pack"; suggested: number; unit: string | null };

export function priceReview(snap: Snapshot, targetPct = snap.shop.defaultMargin || 15): PriceRow[] {
  const last = lastPurchaseOf(snap);
  const target = Math.min(0.6, Math.max(0.03, targetPct / 100));
  const rows: PriceRow[] = [];
  for (const p of snap.products) {
    if (!stocked(p) || p.sellPrice <= 0) continue;
    const lp = last.get(p.id);
    const lastCost = lp ? lp.item.total / Math.max(0.001, lp.item.qty) : 0;
    const cost = Math.max(p.costPrice, lastCost);
    if (cost <= 0) continue;
    const margin = (p.sellPrice - cost) / p.sellPrice;
    const suggested = nicePrice(cost / (1 - target));
    if (p.sellPrice < cost - 0.001) rows.push({ product: p, cost, sell: p.sellPrice, margin, kind: "below", suggested, unit: null });
    else if (margin < target / 2 && suggested > p.sellPrice) rows.push({ product: p, cost, sell: p.sellPrice, margin, kind: "thin", suggested, unit: null });
    for (const c of p.conversions) {
      if (!c.price || c.price <= 0) continue;
      const packCost = cost * c.factor;
      if (c.price < packCost - 0.001) rows.push({ product: p, cost: round2(packCost), sell: c.price, margin: (c.price - packCost) / c.price, kind: "pack", suggested: nicePrice(packCost / (1 - target)), unit: c.unit });
    }
  }
  const order = { below: 0, pack: 1, thin: 2 };
  return rows.sort((a, b) => order[a.kind] - order[b.kind] || a.margin - b.margin);
}

/* ───────────────────────── 9. what looks wrong ───────────────────────── */

export type Finding = {
  kind: "belowCost" | "bigDiscount" | "priceTypo" | "dupPurchase" | "costJump" | "negativeStock" | "bigExpense";
  level: "high" | "mid";
  at: number;
  /** what it is about: an invoice ref, a product, an expense */
  ref: string;
  amount: number;
  extra?: string;
};

export function anomalies(snap: Snapshot, days = 30, now = Date.now()): Finding[] {
  const out: Finding[] = [];
  const from = now - days * DAY;
  const sales = snap.sales.filter((s) => realSale(s) && ts(s.createdAt) >= from);
  const rev = lineRevenue(snap, sales);
  const saleOf = new Map(sales.map((s) => [s.id, s]));
  const loss = new Map<string, number>();
  for (const i of snap.saleItems) {
    const s = saleOf.get(i.saleId);
    if (!s || isAdHoc(i.productId) || i.qty <= 0) continue;
    const net = rev.get(i.id) ?? i.total;
    if (i.cost > 0 && net < i.qty * i.cost - 0.01) loss.set(s.id, (loss.get(s.id) ?? 0) + (i.qty * i.cost - net));
    const p = snap.products.find((x) => x.id === i.productId);
    const unitPrice = i.total / i.qty;
    if (p && p.sellPrice > 0 && !i.amount && (unitPrice > p.sellPrice * 3.5 || unitPrice < p.sellPrice / 3.5)) {
      out.push({ kind: "priceTypo", level: "high", at: ts(s.createdAt), ref: s.ref, amount: round2(i.total), extra: p.name });
    }
  }
  for (const [id, l] of loss) {
    const s = saleOf.get(id)!;
    out.push({ kind: "belowCost", level: l > 50 ? "high" : "mid", at: ts(s.createdAt), ref: s.ref, amount: round2(l) });
  }
  for (const s of sales) {
    const base = s.subtotal || s.total + s.discount;
    if (s.discount > 5 && base > 0 && s.discount / base > 0.2) {
      out.push({ kind: "bigDiscount", level: s.discount / base > 0.4 ? "high" : "mid", at: ts(s.createdAt), ref: s.ref, amount: round2(s.discount), extra: `${Math.round((s.discount / base) * 100)}%` });
    }
  }
  const purchases = snap.purchases.filter((p) => ts(p.createdAt) >= from).sort((a, b) => ts(a.createdAt) - ts(b.createdAt));
  for (let i = 0; i < purchases.length; i++) for (let j = i + 1; j < purchases.length; j++) {
    const a = purchases[i], b = purchases[j];
    if (ts(b.createdAt) - ts(a.createdAt) > 2 * DAY) break;
    if (a.supplierId && a.supplierId === b.supplierId && Math.abs(a.total - b.total) < 0.01 && a.total > 0) {
      out.push({ kind: "dupPurchase", level: "mid", at: ts(b.createdAt), ref: `${a.ref} · ${b.ref}`, amount: round2(b.total), extra: b.supplierName ?? "" });
    }
  }
  // a cost far from the last one (×1.5 or ÷1.5): a typing mistake, or a supplier's new price
  const byPurchase = new Map(snap.purchases.map((p) => [p.id, p]));
  const items = snap.purchaseItems.filter((i) => byPurchase.has(i.purchaseId) && !isAdHoc(i.productId) && i.qty > 0)
    .sort((a, b) => ts(byPurchase.get(a.purchaseId)!.createdAt) - ts(byPurchase.get(b.purchaseId)!.createdAt));
  const lastCost = new Map<string, number>();
  for (const i of items) {
    const unit = i.total / i.qty;
    const before = lastCost.get(i.productId);
    const pur = byPurchase.get(i.purchaseId)!;
    if (before && ts(pur.createdAt) >= from && (unit > before * 1.5 || unit < before / 1.5)) {
      out.push({ kind: "costJump", level: unit > before * 2.5 || unit < before / 2.5 ? "high" : "mid", at: ts(pur.createdAt), ref: pur.ref, amount: round2(unit), extra: `${i.name} · ${round2(before)} → ${round2(unit)}` });
    }
    lastCost.set(i.productId, unit);
  }
  for (const p of snap.products) {
    if (stocked(p) && p.stock < -0.0005) out.push({ kind: "negativeStock", level: "mid", at: ts(p.updatedAt), ref: p.name, amount: round3(p.stock) });
  }
  const byCat = new Map<string, number[]>();
  for (const e of snap.expenses) if (ts(e.createdAt) >= now - 180 * DAY) byCat.set(e.category, [...(byCat.get(e.category) ?? []), e.amount]);
  for (const e of snap.expenses) {
    if (ts(e.createdAt) < from) continue;
    const all = (byCat.get(e.category) ?? []).filter((x) => x !== e.amount).sort((a, b) => a - b);
    if (all.length < 3) continue;
    const median = all[Math.floor(all.length / 2)];
    if (median > 0 && e.amount > median * 3) out.push({ kind: "bigExpense", level: "mid", at: ts(e.createdAt), ref: e.category, amount: round2(e.amount), extra: e.note ?? "" });
  }
  return out.sort((a, b) => (a.level === b.level ? b.at - a.at : a.level === "high" ? -1 : 1));
}

/* ───────────────────────── 10. the sellers ───────────────────────── */

export type SellerRow = {
  staffId: string; name: string; invoices: number; revenue: number; avgBasket: number; discount: number; discountRate: number;
  voids: number; voidAmount: number; returns: number; returnAmount: number; creditRate: number; belowCost: number; flags: string[];
};

export function sellerWatch(snap: Snapshot, days = 30, now = Date.now()): SellerRow[] {
  const from = now - days * DAY;
  const inRangeSales = snap.sales.filter((s) => ts(s.createdAt) >= from);
  const below = new Set(anomalies(snap, days, now).filter((f) => f.kind === "belowCost").map((f) => f.ref));
  const rows = new Map<string, SellerRow>();
  const row = (id: string | null, name: string | null) => {
    const key = id ?? "-";
    const had = rows.get(key);
    if (had) return had;
    const staff = id ? snap.staff.find((x) => x.id === id) : undefined;
    const r: SellerRow = { staffId: key, name: staff?.name ?? name ?? "—", invoices: 0, revenue: 0, avgBasket: 0, discount: 0, discountRate: 0, voids: 0, voidAmount: 0, returns: 0, returnAmount: 0, creditRate: 0, belowCost: 0, flags: [] };
    rows.set(key, r);
    return r;
  };
  const credit = new Map<string, number>();
  for (const s of inRangeSales) {
    const r = row(s.staffId, s.staffName);
    if (s.status === "void") { r.voids++; r.voidAmount += s.total; continue; }
    if (isReturn(s)) { r.returns++; r.returnAmount += Math.abs(s.total); continue; }
    r.invoices++; r.revenue += s.total; r.discount += s.discount;
    credit.set(r.staffId, (credit.get(r.staffId) ?? 0) + s.paidCredit);
    if (below.has(s.ref)) r.belowCost++;
  }
  const list = [...rows.values()].filter((r) => r.invoices + r.voids + r.returns > 0);
  for (const r of list) {
    r.revenue = round2(r.revenue); r.discount = round2(r.discount); r.voidAmount = round2(r.voidAmount); r.returnAmount = round2(r.returnAmount);
    r.avgBasket = r.invoices ? round2(r.revenue / r.invoices) : 0;
    r.discountRate = r.revenue + r.discount > 0 ? r.discount / (r.revenue + r.discount) : 0;
    r.creditRate = r.revenue > 0 ? (credit.get(r.staffId) ?? 0) / r.revenue : 0;
  }
  const team = (f: (r: SellerRow) => number) => (list.length ? list.reduce((a, r) => a + f(r), 0) / list.length : 0);
  const avgDisc = team((r) => r.discountRate);
  const avgVoid = team((r) => r.voids / Math.max(1, r.invoices));
  const avgRet = team((r) => r.returns / Math.max(1, r.invoices));
  for (const r of list) {
    if (r.discountRate > 0.03 && r.discountRate > avgDisc * 2) r.flags.push("discount");
    if (r.voids >= 3 && r.voids / Math.max(1, r.invoices) > avgVoid * 2) r.flags.push("voids");
    if (r.returns >= 3 && r.returns / Math.max(1, r.invoices) > avgRet * 2) r.flags.push("returns");
    if (r.belowCost >= 2) r.flags.push("belowCost");
  }
  return list.sort((a, b) => b.flags.length - a.flags.length || b.revenue - a.revenue);
}

/* ───────────────────────── 11. debts at risk ───────────────────────── */

export type RiskRow = { customer: Customer; balance: number; overdue: number; daysSincePay: number | null; score: number; level: "high" | "mid" | "low"; growing: boolean; overLimit: boolean };

export function creditRisk(snap: Snapshot, now = Date.now()): RiskRow[] {
  const rows: RiskRow[] = [];
  for (const c of snap.customers) {
    if (c.balance <= 0.004) continue;
    const age = ageingFor(snap, "customer", c.id);
    const pays = snap.payments.filter((p) => p.partyType === "customer" && p.partyId === c.id).map((p) => ts(p.createdAt));
    const firstCredit = snap.sales.filter((s) => s.customerId === c.id && live(s) && s.paidCredit > 0).map((s) => ts(s.createdAt)).sort((a, b) => a - b)[0];
    const lastPay = pays.length ? Math.max(...pays) : null;
    const since = lastPay ?? firstCredit ?? null;
    const daysSincePay = since !== null ? Math.floor(daysBetween(now, since)) : null;
    const total = Math.max(age.total, 0.01);
    const added = sum2(snap.sales.filter((s) => s.customerId === c.id && live(s) && ts(s.createdAt) >= now - 30 * DAY).map((s) => s.paidCredit));
    const paid = sum2(snap.payments.filter((p) => p.partyType === "customer" && p.partyId === c.id && ts(p.createdAt) >= now - 30 * DAY).map((p) => p.amount));
    const growing = added > paid + 0.01;
    const overLimit = c.creditLimit > 0 && c.balance > c.creditLimit;
    const util = c.creditLimit > 0 ? c.balance / c.creditLimit : 0;
    const overdue = round2(age.d30 + age.d60 + age.over60);
    const score = Math.round(
      40 * Math.min(1, (age.over60 + 0.6 * age.d60 + 0.25 * age.d30) / total)
      + 30 * Math.min(1, (daysSincePay ?? 0) / 90)
      + 20 * (util > 1 ? 1 : util > 0.8 ? 0.5 : 0)
      + 10 * (growing ? 1 : 0),
    );
    rows.push({ customer: c, balance: round2(c.balance), overdue, daysSincePay, score, level: score >= 60 ? "high" : score >= 35 ? "mid" : "low", growing, overLimit });
  }
  return rows.sort((a, b) => b.score - a.score || b.balance - a.balance);
}

/* ───────────────────────── 12. the customers ───────────────────────── */

export type Segment = "champions" | "loyal" | "new" | "atRisk" | "sleeping" | "others";
export type CustomerRow = { customer: Customer; recency: number; frequency: number; monetary: number; segment: Segment };

export function segments(snap: Snapshot, now = Date.now()) {
  const stats = new Map<string, { last: number; first: number; f: number; m: number }>();
  for (const s of snap.sales) {
    if (!s.customerId || !realSale(s)) continue;
    const t = ts(s.createdAt);
    const g = stats.get(s.customerId) ?? { last: 0, first: Infinity, f: 0, m: 0 };
    g.last = Math.max(g.last, t); g.first = Math.min(g.first, t);
    if (t >= now - 180 * DAY) { g.f += 1; g.m += s.total; }
    stats.set(s.customerId, g);
  }
  const ms = [...stats.values()].map((g) => g.m).filter((m) => m > 0).sort((a, b) => a - b);
  const median = ms.length ? ms[Math.floor(ms.length / 2)] : 0;
  const rows: CustomerRow[] = [];
  for (const c of snap.customers) {
    const g = stats.get(c.id);
    if (!g || g.last < now - 365 * DAY) continue;
    const recency = Math.floor(daysBetween(now, g.last));
    const r = recency <= 7 ? 5 : recency <= 14 ? 4 : recency <= 30 ? 3 : recency <= 60 ? 2 : 1;
    const f = g.f >= 12 ? 5 : g.f >= 6 ? 4 : g.f >= 3 ? 3 : g.f >= 2 ? 2 : 1;
    const m = median > 0 ? (g.m >= 2 * median ? 5 : g.m >= 1.2 * median ? 4 : g.m >= 0.8 * median ? 3 : g.m >= 0.4 * median ? 2 : 1) : 1;
    const segment: Segment = r >= 4 && f >= 4 ? "champions"
      : daysBetween(now, g.first) <= 30 && g.f <= 2 ? "new"
        : f >= 4 && r >= 3 ? "loyal"
          : r <= 2 && f >= 3 ? "atRisk"
            : r === 1 ? "sleeping"
              : m >= 5 && r >= 3 ? "loyal" : "others";
    rows.push({ customer: c, recency, frequency: g.f, monetary: round2(g.m), segment });
  }
  const order: Segment[] = ["champions", "loyal", "new", "atRisk", "sleeping", "others"];
  return { rows: rows.sort((a, b) => order.indexOf(a.segment) - order.indexOf(b.segment) || b.monetary - a.monetary), order };
}

/* ───────────────────────── 13. the same product twice ───────────────────────── */

export type DupRow = { a: Product; b: Product; score: number; why: "name" | "barcode" };

export function duplicates(snap: Snapshot, limit = 30): DupRow[] {
  const list = snap.products.filter(stocked);
  const out: DupRow[] = [];
  const seen = new Set<string>();
  const byCode = new Map<string, Product[]>();
  for (const p of list) if (p.barcode) byCode.set(p.barcode, [...(byCode.get(p.barcode) ?? []), p]);
  for (const same of byCode.values()) for (let i = 0; i < same.length; i++) for (let j = i + 1; j < same.length; j++) {
    seen.add(`${same[i].id}|${same[j].id}`);
    out.push({ a: same[i], b: same[j], score: 1, why: "barcode" });
  }
  // only names that start alike are compared (a few hundred products stay quick)
  const blocks = new Map<string, Product[]>();
  for (const p of list) {
    const k = looseKey(p.name).replace(/\s/g, "").slice(0, 2);
    if (k) blocks.set(k, [...(blocks.get(k) ?? []), p]);
  }
  for (const block of blocks.values()) {
    if (block.length > 400) continue;
    for (let i = 0; i < block.length; i++) for (let j = i + 1; j < block.length; j++) {
      const a = block[i], b = block[j];
      const key = `${a.id}|${b.id}`;
      if (seen.has(key) || a.baseUnit !== b.baseUnit && looseKey(a.name) !== looseKey(b.name)) continue;
      const score = nameSimilarity(a.name, b.name);
      if (score >= 0.9 || looseKey(a.name) === looseKey(b.name)) { seen.add(key); out.push({ a, b, score, why: "name" }); }
    }
  }
  return out.sort((x, y) => y.score - x.score).slice(0, limit);
}

/* ───────────────────────── 14. the shop's health ───────────────────────── */

export type HealthPart = { key: "margin" | "growth" | "deadStock" | "stockouts" | "debts" | "expenses" | "cash"; score: number; value: number };

export function health(snap: Snapshot, now = Date.now()) {
  const from = now - 30 * DAY, prevFrom = now - 60 * DAY;
  const cur = snap.sales.filter((s) => live(s) && ts(s.createdAt) >= from);
  const prev = snap.sales.filter((s) => live(s) && ts(s.createdAt) >= prevFrom && ts(s.createdAt) < from);
  const rev = lineRevenue(snap, cur);
  let revenue = 0, profit = 0;
  for (const i of snap.saleItems) { const r = rev.get(i.id); if (r === undefined) continue; revenue += r; profit += r - i.qty * i.cost; }
  const prevRevenue = sum2(prev.map((s) => s.total - (s.tax ?? 0)));
  const expenses = sum2(snap.expenses.filter((e) => ts(e.createdAt) >= from).map((e) => e.amount));
  const cap = capital(snap);
  const dead = deadStockRows(snap, 60, now);
  const top = abc(snap, 90, now).rows.filter((r) => r.cls === "A");
  const outOfStock = top.filter((r) => r.product.stock <= 0).length;
  const customerDebt = sum2(snap.customers.map((c) => Math.max(0, c.balance)));
  const supplierDebt = sum2(snap.suppliers.map((s) => Math.max(0, s.balance)));
  const clamp = (x: number) => Math.round(Math.min(100, Math.max(0, x)));
  const lin = (v: number, bad: number, good: number) => clamp(((v - bad) / (good - bad)) * 100);
  const margin = revenue > 0 ? profit / revenue : 0;
  const growth = prevRevenue > 0 ? (revenue - prevRevenue) / prevRevenue : revenue > 0 ? 0.1 : 0;
  const parts: HealthPart[] = [
    { key: "margin", value: margin, score: lin(margin, 0.03, 0.25) },
    { key: "growth", value: growth, score: lin(growth, -0.3, 0.1) },
    { key: "deadStock", value: dead.share, score: lin(dead.share, 0.5, 0) },
    { key: "stockouts", value: top.length ? outOfStock / top.length : 0, score: top.length ? lin(outOfStock / top.length, 0.3, 0) : 100 },
    { key: "debts", value: revenue > 0 ? customerDebt / revenue : customerDebt > 0 ? 1 : 0, score: lin(revenue > 0 ? customerDebt / revenue : customerDebt > 0 ? 1 : 0, 1, 0.1) },
    { key: "expenses", value: profit > 0 ? expenses / profit : expenses > 0 ? 1 : 0, score: lin(profit > 0 ? expenses / profit : expenses > 0 ? 1.2 : 0, 1, 0.3) },
    { key: "cash", value: supplierDebt > 0 ? cap.liquidity / supplierDebt : 2, score: lin(supplierDebt > 0 ? cap.liquidity / supplierDebt : 2, 0.3, 1.5) },
  ];
  const weights = { margin: 20, growth: 15, deadStock: 15, stockouts: 15, debts: 15, expenses: 10, cash: 10 };
  const score = Math.round(parts.reduce((a, p) => a + p.score * weights[p.key], 0) / 100);
  return { score, parts, revenue: round2(revenue), profit: round2(profit) };
}

/* ───────────────────────── the facts given to the writer and the assistant ───────────────────────── */

export type Facts = ReturnType<typeof facts>;

/** The shop's figures for a period, small enough to send to Gemini (no phone numbers). */
export function facts(snap: Snapshot, days = 30, now = Date.now()) {
  const from = now - days * DAY, prevFrom = now - 2 * days * DAY;
  const cur = snap.sales.filter((s) => live(s) && ts(s.createdAt) >= from);
  const prev = snap.sales.filter((s) => live(s) && ts(s.createdAt) >= prevFrom && ts(s.createdAt) < from);
  const rev = lineRevenue(snap, cur);
  const byProduct = new Map<string, { name: string; qty: number; unit: string; revenue: number; profit: number }>();
  let revenue = 0, profit = 0;
  for (const i of snap.saleItems) {
    const r = rev.get(i.id);
    if (r === undefined) continue;
    revenue += r; profit += r - i.qty * i.cost;
    const p = snap.products.find((x) => x.id === i.productId);
    const g = byProduct.get(i.productId) ?? { name: i.name, qty: 0, unit: p?.baseUnit ?? i.unit, revenue: 0, profit: 0 };
    g.qty += i.qty; g.revenue += r; g.profit += r - i.qty * i.cost;
    byProduct.set(i.productId, g);
  }
  const prevRevenue = sum2(prev.map((s) => s.total - (s.tax ?? 0)));
  const real = cur.filter((s) => !isReturn(s));
  const exp = snap.expenses.filter((e) => ts(e.createdAt) >= from);
  const expByCat: Record<string, number> = {};
  for (const e of exp) expByCat[e.category] = round2((expByCat[e.category] ?? 0) + e.amount);
  const purchases = snap.purchases.filter((p) => ts(p.createdAt) >= from);
  const cap = capital(snap);
  const products = [...byProduct.values()].map((g) => ({ ...g, qty: round3(g.qty), revenue: round2(g.revenue), profit: round2(g.profit) }));
  const daily = new Map<string, number>();
  for (const s of cur) { const d = new Date(s.createdAt).toISOString().slice(0, 10); daily.set(d, round2((daily.get(d) ?? 0) + s.total)); }
  return {
    shop: snap.shop.name, currency: snap.shop.currency || "MAD", days, today: new Date(now).toISOString().slice(0, 10),
    revenue: round2(revenue), profit: round2(profit), invoices: real.length, avgBasket: real.length ? round2(sum2(real.map((s) => s.total)) / real.length) : 0,
    previousRevenue: round2(prevRevenue), growthPct: prevRevenue > 0 ? Math.round(((revenue - prevRevenue) / prevRevenue) * 1000) / 10 : null,
    cash: round2(sum2(real.map((s) => s.paidCash))), card: round2(sum2(real.map((s) => s.paidCard))), credit: round2(sum2(real.map((s) => s.paidCredit))),
    purchases: round2(sum2(purchases.map((p) => p.total))), expenses: round2(sum2(exp.map((e) => e.amount))), expensesByCategory: expByCat,
    topProducts: [...products].sort((a, b) => b.revenue - a.revenue).slice(0, 12),
    mostProfitable: [...products].sort((a, b) => b.profit - a.profit).slice(0, 5).map((p) => ({ name: p.name, profit: p.profit })),
    runningOut: stockouts(snap, now, 10).slice(0, 10).map((r) => ({ name: r.product.name, stock: round3(r.product.stock), unit: r.product.baseUnit, daysLeft: r.daysLeft })),
    sleeping: deadStockRows(snap, 60, now).rows.slice(0, 8).map((r) => ({ name: r.product.name, idleDays: r.idleDays, value: r.value })),
    debtors: creditRisk(snap, now).slice(0, 10).map((r) => ({ name: r.customer.name, balance: r.balance, overdue: r.overdue, risk: r.level })),
    customerDebt: round2(sum2(snap.customers.map((c) => Math.max(0, c.balance)))),
    supplierDebt: round2(sum2(snap.suppliers.map((s) => Math.max(0, s.balance)))),
    suppliersOwed: snap.suppliers.filter((s) => s.balance > 0).sort((a, b) => b.balance - a.balance).slice(0, 6).map((s) => ({ name: s.name, balance: round2(s.balance) })),
    liquidity: round2(cap.liquidity), stockValue: round2(cap.stockValue), productsCount: snap.products.filter(stocked).length,
    sellers: sellerWatch(snap, days, now).slice(0, 8).map((r) => ({ name: r.name, invoices: r.invoices, revenue: r.revenue, discount: r.discount })),
    dailySales: [...daily.entries()].sort().slice(-14).map(([date, total]) => ({ date, total })),
    warnings: anomalies(snap, days, now).length,
    health: health(snap, now).score,
  };
}

/* ───────────────────────── messages written on the device ───────────────────────── */

/** A Moroccan number for wa.me: 06… / 07… → 2126… ; already international stays. */
export function waNumber(phone: string | null | undefined): string | null {
  const d = String(phone ?? "").replace(/[^\d+]/g, "").replace(/^\+/, "").replace(/^00/, "");
  if (!d) return null;
  if (/^0[5-7]\d{8}$/.test(d)) return `212${d.slice(1)}`;
  if (/^[5-7]\d{8}$/.test(d)) return `212${d}`;
  return d.length >= 9 ? d : null;
}

export const waLink = (phone: string | null | undefined, text: string) => {
  const n = waNumber(phone);
  return `https://wa.me/${n ?? ""}?text=${encodeURIComponent(text)}`;
};

export type Tone = "formal" | "darija" | "fr";

/** A polite reminder of what a customer owes, in three ways of saying it. */
export function debtText(o: { name: string; amount: string; shop: string; tone: Tone }): string {
  if (o.tone === "darija") return `السلام عليكم ${o.name}، كيف داير؟ غير كنفكرك بلي باقي عندك ${o.amount} ف ${o.shop}. إلا قدرتي تدوز هاد الأيام نكونو متشكرين بزاف. الله يخليك.`;
  if (o.tone === "fr") return `Bonjour ${o.name}, nous vous rappelons gentiment qu'il reste ${o.amount} à régler chez ${o.shop}. Merci de passer dès que possible. Bonne journée !`;
  return `السلام عليكم ${o.name}، نرجو أن تكون بخير. نذكّركم بلطف بأن المبلغ المتبقي عليكم لدى ${o.shop} هو ${o.amount}. نشكركم على تفضلكم بتسديده في أقرب وقت يناسبكم.`;
}

/** An offer post written without the internet (the AI writer does better when it is set up). */
export function promoText(o: { shop: string; items: { name: string; price: string }[]; tone: Tone; kind: "offer" | "new" | "clearance" }): string {
  const lines = o.items.map((x) => `• ${x.name} — ${x.price}`).join("\n");
  if (o.tone === "fr") {
    const head = o.kind === "new" ? `Nouveau chez ${o.shop} !` : o.kind === "clearance" ? `Petits prix chez ${o.shop} : jusqu'à épuisement du stock` : `Offre spéciale chez ${o.shop} !`;
    return `${head}\n${lines}\nVenez vite, on vous attend 🌟`;
  }
  if (o.tone === "darija") {
    const head = o.kind === "new" ? `جديد عند ${o.shop}!` : o.kind === "clearance" ? `تخفيضات عند ${o.shop} حتى يسالي الستوك` : `عرض خاص عند ${o.shop}!`;
    return `${head}\n${lines}\nمرحبا بيكم، كنتسناوكم 🌟`;
  }
  const head = o.kind === "new" ? `وصل جديد إلى ${o.shop}!` : o.kind === "clearance" ? `تخفيضات في ${o.shop} حتى نفاد الكمية` : `عرض خاص في ${o.shop}!`;
  return `${head}\n${lines}\nننتظر زيارتكم 🌟`;
}
