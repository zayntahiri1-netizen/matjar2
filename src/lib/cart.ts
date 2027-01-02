import type { CartLine, Product } from "@/lib/types";
import { unitDef } from "@/lib/units";
import { OPEN_CATEGORY_ID, OPEN_CATEGORY_NAME } from "@/lib/metrics";
import { allocate, round2, round3, round6, sum2 } from "@/lib/money";

export { OPEN_CATEGORY_ID, OPEN_CATEGORY_NAME };

/** How many base units are inside 1 of `unit` for this product. */
export function factorFor(p: Product, unit: string): number {
  if (unit === p.baseUnit) return 1;
  const declared = p.conversions.find((c) => c.unit === unit);
  if (declared) return declared.factor;
  const a = unitDef(unit);
  const b = unitDef(p.baseUnit);
  if (a.family === b.family) return a.factor / b.factor;
  return 1;
}

/**
 * Selling price of ONE `unit` of the product.
 *  • a unit with its own price uses it (5 kg box of dates = 145, while 1 kg = 45)
 *  • otherwise base price × factor, kept to 6 decimals (1 g of a 45/kg product = 0.045):
 *    rounding the unit price to the cent first made 200 g cost 10.00 instead of 9.00
 */
export function priceFor(p: Product, unit: string, wholesale = false): number {
  const factor = factorFor(p, unit);
  const conv = unit === p.baseUnit ? null : p.conversions.find((c) => c.unit === unit);
  const own = Number(conv?.price) > 0 ? Number(conv!.price) : 0;
  if (wholesale) {
    if (Number(conv?.wholesale) > 0) return round6(Number(conv!.wholesale));
    const fromBase = p.wholesalePrice > 0 ? p.wholesalePrice * factor : 0;
    // a unit with its own retail price is never dearer at wholesale than at retail
    if (own > 0) return round6(fromBase > 0 ? Math.min(own, fromBase) : own);
    if (fromBase > 0) return round6(fromBase);
  }
  if (own > 0) return round6(own);
  return round6(p.sellPrice * factor);
}

/** Cost of ONE `unit` (cost price is kept per base unit). */
export function costFor(p: Product, unit: string): number {
  return round6(p.costPrice * factorFor(p, unit));
}

/** All units this product can be sold/bought in (base + declared + same family). */
/**
 * The unit an invoice line is in, when the invoice does not say: the product's own unit (or one of
 * its declared packs) whose known cost is closest to the invoice's unit price. A bottle of 5 L at
 * 78 is 6 bottles, not 6 litres, when one litre costs about 15.60.
 */
export function unitForPrice(p: Product, unitPrice: number, readUnit?: string | null): string {
  const options = [p.baseUnit, ...p.conversions.map((c) => c.unit)];
  if (readUnit && unitOptions(p).includes(readUnit)) return readUnit;
  const ref = p.costPrice > 0 ? p.costPrice : p.sellPrice;
  if (!(ref > 0) || !(unitPrice > 0) || options.length < 2) return p.baseUnit;
  let best = p.baseUnit, err = Infinity;
  for (const u of options) {
    const e = Math.abs(Math.log(unitPrice / (ref * factorFor(p, u))));
    if (e < err - 1e-9) { err = e; best = u; }
  }
  return best;
}

export function unitOptions(p: Product): string[] {
  const set = new Set<string>([p.baseUnit, ...p.conversions.map((c) => c.unit)]);
  if (unitDef(p.baseUnit).family !== "count") {
    for (const u of ["piece", "g", "kg", "ml", "l", "cm", "m", "m2", "box", "carton", "dozen", "bag", "bottle"]) {
      if (unitDef(u).family === unitDef(p.baseUnit).family) set.add(u);
    }
  }
  return [...set];
}

export function stockIn(p: Product, unit: string): number {
  return round3(p.stock / (factorFor(p, unit) || 1));
}

/** True for products sold by weight, volume or length (the scale decides the quantity). */
export const isMeasured = (p: Product) => unitDef(p.baseUnit).family !== "count";

/** True for credit kept in money (phone top-up): its quantity is itself an amount of the currency. */
export const isMoney = (p: Pick<Product, "baseUnit">) => unitDef(p.baseUnit).family === "money";

/** The small or big unit a weight, volume or length is also said in (kg ↔ g, L ↔ ml, m ↔ cm). */
const OTHER_SIZE: Record<string, string> = { kg: "g", g: "kg", l: "ml", ml: "l", m: "cm", cm: "m", ton: "kg", quintal: "kg" };

/**
 * The stock said in every unit the product is counted in: its base unit, each of its packs and,
 * for a weight or volume, the other size (10 kg of dates = 2 cartons of 5 kg = 10000 g).
 */
export function stockViews(p: Product, opts?: { otherSize?: boolean }): { unit: string; qty: number }[] {
  const out = [{ unit: p.baseUnit, qty: round3(p.stock) }];
  const seen = new Set<string>([p.baseUnit]);
  for (const c of p.conversions) {
    if (!c?.unit || seen.has(c.unit) || !(Number(c.factor) > 0)) continue;
    seen.add(c.unit);
    out.push({ unit: c.unit, qty: stockIn(p, c.unit) });
  }
  const other = OTHER_SIZE[p.baseUnit];
  if (opts?.otherSize !== false && other && !seen.has(other)) out.push({ unit: other, qty: stockIn(p, other) });
  return out;
}

