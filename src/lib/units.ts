/**
 * Universal Units Engine — every measurement family a shop on earth can need.
 * Each unit knows its family + a factor to the family base unit, so the system
 * can buy in "carton (24)" and sell in "piece" or buy "1 L perfume" and sell "30 ml".
 */

import { roundTo } from "@/lib/money";

export type UnitFamily = "count" | "weight" | "volume" | "length" | "area" | "time" | "money";

export type UnitDef = {
  id: string;
  family: UnitFamily;
  /** factor to the family base unit */
  factor: number;
  symbol: string;
  /** localized names */
  n: Record<string, string>;
};

const N = (ar: string, en: string, fr: string, es: string, pt: string, tr: string) => ({
  ar,
  en,
  fr,
  es,
  pt,
  tr,
});

export const UNITS: UnitDef[] = [
  // ── Count ────────────────────────────────────────────────
  { id: "piece", family: "count", factor: 1, symbol: "pc", n: N("قطعة", "Piece", "Pièce", "Pieza", "Unidade", "Adet") },
  { id: "pair", family: "count", factor: 2, symbol: "pr", n: N("زوج", "Pair", "Paire", "Par", "Par", "Çift") },
  { id: "dozen", family: "count", factor: 12, symbol: "dz", n: N("دزينة", "Dozen", "Douzaine", "Docena", "Dúzia", "Düzine") },
  { id: "pack", family: "count", factor: 6, symbol: "pk", n: N("رزمة", "Pack", "Paquet", "Paquete", "Pacote", "Paket") },
  { id: "box", family: "count", factor: 12, symbol: "bx", n: N("علبة", "Box", "Boîte", "Caja", "Caixa", "Kutu") },
  { id: "carton", family: "count", factor: 24, symbol: "ctn", n: N("كرتونة", "Carton", "Carton", "Cartón", "Caixa", "Koli") },
  { id: "bag", family: "count", factor: 1, symbol: "bag", n: N("كيس", "Bag", "Sac", "Bolsa", "Saco", "Torba") },
  { id: "roll", family: "count", factor: 1, symbol: "rl", n: N("لفة", "Roll", "Rouleau", "Rollo", "Rolo", "Rulo") },
  { id: "set", family: "count", factor: 1, symbol: "set", n: N("طقم", "Set", "Ensemble", "Juego", "Conjunto", "Takım") },
  { id: "bottle", family: "count", factor: 1, symbol: "btl", n: N("قارورة", "Bottle", "Bouteille", "Botella", "Garrafa", "Şişe") },
  { id: "unit_service", family: "count", factor: 1, symbol: "svc", n: N("خدمة", "Service", "Service", "Servicio", "Serviço", "Hizmet") },

  // ── Weight (base = gram) ─────────────────────────────────
  { id: "mg", family: "weight", factor: 0.001, symbol: "mg", n: N("ملغرام", "Milligram", "Milligramme", "Miligramo", "Miligrama", "Miligram") },
  { id: "g", family: "weight", factor: 1, symbol: "g", n: N("غرام", "Gram", "Gramme", "Gramo", "Grama", "Gram") },
  { id: "kg", family: "weight", factor: 1000, symbol: "kg", n: N("كيلوغرام", "Kilogram", "Kilogramme", "Kilogramo", "Quilo", "Kilogram") },
  { id: "ton", family: "weight", factor: 1_000_000, symbol: "t", n: N("طن", "Ton", "Tonne", "Tonelada", "Tonelada", "Ton") },
  { id: "oz", family: "weight", factor: 28.3495, symbol: "oz", n: N("أونصة", "Ounce", "Once", "Onza", "Onça", "Ons") },
  { id: "lb", family: "weight", factor: 453.592, symbol: "lb", n: N("رطل", "Pound", "Livre", "Libra", "Libra", "Pound") },
  { id: "quintal", family: "weight", factor: 100_000, symbol: "q", n: N("قنطار", "Quintal", "Quintal", "Quintal", "Quintal", "Kental") },

  // ── Volume (base = millilitre) ───────────────────────────
  { id: "ml", family: "volume", factor: 1, symbol: "ml", n: N("مليلتر", "Millilitre", "Millilitre", "Mililitro", "Mililitro", "Mililitre") },
  { id: "cl", family: "volume", factor: 10, symbol: "cl", n: N("سنتيلتر", "Centilitre", "Centilitre", "Centilitro", "Centilitro", "Santilitre") },
  { id: "l", family: "volume", factor: 1000, symbol: "L", n: N("لتر", "Litre", "Litre", "Litro", "Litro", "Litre") },
  { id: "m3", family: "volume", factor: 1_000_000, symbol: "m³", n: N("متر مكعب", "Cubic metre", "Mètre cube", "Metro cúbico", "Metro cúbico", "Metreküp") },
  { id: "gal", family: "volume", factor: 3785.41, symbol: "gal", n: N("غالون", "Gallon", "Gallon", "Galón", "Galão", "Galon") },

  // ── Length (base = centimetre) ───────────────────────────
  { id: "mm", family: "length", factor: 0.1, symbol: "mm", n: N("مليمتر", "Millimetre", "Millimètre", "Milímetro", "Milímetro", "Milimetre") },
  { id: "cm", family: "length", factor: 1, symbol: "cm", n: N("سنتيمتر", "Centimetre", "Centimètre", "Centímetro", "Centímetro", "Santimetre") },
  { id: "m", family: "length", factor: 100, symbol: "m", n: N("متر", "Metre", "Mètre", "Metro", "Metro", "Metre") },
  { id: "km", family: "length", factor: 100_000, symbol: "km", n: N("كيلومتر", "Kilometre", "Kilomètre", "Kilómetro", "Quilômetro", "Kilometre") },
  { id: "inch", family: "length", factor: 2.54, symbol: "in", n: N("إنش", "Inch", "Pouce", "Pulgada", "Polegada", "İnç") },
  { id: "foot", family: "length", factor: 30.48, symbol: "ft", n: N("قدم", "Foot", "Pied", "Pie", "Pé", "Ayak") },

  // ── Area (base = cm²) ────────────────────────────────────
  { id: "cm2", family: "area", factor: 1, symbol: "cm²", n: N("سم مربع", "cm²", "cm²", "cm²", "cm²", "cm²") },
  { id: "m2", family: "area", factor: 10_000, symbol: "m²", n: N("متر مربع", "m²", "m²", "m²", "m²", "m²") },

  // ── Money (base = one unit of the shop's currency) ───────
  // credit kept and sold as money: phone top-up (400 DH of Maroc Telecom credit), e-wallet balance.
  // Its symbol and name follow the currency chosen in the settings (setMoneyUnit).
  { id: "cur", family: "money", factor: 1, symbol: "د.م.", n: N("درهم", "Dirham", "Dirham", "Dírham", "Dirham", "Dirhem") },
];

