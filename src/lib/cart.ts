import type { CartLine, Product } from "@/lib/types";
import { unitDef } from "@/lib/units";
import { round2, round3, OPEN_CATEGORY_ID, OPEN_CATEGORY_NAME } from "@/lib/metrics";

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

export function priceFor(p: Product, unit: string, wholesale = false): number {
  const base = wholesale && p.wholesalePrice > 0 ? p.wholesalePrice : p.sellPrice;
  return round2(base * factorFor(p, unit));
}

export function costFor(p: Product, unit: string): number {
  return round2(p.costPrice * factorFor(p, unit));
}

/** All units this product can be sold/bought in (base + declared + same family). */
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

export function lineFrom(p: Product, opts?: { unit?: string; qty?: number; wholesale?: boolean; variant?: string | null; serial?: string | null; price?: number }): CartLine {
  const unit = opts?.unit ?? p.baseUnit;
  return {
    id: `ln-${p.id}-${unit}-${opts?.variant ?? ""}-${Math.random().toString(36).slice(2, 6)}`,
    productId: p.id,
    name: p.name,
    unit,
    factor: factorFor(p, unit),
    displayQty: opts?.qty ?? 1,
    price: opts?.price ?? priceFor(p, unit, opts?.wholesale),
    cost: p.costPrice,
    discount: 0,
    variant: opts?.variant ?? null,
    serial: opts?.serial ?? null,
    emoji: p.emoji,
  };
}

export const lineTotal = (l: CartLine) => round2(l.displayQty * l.price - l.discount);

export type CartTotals = {
  subtotal: number; discount: number; taxable: number; tax: number; total: number;
  count: number; cost: number; profit: number; margin: number;
};

export function cartTotals(lines: CartLine[], discount: number, discountIsPct: boolean, taxEnabled: boolean, taxRate: number): CartTotals {
  const subtotal = round2(lines.reduce((a, l) => a + l.displayQty * l.price - l.discount, 0));
  const disc = round2(discountIsPct ? (subtotal * discount) / 100 : Math.min(discount, subtotal));
  const taxable = round2(subtotal - disc);
  const tax = taxEnabled ? round2((taxable * taxRate) / (100 + taxRate)) : 0;
  const cost = round2(lines.reduce((a, l) => a + l.displayQty * l.factor * l.cost, 0));
  const total = round2(taxable + tax);
  return {
    subtotal, discount: disc, taxable, tax, total,
    count: round3(lines.reduce((a, l) => a + l.displayQty, 0)),
    cost, profit: round2(total - tax - cost), margin: total > 0 ? (total - tax - cost) / (total - tax) : 0,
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
    price: round2(input.price),
    cost: round2(input.cost ?? 0),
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
