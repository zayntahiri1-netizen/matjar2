import type { Lists, Shop } from "@/lib/types";

/* Deterministic PRNG so every device/preview gets the exact same demo shop. */
function mulberry32(a: number) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(20260214);
const pick = <T,>(arr: T[]): T => arr[Math.floor(rnd() * arr.length)];
const between = (a: number, b: number) => a + rnd() * (b - a);
const int = (a: number, b: number) => Math.floor(between(a, b + 1));
const r2 = (v: number) => Math.round(v * 100) / 100;
/** base quantities are kept to 3 decimals, as everywhere in the app (0.125 of a box, not 0.13) */
const r3 = (v: number) => Math.round(v * 1000) / 1000;
/**
 * How many of a unit smaller than the base a line takes: whole pieces of a box or a dozen; grams,
 * millilitres, kilos of a sack or metres of a bar in round steps, worth `lo`–`hi` base units.
 */
function smallQty(unit: string, factor: number, lo: number, hi: number): number {
  if (unitDef(unit).family === "count") return int(1, 6);
  const want = between(lo, hi) / factor;
  const step = want >= 200 ? 50 : want >= 20 ? 5 : 1;
  return Math.max(step, Math.round(want / step) * step);
}

const now = () => new Date().toISOString();
const iso = (d: Date) => d.toISOString();
const daysAgo = (n: number, hour = 10, minute = 0) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  d.setHours(hour, minute, int(0, 59), 0);
  return d;
};
/** today's records happened before now (a demo opened at 7 in the morning has no 6 pm sales yet) */
const notAfterNow = (d: Date) => (d.getTime() > Date.now() ? new Date(Date.now() - int(2, 90) * 60000) : d);

import { CASHIER_PERMS, MANAGER_PERMS, OWNER_PERMS } from "@/lib/seed-perms";
import { unitDef } from "@/lib/units";
export { CASHIER_PERMS, MANAGER_PERMS, OWNER_PERMS };

type PSeed = {
  name: string; cat: string; emoji: string; color: string; unit: string; cost: number; sell: number;
  /** conv factor = base units in ONE of that unit: a 50 kg bag sold by the kilo has { unit: "kg", factor: 0.02 } */
  wholesale?: number; conv?: { unit: string; factor: number }[]; stock: number; min?: number;
  expiry?: string; barcode?: string; variants?: { size?: string; color?: string }[]; serials?: number;
  warranty?: number;
};

