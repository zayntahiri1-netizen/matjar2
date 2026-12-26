/**
 * Next-visit discounts ("keep this invoice: 10% off next time").
 *
 * The owner sets levels in Settings → Invoice: an invoice that reaches a level prints a coupon
 * with a code; shown again before its last day, the code takes the discount off ONE later sale.
 * Everything here is pure (no store, no React), so the sale screen, the saved sale and the
 * printed invoice all use the same numbers.
 */
import { round2, sum2 } from "@/lib/money";
import { cartTotals, lineTotal, type CartTotals } from "@/lib/cart";
import type { CartLine, Coupon, CouponRule, CouponTier } from "@/lib/types";

/** Letters and digits that cannot be misread on paper (no 0/O, 1/I/L, 2/Z, 5/S, 8/B). */
const ALPHABET = "ACDEFGHJKMNPQRTUVWXY34679";
export const COUPON_PREFIX = "CP-";

/** A new printed code, CP- and six characters, not already used in `taken`. */
export function newCouponCode(taken: Set<string>, rnd: () => number = Math.random): string {
  for (let tries = 0; tries < 1000; tries++) {
    let s = "";
    for (let i = 0; i < 6; i++) s += ALPHABET[Math.floor(rnd() * ALPHABET.length) % ALPHABET.length];
    const code = COUPON_PREFIX + s;
    if (!taken.has(code)) return code;
  }
  throw new Error("no free coupon code");
}

/**
 * What the cashier typed or the scanner read, as a code: upper case, without spaces or dashes,
 * with its CP- prefix ("cp k7q 39p", "K7Q39P" and "CP-K7Q39P" are the same coupon).
 * Null when it cannot be a coupon code.
 */
export function normalizeCouponCode(raw: string): string | null {
  let s = String(raw ?? "").toUpperCase().replace(/[\s\-_.]/g, "");
  if (s.length === 8 && s.startsWith("CP")) s = s.slice(2);
  if (!/^[A-Z0-9]{6}$/.test(s)) return null;
  return COUPON_PREFIX + s;
}

/** True when a scanned or typed text looks like a coupon code (so the sale screen tries it). */
export const looksLikeCoupon = (raw: string) => /^\s*CP[\s\-_]?[A-Z0-9]{6}\s*$/i.test(String(raw ?? ""));

/** Local calendar day, YYYY-MM-DD. */
export function localDay(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** The local day `days` after the moment `iso` (the last valid day of a coupon). */
export function expiryDay(iso: string, days: number): string {
  const d = new Date(iso);
  const n = Math.max(1, Math.round(Number(days) || 0));
  return localDay(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12));
}

/** The levels the owner set, cleaned: positive values, a percentage at most 100, lowest level first. */
export function cleanTiers(tiers: CouponTier[] | null | undefined): CouponTier[] {
  return (tiers ?? [])
    .map((x) => ({
      minSpend: Math.max(0, round2(Number(x?.minSpend) || 0)),
      kind: x?.kind === "amount" ? ("amount" as const) : ("pct" as const),
      value: x?.kind === "amount" ? Math.max(0, round2(Number(x?.value) || 0)) : Math.min(100, Math.max(0, round2(Number(x?.value) || 0))),
      maxDiscount: x?.kind === "amount" ? null : (Number(x?.maxDiscount) > 0 ? round2(Number(x?.maxDiscount)) : null),
      minNext: Math.max(0, round2(Number(x?.minNext) || 0)),
    }))
    .filter((x) => x.value > 0)
    .sort((a, b) => a.minSpend - b.minSpend);
}

/** The level an invoice of `total` reaches: the highest one at or below it (null: none). */
export function tierFor(rule: CouponRule | null | undefined, total: number): CouponTier | null {
  if (!rule?.enabled) return null;
  const t = round2(total);
  if (!(t > 0)) return null;
  let best: CouponTier | null = null;
  for (const x of cleanTiers(rule.tiers)) if (x.minSpend <= t) best = x;
  return best;
}

