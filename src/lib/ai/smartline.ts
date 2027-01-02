/**
 * The smart line: one line of text becomes a purchase line, a new product or a sale line.
 *
 *   «2 كرتونات تمر شطبة 5k سعر شراء كرطونة 160 وبيعها 180 درهم وبيع للكيلو 45 درهم والبيع بالسعر»
 *   → 2 cartons of «تمر شطبة»; a carton holds 5 kg; bought at 160 a carton (32 a kg);
 *     sold 180 a carton and 45 a kg; "10 dirhams of it" is worked out from the 45.
 *
 * Arabic (Moroccan spellings too: كرطونة، جوج، نص كيلو), French and English words; Arabic or Western
 * digits; "2,5" and "2.5". parseLine() only reads the words; planLine() turns them into a product,
 * its units and prices, and the line, against the shop's catalogue. Nothing is saved here: the screens
 * show what was understood before anything is added.
 */
import type { UnitConversion } from "@/db/schema";
import type { Product } from "@/lib/types";
import { factorFor, qtyForAmount, sellFromMargin, unitOptions } from "@/lib/cart";
import { convert, isMoneyUnit, unitDef } from "@/lib/units";
import { round2, round3, round6 } from "@/lib/money";

export type SmartContext = "purchase" | "product" | "sale";

/** A price read from the line. unit: the unit it is for; "@pack" = "its" (the pack of the line); null = not said. */
export type SmartPrice = { price: number; unit: string | null };

export type SmartParse = {
  raw: string;
  /** the product's words */
  name: string;
  /** the name with the sizes written in it ("حليب 1 لتر"), to find a product named that way */
  fullName: string;
  qty: number | null;
  unit: string | null;
  /** what ONE `unit` holds, said in so many words ("فيها 12 حبة", "carton de 5 kg") */
  content: { qty: number; unit: string } | null;
  /** a weight or volume written after the name ("تمر 5k", "زيت 5 لتر"): what a pack holds, the quantity, or part of the name */
  size: { qty: number; unit: string } | null;
  buy: SmartPrice | null;
  sells: SmartPrice[];
  /** prices given without saying buy or sell: the screen decides (purchase → buy, product → sell, sale → price) */
  bare: (SmartPrice & { marked: boolean; currency: boolean })[];
  /** sold by an amount of money ("بالسعر", "بالمبلغ"): from the base unit price */
  byAmount: boolean;
  /** the money of the whole line ("بقيمة 100", "المجموع 320", "دفعت 950") */
  total: number | null;
  barcode: string | null;
};

/* ───────────────────────── words ───────────────────────── */

const DIGITS: Record<string, string> = {
  "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4", "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9",
  "۰": "0", "۱": "1", "۲": "2", "۳": "3", "۴": "4", "۵": "5", "۶": "6", "۷": "7", "۸": "8", "۹": "9",
};

/** Lower case, no diacritics or tatweel, one alef, ة → ه, ى → ي, French accents dropped. */
export function normWord(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/ؤ/g, "و").replace(/ئ/g, "ي")
    .replace(/گ/g, "ك").replace(/ڤ/g, "ف").replace(/پ/g, "ب")
    .toLowerCase()
    .trim();
}