const PRODUCTS: PSeed[] = [
  // ── Grocery (count + weight + volume) ─────────────────────────
  { name: "دقيق أبيض 1 كغ", cat: "grocery", emoji: "🌾", color: "#f59e0b", unit: "piece", cost: 5.5, sell: 7.5, conv: [{ unit: "carton", factor: 10 }], stock: 84, min: 20, barcode: "6111000000017" },
  { name: "سكر حبيبي 2 كغ", cat: "grocery", emoji: "🧂", color: "#64748b", unit: "piece", cost: 11, sell: 14, conv: [{ unit: "carton", factor: 8 }], stock: 46, min: 15, barcode: "6111000000024" },
  { name: "زيت المائدة 5 لتر", cat: "grocery", emoji: "🫗", color: "#eab308", unit: "l", cost: 62, sell: 74, conv: [{ unit: "bottle", factor: 5 }], stock: 135, min: 40, barcode: "6111000000031" },
  { name: "أرز بسمتي", cat: "grocery", emoji: "🍚", color: "#0ea5e9", unit: "kg", cost: 18, sell: 24.5, conv: [{ unit: "bag", factor: 5 }, { unit: "g", factor: 0.001 }], stock: 128.5, min: 30, barcode: "6111000000048" },
  { name: "شاي أخضر خرطوش", cat: "grocery", emoji: "🍵", color: "#22c55e", unit: "box", cost: 32, sell: 42, conv: [{ unit: "piece", factor: 0.0416667 }], stock: 38, min: 10, barcode: "6111000000055" },
  { name: "حليب نصف دسم 1 لتر", cat: "grocery", emoji: "🥛", color: "#38bdf8", unit: "bottle", cost: 6.4, sell: 8, conv: [{ unit: "carton", factor: 12 }], stock: 96, min: 24, expiry: "in12", barcode: "6111000000062" },
  { name: "بيض بلدي (دزينة)", cat: "grocery", emoji: "🥚", color: "#fbbf24", unit: "dozen", cost: 14, sell: 18.5, conv: [{ unit: "piece", factor: 0.0833333 }], stock: 42, min: 10, expiry: "in9", barcode: "6111000000079" },
  { name: "زيت زيتون بلدي", cat: "grocery", emoji: "🫒", color: "#65a30d", unit: "l", cost: 62, sell: 78, conv: [{ unit: "ml", factor: 0.001 }], stock: 64, min: 20, barcode: "6111000000086" },
  { name: "معدنوس طازج (حزمة)", cat: "grocery", emoji: "🌿", color: "#16a34a", unit: "bag", cost: 1.2, sell: 2, stock: 4, min: 15, expiry: "in3", barcode: "6111000000093" },
  { name: "قهوة مطحونة 250 غ", cat: "grocery", emoji: "☕", color: "#92400e", unit: "piece", cost: 26, sell: 33, conv: [{ unit: "carton", factor: 20 }], stock: 58, min: 15, barcode: "6111000000109" },
  { name: "ماء معدني 1.5 لتر", cat: "drinks", emoji: "💧", color: "#0ea5e9", unit: "bottle", cost: 3.2, sell: 5, conv: [{ unit: "pack", factor: 6 }], stock: 210, min: 48, barcode: "6111000000116" },
  { name: "مشروب غازي 33 سل", cat: "drinks", emoji: "🥤", color: "#ef4444", unit: "piece", cost: 3.5, sell: 5.5, conv: [{ unit: "carton", factor: 24 }], stock: 168, min: 48, barcode: "6111000000123" },
  { name: "عصير برتقال 1 لتر", cat: "drinks", emoji: "🍊", color: "#f97316", unit: "bottle", cost: 9.5, sell: 13, conv: [{ unit: "carton", factor: 12 }], stock: 40, min: 12, expiry: "in25", barcode: "6111000000130" },

  // ── Clothing (variants: sizes & colours, length units) ────────
  { name: "قميص قطني رجالي", cat: "clothing", emoji: "👕", color: "#6366f1", unit: "piece", cost: 78, sell: 129, stock: 44, min: 8, variants: [{ size: "S", color: "أبيض" }, { size: "M", color: "أبيض" }, { size: "L", color: "أزرق" }, { size: "XL", color: "أسود" }], barcode: "6112000000014" },
  { name: "بنطال جينز", cat: "clothing", emoji: "👖", color: "#3b82f6", unit: "piece", cost: 135, sell: 219, stock: 27, min: 6, variants: [{ size: "40", color: "أزرق" }, { size: "42", color: "أسود" }, { size: "44", color: "أزرق" }], barcode: "6112000000021" },
  { name: "قماش قطن بالمتر", cat: "clothing", emoji: "🧵", color: "#a855f7", unit: "m", cost: 28, sell: 45, conv: [{ unit: "cm", factor: 0.01 }], stock: 96.5, min: 20, barcode: "6112000000038" },
  { name: "جوارب (دزينة)", cat: "clothing", emoji: "🧦", color: "#14b8a6", unit: "dozen", cost: 42, sell: 66, conv: [{ unit: "pair", factor: 0.0833333 }], stock: 18, min: 5, barcode: "6112000000045" },
  { name: "حجاب قطني", cat: "clothing", emoji: "🧕", color: "#ec4899", unit: "piece", cost: 24, sell: 45, conv: [{ unit: "dozen", factor: 12 }], stock: 73, min: 12, barcode: "6112000000052" },

  // ── Perfume (volume units: L → ml) ────────────────────────────
  { name: "مسك أبيض سائب", cat: "perfume", emoji: "🌸", color: "#f472b6", unit: "ml", cost: 0.9, sell: 1.8, conv: [{ unit: "l", factor: 1000 }, { unit: "cl", factor: 10 }], stock: 2400, min: 500, barcode: "6113000000011" },
  { name: "عود كمبودي 3 مل", cat: "perfume", emoji: "🪵", color: "#b45309", unit: "ml", cost: 6.5, sell: 13, conv: [{ unit: "bottle", factor: 3 }], stock: 210, min: 60, barcode: "6113000000028" },
  { name: "عطر الياسمين 50 مل", cat: "perfume", emoji: "🧴", color: "#e879f9", unit: "bottle", cost: 85, sell: 149, stock: 22, min: 6, barcode: "6113000000035" },
  { name: "بخور معطر 250 غ", cat: "perfume", emoji: "🕯️", color: "#f59e0b", unit: "g", cost: 0.22, sell: 0.45, conv: [{ unit: "kg", factor: 1000 }], stock: 1800, min: 400, barcode: "6113000000042" },

  // ── Phones / electronics (serial + warranty) ──────────────────
  { name: "هاتف Galaxy A15", cat: "phones", emoji: "📱", color: "#0ea5a4", unit: "piece", cost: 1450, sell: 1749, stock: 9, min: 3, serials: 9, warranty: 12, barcode: "6114000000018" },
  { name: "هاتف Redmi 13C", cat: "phones", emoji: "📲", color: "#f97316", unit: "piece", cost: 980, sell: 1199, stock: 12, min: 3, serials: 12, warranty: 12, barcode: "6114000000025" },
  { name: "سماعات بلوتوث", cat: "phones", emoji: "🎧", color: "#8b5cf6", unit: "piece", cost: 110, sell: 189, stock: 26, min: 6, serials: 6, warranty: 6, barcode: "6114000000032" },
  { name: "شاحن سريع 20W", cat: "phones", emoji: "🔌", color: "#22c55e", unit: "piece", cost: 38, sell: 69, conv: [{ unit: "box", factor: 20 }], stock: 61, min: 15, barcode: "6114000000049" },
  { name: "كابل USB-C 1 متر", cat: "phones", emoji: "🔗", color: "#64748b", unit: "piece", cost: 14, sell: 29, conv: [{ unit: "box", factor: 50 }], stock: 132, min: 30, barcode: "6114000000056" },
  { name: "زجاج واقي للشاشة", cat: "phones", emoji: "🛡️", color: "#06b6d4", unit: "piece", cost: 6, sell: 20, conv: [{ unit: "box", factor: 100 }], stock: 240, min: 50, barcode: "6114000000063" },

  // ── Hardware (weight/length/area) ─────────────────────────────
  { name: "إسمنت 50 كغ", cat: "hardware", emoji: "🧱", color: "#78716c", unit: "bag", cost: 62, sell: 78, conv: [{ unit: "kg", factor: 0.02 }, { unit: "ton", factor: 20 }], stock: 65, min: 20, barcode: "6115000000015" },
  { name: "حديد 12 مم (قصبة 12 م)", cat: "hardware", emoji: "🪨", color: "#475569", unit: "piece", cost: 78, sell: 96, conv: [{ unit: "m", factor: 0.0833333 }], stock: 120, min: 30, barcode: "6115000000022" },
  { name: "دهن أبيض (متر مربع)", cat: "hardware", emoji: "🎨", color: "#e2e8f0", unit: "m2", cost: 12, sell: 19, stock: 340, min: 60, barcode: "6115000000039" },
];