export const UNIT_MAP: Record<string, UnitDef> = Object.fromEntries(UNITS.map((u) => [u.id, u]));

export const FAMILIES: { id: UnitFamily; n: Record<string, string> }[] = [
  { id: "count", n: N("العدد", "Count", "Nombre", "Cantidad", "Contagem", "Adet") },
  { id: "weight", n: N("الوزن", "Weight", "Poids", "Peso", "Peso", "Ağırlık") },
  { id: "volume", n: N("السوائل", "Volume", "Volume", "Volumen", "Volume", "Hacim") },
  { id: "length", n: N("الطول", "Length", "Longueur", "Longitud", "Comprimento", "Uzunluk") },
  { id: "area", n: N("المساحة", "Area", "Surface", "Área", "Área", "Alan") },
  { id: "money", n: N("المال (رصيد)", "Money (credit)", "Argent (crédit)", "Dinero (saldo)", "Dinheiro (saldo)", "Para (bakiye)") },
];

/**
 * The money unit takes the currency of the shop (called by the language/currency provider), so
 * top-up credit reads "400 د.م." in dirhams and "400 €" in euros, like every amount of the app.
 */
export function setMoneyUnit(symbol: string, names: { ar: string; en: string; fr?: string }) {
  const u = UNIT_MAP.cur;
  if (!u || !symbol) return;
  u.symbol = symbol;
  u.n = N(names.ar, names.en, names.fr ?? names.en, names.en, names.en, names.en);
}

