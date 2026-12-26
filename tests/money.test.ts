/**
 * The money core: rounding, invoice totals, payments, selling by piece / weight / amount,
 * and the reports built on them. Run: npm test
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { allocate, decimalInput, round2, round3, roundTo, sum2 } from "../src/lib/money";
import { amountLine, cartTotals, lineFrom, lineTotal, priceFor, splitPayment } from "../src/lib/cart";
import { ageingFor, calendarRange, capital, cashFlow, kpis, lineRevenue, periodSummary, rangeFor, shiftExpectation, statementFor } from "../src/lib/metrics";
import { buildEmptySnapshot } from "../src/lib/seed";
import { viewOf } from "../src/lib/shops";
import type { CartLine, Lists, Product, Sale, SaleItem, Snapshot } from "../src/lib/types";

test("rounding is decimal and half away from zero", () => {
  assert.equal(round2(1.005), 1.01);
  assert.equal(round2(1234.565), 1234.57, "the old Math.round(v·100)/100 gave 1234.56");
  assert.equal(round2(2.675), 2.68);
  assert.equal(round2(-2.675), -2.68);
  assert.equal(round2(0.1 + 0.2), 0.3);
  assert.equal(round2(1.0049999999999999), 1.01, "binary tails do not decide");
  assert.equal(round3(10 / 45), 0.222);
  assert.equal(roundTo(-0.0001, 2), 0);
  assert.ok(!Object.is(roundTo(-0.0001, 2), -0), "never −0 on screen");
  assert.equal(round2(Number.NaN), 0);
  assert.equal(sum2([0.1, 0.2, 0.3]), 0.6);
  assert.equal(sum2(Array.from({ length: 1000 }, () => 0.01)), 10);
});

test("an amount is split over lines to the cent, the parts always add up", () => {
  const parts = allocate(100, [1, 1, 1]);
  assert.deepEqual(parts, [33.34, 33.33, 33.33]);
  assert.equal(sum2(parts), 100);
  for (let i = 0; i < 200; i++) {
    const w = Array.from({ length: 1 + (i % 7) }, (_, k) => round2(((i * 37 + k * 11) % 997) / 7 + 0.01));
    const total = round2(((i * 53) % 10007) / 3);
    assert.equal(sum2(allocate(total, w)), total, `allocate ${total} over ${w}`);
    assert.equal(sum2(allocate(-total, w)), -total || 0);
  }
});

test("typed amounts: comma decimals and Arabic digits are understood", () => {
  assert.equal(decimalInput("12,5"), "12.5", "before: 12,5 silently became 125");
  assert.equal(decimalInput("١٢٣٫٥"), "123.5");
  assert.equal(decimalInput("1.2.3"), "1.23");
  assert.equal(decimalInput("abc7"), "7");
});

const at = new Date().toISOString();
const product = (extra: Partial<Product> = {}): Product => ({
  id: "dates", shopId: "s", name: "تمر", code: null, barcode: null, sku: null, categoryId: null,
  baseUnit: "kg", conversions: [{ unit: "box", factor: 5, price: 145 }], stock: 20, purchasedQty: 20,
  costPrice: 30, sellPrice: 45, wholesalePrice: 0, minStock: 1, trackExpiry: false, expiryDate: null,
  trackSerial: false, serials: [], variants: [], emoji: "🌴", color: "#0ea5a4", active: true, updatedAt: at, ...extra,
});

test("dates: a 5 kg box for 145, by the kilo at 45, and 10 dirhams' worth", () => {
  const p = product();
  assert.equal(priceFor(p, "box"), 145, "the box has its own price (not 5 × 45 = 225)");
  assert.equal(priceFor(p, "kg"), 45);
  assert.equal(priceFor(p, "g"), 0.045, "one gram keeps its exact price");
  const box = lineFrom(p, { unit: "box" });
  assert.equal(lineTotal(box), 145);
  assert.equal(box.factor, 5, "a box takes 5 kg from stock");
  const kilo = lineFrom(p, { unit: "kg", qty: 1.5 });
  assert.equal(lineTotal(kilo), 67.5);
  const grams = lineFrom(p, { unit: "g", qty: 200 });
  assert.equal(lineTotal(grams), 9, "200 g = 9.00 (rounding the gram price to 0.05 first gave 10.00)");
  const ten = amountLine(p, 10)!;
  assert.equal(ten.displayQty, 0.222, "10 ÷ 45 = 0.222 kg");
  assert.equal(lineTotal(ten), 10, "the customer pays exactly what he asked for");
  const t = cartTotals([box, kilo, ten], 0, false, false, 0);
  assert.equal(t.total, 222.5);
  assert.equal(t.cost, round2((5 + 1.5 + 0.222) * 30));
});

test("invoice totals: printed lines add up, discounts are capped, VAT is inside the price", () => {
  const l = (price: number, qty: number, discount = 0): CartLine => ({ id: `${price}-${qty}`, productId: "x", name: "x", unit: "piece", factor: 1, displayQty: qty, price, cost: 1, discount });
  const lines = [l(0.333, 3), l(1.005, 1), l(19.99, 2, 0.5)];
  const t = cartTotals(lines, 10, true, true, 20);
  assert.equal(t.subtotal, sum2(t.lineTotals), "subtotal = sum of the rounded lines");
  assert.equal(t.discount, round2(t.subtotal * 0.1));
  assert.equal(t.total, round2(t.subtotal - t.discount), "VAT is never added on top (prices are TTC)");
  assert.equal(t.tax, round2((t.total * 20) / 120));
  assert.equal(sum2(t.lineNets), t.total, "each line's share of the total adds up to the total");
  const capped = cartTotals([l(10, 1)], 50, false, false, 0);
  assert.equal(capped.discount, 10, "a fixed discount never exceeds the invoice");
  assert.equal(capped.total, 0);
  assert.equal(cartTotals([l(10, 1, 25)], 0, false, false, 0).total, 0, "a line discount never makes the line negative");
});

test("payments: change is not cash kept, an overpayment can pay down the old debt", () => {
  assert.deepEqual(splitPayment(75, 100, 0), { cash: 75, other: 0, credit: 0, change: 25, toDebt: 0 }, "100 received for 75: 75 in the drawer, 25 back");
  assert.deepEqual(splitPayment(75, 20, 0), { cash: 20, other: 0, credit: 55, change: 0, toDebt: 0 });
  assert.deepEqual(splitPayment(75, 100, 0, true), { cash: 75, other: 0, credit: 0, change: 0, toDebt: 25 });
  assert.deepEqual(splitPayment(75, 30, 50), { cash: 25, other: 50, credit: 0, change: 5, toDebt: 0 });
  assert.deepEqual(splitPayment(75, 0, 90), { cash: 0, other: 75, credit: 0, change: 0, toDebt: 0 }, "a card pays the invoice at most");
});

function shopWith(sales: Sale[], items: SaleItem[], extra: Partial<Lists> = {}): Snapshot {
  const L = buildEmptySnapshot({ name: "متجر" });
  const v = viewOf({ ...L, sales, saleItems: items, ...extra }, null)!;
  return v;
}
const sale = (id: string, total: number, paidCash: number, paidCard: number, paidCredit: number, extra: Partial<Sale> = {}): Sale => ({
  id, shopId: "shop-main", ref: id, customerId: null, customerName: null, staffId: "stf-owner", staffName: "x",
  subtotal: total, discount: 0, tax: 0, total, paidCash, paidCard, paidCredit, currency: "MAD", status: paidCredit ? "partial" : "paid",
  note: null, device: null, tabLabel: null, createdAt: at, updatedAt: at, ...extra,
});
const item = (id: string, saleId: string, total: number, qty: number, cost: number, extra: Partial<SaleItem> = {}): SaleItem => ({
  id, shopId: "shop-main", saleId, productId: "p", name: "p", qty, displayQty: qty, unit: "piece", factor: 1, price: total / qty,
  cost, discount: 0, total, variant: null, serial: null, updatedAt: at, ...extra,
});

test("profit of each line counts the invoice discount (lines saved before `net` too)", () => {
  // two lines of 50, invoice discount 10 → the customer paid 90
  const s = sale("s1", 90, 90, 0, 0, { subtotal: 100, discount: 10 });
  const snap = shopWith([s], [item("i1", "s1", 50, 1, 20), item("i2", "s1", 50, 1, 20)]);
  const rev = lineRevenue(snap, snap.sales);
  assert.equal(rev.get("i1")! + rev.get("i2")!, 90);
  const k = kpis(snap, rangeFor("all"));
  assert.equal(k.grossProfit, 50, "90 − 40");
});

test("cash flow counts card and bank money once, and only cash expenses leave the drawer", () => {
  const L = buildEmptySnapshot({ name: "متجر" });
  L.shops[0].openingCash = 100;
  L.shops[0].bankCash = 1000;
  const snap = viewOf({
    ...L,
    sales: [sale("s1", 50, 20, 30, 0)],
    saleItems: [],
    expenses: [{ id: "e1", shopId: "shop-main", category: "rent", amount: 200, method: "bank", staffId: null, note: null, createdAt: at, updatedAt: at }],
    payments: [{ id: "y1", shopId: "shop-main", partyType: "customer", partyId: "k", partyName: "k", direction: "in", amount: 40, method: "bank", staffId: null, staffName: null, note: null, createdAt: at, updatedAt: at }],
  }, null)!;
  const cf = cashFlow(snap, rangeFor("today"));
  const cap = capital(snap);
  assert.equal(cf.closing, cap.liquidity, "closing money = drawer + bank");
  assert.equal(cap.drawer, 120, "100 + 20 cash; the bank rent does not touch the drawer");
  assert.equal(cap.bank, 870, "1000 + 30 card + 40 transfer − 200 rent");
});

test("a cash sale to a named customer does not lower his balance on the statement", () => {
  const snap = shopWith(
    [sale("s1", 100, 100, 0, 0, { customerId: "k1" }), sale("s2", 60, 10, 0, 50, { customerId: "k1" }), sale("s3", 70, 0, 0, 70, { customerId: "k1", status: "void" })],
    [],
  );
  const rows = statementFor(snap, "customer", "k1", "رصيد");
  assert.equal(rows[rows.length - 1].balance, 50, "only the unpaid 50 remains (the void invoice is left out)");
  assert.equal(ageingFor(snap, "customer", "k1").total, 50);
});

test("period summary: totals, cash, card and debt of sales and purchases", () => {
  const snap = shopWith(
    [sale("s1", 100, 100, 0, 0, { by: "w1" }), sale("s2", 80, 30, 0, 50, { by: "w2" }), sale("r1", -20, -20, 0, 0, { status: "return", by: "w1" })],
    [],
    { purchases: [{ id: "p1", shopId: "shop-main", ref: "P", supplierId: "f", supplierName: "f", staffId: null, staffName: null, subtotal: 300, discount: 0, total: 300, paidCash: 100, paidBank: 50, paidCredit: 150, status: "partial", note: null, device: null, createdAt: at, updatedAt: at }] },
  );
  const r = calendarRange("today");
  const all = periodSummary(snap, r);
  assert.deepEqual(all.sales, { total: 160, cash: 110, card: 0, credit: 50, invoices: 2, returns: 20 });
  assert.deepEqual(all.purchases, { total: 300, cash: 100, bank: 50, credit: 150, invoices: 1 });
  assert.equal(periodSummary(snap, r, { by: "w1" }).sales.total, 80, "one worker's own: 100 − return 20");
  const week = calendarRange("thisWeek", new Date(2026, 11, 26)); // a Saturday
  assert.equal(new Date(week.from).getDay(), 1, "the week starts on Monday");
  assert.equal(new Date(calendarRange("thisMonth", new Date(2026, 11, 26)).from).getDate(), 1);
});

test("shift drawer: only that staff member's cash moves count, purchases included", () => {
  const opened = new Date(Date.now() - 3600_000).toISOString();
  const snap = shopWith([sale("s1", 50, 50, 0, 0, { staffId: "a" }), sale("s2", 70, 70, 0, 0, { staffId: "b" })], [], {
    expenses: [{ id: "e1", shopId: "shop-main", category: "x", amount: 5, method: "cash", staffId: "b", note: null, createdAt: at, updatedAt: at }],
    purchases: [{ id: "p1", shopId: "shop-main", ref: "P", supplierId: null, supplierName: null, staffId: "a", staffName: null, subtotal: 15, discount: 0, total: 15, paidCash: 15, paidBank: 0, paidCredit: 0, status: "paid", note: null, device: null, createdAt: at, updatedAt: at }],
  });
  assert.equal(shiftExpectation(snap, "a", opened, 100).expected, 135, "100 + 50 − 15 paid to a supplier; b's expense is not a's");
});
