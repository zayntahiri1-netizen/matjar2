/**
 * Exact money arithmetic for the whole system (sales, purchases, debts, reports).
 *
 * JavaScript numbers are binary fractions: 1.005 is really 1.00499999999999989…, so the
 * usual Math.round(v * 100) / 100 gives 1.00 instead of 1.01, and a sum such as 0.1 + 0.2
 * carries a tail (0.30000000000000004). Every amount in the app goes through roundTo(),
 * which rounds the DECIMAL number the value stands for, half away from zero
 * (2.675 → 2.68, −2.675 → −2.68), and totals are added as whole cents.
 *
 * Precision used across the app:
 *   amounts (MAD)                 → 2 decimals   round2
 *   quantities (pieces, kg, L…)   → 3 decimals   round3
 *   unit prices and costs         → 6 decimals   round6  (0.045 MAD per gram must stay 0.045)
 */

/** Moves the decimal point of a finite number by `e` places, through its decimal text (no binary error). */
function shift(v: number, e: number): number {
  const [m, x = "0"] = String(v).split("e");
  return Number(`${m}e${Number(x) + e}`);
}

/** Rounds to `digits` decimals, half away from zero. Non-numbers become 0; never returns −0. */
export function roundTo(v: number, digits: number): number {
  if (typeof v !== "number" || !Number.isFinite(v) || v === 0) return 0;
  const sign = v < 0 ? -1 : 1;
  // 15 significant digits is what a double always holds: this drops tails like …4999999999997
  const clean = Number(Math.abs(v).toPrecision(15));
  const out = sign * shift(Math.round(shift(clean, digits)), -digits);
  return out === 0 ? 0 : out;
}

export const round2 = (v: number) => roundTo(v, 2);
export const round3 = (v: number) => roundTo(v, 3);
export const round6 = (v: number) => roundTo(v, 6);

/** Whole cents of an amount (rounded first). */
export const cents = (v: number) => Math.round(round2(v) * 100);

/** Adds amounts as whole cents: each value is rounded to the cent first, the sum is exact. */
export function sum2(values: Iterable<number>): number {
  let c = 0;
  for (const v of values) c += cents(v);
  return c / 100;
}

/** v × pct % of an amount, to the cent. */
export const pctOf = (v: number, pct: number) => round2((v * pct) / 100);

/**
 * Splits `total` into parts proportional to `weights`, to the cent, so that the parts add
 * up to `total` exactly (largest remainder). Used to spread an invoice discount over its lines.
 */
export function allocate(total: number, weights: number[]): number[] {
  if (!weights.length) return [];
  const t = cents(total);
  const sign = t < 0 ? -1 : 1;
  const abs = Math.abs(t);
  // the size of each part counts (a return's lines are negative, like its total)
  const w = weights.map((x) => (Number.isFinite(x) ? Math.abs(x) : 0));
  const sw = w.reduce((a, x) => a + x, 0);
  const share = sw > 0 ? w.map((x) => (abs * x) / sw) : w.map(() => abs / w.length);
  const base = share.map((x) => Math.floor(x + 1e-9));
  let rest = abs - base.reduce((a, x) => a + x, 0);
  const order = share.map((x, i) => ({ i, r: x - Math.floor(x + 1e-9) })).sort((a, b) => b.r - a.r || a.i - b.i);
  for (let k = 0; rest > 0 && k < order.length; k++, rest--) base[order[k].i] += 1;
  return base.map((c) => (sign * c) / 100 || 0);
}

const DIGITS: Record<string, string> = {
  "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4", "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9",
  "۰": "0", "۱": "1", "۲": "2", "۳": "3", "۴": "4", "۵": "5", "۶": "6", "۷": "7", "۸": "8", "۹": "9",
};

/**
 * Cleans what the user types into an amount or quantity box: Arabic digits become 0-9,
 * a comma is a decimal point ("12,5" = 12.5, as written in Morocco and France), only the first
 * point is kept and anything else is dropped. Before this, "12,5" silently became 125.
 */
export function decimalInput(raw: string): string {
  let s = "";
  for (const ch of String(raw ?? "")) s += DIGITS[ch] ?? (ch === "٫" || ch === "," ? "." : ch);
  s = s.replace(/[^\d.]/g, "");
  const dot = s.indexOf(".");
  return dot < 0 ? s : s.slice(0, dot + 1) + s.slice(dot + 1).replace(/\./g, "");
}

/** Number from a cleaned input ("" → 0). */
export const toNumber = (raw: string | number | null | undefined) => {
  const v = typeof raw === "number" ? raw : Number(decimalInput(String(raw ?? "")) || 0);
  return Number.isFinite(v) ? v : 0;
};