/** What the stock is worth in money: at its cost (what it cost the shop) and at the selling price. */
export function stockWorth(p: Pick<Product, "stock" | "costPrice" | "sellPrice">): { cost: number; retail: number } {
  const q = Math.max(0, p.stock);
  return { cost: round2(q * (p.costPrice || 0)), retail: round2(q * (p.sellPrice || 0)) };
}

export function lineFrom(p: Product, opts?: { unit?: string; qty?: number; wholesale?: boolean; variant?: string | null; serial?: string | null; price?: number }): CartLine {
  const unit = opts?.unit ?? p.baseUnit;
  return {
    id: `ln-${p.id}-${unit}-${opts?.variant ?? ""}-${Math.random().toString(36).slice(2, 6)}`,
    productId: p.id,
    name: p.name,
    unit,
    factor: factorFor(p, unit),
    displayQty: opts?.qty ?? 1,
    price: round6(opts?.price ?? priceFor(p, unit, opts?.wholesale)),
    cost: p.costPrice,
    discount: 0,
    variant: opts?.variant ?? null,
    serial: opts?.serial ?? null,
    emoji: p.emoji,
  };
}

/**
 * "Give me 10 dirhams of it": the line total is exactly the amount asked for and the
 * quantity follows from the unit price (10 ÷ 45 per kg = 0.222 kg, taken from stock).
 */
export function amountLine(p: Product, amount: number, opts?: { unit?: string; wholesale?: boolean; variant?: string | null }): CartLine | null {
  const unit = opts?.unit ?? p.baseUnit;
  const price = priceFor(p, unit, opts?.wholesale);
  const a = round2(amount);
  if (!(price > 0) || !(a > 0)) return null;
  const line = lineFrom(p, { unit, price, variant: opts?.variant ?? null, qty: qtyForAmount(a, price) });
  return { ...line, amount: a, noMerge: true };
}

/**
 * The ways a product can be sold, offered when the cashier taps it:
 *  • each pack (a 5 kg box of dates at its own 145), added at once;
 *  • the base unit: a kg of dates at 45, after typing the weight (a piece is added at once);
 *  • an amount from the base price ("10 dirhams of dates" = 0.222 kg), for products sold by
 *    weight, volume or length.
 * A pack in a measured unit without its own price (the gram of a kg product) is only another
 * scale of the weight box, so it is not offered.
 */
export type SellOption =
  | { kind: "unit"; unit: string; factor: number; price: number; ask: boolean }
  | { kind: "amount"; unit: string; price: number };

export function sellOptions(p: Product): SellOption[] {
  const out: SellOption[] = [];
  const seen = new Set<string>([p.baseUnit]);
  for (const c of p.conversions) {
    if (!c?.unit || seen.has(c.unit) || !(Number(c.factor) > 0)) continue;
    const own = Number(c.price) > 0;
    if (unitDef(c.unit).family !== "count" && !own) continue;
    seen.add(c.unit);
    out.push({ kind: "unit", unit: c.unit, factor: factorFor(p, c.unit), price: priceFor(p, c.unit), ask: false });
  }
  const measured = isMeasured(p);
  const base = priceFor(p, p.baseUnit);
  out.push({ kind: "unit", unit: p.baseUnit, factor: 1, price: base, ask: measured });
  // credit counted in money is already sold by its amount (20 of credit): no second "amount" way
  if (measured && base > 0 && !isMoney(p)) out.push({ kind: "amount", unit: p.baseUnit, price: base });
  return out;
}

/**
 * True when tapping the product should ask how it is sold (more than one way), and always for
 * credit counted in money: the cashier types how much credit (a tap must not add 1 dirham of it).
 */
export const needsSellChoice = (p: Product) =>
  isMoney(p) || (sellOptions(p).length > 1 && (isMeasured(p) || p.conversions.some((c) => Number(c.price) > 0 && Number(c.factor) > 0 && c.unit !== p.baseUnit)));

/** Quantity bought for an amount at a unit price (3 decimals: grams of a kg product). */
export const qtyForAmount = (amount: number, price: number) => (price > 0 ? round3(amount / price) : 0);

/** Line value before its own discount: the fixed amount for "by amount" lines, else qty × price. */
export const lineGross = (l: Pick<CartLine, "displayQty" | "price" | "amount">) =>
  l.amount != null && l.amount > 0 ? round2(l.amount) : round2(l.displayQty * l.price);

/** Line total after its own discount (a discount larger than the line is capped). */
export function lineTotal(l: Pick<CartLine, "displayQty" | "price" | "amount" | "discount">): number {
  const gross = lineGross(l);
  const disc = Math.min(Math.max(0, round2(l.discount || 0)), Math.max(0, gross));
  return round2(gross - disc);
}

/** Base-unit quantity a line takes from (or adds to) stock. */
export const lineBaseQty = (l: Pick<CartLine, "displayQty" | "factor">) => round3(l.displayQty * (l.factor || 1));