/** True for a unit counted in money (top-up credit): its quantity is an amount of the currency. */
export const isMoneyUnit = (id: string) => unitDef(id).family === "money";

export function unitDef(id: string): UnitDef {
  return UNIT_MAP[id] ?? UNIT_MAP.piece;
}

export function unitName(id: string, locale: string): string {
  const u = unitDef(id);
  const lang = locale.slice(0, 2);
  return u.n[lang] ?? u.n.en;
}

export function unitSymbol(id: string): string {
  return unitDef(id).symbol;
}

export function unitsOfFamily(family: UnitFamily): UnitDef[] {
  return UNITS.filter((u) => u.family === family);
}

/** Convert a quantity between two units of the same family. */
export function convert(qty: number, from: string, to: string): number {
  const a = unitDef(from);
  const b = unitDef(to);
  if (a.family !== b.family) return qty;
  return (qty * a.factor) / b.factor;
}

/** Base-unit quantity for a display quantity in a given unit. */
export function toBase(qty: number, unit: string, factor = 1): number {
  return qty * unitDef(unit).factor * factor;
}

/** Exact decimal rounding (see money.ts). */
export function round(v: number, digits = 2): number {
  return roundTo(v, digits);
}

/** Human quantity, e.g. "1.5 kg" / "٢٤ قطعة" */
export function formatQty(qty: number, unit: string, locale: string, latin = true): string {
  const nf = new Intl.NumberFormat(latin ? "en-US" : locale, { maximumFractionDigits: 3 });
  return `${nf.format(round(qty, 3))} ${unitSymbol(unit)}`;
}

/** Shop-type presets: which unit families matter for which business. */
export const SHOP_TYPES: { id: string; n: Record<string, string>; emoji: string; units: string[] }[] = [
  { id: "grocery", emoji: "🛒", n: N("بقالة", "Grocery", "Épicerie", "Tienda", "Mercearia", "Bakkal"), units: ["piece", "kg", "g", "l", "ml", "carton", "box", "bag", "cur"] },
  { id: "clothing", emoji: "👕", n: N("ملابس", "Clothing", "Vêtements", "Ropa", "Roupas", "Giyim"), units: ["piece", "pair", "set", "dozen", "m", "cm"] },
  { id: "perfume", emoji: "🌸", n: N("عطور", "Perfume", "Parfums", "Perfumes", "Perfumes", "Parfüm"), units: ["ml", "cl", "l", "g", "bottle", "piece"] },
  { id: "electronics", emoji: "📱", n: N("هواتف وإلكترونيات", "Electronics", "Électronique", "Electrónica", "Eletrônicos", "Elektronik"), units: ["piece", "set", "box", "pair", "cur"] },
  { id: "hardware", emoji: "🧱", n: N("مواد بناء", "Hardware", "Quincaillerie", "Ferretería", "Materiais", "Hırdavat"), units: ["piece", "m", "m2", "kg", "ton", "bag", "roll"] },
  { id: "herbs", emoji: "🌿", n: N("أعشاب وعطارة", "Herbs", "Herboristerie", "Hierbas", "Ervas", "Bitkisel"), units: ["g", "kg", "piece", "bag"] },
];

export function shopTypeName(id: string, locale: string): string {
  const s = SHOP_TYPES.find((x) => x.id === id) ?? SHOP_TYPES[0];
  return s.n[locale.slice(0, 2)] ?? s.n.en;
}