const CUSTOMERS = [
  { name: "محمد العلوي", phone: "+212661234501", limit: 1500 },
  { name: "فاطمة الزهراء", phone: "+212661234502", limit: 800 },
  { name: "مقهى النور (الحاج عبد الله)", phone: "+212661234503", limit: 4000 },
  { name: "يوسف بناني", phone: "+212661234504", limit: 600 },
  { name: "مطعم البحر الأزرق", phone: "+212661234505", limit: 6000 },
  { name: "خديجة أمين", phone: "+212661234506", limit: 300 },
  { name: "سعيد الوزاني", phone: "+212661234507", limit: 1200 },
  { name: "بقالة الحي (رشيد)", phone: "+212661234508", limit: 2500 },
  { name: "أمينة الشرقاوي", phone: "+212661234509", limit: 500 },
  { name: "محل الحلاقة كريم", phone: "+212661234510", limit: 900 },
];

const SUPPLIERS = [
  { name: "شركة الأطلس للتوزيع", phone: "+212522111222", note: "مواد غذائية — فاتورة كل 15 يوم" },
  { name: "معمل المشروبات الشمالية", phone: "+212522333444", note: "مشروبات ومياه" },
  { name: "دار العطور الشرقية", phone: "+212522555666", note: "عطور ومسك وعود" },
  { name: "موزع الهواتف تك-ماركت", phone: "+212522777888", note: "هواتف وإكسسوارات مع ضمان" },
  { name: "مخزن مواد البناء الوفاء", phone: "+212522999000", note: "إسمنت وحديد ودهن" },
];