export type CartTotals = {
  subtotal: number; discount: number; taxable: number; tax: number; total: number;
  count: number; cost: number; profit: number; margin: number;
  /** each line's total, and its share of `total` after the invoice discount (same order as the lines) */
  lineTotals: number[]; lineNets: number[];
};

/**
 * One function for every invoice total in the app (POS screen, saved sale, purchase, receipt):
 *  subtotal = Σ rounded line totals (so the printed lines always add up)
 *  discount = % of the subtotal, or a fixed amount, never more than the subtotal
 *  prices include VAT (TTC): tax = the VAT inside the total, it is never added on top
 */
export function cartTotals(lines: CartLine[], discount: number, discountIsPct: boolean, taxEnabled: boolean, taxRate: number): CartTotals {
  const lineTotals = lines.map(lineTotal);
  const subtotal = sum2(lineTotals);
  const d = Math.max(0, Number(discount) || 0);
  const disc = Math.min(subtotal, discountIsPct ? round2((subtotal * Math.min(d, 100)) / 100) : round2(d));
  const taxable = round2(subtotal - disc);
  const rate = taxEnabled ? Math.max(0, Number(taxRate) || 0) : 0;
  const tax = rate > 0 ? round2((taxable * rate) / (100 + rate)) : 0;
  const total = taxable;
  const lineNets = allocate(total, lineTotals);
  const cost = round2(lines.reduce((a, l) => a + lineBaseQty(l) * (l.cost || 0), 0));
  const net = round2(total - tax);
  const profit = round2(net - cost);
  return {
    subtotal, discount: disc, taxable, tax, total,
    count: round3(lines.reduce((a, l) => a + l.displayQty, 0)),
    cost, profit, margin: net > 0 ? profit / net : 0, lineTotals, lineNets,
  };
}

/** Quick-cash suggestions for the keypad (round amounts above the total). */
export function quickCash(total: number, currencyDecimals = 2): number[] {
  if (total <= 0) return [];
  const steps = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];
  const out: number[] = [];
  const rounded = Math.ceil(total);
  if (rounded !== total) out.push(rounded);
  for (const s of steps) {
    const v = Math.ceil(total / s) * s;
    if (v > total && !out.includes(v)) out.push(v);
    if (out.length >= 4) break;
  }
  const exact = Number(total.toFixed(currencyDecimals));
  return [exact, ...out.filter((o) => o > exact)].slice(0, 5);
}

/**
 * How a payment is split. `received` is the cash handed over: what exceeds the invoice is
 * change given back (it does not stay in the drawer), unless `excessToDebt` — then it pays
 * down the party's old debt. The same rule serves sales (customers) and purchases (suppliers).
 */
export function splitPayment(total: number, received: number, other: number, excessToDebt = false) {
  const t = Math.max(0, round2(total));
  const o = Math.min(Math.max(0, round2(other)), t);
  const r = Math.max(0, round2(received));
  const cash = Math.min(r, round2(t - o));
  const credit = round2(t - o - cash);
  const excess = round2(r - cash);
  return { cash, other: o, credit, change: excessToDebt ? 0 : excess, toDebt: excessToDebt ? excess : 0 };
}

/* ─────────────── Open amounts (free items: price without a product) ─────────────── */

export const ADHOC = "adhoc";

/** True for lines that carry a price only — no catalogue product, no stock effect. */
export const isAdHoc = (productId: string) => productId.startsWith(ADHOC);

export type FreeItemInput = {
  name?: string;
  price: number;
  qty?: number;
  cost?: number;
  unit?: string;
  kind?: "sale" | "purchase";
};

/** Builds a cart line for an open amount. Unique id per line so several can coexist. */
export function freeLine(input: FreeItemInput): CartLine {
  const suffix = Math.random().toString(36).slice(2, 8);
  return {
    id: `ln-${ADHOC}-${suffix}`,
    productId: `${ADHOC}-${input.kind ?? "sale"}-${suffix}`,
    name: input.name?.trim() || "",
    unit: input.unit ?? "unit_service",
    factor: 1,
    displayQty: input.qty ?? 1,
    price: round6(input.price),
    cost: round6(input.cost ?? 0),
    discount: 0,
    variant: null,
    serial: null,
    emoji: input.kind === "purchase" ? "🧾" : "💵",
  };
}

/* ─────────────── Profit margin engine for open amounts ─────────────── */

export const MARGIN_PRESETS = [6.5, 10, 15, 20, 25, 30];

/** Margin is expressed on the SELL price (retail convention): profit = sell × margin. */
export const costFromMargin = (sell: number, marginPct: number) =>
  round2(sell * (1 - marginPct / 100));

/** Reverse: the sell price that yields this margin from a known cost. */
export const sellFromMargin = (cost: number, marginPct: number) =>
  round2(cost / Math.max(0.0001, 1 - marginPct / 100));

export const profitOf = (sell: number, cost: number) => round2(sell - cost);

export const marginOf = (sell: number, cost: number) => (sell > 0 ? ((sell - cost) / sell) * 100 : 0);
