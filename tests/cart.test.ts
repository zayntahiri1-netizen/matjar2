/**
 * Selling one product several ways: the 5 kg box of dates at its own 145, the kilo at 45, and
 * "10 dirhams of dates". Checks which choices the sale screen offers and that every line it
 * adds is exact to the cent, alone and together on one invoice.
 * Run: npm test
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { amountLine, cartTotals, lineBaseQty, lineFrom, lineTotal, needsSellChoice, sellOptions } from "../src/lib/cart";
import type { Product } from "../src/lib/types";

const at = new Date().toISOString();
function product(over: Partial<Product>): Product {
  return {
    id: "p", shopId: "s", name: "p", code: "100", barcode: null, sku: null, categoryId: "c", baseUnit: "piece",
    conversions: [], stock: 100, purchasedQty: 100, costPrice: 10, sellPrice: 20, wholesalePrice: 0, minStock: 0,
    trackExpiry: false, expiryDate: null, trackSerial: false, serials: [], variants: [], emoji: "🥫", color: "#000",
    active: true, updatedAt: at, ...over,
  } as Product;
}

const dates = product({ id: "dates", name: "تمر", baseUnit: "kg", sellPrice: 45, costPrice: 30, stock: 50, conversions: [{ unit: "box", factor: 5, price: 145 }] });

test("dates: the box at its own price, the kilo by weight, and an amount — in that order", () => {
  assert.equal(needsSellChoice(dates), true);
  const o = sellOptions(dates);
  assert.deepEqual(o, [
    { kind: "unit", unit: "box", factor: 5, price: 145, ask: false },
    { kind: "unit", unit: "kg", factor: 1, price: 45, ask: true },
    { kind: "amount", unit: "kg", price: 45 },
  ]);
});

test("each way gives the exact line: 145.00 for 5 kg, 112.50 for 2.5 kg, 10.00 for 0.222 kg", () => {
  const box = lineFrom(dates, { unit: "box", qty: 1 });
  assert.equal(box.price, 145);
  assert.equal(lineTotal(box), 145);
  assert.equal(lineBaseQty(box), 5, "the box takes 5 kg from stock");

  const kilos = lineFrom(dates, { unit: "kg", qty: 2.5 });
  assert.equal(lineTotal(kilos), 112.5);

  const ten = amountLine(dates, 10)!;
  assert.equal(ten.displayQty, 0.222, "10 ÷ 45 = 0.2222… kg, kept to the gram");
  assert.equal(lineTotal(ten), 10, "the customer pays exactly what he asked for");
  assert.equal(ten.noMerge, true);

  const total = cartTotals([box, kilos, ten], 0, false, false, 0);
  assert.equal(total.total, 267.5, "145 + 112.50 + 10");
  assert.equal(total.subtotal, 267.5);
});

test("weights round to the cent half away from zero, never down by a binary tail", () => {
  assert.equal(lineTotal(lineFrom(dates, { unit: "kg", qty: 0.333 })), 14.99, "0.333 × 45 = 14.985 → 14.99");
  assert.equal(lineTotal(lineFrom(dates, { unit: "kg", qty: 1.111 })), 50, "1.111 × 45 = 49.995 → 50.00");
  assert.equal(lineTotal(lineFrom(dates, { unit: "kg", qty: 0.001 })), 0.05, "0.045 → 0.05");
  assert.equal(lineTotal(amountLine(dates, 7.35)!), 7.35);
  assert.equal(amountLine(dates, 7.35)!.displayQty, 0.163);
  assert.equal(amountLine(dates, 0.01)!.displayQty, 0, "too small for a gram: the window refuses it");
});

test("rice: the 5 kg bag (no own price) is offered, the gram is only another scale and is not", () => {
  const rice = product({ baseUnit: "kg", sellPrice: 24.5, conversions: [{ unit: "bag", factor: 5 }, { unit: "g", factor: 0.001 }] });
  assert.deepEqual(sellOptions(rice).map((o) => (o.kind === "amount" ? "amount" : `${o.unit}:${o.price}`)), ["bag:122.5", "kg:24.5", "amount"]);
  assert.equal(needsSellChoice(rice), true);
});

test("a can sold by the piece or by a carton with its own price; no amount for pieces", () => {
  const soda = product({ baseUnit: "piece", sellPrice: 5.5, conversions: [{ unit: "carton", factor: 24, price: 120 }] });
  assert.equal(needsSellChoice(soda), true);
  assert.deepEqual(sellOptions(soda), [
    { kind: "unit", unit: "carton", factor: 24, price: 120, ask: false },
    { kind: "unit", unit: "piece", factor: 1, price: 5.5, ask: false },
  ]);
  // a pack priced as its pieces (6 bottles = 6 × 5) adds a bottle at once, as before
  const water = product({ baseUnit: "bottle", sellPrice: 5, conversions: [{ unit: "pack", factor: 6 }] });
  assert.equal(needsSellChoice(water), false);
  assert.equal(needsSellChoice(product({})), false, "a plain piece is added at once");
});

test("musk by the millilitre: litre and centilitre without their own price are scales; an amount is offered", () => {
  const musk = product({ baseUnit: "ml", sellPrice: 1.8, conversions: [{ unit: "l", factor: 1000 }, { unit: "cl", factor: 10 }] });
  assert.deepEqual(sellOptions(musk).map((o) => o.kind === "amount" ? "amount" : o.unit), ["ml", "amount"]);
  const ten = amountLine(musk, 10)!;
  assert.equal(ten.displayQty, 5.556);
  assert.equal(lineTotal(ten), 10);
  // a litre with its own price is a pack again
  const musk2 = product({ baseUnit: "ml", sellPrice: 1.8, conversions: [{ unit: "l", factor: 1000, price: 1500 }] });
  assert.deepEqual(sellOptions(musk2)[0], { kind: "unit", unit: "l", factor: 1000, price: 1500, ask: false });
});

test("a product sold by weight without a price gets no amount choice (nothing to divide by)", () => {
  const free = product({ baseUnit: "kg", sellPrice: 0 });
  assert.deepEqual(sellOptions(free).map((o) => o.kind), ["unit"]);
  assert.equal(needsSellChoice(free), false);
});
