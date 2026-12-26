/**
 * Reading a supplier's invoice (photo) into a purchase: the shared, pure part.
 *
 *  • normalizeScan  — cleans what Gemini returns (numbers written as "1 234,50", missing parts…)
 *  • parseOcrText   — finds the lines of an invoice in the raw text of on-device OCR
 *  • matchProduct / matchSupplier — links invoice names to the shop's own products and suppliers
 *
 * Every line is made consistent (quantity × unit price = line total) before it reaches the form,
 * and the owner reviews everything before it is saved.
 */
import type { Product, Supplier } from "@/lib/types";
import { round2, round3, round6 } from "@/lib/money";

export type ScannedLine = { name: string; qty: number; unit?: string | null; unitPrice: number; total: number; code?: string | null };
export type ScannedInvoice = {
  supplier?: string | null;
  invoiceNo?: string | null;
  /** YYYY-MM-DD */
  date?: string | null;
  currency?: string | null;
  lines: ScannedLine[];
  discount?: number | null;
  /** VAT added by the invoice (when the lines are before VAT) */
  tax?: number | null;
  /** total before VAT (HT) as printed */
  subtotal?: number | null;
  /** the amount to pay (TTC / net à payer) */
  total?: number | null;
};

const DIGITS: Record<string, string> = {
  "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4", "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9",
  "۰": "0", "۱": "1", "۲": "2", "۳": "3", "۴": "4", "۵": "5", "۶": "6", "۷": "7", "۸": "8", "۹": "9",
};
const latin = (s: string) => s.replace(/[٠-٩۰-۹]/g, (d) => DIGITS[d] ?? d).replace(/٫/g, ",").replace(/٬/g, " ");

/**
 * A number as printed on an invoice: "1 234,50", "1.234,50", "1,234.50", "12,5", "١٢٣".
 * The last separator followed by 1–2 digits (or 3 when it is the only one and a comma) is the
 * decimal point; the others group thousands.
 */
export function parseNumber(raw: unknown): number {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : 0;
  let s = latin(String(raw ?? "")).replace(/[\s\u00a0\u202f]/g, "").replace(/[^\d.,-]/g, "");
  if (!s || !/\d/.test(s)) return 0;
  const neg = s.startsWith("-");
  s = s.replace(/-/g, "");
  const lastDot = s.lastIndexOf(".");
  const lastComma = s.lastIndexOf(",");
  const last = Math.max(lastDot, lastComma);
  let out: number;
  if (last < 0) out = Number(s);
  else {
    const decimals = s.length - last - 1;
    const sep = s[last];
    const count = s.split(sep).length - 1;
    const other = sep === "." ? "," : ".";
    const isDecimal = decimals > 0 && (decimals <= 2 || (decimals === 3 && sep === "," && count === 1 && !s.includes(other)) || s.includes(other));
    if (isDecimal) out = Number(`${s.slice(0, last).replace(/[.,]/g, "")}.${s.slice(last + 1)}`);
    else out = Number(s.replace(/[.,]/g, ""));
  }
  if (!Number.isFinite(out)) return 0;
  return neg ? -out : out;
}