export function buildSeedSnapshot(): Lists {
  const shopId = "shop-tahiro-demo";
  const createdAt = iso(daysAgo(90, 9));

  const categories = [
    { id: "cat-grocery", shopId, name: "بقالة", emoji: "🛒", color: "#f59e0b", updatedAt: createdAt },
    { id: "cat-drinks", shopId, name: "مشروبات", emoji: "🥤", color: "#0ea5e9", updatedAt: createdAt },
    { id: "cat-clothing", shopId, name: "ملابس وأقمشة", emoji: "👕", color: "#6366f1", updatedAt: createdAt },
    { id: "cat-perfume", shopId, name: "عطور وبخور", emoji: "🌸", color: "#ec4899", updatedAt: createdAt },
    { id: "cat-phones", shopId, name: "هواتف وإكسسوارات", emoji: "📱", color: "#0ea5a4", updatedAt: createdAt },
    { id: "cat-hardware", shopId, name: "مواد بناء", emoji: "🧱", color: "#78716c", updatedAt: createdAt },
  ];
  const catId = (c: string) => categories.find((x) => x.id.endsWith(c))!.id;

  const staff = [
    { id: "stf-owner", shopId, name: "الحاج طاهيرو (الصاحب)", pin: "1111", role: "owner", color: "#0ea5a4", emoji: "👑", active: true, commissionPct: 0, perms: OWNER_PERMS, updatedAt: createdAt },
    { id: "stf-mgr", shopId, name: "منير (مدير)", pin: "2222", role: "manager", color: "#6366f1", emoji: "🧑‍💼", active: true, commissionPct: 1.5, perms: MANAGER_PERMS, updatedAt: createdAt },
    { id: "stf-c1", shopId, name: "سعاد (بائعة)", pin: "3333", role: "cashier", color: "#ec4899", emoji: "🧕", active: true, commissionPct: 1, perms: CASHIER_PERMS, updatedAt: createdAt },
    { id: "stf-c2", shopId, name: "أنس (بائع)", pin: "4444", role: "cashier", color: "#f59e0b", emoji: "🧑", active: true, commissionPct: 1, perms: CASHIER_PERMS, updatedAt: createdAt },
  ];

  const products = PRODUCTS.map((p, i) => {
    const id = `prd-${String(i + 1).padStart(3, "0")}`;
    const serials = p.serials
      ? Array.from({ length: p.serials }, (_, k) => ({
          serial: `IMEI-${350000000 + i * 100 + k}`,
          warrantyMonths: p.warranty ?? 12,
          sold: false,
        }))
      : [];
    let expiryDate: string | null = null;
    if (p.expiry === "in12") expiryDate = iso(daysAgo(-12));
    if (p.expiry === "in9") expiryDate = iso(daysAgo(-9));
    if (p.expiry === "in25") expiryDate = iso(daysAgo(-25));
    if (p.expiry === "in3") expiryDate = iso(daysAgo(-3));
    return {
      id,
      shopId,
      name: p.name,
      code: String(101 + i),
      barcode: p.barcode ?? null,
      sku: `SKU-${1000 + i}`,
      categoryId: catId(p.cat),
      baseUnit: p.unit,
      conversions: (p.conv ?? []).map((c) => ({ unit: c.unit, factor: c.factor })),
      stock: p.stock,
      purchasedQty: 0,
      costPrice: p.cost,
      sellPrice: p.sell,
      wholesalePrice: p.wholesale ?? r2(p.sell * 0.9),
      minStock: p.min ?? 5,
      trackExpiry: Boolean(p.expiry),
      expiryDate,
      trackSerial: Boolean(p.serials),
      serials,
      variants: (p.variants ?? []).map((v) => ({
        size: v.size ?? undefined,
        color: v.color ?? undefined,
        stock: Math.max(1, Math.round(p.stock / Math.max(1, (p.variants ?? []).length))),
      })),
      emoji: p.emoji,
      color: p.color,
      active: true,
      updatedAt: createdAt,
    };
  });

  const customers = CUSTOMERS.map((c, i) => ({
    id: `cus-${String(i + 1).padStart(3, "0")}`,
    shopId,
    name: c.name,
    code: String(201 + i),
    phone: c.phone,
    creditLimit: c.limit,
    balance: 0,
    note: null as string | null,
    createdAt: iso(daysAgo(80 - i * 3, 11)),
    updatedAt: createdAt,
  }));

  const suppliers = SUPPLIERS.map((s, i) => ({
    id: `sup-${String(i + 1).padStart(3, "0")}`,
    shopId,
    name: s.name,
    code: String(301 + i),
    phone: s.phone,
    balance: 0,
    note: s.note,
    createdAt: iso(daysAgo(85 - i * 4, 10)),
    updatedAt: createdAt,
  }));

  const sales: Lists["sales"] = [];
  const saleItems: Lists["saleItems"] = [];
  const purchases: Lists["purchases"] = [];
  const purchaseItems: Lists["purchaseItems"] = [];
  const payments: Lists["payments"] = [];
  const expenses: Lists["expenses"] = [];
  const shifts: Lists["shifts"] = [];
  const audit: Lists["audit"] = [];

  const bought: Record<string, number> = {};
  const custBalance: Record<string, number> = {};
  const supBalance: Record<string, number> = {};

  // ── Purchases: 22 invoices over 60 days ──────────────────────
  let purNo = 1;
  for (let d = 60; d >= 0; d -= int(2, 4)) {
    const sup = suppliers[int(0, suppliers.length - 1)];
    const supIdx = suppliers.indexOf(sup);
    const pool = products.filter((p) => {
      const cat = categories.find((c) => c.id === p.categoryId);
      const map: Record<number, string> = { 0: "بقالة", 1: "مشروبات", 2: "ملابس وأقمشة", 3: "عطور وبخور", 4: "هواتف وإكسسوارات", 5: "مواد بناء" };
      return cat?.name === map[supIdx];
    });
    const chosen = pool.length ? pool : products;
    const lines = int(2, 5);
    const id = `pur-${String(purNo).padStart(4, "0")}`;
    const when = notAfterNow(daysAgo(d, 9, int(0, 40)));
    let subtotal = 0;
    const staffBuyer = pick([staff[0], staff[1], staff[3]]);
    for (let k = 0; k < lines; k++) {
      const p = chosen[int(0, chosen.length - 1)];
      const conv = p.conversions[0];
      const unit = conv && rnd() > 0.45 ? conv.unit : p.baseUnit;
      const factor = conv && unit === conv.unit ? conv.factor : 1;
      const displayQty = factor > 1 ? int(1, 6) : unit === p.baseUnit ? int(4, 25) : smallQty(unit, factor, 2, 20);
      const qty = r3(displayQty * factor);
      const price = r2(p.costPrice * factor * between(0.96, 1.04));
      const total = r2(displayQty * price); // a line is always quantity × its price
      subtotal += total;
      bought[p.id] = r3((bought[p.id] ?? 0) + qty);
      purchaseItems.push({
        id: `pit-${id}-${k}`, shopId, purchaseId: id, productId: p.id, name: p.name,
        qty, displayQty, unit, factor, price, total, updatedAt: iso(when),
      });
    }
    subtotal = r2(subtotal);
    const discount = rnd() > 0.85 ? r2(subtotal * 0.02) : 0;
    const total = r2(subtotal - discount);
    const cashPart = rnd() > 0.45 ? total : r2(total * between(0.3, 0.7));
    const bankPart = rnd() > 0.8 ? r2(total - cashPart) : 0;
    const credit = r2(Math.max(0, total - cashPart - bankPart));
    purchases.push({
      id, shopId, ref: `PUR-${String(purNo).padStart(4, "0")}`, supplierId: sup.id, supplierName: sup.name,
      staffId: staffBuyer.id, staffName: staffBuyer.name, subtotal, discount, total,
      paidCash: cashPart, paidBank: bankPart, paidCredit: credit,
      status: credit > 0 ? (cashPart + bankPart > 0 ? "partial" : "credit") : "paid",
      note: null, device: pick(["desktop", "phone", "tablet"]), createdAt: iso(when), updatedAt: iso(when),
    });
    supBalance[sup.id] = (supBalance[sup.id] ?? 0) + credit;
    if (credit > 0 && rnd() > 0.4) {
      const payDate = daysAgo(Math.max(0, d - int(5, 20)), 17);
      const method = rnd() > 0.5 ? "cash" : "bank";
      const amount = r2(credit * (rnd() > 0.6 ? 1 : between(0.4, 0.9)));
      supBalance[sup.id] = r2((supBalance[sup.id] ?? 0) - amount);
      payments.push({
        id: `pay-s-${sup.id}-${purNo}`, shopId, partyType: "supplier", partyId: sup.id, partyName: sup.name,
        direction: "out", amount, method, staffId: staff[0].id, staffName: staff[0].name,
        note: `تسديد جزء من ${sup.name}`, createdAt: iso(payDate), updatedAt: iso(payDate),
      });
    }
    purNo++;
  }

  // ── Sales: ~9 invoices/day for 60 days ───────────────────────
  let saleNo = 1;
  for (let d = 60; d >= 0; d--) {
    const perDay = d === 0 ? int(4, 7) : int(6, 13);
    for (let s = 0; s < perDay; s++) {
      const id = `sal-${String(saleNo).padStart(5, "0")}`;
      const hour = int(8, 21);
      const when = notAfterNow(daysAgo(d, hour, int(0, 59)));
      const seller = hour < 13 ? pick([staff[2], staff[3], staff[1]]) : pick([staff[1], staff[2], staff[3]]);
      const lines = rnd() > 0.85 ? int(4, 7) : int(1, 4);
      let subtotal = 0;
      let cogs = 0;
      const isCredit = rnd() > 0.72;
      const cust = isCredit ? customers[int(0, customers.length - 1)] : null;
      for (let k = 0; k < lines; k++) {
        const p = products[int(0, products.length - 1)];
        const conv = p.conversions[0];
        const useConv = conv && rnd() > 0.8;
        const unit = useConv ? conv!.unit : p.baseUnit;
        const factor = useConv ? conv!.factor : 1;
        const displayQty = factor > 1 ? int(1, 2) : unit === p.baseUnit ? int(1, 4) : smallQty(unit, factor, 0.1, 2);
        const qty = r3(displayQty * factor);
        const price = r2(p.sellPrice * factor);
        const lineDiscount = rnd() > 0.93 ? r2(price * displayQty * 0.05) : 0;
        const total = r2(price * displayQty - lineDiscount);
        subtotal += total;
        cogs += qty * p.costPrice;
        saleItems.push({
          id: `sit-${id}-${k}`, shopId, saleId: id, productId: p.id, name: p.name,
          qty, displayQty, unit, factor, price, cost: p.costPrice, discount: lineDiscount, total,
          variant: p.variants.length ? `${p.variants[int(0, p.variants.length - 1)].size ?? ""} ${p.variants[int(0, p.variants.length - 1)].color ?? ""}`.trim() || null : null,
          serial: null, updatedAt: iso(when),
        });
      }
      subtotal = r2(subtotal);
      const discount = rnd() > 0.9 ? r2(subtotal * 0.03) : 0;
      const tax = 0;
      const total = r2(subtotal - discount + tax);
      const roll = rnd();
      let paidCash = total, paidCard = 0, paidCredit = 0;
      if (cust) {
        const part = rnd() > 0.6 ? r2(total * between(0.25, 0.6)) : 0;
        paidCredit = r2(total - part);
        paidCash = r2(part * (roll > 0.4 ? 1 : 0.6));
        paidCard = r2(part - paidCash);
        custBalance[cust.id] = r2((custBalance[cust.id] ?? 0) + paidCredit);
      } else if (roll > 0.82) {
        paidCard = total; paidCash = 0;
      } else if (roll > 0.7) {
        paidCard = r2(total * 0.5); paidCash = r2(total - paidCard);
      }
      sales.push({
        id, shopId, ref: `INV-${String(saleNo).padStart(5, "0")}`,
        customerId: cust?.id ?? null, customerName: cust?.name ?? null,
        staffId: seller.id, staffName: seller.name,
        subtotal, discount, tax, total, paidCash, paidCard, paidCredit,
        currency: "MAD", status: paidCredit > 0 ? (paidCash + paidCard > 0 ? "partial" : "credit") : "paid",
        note: null, device: pick(["pos-terminal", "phone", "tablet", "web"]),
        tabLabel: null, createdAt: iso(when), updatedAt: iso(when),
      });
      saleNo++;
    }
    // some credit collections
    if (rnd() > 0.62) {
      const cust = customers[int(0, customers.length - 1)];
      const when = notAfterNow(daysAgo(d, int(12, 20)));
      const amount = r2(between(60, 420));
      custBalance[cust.id] = r2((custBalance[cust.id] ?? 0) - amount);
      payments.push({
        id: `pay-c-${cust.id}-${d}`, shopId, partyType: "customer", partyId: cust.id, partyName: cust.name,
        direction: "in", amount, method: rnd() > 0.85 ? "bank" : "cash",
        staffId: staff[int(0, 3)].id, staffName: staff[int(0, 3)].name,
        note: "تسديد جزء من الدين", createdAt: iso(when), updatedAt: iso(when),
      });
    }
    // monthly expenses
    if (d % 30 === 0) {
      const when = notAfterNow(daysAgo(d, 10));
      const set: [string, number][] = [["rent", 3500], ["salary", 5200], ["electricity", 640], ["transport", 380]];
      set.forEach(([c, a], i) => {
        expenses.push({
          id: `exp-${d}-${i}`, shopId, category: c, amount: a, method: c === "salary" ? "bank" : "cash",
          staffId: staff[0].id, note: null, createdAt: iso(when), updatedAt: iso(when),
        });
      });
    }
    // shifts (closed ones on earlier days: today's is the open one below)
    if (d % 3 === 0 && d > 0) {
      const who = pick([staff[2], staff[3]]);
      const opened = daysAgo(d, 8, 30);
      const closed = daysAgo(d, 21, 15);
      const daySales = sales.filter((x) => x.createdAt.slice(0, 10) === opened.toISOString().slice(0, 10) && x.staffId === who.id);
      const expected = r2(500 + daySales.reduce((a, b) => a + b.paidCash, 0));
      const actual = r2(expected + (rnd() > 0.75 ? between(-45, 40) : 0));
      shifts.push({
        id: `shf-${d}-${who.id}`, shopId, staffId: who.id, staffName: who.name,
        openedAt: iso(opened), closedAt: iso(closed), openingCash: 500, expectedCash: expected,
        actualCash: actual, variance: r2(actual - expected), invoices: daySales.length,
        note: null, updatedAt: iso(closed),
      });
    }
  }

  // the stock of the catalogue is what is on the shelves today: the stock before the history is
  // whatever the purchases and sales above leave it (so counted goods stay whole pieces, and each
  // size or colour keeps its share); purchasedQty is what the purchases above brought
  for (const p of products) p.purchasedQty = r3(bought[p.id] ?? 0);
  for (const c of customers) c.balance = Math.max(0, r2(custBalance[c.id] ?? 0));
  for (const s of suppliers) s.balance = Math.max(0, r2(supBalance[s.id] ?? 0));

  // an open shift for today's cashier
  shifts.push({
    id: "shf-open-today", shopId, staffId: staff[2].id, staffName: staff[2].name,
    openedAt: iso(notAfterNow(daysAgo(0, 8, 30))), closedAt: null, openingCash: 500, expectedCash: 0,
    actualCash: null, variance: null, invoices: 0, note: null, updatedAt: now(),
  });

  const shop: Shop = {
    id: shopId,
    shopId,
    publicId: "main",
    active: true,
    createdAt,
    name: "متجر طاهيرو النموذجي",
    type: "grocery",
    locale: "ar",
    currency: "MAD",
    secondaryCurrency: "EUR",
    fxRate: 0.0921,
    taxEnabled: false,
    taxRate: 20,
    printWidth: "80",
    receiptHeader: "متجر طاهيرو — شارع محمد الخامس، الدار البيضاء",
    receiptFooter: "شكراً لزيارتكم · البضاعة المباعة لا ترد إلا بعيب",
    address: "شارع محمد الخامس، الدار البيضاء",
    phone: "+212 522 000 111",
    openingCash: 2000,
    bankCash: 18500,
    debtSafetyRatio: 35,
    defaultMargin: 15,
    numberingLatin: true,
    updatedAt: now(),
  };

  audit.push(
    { id: "aud-1", shopId, staffId: staff[0].id, staffName: staff[0].name, action: "create", entity: "shops", entityId: shopId, summary: "تم إنشاء المحل وتفعيل المزامنة السحابية", device: "web", at: createdAt },
    { id: "aud-2", shopId, staffId: staff[1].id, staffName: staff[1].name, action: "update", entity: "products", entityId: products[22].id, summary: `تعديل سعر البيع: ${products[22].name}`, device: "desktop", at: iso(daysAgo(6, 16)) },
    { id: "aud-3", shopId, staffId: staff[2].id, staffName: staff[2].name, action: "void", entity: "sales", entityId: sales[Math.floor(sales.length / 2)]?.id ?? null, summary: "إلغاء فاتورة بخطأ في الكمية", device: "phone", at: iso(daysAgo(3, 19)) },
    { id: "aud-4", shopId, staffId: staff[0].id, staffName: staff[0].name, action: "update", entity: "customers", entityId: customers[2].id, summary: `رفع سقف الدين إلى ${customers[2].creditLimit}`, device: "tablet", at: iso(daysAgo(1, 12)) },
  );

  return {
    shops: [shop], staff, categories,
    products,
    customers, suppliers, sales, saleItems, purchases, purchaseItems, payments, expenses, shifts, audit, coupons: [],
  };
}