/** Loose key for matching names: also ط/ت, ض/د, ص/س, ث/ت, ذ/د, ظ/ز, ق/ك sound alike in shop spellings. */
export function looseKey(s: string): string {
  return normWord(s)
    .replace(/ط/g, "ت").replace(/ض/g, "د").replace(/ص/g, "س").replace(/ث/g, "ت").replace(/ذ/g, "د").replace(/ظ/g, "ز").replace(/ق/g, "ك")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const W = (unit: string, words: string) => words.split(" ").map((w) => [w, unit] as const);
const UNIT_WORDS = new Map<string, string>([
  ...W("kg", "كيلو كيلوغرام كيلوجرام كيلوغ كلغ كغ كيلوات كيلوهات كلو kg kgs kilo kilos kilogramme kilogrammes kilogram kilograms k"),
  ...W("g", "غرام غرامات جرام جرامات غ gr grs g gramme grammes gram grams"),
  ...W("l", "لتر ليتر لترات ليترات l litre litres liter liters lt"),
  ...W("ml", "مل ميليلتر مليلتر ml"),
  ...W("cl", "سنتيلتر cl"),
  ...W("m", "متر امتار m metre metres meter meters"),
  ...W("cm", "سم سنتيمتر cm"),
  ...W("piece", "قطعه قطع حبه حبات piece pieces pc pcs pce pces unite unites unit units"),
  ...W("carton", "كرتونه كرتون كرطونه كرطون كارتون كارطون كارتونه كرتونات كرطونات كراتين كراطن كراطين carton cartons ctn"),
  ...W("box", "علبه علب صندوق صناديق سندوق boite boites box boxes caisse caisses"),
  ...W("pack", "رزمه رزم باكيه باكيت باكيط باكيات paquet paquets pack packs packet packets"),
  ...W("bag", "كيس اكياس خنشه خناشي شكاره شكاير sac sacs sachet sachets bag bags"),
  ...W("bottle", "قاروره قارورات قراعي قرعه bouteille bouteilles bottle bottles btl"),
  ...W("dozen", "دزينه دزينات douzaine douzaines dozen dz"),
  ...W("roll", "لفه rouleau rouleaux roll rolls"),
  ...W("quintal", "قنطار quintal"),
  ...W("ton", "طن tonne tonnes"),
]);
const set = (words: string) => new Set(words.split(" "));
const CURRENCY = set("درهم دراهم درهما دره dh dhs mad dirham dirhams");
const BUY = set("شراء شرا اشتريت شريت اشتريتها شريتها تكلفه كلفه achat achats achete achetee acheter pa cost cout coute");
const SELL = set("بيع يباع تباع نبيع يبيع vente vendu vendre vend pv sell sale selling");
const PRICE = set("سعر ثمن prix price");
const AMOUNT = set("بالسعر بالمبلغ بالدرهم بالدراهم بالفلوس بالثمن montant amount");
/** the money of the whole line: "بقيمة 100 درهم", "المجموع 320", "دفعت 950", "total 320" */
const TOTAL = set("قيمه قيمته قيمتها قيمتهم مجموع مجموعها الاجمالي اجمالي اجماليه دفعت خلصت total totale paye paid");
const PER = set("لكل كل per par each chaque le la");
const CONTENT = set("فيها فيه فيهم بها تحتوي يحتوي contient contenant contains de of");
const FILLER = set("و بنسبه نسبه بالنسبه حوالي تقريبا على عند في من مع ديال the du des avec pour for with and et ou or او هو هي");
const PREP = set("ب بـ a");
const NUMBER_WORDS: Record<string, number> = {
  واحد: 1, واحده: 1, زوج: 2, جوج: 2, اثنان: 2, اثنين: 2, ثلاثه: 3, ثلاث: 3, تلاته: 3, تلات: 3, اربعه: 4, اربع: 4, ربعه: 4,
  خمسه: 5, خمس: 5, سته: 6, ست: 6, سبعه: 7, سبع: 7, ثمانيه: 8, ثمان: 8, تمنيه: 8, تسعه: 9, تسع: 9, عشره: 10, عشر: 10,
  نص: 0.5, نصف: 0.5, ربع: 0.25, un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10,
  demi: 0.5, one: 1, two: 2, three: 3, four: 4, five: 5, ten: 10, half: 0.5,
};
/** Packs: a carton, box, bag… holds some of the base unit. */
const PACKS = new Set(["carton", "box", "pack", "bag", "bottle", "dozen", "roll"]);
export const isPack = (u: string | null | undefined) => Boolean(u && PACKS.has(u));
const isMeasuredUnit = (u: string) => unitDef(u).family !== "count";

type Tok =
  | { k: "num"; v: number; raw: string }
  /** pre: "lam" = "for the" (للكيلو: belongs to the number before), "and" = "and the" (والكيلو: starts the next price), "art" = "the" */
  | { k: "unit"; u: string; per: boolean; raw: string; glue?: boolean; pre?: "lam" | "and" | "art" }
  | { k: "cur"; raw: string }
  | { k: "buy" | "sell" | "price"; pron: boolean; raw: string }
  | { k: "amount"; raw: string }
  | { k: "total"; raw: string }
  | { k: "content"; raw: string }
  | { k: "per"; raw: string }
  | { k: "prep"; raw: string }
  | { k: "times"; raw: string }
  | { k: "code"; v: string; raw: string }
  | { k: "fill"; raw: string }
  | { k: "word"; raw: string };

const PREFIXES = ["وبال", "ولل", "وال", "بال", "فال", "كال", "لل", "ال", "و", "ب", "ل", "ف"];

/** One word → its meaning, trying the word as written, then without و/ب/ل/ال in front and ها/ه after. */
function classify(raw: string): Tok[] {
  const w = normWord(raw);
  const direct = lexicon(w, raw, false);
  if (direct) return [direct];
  for (const p of PREFIXES) {
    if (!w.startsWith(p) || w.length - p.length < 1) continue;
    const rest = w.slice(p.length);
    const perish = p.endsWith("لل") || p === "ل" || p.endsWith("ال") || p === "بال";
    const t = lexicon(rest, raw, perish);
    if (t && t.k === "unit") return [{ ...t, pre: p.startsWith("و") ? "and" : p.endsWith("لل") || p === "ل" ? "lam" : perish ? "art" : undefined }];
    if (t && t.k !== "fill" && t.k !== "word") return [t];
    // "وبيعها", "بثمنها", "شريتها": a buy/sell/price word with "its"
    const pron = withPronoun(rest, raw);
    if (pron) return [pron];
  }
  const pron = withPronoun(w, raw);
  if (pron) return [pron];
  return [{ k: "word", raw }];
}

function withPronoun(w: string, raw: string): Tok | null {
  for (const suf of ["هم", "ها", "ه"]) {
    if (!w.endsWith(suf) || w.length - suf.length < 2) continue;
    const stem = w.slice(0, -suf.length);
    if (BUY.has(stem)) return { k: "buy", pron: true, raw };
    if (SELL.has(stem)) return { k: "sell", pron: true, raw };
    if (PRICE.has(stem)) return { k: "price", pron: true, raw };
  }
  return null;
}

function lexicon(w: string, raw: string, per: boolean): Tok | null {
  const unit = UNIT_WORDS.get(w);
  if (unit) return { k: "unit", u: unit, per, raw };
  if (CURRENCY.has(w)) return { k: "cur", raw };
  if (AMOUNT.has(w)) return { k: "amount", raw };
  if (TOTAL.has(w)) return { k: "total", raw };
  if (BUY.has(w)) return { k: "buy", pron: false, raw };
  if (SELL.has(w)) return { k: "sell", pron: false, raw };
  if (PRICE.has(w)) return { k: "price", pron: false, raw };
  if (PER.has(w)) return { k: "per", raw };
  if (CONTENT.has(w)) return { k: "content", raw };
  if (PREP.has(w)) return { k: "prep", raw };
  if (w === "x" || w === "×" || w === "*") return { k: "times", raw };
  if (FILLER.has(w)) return { k: "fill", raw };
  return null;
}

/** Splits "2كرتونات", "5k", "160dh", "ب45", "2,5kg" into their number and word, when the word is known. */
function splitToken(t: string): string[] {
  if (/^\d+(\.\d+)?$/.test(t)) return [t];
  const lead = t.match(/^(\d+(?:\.\d+)?)(\D.*)$/);
  if (lead) {
    const tail = normWord(lead[2]);
    const known = lexicon(tail, lead[2], false) ?? (classify(lead[2])[0].k !== "word" ? classify(lead[2])[0] : null);
    if (known && known.k !== "word" && known.k !== "fill") return [lead[1], lead[2]];
    return [t];
  }
  const trail = t.match(/^(\D+?)(\d+(?:\.\d+)?)$/);
  if (trail) {
    const head = normWord(trail[1]);
    if (head === "ب" || head === "x" || head === "×") return [trail[1], trail[2]];
    const known = classify(trail[1])[0];
    if (known.k !== "word" && known.k !== "fill") return [trail[1], trail[2]];
  }
  return [t];
}

/** Text → tokens. */
export function tokenize(raw: string): Tok[] {
  let s = "";
  for (const ch of raw) s += DIGITS[ch] ?? ch;
  s = s
    .replace(/٫/g, ".").replace(/٬/g, "")
    .replace(/د\.م\.?/g, " درهم ")
    .replace(/(\d)\s*,\s*(\d)/g, "$1.$2")
    .replace(/\b(\d{1,2})\/(\d{1,2})\b/g, (m, a, b) => (Number(b) > 0 && Number(b) <= 12 && Number(a) < Number(b) ? String(round3(Number(a) / Number(b))) : `${a} / ${b}`))
    .replace(/(\d)\s*[×xX*]\s*(\d)/g, "$1 × $2")
    .replace(/\//g, " / ")
    .replace(/[،,;:!?؟()[\]{}"«»“”'’]/g, " ")
    .replace(/(^|\s)\.+|\.+(\s|$)/g, " ");
  const out: Tok[] = [];
  for (const piece of s.split(/\s+/).filter(Boolean)) {
    const parts = splitToken(piece);
    for (const [n, part] of parts.entries()) {
      if (n > 0 && /^\d/.test(parts[0])) {
        const [t] = classify(part);
        if (t.k === "unit") { out.push({ ...t, glue: true }); continue; }
      }
      if (/^\d{8,14}$/.test(part)) { out.push({ k: "code", v: part, raw: part }); continue; }
      if (/^\d+(\.\d+)?$/.test(part)) { out.push({ k: "num", v: Number(part), raw: part }); continue; }
      if (part === "/") { out.push({ k: "per", raw: part }); continue; }
      out.push(...classify(part));
    }
  }
  return out;
}

/* ───────────────────────── reading the line ───────────────────────── */

export function parseLine(raw: string): SmartParse {
  const tok = tokenize(raw);
  // number words in front of a unit or at the start: "جوج كرطونات", "نص كيلو", "deux cartons"
  for (let k = 0; k < tok.length; k++) {
    const t = tok[k];
    if (t.k !== "word") continue;
    const v = NUMBER_WORDS[normWord(t.raw)];
    if (v !== undefined && (tok[k + 1]?.k === "unit" || (k === 0 && tok.length > 1))) tok[k] = { k: "num", v, raw: t.raw };
  }
  const out: SmartParse = {
    raw, name: "", fullName: "", qty: null, unit: null, content: null, size: null, buy: null, sells: [], bare: [], byAmount: false, total: null, barcode: null,
  };
  const name: string[] = [];
  const full: string[] = [];
  const num = (t: Tok | undefined): number | null => (t?.k === "num" ? t.v : null);
  const unitAt = (k: number) => (tok[k]?.k === "unit" ? (tok[k] as { u: string; per: boolean; raw: string; glue?: boolean; pre?: "lam" | "and" | "art" }) : null);
  // a unit written after a price is that price's unit ("180 للكرتونة", "45 كيلو") — unless it opens the next
  // price ("وبيعها 180 والكيلو 45": "والكيلو" goes with 45), which "و" or a number right after it says
  const ownsBack = (k: number, free: boolean) => {
    const u = unitAt(k);
    if (!u || u.pre === "and") return false;
    if (u.pre === "lam") return true;
    if (num(tok[k + 1]) !== null) return false;
    return u.per || free;
  };
  const half = (k: number) => {
    // "كيلو ونص" = 1.5 kg, "زوج كيلو وربع" = 2.25 kg
    const w = tok[k] ? normWord(tok[k].raw) : "";
    if (w === "ونص" || w === "ونصف") return { add: 0.5, used: 1 };
    if (w === "وربع") return { add: 0.25, used: 1 };
    if (w === "و" && tok[k + 1]) {
      const v = normWord(tok[k + 1].raw);
      if (v === "نص" || v === "نصف") return { add: 0.5, used: 2 };
      if (v === "ربع") return { add: 0.25, used: 2 };
    }
    return null;
  };

  let i = 0;
  // an opening verb ("شريت", "بيع", "vente") is the action, not a price
  while (i < tok.length && (tok[i].k === "buy" || tok[i].k === "sell" || tok[i].k === "fill")) i++;
  // a quantity first: "2 كرتونات", "جوج كرطونات", "نص كيلو", "كيلو ونص", "2 تمر"
  if (unitAt(i) && !unitAt(i)!.per && tok[i + 1] && tok[i + 1].k !== "num") {
    out.qty = 1; out.unit = unitAt(i)!.u; i += 1;
    const h = half(i);
    if (h) { out.qty += h.add; i += h.used; }
  } else if (num(tok[i]) !== null) {
    const q = num(tok[i])!;
    if (unitAt(i + 1) && !unitAt(i + 1)!.per) {
      out.qty = q; out.unit = unitAt(i + 1)!.u; i += 2;
      const h = half(i);
      if (h) { out.qty += h.add; i += h.used; }
    } else if (tok[i + 1]?.k === "times" && num(tok[i + 2]) !== null) {
      out.qty = q; out.bare.push({ price: num(tok[i + 2])!, unit: null, marked: true, currency: false }); i += 3;
    } else if (tok[i + 1] && tok[i + 1].k === "word") { out.qty = q; i += 1; }
  }

  let mode: null | "buy" | "sell" | "price" | "total" = null;
  let pron = false;
  let pendingUnit: string | null = null;
  let contentNext = false;
  const record = (kind: "buy" | "sell" | "price" | "total", price: number, unit: string | null, currency: boolean) => {
    if (kind === "total") out.total = price;
    else if (kind === "buy") out.buy = { price, unit };
    else if (kind === "sell") { if (!out.sells.some((x) => x.unit === unit && x.price === price)) out.sells.push({ price, unit }); }
    else out.bare.push({ price, unit, marked: true, currency });
  };

  for (; i < tok.length; i++) {
    const t = tok[i];
    const prev = tok[i - 1];
    switch (t.k) {
      case "buy":
      case "sell":
      case "price": {
        // "سعر شراء" / "ثمن البيع": the buy/sell word decides; "بيع … سعر" stays a sale price
        if (t.k === "price" && mode && mode !== "price") { pron = pron || t.pron; break; }
        mode = t.k;
        pron = t.pron;
        pendingUnit = prev?.k === "unit" && prev.per ? prev.u : null;
        break;
      }
      case "amount":
        out.byAmount = true;
        if (!mode) mode = "sell";
        break;
      case "total":
        // the next number is the money of the whole line
        mode = "total";
        pron = false;
        pendingUnit = null;
        break;
      case "prep": {
        // "الكيلو ب45": the price is for the unit just before
        if (num(tok[i + 1]) === null) break;
        if (!mode) mode = "price";
        if (prev?.k === "unit" && prev.per) pendingUnit = prev.u;
        break;
      }
      case "unit": {
        if (mode) { pendingUnit = t.u; break; }
        const n = num(tok[i + 1]);
        // "للكيلو 45", "الكرتونة 180": a price for that unit
        if (t.per && n !== null) {
          let j = i + 2;
          const cur = tok[j]?.k === "cur";
          if (cur) j++;
          out.bare.push({ price: n, unit: t.u, marked: true, currency: cur });
          i = j - 1;
          break;
        }
        // a unit with no number ("تمر بالكيلو"): how it is counted
        if (out.unit === null && n === null) out.unit = t.u;
        break;
      }
      case "num": {
        const v = t.v;
        const nx = tok[i + 1];
        if (contentNext) {
          contentNext = false;
          if (unitAt(i + 1)) { out.content = { qty: v, unit: unitAt(i + 1)!.u }; i++; } else out.content = { qty: v, unit: "piece" };
          break;
        }
        if (prev?.k === "times" && isPack(out.unit) && !out.content) { out.content = { qty: v, unit: unitAt(i + 1)?.u ?? "piece" }; if (unitAt(i + 1)) i++; break; }
        if (mode) {
          let j = i + 1;
          let unit = pendingUnit;
          let cur = false;
          if (tok[j]?.k === "cur") { cur = true; j++; }
          if (tok[j]?.k === "per" && unitAt(j + 1)) { unit = unitAt(j + 1)!.u; j += 2; }
          else if (ownsBack(j, !cur && !unit)) { unit = unitAt(j)!.u; j++; }
          if (!cur && tok[j]?.k === "cur") { cur = true; j++; }
          record(mode, v, unit ?? (pron ? "@pack" : null), cur);
          i = j - 1;
          pendingUnit = null;
          pron = false;
          if (mode === "price" || mode === "total") mode = null;
          break;
        }
        if (nx?.k === "cur") {
          let j = i + 2;
          let unit: string | null = null;
          if (tok[j]?.k === "per" && unitAt(j + 1)) { unit = unitAt(j + 1)!.u; j += 2; }
          else if (unitAt(j)?.per && ownsBack(j, false)) { unit = unitAt(j)!.u; j++; }
          out.bare.push({ price: v, unit, marked: prev?.k === "prep", currency: true });
          i = j - 1;
          break;
        }
        if (nx?.k === "per" && unitAt(i + 2)) { out.bare.push({ price: v, unit: unitAt(i + 2)!.u, marked: true, currency: false }); i += 2; break; }
        if (unitAt(i + 1)) {
          const u = unitAt(i + 1)!;
          if (u.per && u.pre !== "and") { out.bare.push({ price: v, unit: u.u, marked: true, currency: false }); i++; break; }
          if (isMeasuredUnit(u.u)) {
            // a weight or volume after the name: decided later (what a pack holds, the quantity, or the name)
            if (!out.size) out.size = { qty: v, unit: u.u };
            if (u.glue) full.push(`${t.raw}${u.raw}`); else full.push(t.raw, u.raw);
          } else if (out.qty === null) { out.qty = v; out.unit = u.u; }
          else if (isPack(out.unit) && !out.content && !isPack(u.u)) out.content = { qty: v, unit: u.u };
          i++;
          break;
        }
        if (nx?.k === "times" && num(tok[i + 2]) !== null) {
          if (out.qty === null) out.qty = v;
          out.bare.push({ price: num(tok[i + 2])!, unit: null, marked: true, currency: false });
          i += 2;
          break;
        }
        // a lone number: the quantity when none was given yet, else a price
        if (out.qty === null && (name.length || out.barcode) && prev?.k !== "prep") { out.qty = v; break; }
        out.bare.push({ price: v, unit: null, marked: prev?.k === "prep", currency: false });
        break;
      }
      case "content":
        if (num(tok[i + 1]) !== null) contentNext = true;
        else if (!mode && name.length) { name.push(t.raw); full.push(t.raw); }
        break;
      case "code":
        out.barcode = t.v;
        break;
      case "cur":
      case "per":
      case "times":
        break;
      case "fill":
        if (!mode && name.length) { name.push(t.raw); full.push(t.raw); }
        break;
      case "word":
        if (!mode) { name.push(t.raw); full.push(t.raw); }
        break;
    }
  }
  const trim = (parts: string[]) => {
    const a = [...parts];
    while (a.length && FILLER.has(normWord(a[a.length - 1]))) a.pop();
    while (a.length && FILLER.has(normWord(a[0]))) a.shift();
    return a.join(" ").trim();
  };
  out.name = trim(name);
  out.fullName = trim(full);
  return out;
}

/* ───────────────────────── finding the product ───────────────────────── */

function lev(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, k) => k);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

/** 0…1: how much two product names look alike (spelling variants and word order forgiven). */
export function nameSimilarity(a: string, b: string): number {
  const x = looseKey(a);
  const y = looseKey(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const ratio = 1 - lev(x, y) / Math.max(x.length, y.length);
  const tx = x.split(" ");
  const ty = y.split(" ");
  // each word of the shorter name finds its closest word in the longer one
  const [short, long] = tx.length <= ty.length ? [tx, ty] : [ty, tx];
  let hit = 0;
  for (const w of short) {
    let best = 0;
    for (const v of long) best = Math.max(best, w === v ? 1 : 1 - lev(w, v) / Math.max(w.length, v.length));
    hit += best >= 0.75 ? best : 0;
  }
  const cover = hit / short.length;
  const words = (hit / long.length + cover) / 2;
  const contained = (x.includes(y) || y.includes(x)) ? 0.75 + 0.25 * (Math.min(x.length, y.length) / Math.max(x.length, y.length)) : 0;
  return Math.max(ratio, words, contained, cover * 0.9);
}

/**
 * The strict likeness used to take a catalogue product without asking (purchases, new products):
 * "حليب" alone is not "حليب جودة 1 لتر" — both names must be mostly the same words.
 */
export function strictSimilarity(a: string, b: string): number {
  const x = looseKey(a);
  const y = looseKey(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const ratio = 1 - lev(x, y) / Math.max(x.length, y.length);
  const tx = x.split(" ");
  const ty = y.split(" ");
  const [short, long] = tx.length <= ty.length ? [tx, ty] : [ty, tx];
  let hit = 0;
  for (const w of short) {
    let best = 0;
    for (const v of long) best = Math.max(best, w === v ? 1 : 1 - lev(w, v) / Math.max(w.length, v.length));
    hit += best >= 0.75 ? best : 0;
  }
  return Math.max(ratio, (hit / long.length + hit / short.length) / 2);
}

export type Candidate = { product: Product; score: number };

/** The catalogue products closest to the words, best first. */
export function findProducts(name: string, products: Product[], limit = 4): Candidate[] {
  if (!name.trim()) return [];
  return products
    .filter((p) => p.active !== false)
    .map((p) => ({ product: p, score: nameSimilarity(name, p.name) }))
    .filter((c) => c.score >= 0.45)
    .sort((a, b) => b.score - a.score || a.product.name.length - b.product.name.length)
    .slice(0, limit);
}

/* ───────────────────────── the plan ───────────────────────── */

export type SmartPlan = {
  context: SmartContext;
  parse: SmartParse;
  name: string;
  /** the catalogue product it is about (null: a new one) */
  product: Product | null;
  candidates: Candidate[];
  baseUnit: string;
  /** the product's units after this line (its own plus the pack the line declares) */
  conversions: UnitConversion[];
  /** a pack this line adds to the product */
  newPack: string | null;
  /** per base unit; null when the line says nothing */
  costPrice: number | null;
  sellPrice: number | null;
  /** the line: qty of lineUnit (factor base units each), at linePrice (purchase: cost; sale: selling price) */
  qty: number;
  lineUnit: string;
  factor: number;
  linePrice: number | null;
  /** sale: the customer asks for this amount of money ("10 dirhams of it") */
  amount: number | null;
  /** the product may be sold by an amount of money ("والبيع بالسعر") */
  byAmount: boolean;
  /** purchase: the money of the whole line when the line says it ("بقيمة 100", "دفعت 950"); the line is worth exactly it */
  total: number | null;
  /** purchase: the quantity came from that money at the cost of one unit (100 of dates at 32/kg = 3.125 kg) */
  paidBy: boolean;
  barcode: string | null;
  /** i18n keys of what could not be done */
  warnings: string[];
  /** the line said a quantity, a unit or an amount (else the till asks how it is sold, as when tapped) */
  explicit: boolean;
  /** the line said how many (the product form takes it as the stock) */
  qtyGiven: boolean;
  /** true when there is enough to add it (a name, and a quantity, price or product) */
  ok: boolean;
};

const MATCH_AT: Record<SmartContext, number> = { purchase: 0.8, product: 0.9, sale: 0.6 };

/**
 * Turns a read line into what to do. `pick` forces the product (the screen's "this one / a new one"):
 * a product id, or "new".
 */
export function planLine(parse: SmartParse, context: SmartContext, products: Product[], pick?: string | "new"): SmartPlan {
  const warnings: string[] = [];
  const measuredPrice = [...parse.sells, ...parse.bare, ...(parse.buy ? [parse.buy] : [])]
    .some((x) => x.unit && x.unit !== "@pack" && isMeasuredUnit(x.unit));
  // a weight or volume after the name: what the pack holds ("2 كرتونات تمر 5k"), the quantity
  // ("تمر 5 كيلو، 45 للكيلو"; in the till "تمر 2.5 كيلو"), or part of the name ("زيت 5 لتر ب 78")
  let sizeIs: "content" | "qty" | "name" | null = null;
  if (parse.size) {
    if (isPack(parse.unit) && !parse.content) sizeIs = "content";
    else if (parse.qty === null && (measuredPrice || context === "sale")) sizeIs = "qty";
    else sizeIs = "name";
  }
  const name = (sizeIs === "name" ? parse.fullName : parse.name) || parse.fullName;
  const byName = findProducts(name, products);
  const byFull = parse.fullName && parse.fullName !== name ? findProducts(parse.fullName, products) : [];
  const byCode = parse.barcode ? products.filter((p) => p.barcode === parse.barcode || p.conversions.some((c) => c.barcode === parse.barcode)) : [];
  const merged = new Map<string, Candidate>();
  for (const c of [...byCode.map((p) => ({ product: p, score: 1 })), ...byFull, ...byName]) {
    const had = merged.get(c.product.id);
    if (!had || had.score < c.score) merged.set(c.product.id, c);
  }
  const candidates = [...merged.values()].sort((a, b) => b.score - a.score).slice(0, 4);
  let product: Product | null = null;
  if (pick && pick !== "new") product = products.find((p) => p.id === pick) ?? null;
  else if (pick !== "new" && candidates[0]) {
    const top = candidates[0];
    const sure = context === "sale" ? top.score : Math.max(strictSimilarity(name, top.product.name), parse.fullName ? strictSimilarity(parse.fullName, top.product.name) : 0);
    if (byCode.some((p) => p.id === top.product.id) || sure >= MATCH_AT[context]) product = top.product;
  }
  // in the till: a product named with its size ("حليب 1 لتر") takes the size as its name, not as a quantity
  if (sizeIs === "qty" && context === "sale" && product && byFull[0]?.product.id === product.id && byFull[0].score > (byName[0]?.score ?? 0)) sizeIs = "name";
  const p0 = {
    ...parse,
    qty: sizeIs === "qty" ? parse.size!.qty : parse.qty,
    unit: sizeIs === "qty" ? parse.size!.unit : parse.unit,
    content: sizeIs === "content" ? parse.size : parse.content,
  };

  // the base unit: the product's own; else what the pack holds, the unit of a kg price, the line's unit
  const measuredSell = parse.sells.find((x) => x.unit && x.unit !== "@pack" && isMeasuredUnit(x.unit))?.unit
    ?? parse.bare.find((x) => x.unit && isMeasuredUnit(x.unit))?.unit ?? null;
  let baseUnit: string;
  if (product) baseUnit = product.baseUnit;
  else if (p0.content) baseUnit = p0.content.unit;
  else if (measuredSell) baseUnit = measuredSell;
  else if (p0.unit && !isPack(p0.unit)) baseUnit = p0.unit;
  else if (p0.unit && isPack(p0.unit)) baseUnit = p0.unit;
  else baseUnit = "piece";
  if (!product && p0.unit && isPack(p0.unit) && !p0.content && baseUnit === p0.unit) warnings.push("sl.packCounted");

  // the line's unit and the pack it may add
  const conversions: UnitConversion[] = product ? product.conversions.map((c) => ({ ...c })) : [];
  let newPack: string | null = null;
  let lineUnit = p0.unit ?? baseUnit;
  if (lineUnit !== baseUnit && isPack(lineUnit) && p0.content) {
    const factor = round6(convert(p0.content.qty, p0.content.unit, baseUnit));
    const fam = unitDef(p0.content.unit).family === unitDef(baseUnit).family || p0.content.unit === baseUnit;
    if (factor > 0 && fam) {
      const had = conversions.find((c) => c.unit === lineUnit);
      if (!had) { conversions.push({ unit: lineUnit, factor }); newPack = lineUnit; }
      else if (Math.abs(had.factor - factor) > 1e-6) warnings.push("sl.packDiffers");
    } else warnings.push("sl.unitClash");
  }
  const shape: Product = { ...(product ?? ({} as Product)), baseUnit, conversions } as Product;
  const known = new Set([baseUnit, ...conversions.map((c) => c.unit), ...(product ? unitOptions(shape) : [])]);
  if (!known.has(lineUnit)) {
    if (unitDef(lineUnit).family === unitDef(baseUnit).family && isMeasuredUnit(baseUnit)) known.add(lineUnit);
    else { warnings.push(isPack(lineUnit) ? "sl.packUnknown" : "sl.unitClash"); lineUnit = baseUnit; }
  }
  const factorOf = (u: string) => (u === baseUnit ? 1 : factorFor(shape, u));
  const factor = factorOf(lineUnit);
  const unitOfPrice = (u: string | null) => {
    if (u === "@pack") return isPack(lineUnit) ? lineUnit : baseUnit;
    if (u === null) return null;
    return known.has(u) || unitDef(u).family === unitDef(baseUnit).family ? u : null;
  };

  // prices
  const bare = [...p0.bare];
  let buy = parse.buy;
  const sells = [...parse.sells];
  let amount: number | null = null;
  let saleUnitPrice: number | null = null;
  // credit counted in money (phone top-up): the first amount is the credit itself ("تعبئة 20 درهم" = 20 of
  // credit); in a purchase the next one, or the line total, is what it cost ("تعبئة 1000 ب 950" = 0.95 each,
  // a price under 2 being already the price of one)
  let creditQty: number | null = null;
  let creditCost: number | null = null;
  let creditTotal: number | null = null;
  if (product && isMoneyUnit(baseUnit)) {
    // the amount written with the currency is the credit ("1000 درهم 0.95"); else the first number
    const cur = bare.findIndex((b) => b.currency);
    if (cur >= 0) {
      creditQty = bare.splice(cur, 1)[0].price;
      if (p0.qty !== null) bare.unshift({ price: p0.qty, unit: null, marked: false, currency: false });
    } else creditQty = p0.qty ?? (bare.length ? bare.shift()!.price : null);
    if (creditQty === null && context === "sale" && parse.total) creditQty = parse.total;
    if (context === "purchase") {
      const paid = (creditQty !== null && parse.total) || (bare.length ? bare.shift()!.price : null) || buy?.price || null;
      if (paid && creditQty) {
        creditCost = paid <= 2 ? round6(paid) : round6(paid / creditQty);
        if (paid > 2) creditTotal = round2(paid);
      }
    }
    bare.length = 0;
    buy = null;
    sells.length = 0;
  }
  if (context === "purchase") {
    if (!buy && bare.length) buy = bare.shift()!;
    for (const b of bare) sells.push(b);
  } else if (context === "product") {
    for (const b of bare) sells.push(b);
  } else {
    // the till: "تمر 10 دراهم" = that much money of it; "2 كيلو تمر 90 درهم" = 90 for the two; "ب40" = 40 each
    for (const b of bare) {
      if (b.unit) sells.push(b);
      else if (b.marked) saleUnitPrice = b.price;
      else if (p0.qty === null && b.currency) amount = b.price;
      else if (p0.qty !== null && b.currency) saleUnitPrice = round6(b.price / Math.max(p0.qty, 0.001));
      else if (p0.qty === null) amount = b.price;
      else saleUnitPrice = b.price;
    }
  }
  let costPrice: number | null = null;
  let linePrice: number | null = null;
  if (buy) {
    const u = unitOfPrice(buy.unit) ?? lineUnit;
    costPrice = round6(buy.price / (factorOf(u) || 1));
    if (context === "purchase") linePrice = round6(costPrice * factor);
  }
  let sellPrice: number | null = null;
  for (const s of sells) {
    const u = unitOfPrice(s.unit) ?? lineUnit;
    if (u === baseUnit) sellPrice = round6(s.price);
    else if (conversions.some((c) => c.unit === u)) {
      const c = conversions.find((x) => x.unit === u)!;
      c.price = round6(s.price);
    } else sellPrice = round6(s.price / (factorOf(u) || 1));
  }
  if (context === "sale" && saleUnitPrice !== null) linePrice = round6(saleUnitPrice);
  if (context === "sale" && linePrice === null && sells.length) {
    const own = sells.find((s) => (unitOfPrice(s.unit) ?? lineUnit) === lineUnit);
    if (own) linePrice = round6(own.price);
  }
  if (creditCost !== null) { costPrice = creditCost; linePrice = round6(creditCost * factor); }

  // the money of the whole line ("بقيمة 100", "المجموع 320", "دفعت 950")
  let total: number | null = creditTotal;
  let paidQty: number | null = null;
  if (parse.total && creditQty === null && !(product && isMoneyUnit(baseUnit))) {
    if (context === "purchase") {
      if (p0.qty !== null && p0.qty > 0) {
        // 2 cartons for 320: 160 each, 32 the kg
        total = round2(parse.total);
        linePrice = round6(parse.total / p0.qty);
        costPrice = round6(linePrice / (factor || 1));
      } else if (lineUnit === baseUnit) {
        // bought by amount: the quantity at the cost of one base unit (said on the line, else the product's)
        const one = costPrice ?? (product && product.costPrice > 0 ? product.costPrice : null);
        if (one) {
          total = round2(parse.total);
          linePrice = round6(one);
          paidQty = qtyForAmount(parse.total, one);
        }
      }
    } else if (context === "sale" && amount === null) {
      if (p0.qty !== null && p0.qty > 0) linePrice = round6(parse.total / p0.qty);
      else amount = round2(parse.total);
    }
  }
  const qty = creditQty ?? paidQty ?? p0.qty ?? (context === "sale" && amount !== null ? 0 : 1);
  const byAmount = parse.byAmount || (context === "sale" && amount !== null);
  if (!name) warnings.push("sl.noName");
  if (context === "purchase" && costPrice === null && !product) warnings.push("sl.noCost");
  if (context === "purchase" && parse.total && total === null && creditQty === null) warnings.push("sl.noCost");
  if (context === "sale" && !product) warnings.push("sl.notFound");
  const ok = Boolean(name || product) && (context !== "sale" || Boolean(product)) && qty >= 0 && (qty > 0 || amount !== null);
  return {
    context, parse, name: product?.name ?? name, product, candidates, baseUnit, conversions, newPack,
    costPrice, sellPrice, qty: round3(qty), lineUnit, factor, linePrice, amount, byAmount,
    total, paidBy: paidQty !== null, barcode: parse.barcode, warnings: [...new Set(warnings)], ok,
    explicit: p0.qty !== null || p0.unit !== null || amount !== null || creditQty !== null || paidQty !== null,
    qtyGiven: p0.qty !== null || creditQty !== null || paidQty !== null,
  };
}

/** Several items in one box: one per line, or separated by "+". */
export function splitLines(text: string): string[] {
  return text.split(/\n|\s\+\s|؛|;/).map((x) => x.trim()).filter(Boolean);
}

/** The whole thing for one line of text. */
export const smartLine = (text: string, context: SmartContext, products: Product[], pick?: string | "new") =>
  planLine(parseLine(text), context, products, pick);

/* ───────────────────────── from the plan to the catalogue ───────────────────────── */

/** The product a line creates (purchases, the product form). Without a selling price: the shop's margin on the cost. */
export function newProductFrom(plan: SmartPlan, o: { id: string; shopId: string; at: string; categoryId: string | null; marginPct: number }): Product {
  const cost = plan.costPrice ?? 0;
  const sell = plan.sellPrice ?? (cost > 0 ? sellFromMargin(cost, o.marginPct) : 0);
  return {
    id: o.id, shopId: o.shopId, name: plan.name.trim(), code: null, barcode: plan.barcode, sku: null, categoryId: o.categoryId,
    baseUnit: plan.baseUnit, conversions: plan.conversions, stock: 0, purchasedQty: 0, costPrice: round6(cost), sellPrice: round2(sell),
    wholesalePrice: round2(sell * 0.9), minStock: 5, trackExpiry: false, expiryDate: null, trackSerial: false, serials: [], variants: [],
    emoji: "📦", color: "#0ea5a4", active: true, updatedAt: o.at,
  } as Product;
}

/** What a line changes on a catalogue product it names: a new pack, the selling prices it says, a barcode. */
export function productChanges(plan: SmartPlan): Partial<Product> | null {
  const p = plan.product;
  if (!p) return null;
  const patch: Partial<Product> = {};
  if (JSON.stringify(plan.conversions) !== JSON.stringify(p.conversions)) patch.conversions = plan.conversions;
  if (plan.sellPrice !== null && Math.abs(plan.sellPrice - p.sellPrice) > 0.0001) patch.sellPrice = round2(plan.sellPrice);
  if (plan.barcode && !p.barcode) patch.barcode = plan.barcode;
  return Object.keys(patch).length ? patch : null;
}

/* ───────────────────────── when the words are too unusual: Gemini ───────────────────────── */

type AiLine = {
  name?: string; qty?: number; unit?: string; packHolds?: number; packHoldsUnit?: string;
  buyPrice?: number; buyPriceUnit?: string; sellPrices?: { price: number; unit?: string }[]; amount?: number; byAmount?: boolean;
  lineTotal?: number;
};

const UNIT_IDS = ["piece", "kg", "g", "l", "ml", "cl", "m", "cm", "carton", "box", "pack", "bag", "bottle", "dozen", "roll", "quintal", "ton"];
const unitId = (u: string | undefined | null) => (u && UNIT_IDS.includes(u) ? u : u ? UNIT_WORDS.get(normWord(u)) ?? null : null);

/** Reads the line with Gemini (internet and the AI set-up needed) and gives the same shape as parseLine(). */
export async function parseLineAI(text: string, context: SmartContext): Promise<SmartParse> {
  const { askJson } = await import("@/lib/ai/gemini");
  const r = await askJson<AiLine>({
    prompt: `A shopkeeper in Morocco typed one line in a ${context === "sale" ? "till (what a customer buys)" : context === "purchase" ? "purchase from a supplier" : "new product form"}.
Read it (Arabic, Moroccan Darija, French or English; "جوج" = 2, "نص" = 0.5) and fill the JSON. Units: ${UNIT_IDS.join(", ")}.
name = the product only, as written. qty and unit = how much of it. packHolds/packHoldsUnit = what ONE pack (carton, box…) holds.
buyPrice/buyPriceUnit = purchase price and the unit it is for. sellPrices = selling prices with their unit.
amount = money the customer wants to spend on it ("10 dirhams of dates"). byAmount = selling by amount of money is wanted.
lineTotal = the money of the whole line when the line says it ("بقيمة 100", "المجموع 320", "دفعت 950").
Leave out what the line does not say. Never invent numbers.
Line: ${text}`,
    schema: (S) => S.object({
      properties: {
        name: S.string(), qty: S.number(), unit: S.string(), packHolds: S.number(), packHoldsUnit: S.string(),
        buyPrice: S.number(), buyPriceUnit: S.string(),
        sellPrices: S.array({ items: S.object({ properties: { price: S.number(), unit: S.string() }, optionalProperties: ["unit"] }) }),
        amount: S.number(), byAmount: S.boolean(), lineTotal: S.number(),
      },
      optionalProperties: ["name", "qty", "unit", "packHolds", "packHoldsUnit", "buyPrice", "buyPriceUnit", "sellPrices", "amount", "byAmount", "lineTotal"],
    }),
  });
  const pos = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);
  const unit = unitId(r.unit);
  return {
    raw: text, name: String(r.name ?? "").trim(), fullName: String(r.name ?? "").trim(), qty: pos(r.qty), unit,
    content: pos(r.packHolds) ? { qty: pos(r.packHolds)!, unit: unitId(r.packHoldsUnit) ?? "piece" } : null, size: null,
    buy: pos(r.buyPrice) ? { price: pos(r.buyPrice)!, unit: unitId(r.buyPriceUnit) } : null,
    sells: (r.sellPrices ?? []).filter((x) => pos(x.price)).map((x) => ({ price: x.price, unit: unitId(x.unit) })),
    bare: pos(r.amount) ? [{ price: pos(r.amount)!, unit: null, marked: false, currency: true }] : [],
    byAmount: Boolean(r.byAmount), total: pos(r.lineTotal), barcode: null,
  };
}