/** Makes a line consistent: the printed line total wins, the unit price follows from it. */
export function fixLine(l: Partial<ScannedLine> & { name?: string | null }): ScannedLine | null {
  const name = String(l.name ?? "").replace(/\s+/g, " ").trim();
  let qty = Math.abs(parseNumber(l.qty));
  let price = Math.abs(parseNumber(l.unitPrice));
  let total = Math.abs(parseNumber(l.total));
  if (!name && !total && !price) return null;
  if (!qty) qty = price > 0 && total > 0 ? round3(total / price) || 1 : 1;
  if (total > 0 && (!price || Math.abs(round2(qty * price) - total) > Math.max(0.05, total * 0.005))) price = round6(total / qty);
  if (!total && price > 0) total = round2(qty * price);
  if (!(total > 0)) return null;
  return { name: name || "?", qty: round3(qty), unit: l.unit ? String(l.unit).trim().toLowerCase() : null, unitPrice: round6(price), total: round2(total), code: l.code ? String(l.code).trim() : null };
}

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
/** "26/12/2026", "26-12-26", "2026-12-26" → "2026-12-26" (null when it is not a real date). */
export function parseDate(raw: unknown): string | null {
  const s = latin(String(raw ?? "")).trim();
  let y: number, m: number, d: number;
  const iso = ISO.exec(s) ?? /(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})/.exec(s);
  if (iso) { y = Number(iso[1]); m = Number(iso[2]); d = Number(iso[3]); }
  else {
    const dmy = /(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/.exec(s);
    if (!dmy) return null;
    d = Number(dmy[1]); m = Number(dmy[2]); y = Number(dmy[3]);
    if (y < 100) y += 2000;
  }
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Cleans the JSON Gemini returns (the model is asked for exactly this shape, but checks are cheap). */
export function normalizeScan(raw: unknown): ScannedInvoice {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const rawLines = Array.isArray(o.lines) ? o.lines : Array.isArray(o.items) ? o.items : [];
  const lines = rawLines
    .map((x) => {
      const r = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
      return fixLine({
        name: (r.name ?? r.description ?? r.designation) as string,
        qty: (r.qty ?? r.quantity) as number,
        unit: (r.unit ?? null) as string | null,
        unitPrice: (r.unitPrice ?? r.price ?? r.unit_price) as number,
        total: (r.total ?? r.amount ?? r.lineTotal) as number,
        code: (r.code ?? r.reference ?? null) as string | null,
      });
    })
    .filter((l): l is ScannedLine => l !== null);
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  return {
    supplier: str(o.supplier ?? o.vendor),
    invoiceNo: str(o.invoiceNo ?? o.invoiceNumber ?? o.number),
    date: parseDate(o.date),
    currency: str(o.currency),
    lines,
    discount: Math.abs(parseNumber(o.discount)) || null,
    tax: Math.abs(parseNumber(o.tax ?? o.vat ?? o.tva)) || null,
    subtotal: Math.abs(parseNumber(o.subtotal ?? o.totalHT ?? o.ht)) || null,
    total: Math.abs(parseNumber(o.total)) || null,
  };
}

/* ─────────────────────────── on-device OCR text ─────────────────────────── */

/** A number token as OCR prints it (column values are separated by spaces). */
const NUM_TOKEN = /^-?\d+(?:[.,]\d+)*$/;
const DUE_WORDS = /(ttc|t\.t\.c|net\s*[àa]\s*payer|[àa]\s*payer|montant\s+(?:total|d[ûu])|total\s+g[ée]n[ée]ral|المبلغ\s+(?:الإجمالي|الاجمالي|المستحق)|الصافي|المجموع\s+العام)/i;
const TOTAL_WORDS = /(total|ttc|net\s*[àa]\s*payer|montant\s+total|المجموع|الإجمالي|الاجمالي|المبلغ\s+الإجمالي)/i;
const HT_WORDS = /(\bht\b|h\.t\b|hors\s+tax|قبل\s+الضريبة|بدون\s+ضريبة)/i;
const TAX_WORDS = /(\btva\b|t\.v\.a|\btaxe\b|الضريبة|ض\.ق\.م)/i;
const DISCOUNT_WORDS = /(remise|escompte|rabais|خصم|تخفيض)/i;
const SKIP_WORDS = /(\bice\b|\brc\b|patente|\bif\b|i\.f\b|cnss|t[ée]l|\btel\b|fax|e-?mail|page|date|capital|si[eè]ge|rib\b|الهاتف|التاريخ|السجل)/i;
const HEADER_WORDS = /^(facture|invoice|bon\s+de\s+(livraison|commande)|client|date|d[ée]signation|quantit[ée]|qt[ée]|prix|montant|r[ée]f(erence)?|article|code|فاتورة|الزبون|التاريخ|البيان|الكمية|الثمن|المبلغ|السلعة|المنتوج)(?=[\s.:]|$)/i;
const NO_WORDS = /(facture|invoice|fact\.?|bon\s+de\s+livraison|\bbl\b|فاتورة|رقم)\s*(n[°ºo]\.?|no\.?|#|:)?\s*([A-Za-z]{0,4}[-/]?\d[\w/-]*)/i;
/** the same, read in visual order from a right-to-left line: "2026/118 فاتورة رقم" */
const NO_WORDS_RTL = /(?:^|\s)(\d[\w/-]*)\s+(?:فاتورة\s+رقم|فاتورة|رقم)(?=\s|$)/;
/** a line with one of these is not the supplier's name */
const NOT_SUPPLIER = /(facture|invoice|fact\.|bon\s+de|client|date|فاتورة|الزبون|التاريخ|رقم)/i;
/** a number followed by one of these is part of the product name ("Sucre 1 kg", "زيت 5 لتر") */
const UNIT_AFTER = /^(kg|kgs|g|gr|grs|mg|l|lt|ltr|ml|cl|cm|mm|m|m2|m²|m3|w|v|mah|go|gb|mo|pcs?|كغ|كلغ|كيلو|غ|غرام|لتر|ل|مل|سل|سم|مم|م|واط)\.?$/i;

type Tok = { raw: string; v: number; at: number; end: number; nameNum: boolean };
type Solution = { qty: number; price: number; amount: number; used: Tok[]; first: Tok; last: Tok; reversed: boolean; score: number };

/** OCR artefacts fixed before reading a row: Arabic glued to digits, two amounts glued together. */
function tidyRow(raw: string): string {
  let row = latin(raw).replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").replace(/[|_]+/g, " ");
  // edge noise: a lone character far away at the start or the end of the row
  row = row.replace(/^\s*\S\s{4,}/, "").replace(/\s{4,}\S\s*$/, "");
  row = row.replace(/([\u0600-\u06FF])(?=\d)/g, "$1 ").replace(/(\d)(?=[\u0600-\u06FF])/g, "$1 ");
  // "22,50225,00" (price and amount without the space between them in a right-to-left row)
  // (same separator twice, so "1.234,50" is left alone)
  for (let i = 0; i < 3; i++) row = row.replace(/(^|\s)(\d{1,7})([.,])(\d{2})(\d{1,7})\3(\d{2})(?=\s|$)/g, "$1$2$3$4 $5$3$6");
  return row.replace(/\s+/g, " ").trim();
}

/** The numbers of a row, each column value on its own ("4 120,00" is 4 and 120,00, not 4120). */
function rowNumbers(row: string): Tok[] {
  const words: { w: string; at: number }[] = [];
  const re = /\S+/g;
  for (let m = re.exec(row); m; m = re.exec(row)) words.push({ w: m[0], at: m.index });
  const out: Tok[] = [];
  for (let i = 0; i < words.length; i++) {
    const { w, at } = words[i];
    // "(12", "119,00.", "45:" → the number itself
    const raw = w.replace(/^[([‘’'"]+/, "").replace(/[)\]‘’'"]+$/, "").replace(/[.,;:]+$/, "");
    // "0539 11 22 33" (a phone number) and other numbers with a leading zero are not amounts
    if (!NUM_TOKEN.test(raw) || /^-?0\d/.test(raw)) continue;
    const next = words[i + 1]?.w ?? "";
    out.push({ raw, v: parseNumber(raw), at, end: at + w.length, nameNum: UNIT_AFTER.test(next) });
  }
  return out;
}

/** Same numbers with "1 234,50"-style thousands joined back, every combination (at most 3 joins). */
function joinedVariants(nums: Tok[]): Tok[][] {
  const pairs: number[] = [];
  for (let i = 0; i + 1 < nums.length; i++) {
    if (/^\d{1,3}$/.test(nums[i].raw) && /^\d{3}(?:[.,]\d{1,2})?$/.test(nums[i + 1].raw) && !nums[i].nameNum) pairs.push(i);
  }
  const usable = pairs.slice(0, 3);
  const variants: Tok[][] = [];
  for (let mask = 0; mask < 1 << usable.length; mask++) {
    const join = usable.filter((_, k) => mask & (1 << k));
    if (join.some((i, k) => k > 0 && i === join[k - 1] + 1)) continue; // overlapping joins
    const out: Tok[] = [];
    for (let i = 0; i < nums.length; i++) {
      if (join.includes(i)) {
        const raw = `${nums[i].raw} ${nums[i + 1].raw}`;
        out.push({ raw, v: parseNumber(raw), at: nums[i].at, end: nums[i + 1].end, nameNum: nums[i + 1].nameNum });
        i++;
      } else out.push(nums[i]);
    }
    variants.push(out);
  }
  return variants;
}

const hasDecimals = (t: Tok) => /[.,]\d{1,3}$/.test(t.raw);
const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.02, Math.abs(b) * 0.002);

/**
 * qty × unit price = amount among the numbers of a row. The amount is the last number (left-to-
 * right rows) or the first (right-to-left rows read in visual order). Every reading is scored:
 * numbers left unexplained between the ones used, a "1 120,00" split in two, a quantity with
 * decimals while the price has none… the lowest score wins.
 */
function solveRow(nums: Tok[], row: string): Solution | null {
  const cols = nums.filter((n) => !n.nameNum && n.v > 0);
  if (!cols.length) return null;
  // the designation is before the numbers (left-to-right) or after them (right-to-left, visual order)
  const words = (t: string) => t.replace(/[^\p{L}]/gu, "").length >= 2;
  const before = words(row.slice(0, nums[0].at)), after = words(row.slice(nums[nums.length - 1].end));
  let best: Solution | null = null;
  const consider = (s: Omit<Solution, "score" | "first" | "last">, base: number) => {
    const at = s.used.map((u) => cols.indexOf(u));
    const lo = Math.min(...at), hi = Math.max(...at);
    let score = base;
    for (let i = lo + 1; i < hi; i++) if (!s.used.includes(cols[i])) score += 1;
    for (const u of s.used) {
      const i = cols.indexOf(u);
      if (i > 0 && !s.used.includes(cols[i - 1]) && /^\d{1,3}$/.test(cols[i - 1].raw) && /^\d{3}(?:[.,]\d{1,2})?$/.test(u.raw)) score += 1;
    }
    if (s.reversed) score += 0.2;
    const sorted = [...s.used].sort((a, b) => a.at - b.at);
    const full: Solution = { ...s, first: sorted[0], last: sorted[sorted.length - 1], score };
    if (!best || full.score < best.score - 1e-9) best = full;
  };
  const ends: [Tok, boolean][] = [];
  if (before || !after) ends.push([cols[cols.length - 1], false]);
  if (cols.length > 1 && (after || !before)) ends.push([cols[0], true]);
  for (const [amountTok, reversed] of ends) {
    const amount = amountTok.v;
    const others = cols.filter((c) => c !== amountTok);
    let found = false;
    for (const q of others) {
      for (const p of others) {
        if (q === p || !near(round2(q.v * p.v), amount)) continue;
        found = true;
        let base = 0;
        if (hasDecimals(q) && !hasDecimals(p)) base += 0.3;
        // the quantity column is the one farther from the amount ("Qté | P.U | Montant")
        if (Math.abs(cols.indexOf(q) - cols.indexOf(amountTok)) < Math.abs(cols.indexOf(p) - cols.indexOf(amountTok))) base += 0.1;
        consider({ qty: q.v, price: p.v, amount, used: [q, p, amountTok], reversed }, base);
      }
    }
    // with a column lost, only a money-like amount ("468,00") is trusted
    if (found || !others.length || !hasDecimals(amountTok)) continue;
    // one number besides the amount (a column was lost): price → quantity = amount ÷ price, or the reverse
    const idx = cols.indexOf(amountTok);
    const x = reversed ? cols[idx + 1] : cols[idx - 1];
    if (!x) continue;
    const q = amount / x.v;
    if (hasDecimals(x) && Math.abs(q - Math.round(q)) < 1e-6 && Math.round(q) >= 1 && Math.round(q) <= 100000) {
      consider({ qty: Math.round(q), price: x.v, amount, used: [x, amountTok], reversed }, 0.5);
    } else if (!hasDecimals(x) && x.v <= 100000 && Math.abs(round2(q) - q) < 1e-9) {
      consider({ qty: x.v, price: round6(q), amount, used: [x, amountTok], reversed }, 0.6);
    } else {
      consider({ qty: 1, price: amount, amount, used: [amountTok], reversed }, 1.5);
    }
  }
  return best;
}

/** Product designation of a row: before the numbers (left-to-right) or after them (right-to-left). */
function rowName(row: string, s: Solution): { name: string; code: string | null } {
  let text = s.reversed ? row.slice(s.last.end) : row.slice(0, s.first.at);
  text = text.replace(/[=*•·—–]+/g, " ").replace(/\s+/g, " ").trim();
  let code: string | null = null;
  // a reference column before the designation: "101", "A-1020" (not "7UP")
  const lead = /^['‘’"]?([A-Z0-9][A-Z0-9./-]{1,15})\s+(?=\S*[A-Za-zÀ-ÿ\u0600-\u06FF]{2})/u.exec(text);
  if (lead && (/^\d{2,}$/.test(lead[1]) || /^(?=.*\d)(?=.*[A-Z])[A-Z0-9./-]{4,}$/.test(lead[1]))) { code = lead[1]; text = text.slice(lead[0].length); }
  text = text.replace(/^[^\p{L}\d]+|[^\p{L}\d)]+$/gu, "").trim();
  if (!text) text = row.replace(/\S*\d\S*/g, "").replace(/[^\p{L}\s]/gu, "").replace(/\s+/g, " ").trim();
  return { name: text, code };
}

/** Lines made of 1–2 letter fragments are noise (paper edges, stamps), not a supplier name. */
function looksLikeWords(row: string): boolean {
  const words = row.split(" ").filter((w) => /[\p{L}]/u.test(w));
  if (!words.length) return false;
  const short = words.filter((w) => w.replace(/[^\p{L}]/gu, "").length <= 2).length;
  return short / words.length < 0.4 && words.some((w) => w.replace(/[^\p{L}]/gu, "").length >= 3);
}

/** The amount on a totals row (the largest one, with "3 734,40" joined back), never a rate in %. */
function rowAmount(row: string, nums: Tok[]): number {
  const money = nums.filter((n) => !/^\s*%/.test(row.slice(n.end)));
  const all = joinedVariants(money).flat().map((n) => n.v);
  return all.length ? Math.max(0, ...all) : 0;
}

/**
 * Finds the lines of an invoice in OCR text. A line is a description with numbers where two of
 * them multiply to a third (qty × unit price = amount); invoice total, VAT, total before VAT,
 * discount, number, date and supplier (first line of words) are picked up too. Anything doubtful
 * is left for the review screen.
 */
export function parseOcrText(text: string): ScannedInvoice {
  const rows = text.split(/\r?\n/).map(tidyRow).filter(Boolean);
  const lines: ScannedLine[] = [];
  let due: number | null = null, total: number | null = null, subtotal: number | null = null, tax: number | null = null, discount: number | null = null;
  let invoiceNo: string | null = null;
  let date: string | null = null;
  let supplier: string | null = null;
  for (const row of rows) {
    const no = NO_WORDS.exec(row);
    if (no && !/\d+[.,]\d{2}\b/.test(row.slice((no.index ?? 0) + no[0].length))) { invoiceNo ??= no[3]; continue; }
    const noRtl = NO_WORDS_RTL.exec(row);
    if (noRtl) { invoiceNo ??= noRtl[1]; continue; }
    const d = parseDate(row);
    const nums = rowNumbers(row);
    if (d) { date ??= d; if (nums.length <= 1) continue; }
    const letters = row.replace(/\S*\d\S*/g, "").replace(/[^A-Za-zÀ-ÿ\u0600-\u06FF]/g, "");
    const isTax = TAX_WORDS.test(row) && !/ttc|t\.t\.c/i.test(row);
    const asLine = () => {
      let found: Solution | null = null;
      for (const v of joinedVariants(nums)) {
        const s = solveRow(v, row);
        if (s && (!found || s.score < found.score - 1e-9)) found = s;
      }
      return found;
    };
    const totalsRow = isTax || TOTAL_WORDS.test(row) || DISCOUNT_WORDS.test(row);
    // "Total Quartz 5W30 2 x 95,00 190,00" is a product (the brand), not the invoice total
    const line = totalsRow && nums.filter((n) => !n.nameNum).length >= 3 ? asLine() : null;
    if (totalsRow && !(line && line.score === 0 && line.used.length === 3)) {
      if (/sous[-\s]?total/i.test(row) && !HT_WORDS.test(row)) continue;
      const v = rowAmount(row, nums);
      if (!(v > 0)) continue;
      if (isTax) tax = (tax ?? 0) + v;
      else if (DISCOUNT_WORDS.test(row)) discount = v;
      else if (HT_WORDS.test(row)) subtotal = v;
      else if (DUE_WORDS.test(row)) due = v;
      else if (total === null || v > total) total = v;
      continue;
    }
    if (!supplier && letters.length >= 3 && nums.length === 0 && !HEADER_WORDS.test(row) && !NOT_SUPPLIER.test(row) && looksLikeWords(row)) { supplier = row.slice(0, 60); continue; }
    if (!line && (SKIP_WORDS.test(row) || HEADER_WORDS.test(row) || letters.length < 2 || nums.length < 2)) continue;
    const found = line ?? asLine();
    if (!found || found.score >= 1.5) continue;
    const { name, code } = rowName(row, found);
    if (name.replace(/[^\p{L}]/gu, "").length < 2) continue;
    const fixed = fixLine({ name, qty: found.qty, unitPrice: found.price, total: found.amount, code });
    if (fixed) lines.push(fixed);
  }
  let printed = due ?? total;
  if (printed === null && subtotal !== null) printed = round2(subtotal + (tax ?? 0) - (discount ?? 0));
  else if (printed !== null && due === null && tax && subtotal !== null && near(printed, subtotal)) printed = round2(subtotal + tax);
  // a decimal comma the OCR did not see makes every amount 100 times too big
  const sum = lines.reduce((a, l) => a + l.total, 0);
  const refs = [printed, subtotal, printed !== null && tax ? printed - tax : null].filter((x): x is number => x !== null && x > 0);
  if (lines.length && refs.some((r) => sum > 50 * r && Math.abs(sum / 100 - r) <= Math.max(0.05, r * 0.01))) {
    for (const l of lines) { l.unitPrice = round6(l.unitPrice / 100); l.total = round2(l.total / 100); }
  }
  // …or only the total ("3 734,40" read as 373440)
  const lineSum = lines.reduce((a, l) => a + l.total, 0);
  const expected = [lineSum, lineSum + (tax ?? 0), lineSum - (discount ?? 0), lineSum + (tax ?? 0) - (discount ?? 0)];
  const fix100 = (v: number | null) => (v !== null && lineSum > 0 && v > 50 * lineSum && expected.some((e) => e > 0 && Math.abs(v / 100 - e) <= Math.max(0.05, e * 0.01)) ? round2(v / 100) : v);
  printed = fix100(printed);
  subtotal = fix100(subtotal);
  return { supplier, invoiceNo, date, lines, total: printed, subtotal, tax, discount, currency: null };
}

/* ─────────────────────────── matching to the shop's own records ─────────────────────────── */

const STRIP = /[\u064B-\u065F\u0670\u0640]/g;
/** Comparable form of a name: lower case, no accents/harakat, Arabic letter variants unified. */
export function normName(s: string): string {
  return latin(s)
    .toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(STRIP, "")
    .replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/ؤ/g, "و").replace(/ئ/g, "ي")
    .replace(/[^a-z0-9\u0600-\u06FF]+/g, " ")
    .trim();
}
// the Arabic article (ال) does not make a different word: "المجهول" = "مجهول"
const tokens = (s: string) => normName(s).split(" ").map((w) => (w.length > 4 && w.startsWith("ال") ? w.slice(2) : w)).filter((w) => w.length >= 2 || /\d/.test(w));

/** Share of words in common (0..1), with a bonus when one name contains the other. */
export function nameScore(a: string, b: string): number {
  const na = normName(a), nb = normName(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const ta = new Set(tokens(a)), tb = new Set(tokens(b));
  if (!ta.size || !tb.size) return 0;
  let common = 0;
  for (const w of ta) if (tb.has(w) || [...tb].some((x) => x.length >= 4 && w.length >= 4 && (x.startsWith(w) || w.startsWith(x)))) common++;
  const score = common / Math.max(ta.size, tb.size);
  return Math.min(1, score + (na.includes(nb) || nb.includes(na) ? 0.25 : 0));
}

/** The shop's product an invoice line is about (by barcode/code first, then by name), or null. */
export function matchProduct(line: Pick<ScannedLine, "name" | "code">, products: Product[]): Product | null {
  const code = (line.code ?? "").trim();
  if (code) {
    const byBarcode = products.find((p) => p.active && p.barcode === code);
    if (byBarcode) return byBarcode;
    // a supplier's reference can be the same as one of the shop's own short codes: the name must agree
    const byCode = products.find((p) => p.active && (p.code === code || p.sku === code) && (!line.name || line.name === "?" || nameScore(line.name, p.name) >= 0.3));
    if (byCode) return byCode;
  }
  let best: { p: Product; s: number } | null = null;
  for (const p of products) {
    if (!p.active) continue;
    const s = nameScore(line.name, p.name);
    if (s > (best?.s ?? 0)) best = { p, s };
  }
  return best && best.s >= 0.6 ? best.p : null;
}

export function matchSupplier(name: string | null | undefined, suppliers: Supplier[]): Supplier | null {
  if (!name) return null;
  let best: { x: Supplier; s: number } | null = null;
  for (const x of suppliers) {
    const s = nameScore(name, x.name);
    if (s > (best?.s ?? 0)) best = { x, s };
  }
  return best && best.s >= 0.5 ? best.x : null;
}

/** Sum of the lines vs the total printed on the invoice (null when no total was read). */
export function checkTotal(inv: Pick<ScannedInvoice, "lines" | "total" | "discount">): { lines: number; printed: number | null; diff: number | null } {
  const sum = round2(inv.lines.reduce((a, l) => a + l.total, 0) - (inv.discount ?? 0));
  return { lines: sum, printed: inv.total ?? null, diff: inv.total ? round2(inv.total - sum) : null };
}