/**
 * A real shop with no demo data: the shop record, one owner (PIN 0000, change it
 * in Staff) and a first audit line. Everything else is added from the app.
 */
export function buildEmptySnapshot(opts: { shopId?: string; name?: string; currency?: string; locale?: string } = {}): Lists {
  const shopId = opts.shopId || "shop-main";
  const at = new Date().toISOString();
  return {
    shops: [{
      id: shopId,
      shopId,
      publicId: "main",
      active: true,
      createdAt: at,
      name: opts.name?.trim() || "متجري",
      type: "grocery",
      locale: opts.locale ?? "ar",
      currency: opts.currency ?? "MAD",
      secondaryCurrency: null,
      fxRate: 1,
      taxEnabled: false,
      taxRate: 0,
      printWidth: "80",
      receiptFooter: null,
      receiptHeader: null,
      address: null,
      phone: null,
      openingCash: 0,
      bankCash: 0,
      debtSafetyRatio: 35,
      defaultMargin: 15,
      numberingLatin: true,
      updatedAt: at,
    }],
    staff: [
      { id: "stf-owner", shopId, name: "صاحب المحل", pin: "0000", role: "owner", color: "#0ea5a4", emoji: "👑", active: true, commissionPct: 0, perms: OWNER_PERMS, updatedAt: at },
    ],
    categories: [], products: [], customers: [], suppliers: [], sales: [], saleItems: [],
    purchases: [], purchaseItems: [], payments: [], expenses: [], shifts: [], coupons: [],
    audit: [
      { id: "aud-start", shopId, staffId: "stf-owner", staffName: "صاحب المحل", action: "create", entity: "shops", entityId: shopId, summary: "تم إنشاء المتجر وتفعيل المزامنة السحابية", device: "web", at },
    ],
  };
}
