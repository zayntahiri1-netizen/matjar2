/**
 * The AI center's on-device tools (lib/ai/insights.ts, lib/ai/guess.ts) on a small shop with a fixed date.
 * Run: npm test
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import * as I from "../src/lib/ai/insights";
import { guessDepartment, matchDepartment } from "../src/lib/ai/guess";
import { buildEmptySnapshot } from "../src/lib/seed";
import { viewOf } from "../src/lib/shops";
import type { Lists, Product, Sale, Snapshot } from "../src/lib/types";

const NOW = new Date(2026, 11, 28, 18, 0, 0).getTime();
const DAY = 86400000;
const iso = (daysAgo: number, hour = 10) => { const d = new Date(NOW - daysAgo * DAY); d.setHours(hour, 0, 0, 0); return d.toISOString(); };

function shop(): Snapshot {
  const L: Lists = buildEmptySnapshot({ name: "بقالة" });
  const shopId = L.shops[0].id;
  const at = iso(100);
  const product = (id: string, name: string, stock: number, cost: number, sell: number, extra: Partial<Product> = {}): Product => ({
    id, shopId, name, code: null, barcode: null, sku: null, categoryId: null, baseUnit: "piece", conversions: [], stock, purchasedQty: stock,
    costPrice: cost, sellPrice: sell, wholesalePrice: 0, minStock: 2, trackExpiry: false, expiryDate: null, trackSerial: false, serials: [], variants: [],
    emoji: "📦", color: "#000", active: true, updatedAt: at, ...extra,
  } as Product);
  L.products.push(
    product("milk", "حليب جودة", 6, 6, 7, { conversions: [{ unit: "carton", factor: 12 }] }),
    product("sugar", "سكر قالب", 40, 11, 10.5), // sold below cost
    product("old", "شامبو قديم", 12, 20, 30), // never sold for 100 days
    product("tea", "شاي اتاي", 30, 9, 12),
    product("tea2", "شاي أتاي", 3, 9, 12), // the same product twice
  );
  L.suppliers.push({ id: "sup", shopId, name: "موزع الحليب", code: null, phone: "0612345678", balance: 0, note: null, createdAt: at, updatedAt: at } as Lists["suppliers"][number]);
  L.purchases.push({ id: "pu1", shopId, ref: "PUR-1", supplierId: "sup", supplierName: "موزع الحليب", staffId: null, staffName: null, subtotal: 72, discount: 0, total: 72, paidCash: 72, paidBank: 0, paidCredit: 0, status: "paid", note: null, device: "t", createdAt: iso(20), updatedAt: iso(20) } as Lists["purchases"][number]);
  L.purchaseItems.push({ id: "pi1", shopId, purchaseId: "pu1", productId: "milk", name: "حليب جودة", qty: 12, displayQty: 1, unit: "carton", factor: 12, price: 72, total: 72, updatedAt: iso(20) } as Lists["purchaseItems"][number]);
  L.customers.push({ id: "c1", shopId, name: "أحمد", code: null, phone: "0700000001", creditLimit: 100, balance: 300, note: null, createdAt: at, updatedAt: at } as Lists["customers"][number]);
  let n = 0;
  const sale = (daysAgo: number, lines: [string, number, number][], extra: Partial<Sale> = {}) => {
    const id = `s${++n}`;
    const total = lines.reduce((a, [, q, pr]) => a + q * pr, 0);
    L.sales.push({ id, shopId, ref: `INV-${n}`, customerId: null, customerName: null, staffId: "stf-owner", staffName: "صاحب المحل", subtotal: total, discount: 0, tax: 0, total, paidCash: total, paidCard: 0, paidCredit: 0, currency: "MAD", status: "paid", note: null, device: "t", tabLabel: null, createdAt: iso(daysAgo, 20), updatedAt: iso(daysAgo, 20), ...extra } as Sale);
    for (const [pid, q, pr] of lines) {
      const p = L.products.find((x) => x.id === pid)!;
      L.saleItems.push({ id: `${id}-${pid}`, shopId, saleId: id, productId: pid, name: p.name, qty: q, displayQty: q, unit: "piece", factor: 1, price: pr, cost: p.costPrice, discount: 0, total: q * pr, variant: null, serial: null, updatedAt: iso(daysAgo) } as Lists["saleItems"][number]);
    }
  };
  // milk: 2 a day for 28 days (with tea in the same basket); sugar below its cost
  for (let d = 1; d <= 28; d++) sale(d, [["milk", 2, 7], ["tea", 1, 12]]);
  sale(2, [["sugar", 4, 10.5]]);
  sale(3, [["sugar", 2, 10.5]]);
  // a credit sale 70 days ago for the customer, never paid
  sale(70, [["tea", 25, 12]], { customerId: "c1", customerName: "أحمد", paidCash: 0, paidCredit: 300, status: "credit" });
  return viewOf(L, shopId)!;
}

test("when it runs out, and the buying plan in whole cartons for its supplier", () => {
  const v = shop();
  const milk = I.stockouts(v, NOW).find((r) => r.product.id === "milk")!;
  assert.ok(Math.abs(milk.perDay - 2) < 0.01, `two a day: ${milk.perDay} (${JSON.stringify(I.demand(v, NOW).get("milk"))})`);
  assert.ok(Math.abs(milk.daysLeft - 3) < 0.11, "6 left = three days");
  const plan = I.reorderPlan(v, 14, NOW);
  const g = plan.find((x) => x.supplierId === "sup")!;
  const line = g.lines.find((l) => l.product.id === "milk")!;
  assert.deepEqual([line.unit, line.factor, line.qty], ["carton", 12, 3], "(14 + 3 days) × 2 − 6 = 28 → 3 cartons of 12");
  assert.equal(line.cost, 216, "3 × 12 × 6, the last price paid");
  assert.equal(g.phone, "0612345678");
});

test("sleeping stock, the golden products, prices that lose money", () => {
  const v = shop();
  const dead = I.deadStockRows(v, 60, NOW);
  assert.deepEqual(dead.rows.map((r) => r.product.id), ["old", "tea2"], "never sold in 100 days, biggest value first");
  assert.equal(dead.rows[0].value, 240);
  assert.equal(dead.rows[0].discountPct, 15, "half its 33 % margin, by 5 %");
  const a = I.abc(v, 90, NOW);
  assert.equal(a.rows[0].product.id, "tea", "the biggest seller first");
  assert.equal(a.rows[0].cls, "A");
  const prices = I.priceReview(v, 15);
  const sugar = prices.find((r) => r.product.id === "sugar")!;
  assert.equal(sugar.kind, "below");
  assert.equal(sugar.suggested, 13, "11 ÷ 0.85 = 12.94 → 13");
  assert.equal(I.nicePrice(3.1), 3.25);
  assert.equal(I.nicePrice(12.2), 12.5);
  assert.equal(I.nicePrice(212), 215);
});

test("mistakes, the same product twice, sold together, the forecast", () => {
  const v = shop();
  const found = I.anomalies(v, 30, NOW);
  assert.ok(found.some((f) => f.kind === "belowCost" && f.ref === "INV-29"), "sugar sold under its cost");
  const dups = I.duplicates(v);
  assert.ok(dups.some((d) => [d.a.id, d.b.id].sort().join() === "tea,tea2"), "شاي اتاي = شاي أتاي");
  const pairs = I.basketPairs(v, 90, NOW).pairs;
  assert.equal(pairs.length, 0, "milk and tea are always together: no lift above 1");
  const f = I.forecast(v, 7, NOW);
  assert.equal(f.days.length, 7);
  assert.ok(f.total > 150 && f.total < 250, `about 26 a day: ${f.total}`);
});

test("debts at risk, customer groups, health, messages, departments", () => {
  const v = shop();
  const risk = I.creditRisk(v, NOW);
  assert.equal(risk[0].customer.id, "c1");
  assert.ok(risk[0].overLimit && risk[0].overdue === 300);
  assert.equal(risk[0].level, "high");
  const h = I.health(v, NOW);
  assert.ok(h.score >= 0 && h.score <= 100);
  assert.equal(h.parts.length, 7);
  assert.equal(I.waNumber("06 12 34 56 78"), "212612345678");
  assert.equal(I.waNumber("+212 712-345678"), "212712345678");
  assert.ok(I.debtText({ name: "أحمد", amount: "300,00 د.م.", shop: "بقالة", tone: "darija" }).includes("300,00"));
  assert.equal(guessDepartment("حليب سنطرال 1 لتر")?.name, "ألبان وأجبان");
  assert.equal(guessDepartment("Coca cola 1L")?.name, "مشروبات");
  assert.equal(guessDepartment("زيت زيتون بلدي")?.name, "زيوت");
  assert.equal(guessDepartment("xyz"), null);
  assert.equal(matchDepartment("ألبان", [{ id: "d1", name: "الألبان" }, { id: "d2", name: "منظفات" }])?.id, "d1");
  const facts = I.facts(v, 30, NOW);
  assert.ok(JSON.stringify(facts).length < 12000, "small enough to send");
  assert.equal(JSON.stringify(facts).includes("0612345678"), false, "no phone numbers");
});