/** Days a coupon stays valid (1–365, 30 when not set). */
export const ruleDays = (rule: CouponRule | null | undefined) => Math.min(365, Math.max(1, Math.round(Number(rule?.days) || 30)));

/**
 * What a coupon takes off a sale whose lines add up to `subtotal`: a percentage of it (at most
 * the limit) or a fixed amount, and never more than the subtotal. Exact to the cent.
 */
export function couponDiscount(c: Pick<Coupon, "kind" | "value" | "maxDiscount">, subtotal: number): number {
  const base = Math.max(0, round2(subtotal));
  if (base <= 0) return 0;
  let d = c.kind === "amount" ? round2(Math.max(0, c.value)) : round2((base * Math.min(100, Math.max(0, c.value))) / 100);
  if (c.kind !== "amount" && c.maxDiscount != null && c.maxDiscount > 0) d = Math.min(d, round2(c.maxDiscount));
  return Math.min(d, base);
}

export type CouponProblem = "missing" | "otherShop" | "voided" | "used" | "expired" | "minNext" | "own";

/**
 * Why a coupon cannot be used now (null: it can). `subtotal` is the sale it would go on,
 * `today` the local day; `saleId` is the sale being checked again (a coupon it already holds
 * is not "used" for it).
 */
export function couponProblem(
  c: Coupon | null | undefined, opts: { shopId: string; subtotal: number; today?: string; saleId?: string },
): CouponProblem | null {
  if (!c) return "missing";
  if (c.shopId !== opts.shopId) return "otherShop";
  if (c.voided) return "voided";
  if (c.usedBy && c.usedBy !== opts.saleId) return "used";
  if (opts.saleId && c.saleId === opts.saleId) return "own";
  if ((opts.today ?? localDay()) > c.expiresOn) return "expired";
  if (round2(opts.subtotal) < round2(c.minNext || 0)) return "minNext";
  return null;
}

/** Builds the coupon an invoice earns (or null when it reaches no level). */
export function couponForSale(
  rule: CouponRule | null | undefined,
  sale: { id: string; shopId: string; ref: string; total: number; createdAt: string; customerId: string | null; customerName: string | null; by?: string | null },
  opts: { id: string; code: string; usedCoupon: boolean },
): Coupon | null {
  if (!rule?.enabled || (opts.usedCoupon && !rule.chain)) return null;
  const tier = tierFor(rule, sale.total);
  if (!tier) return null;
  return {
    id: opts.id, shopId: sale.shopId, code: opts.code, saleId: sale.id, invoiceNo: sale.ref,
    kind: tier.kind, value: tier.value, maxDiscount: tier.maxDiscount ?? null, minNext: tier.minNext ?? 0,
    earnedOn: tier.minSpend, expiresOn: expiryDay(sale.createdAt, ruleDays(rule)),
    customerId: sale.customerId, customerName: sale.customerName,
    usedBy: null, usedInvoice: null, usedAt: null, usedByUid: null, voided: false,
    by: sale.by ?? null, createdAt: sale.createdAt, updatedAt: sale.createdAt,
  };
}

/**
 * The totals of a sale, with its coupon when it has one (the coupon then replaces the manual
 * discount: they are not added together). The sale screen, the saved sale and the receipt all
 * call this, so they show the same cents.
 */
export function saleTotals(
  lines: CartLine[],
  opts: { discount: number; discountIsPct: boolean; coupon?: Pick<Coupon, "kind" | "value" | "maxDiscount"> | null; taxEnabled: boolean; taxRate: number },
): CartTotals & { couponDiscount: number } {
  if (opts.coupon) {
    const amount = couponDiscount(opts.coupon, sum2(lines.map(lineTotal)));
    return { ...cartTotals(lines, amount, false, opts.taxEnabled, opts.taxRate), couponDiscount: amount };
  }
  return { ...cartTotals(lines, opts.discount, opts.discountIsPct, opts.taxEnabled, opts.taxRate), couponDiscount: 0 };
}
