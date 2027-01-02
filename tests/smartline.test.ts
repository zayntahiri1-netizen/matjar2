/**
 * The smart line (lib/ai/smartline.ts): one line of text → a purchase line, a new product or a sale line.
 * Run: npm test
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { newProductFrom, parseLine, planLine, productChanges, smartLine, splitLines } from "../src/lib/ai/smartline";
import type { Product } from "../src/lib/types";

const at = new Date().toISOString();
const P = (id: string, name: string, baseUnit: string, conversions: { unit: string; factor: number; price?: number }[], cost: number, sell: number): Product => ({
  id, shopId: "s", name, code: null, barcode: id === "p4" ? "6111234567890" : null, sku: null, categoryId: null, baseUnit, conversions, stock: 10, purchasedQty: 10,
  costPrice: cost, sellPrice: sell, wholesalePrice: 0, minStock: 0, trackExpiry: false, expiryDate: null, trackSerial: false, serials: [], variants: [],
  emoji: "📦", color: "#000", active: true, updatedAt: at,
} as unknown as Product);
const catalogue = [
  P("p1", "تمر شطبة", "kg", [{ unit: "carton", factor: 5, price: 180 }], 32, 45),
  P("p2", "حليب جودة 1 لتر", "piece", [{ unit: "carton", factor: 12 }], 6.25, 7),
  P("p3", "زيت لوسيور 5 لتر", "piece", [], 78, 85),
  P("p4", "سكر قالب", "piece", [], 11, 13),
];
const EXAMPLE = "2كرتونات تمر شطبة 5k سعر شراء كرطونة 160 وبيعها 180 درهم وبيع للكيلو 45 درهم والبيع بالسعر بنسبة للكيلو 45 درهم";

test("the owner's example: 2 cartons of 5 kg, 160 a carton, sold 180 a carton and 45 a kg, by amount too", () => {
  const r = parseLine(EXAMPLE);
  assert.equal(r.name, "تمر شطبة");
  assert.deepEqual([r.qty, r.unit], [2, "carton"]);
  assert.deepEqual(r.size, { qty: 5, unit: "kg" });
  assert.deepEqual(r.buy, { price: 160, unit: "carton" });
  assert.deepEqual(r.sells, [{ price: 180, unit: "@pack" }, { price: 45, unit: "kg" }]);
  assert.equal(r.byAmount, true);
  // a new product (no dates in the catalogue)
  const plan = planLine(r, "purchase", []);
  assert.equal(plan.product, null);
  assert.equal(plan.baseUnit, "kg", "it is weighed: the base unit is the kilogram");
  assert.deepEqual(plan.conversions, [{ unit: "carton", factor: 5, price: 180 }]);
  assert.equal(plan.costPrice, 32, "160 ÷ 5 kg");
  assert.equal(plan.sellPrice, 45);
  assert.deepEqual([plan.qty, plan.lineUnit, plan.factor, plan.linePrice], [2, "carton", 5, 160]);
  assert.ok(plan.byAmount);
  assert.deepEqual(plan.warnings, []);
  const made = newProductFrom(plan, { id: "n1", shopId: "s", at, categoryId: null, marginPct: 15 });
  assert.deepEqual([made.name, made.baseUnit, made.costPrice, made.sellPrice, made.stock], ["تمر شطبة", "kg", 32, 45, 0]);
  // the same line for dates already in the catalogue: the product is found, nothing to change
  const known = planLine(r, "purchase", catalogue);
  assert.equal(known.product?.id, "p1");
  assert.equal(productChanges(known), null);
});

test("«والكيلو 45» opens the next price; «للكيلو» and «الكرتونة» close the one before", () => {
  const a = smartLine("2 كرتونات تمر شطبة 5k شراء الكرتونة 160 وبيعها 180 والكيلو 45", "product", []);
  assert.deepEqual([a.conversions[0].price, a.sellPrice, a.costPrice, a.qty * a.factor], [180, 45, 32, 10]);
  const b = parseLine("تمر 45 للكيلو 180 للكرتونة");
  assert.deepEqual(b.bare.map((x) => [x.price, x.unit]), [[45, "kg"], [180, "carton"]]);
});

test("French, Arabic digits, a pack's content said in words, and a price glued to ب", () => {
  const fr = smartLine("2 cartons dattes medjool 5kg achat 160 vente 180 dh kg 45", "purchase", []);
  assert.deepEqual([fr.name, fr.baseUnit, fr.costPrice, fr.sellPrice, fr.linePrice], ["dattes medjool", "kg", 32, 45, 160]);
  assert.equal(fr.conversions[0].price, 180);
  const ar = smartLine("٢ كرتونة تمر شطبة ٥ كيلو ب ١٦٠", "purchase", catalogue);
  assert.deepEqual([ar.product?.id, ar.qty, ar.lineUnit, ar.linePrice, ar.costPrice], ["p1", 2, "carton", 160, 32]);
  const milk = smartLine("3 كرطونات حليب سنطرال 1 لتر فيها 12 حبة ب 75 درهم للكرتونة والحبة ب 7", "purchase", []);
  assert.equal(milk.name, "حليب سنطرال 1 لتر", "1 L is the size in its name: the carton holds 12 bottles");
  assert.deepEqual([milk.baseUnit, milk.conversions[0].factor, milk.costPrice, milk.sellPrice, milk.linePrice], ["piece", 12, 6.25, 7, 75]);
  const kilo = smartLine("2 كرتونات تمر 5 كيلو الكيلو ب 30", "purchase", []);
  assert.deepEqual([kilo.costPrice, kilo.linePrice], [30, 150], "30 a kilo = 150 a carton of 5 kg");
});

test("a size after the name: part of the name, unless a price per kilo says it is a quantity", () => {
  const oil = smartLine("زيت 5 لتر ب 78", "purchase", catalogue);
  assert.equal(oil.product?.id, "p3", "the 5 L oil of the catalogue");
  assert.deepEqual([oil.qty, oil.lineUnit, oil.linePrice], [1, "piece", 78]);
  const coffee = smartLine("قهوة 250g 25dh", "product", []);
  assert.deepEqual([coffee.name, coffee.baseUnit, coffee.sellPrice], ["قهوة 250g", "piece", 25]);
  const dates = smartLine("تمر شطبة 5k 45 للكيلو", "product", catalogue);
  assert.deepEqual([dates.product?.id, dates.qty, dates.lineUnit, dates.sellPrice], ["p1", 5, "kg", 45]);
});

test("a short word is not taken for a longer product when buying (it is offered instead)", () => {
  const milk = smartLine("حليب 2", "purchase", catalogue);
  assert.equal(milk.product, null);
  assert.equal(milk.candidates[0]?.product.id, "p2", "offered: «هل تقصد…»");
  assert.ok(milk.warnings.includes("sl.noCost"));
  const box = smartLine("شريت 3 علب حليب ب 12 درهم للعلبة", "purchase", []);
  assert.deepEqual([box.qty, box.lineUnit, box.linePrice, box.baseUnit], [3, "box", 12, "box"]);
  assert.ok(box.warnings.includes("sl.packCounted"), "nothing said about what a box holds: counted by the box");
});

test("the till: weights, halves, an amount of money, a total for a weight, a price each", () => {
  const sale = (line: string) => smartLine(line, "sale", catalogue);
  assert.deepEqual(((p) => [p.product?.id, p.qty, p.lineUnit])(sale("تمر شطبة 2.5 كيلو")), ["p1", 2.5, "kg"]);
  assert.deepEqual(((p) => [p.qty, p.lineUnit])(sale("نص كيلو تمر")), [0.5, "kg"]);
  assert.deepEqual(((p) => [p.product?.id, p.qty])(sale("كيلو ونص تمر شتبة")), ["p1", 1.5], "شتبة = شطبة");
  assert.deepEqual(((p) => [p.qty, p.lineUnit])(sale("جوج كرطونات تمر شطبة")), [2, "carton"]);
  const ten = sale("تمر شطبة 10 دراهم");
  assert.deepEqual([ten.amount, ten.byAmount, ten.explicit], [10, true, true]);
  assert.equal(sale("2 كيلو تمر 80 درهم").linePrice, 40, "80 for the two kilos");
  assert.equal(sale("2 كيلو تمر ب40").linePrice, 40, "40 each");
  assert.equal(sale("بيع تمر 10 دراهم").amount, 10, "an opening verb is not a price");
  assert.deepEqual(((p) => [p.product?.id, p.qty, p.lineUnit])(sale("حليب جودة 1 لتر")), ["p2", 1, "piece"], "named with its size: one bottle");
  assert.deepEqual(((p) => [p.product?.id, p.qty])(sale("6111234567890 3")), ["p4", 3], "a barcode and a quantity");
  assert.equal(sale("تمر شطبة").explicit, false, "nothing said: the till asks how it is sold");
  const bread = sale("3 خبز");
  assert.equal(bread.product, null);
  assert.ok(bread.warnings.includes("sl.notFound"));
  assert.equal(bread.ok, false);
});

test("several items in one box", () => {
  assert.deepEqual(splitLines("2 كرتونة تمر\n3 حليب + سكر 2؛ زيت"), ["2 كرتونة تمر", "3 حليب", "سكر 2", "زيت"]);
});

test("a line total: «المجموع 320» gives the price of one, «بقيمة 100» buys by amount at the kilo's cost", () => {
  const two = smartLine("2 كرتونة تمر شطبة المجموع 320", "purchase", catalogue);
  assert.deepEqual([two.qty, two.lineUnit, two.linePrice, two.costPrice, two.total, two.paidBy], [2, "carton", 160, 32, 320, false]);
  const paid = smartLine("تمر شطبة بقيمة 100 درهم", "purchase", catalogue);
  assert.deepEqual([paid.qty, paid.lineUnit, paid.linePrice, paid.total, paid.paidBy], [3.125, "kg", 32, 100, true], "100 ÷ 32 the kilo (the product's cost)");
  const said = smartLine("تمر شطبة بقيمة 90 درهم 36 للكيلو", "purchase", catalogue);
  assert.deepEqual([said.qty, said.costPrice, said.total], [2.5, 36, 90], "the kilo's cost said on the line");
  assert.equal(smartLine("تمر شطبة 2 كيلو بقيمة 10", "sale", catalogue).linePrice, 5, "the till: 10 for the two kilos");
  assert.equal(smartLine("تمر شطبة بقيمة 10 دراهم", "sale", catalogue).amount, 10, "the till: 10 dirhams of it");
  // the owner's own example keeps reading the same (its «بالسعر» is the selling way, not a total)
  const ex = smartLine(EXAMPLE, "purchase", catalogue);
  assert.deepEqual([ex.total, ex.paidBy, ex.byAmount], [null, false, true]);
});

test("credit counted in money (top-up): the amount with the currency is the credit itself", () => {
  const top = P("t1", "تعبئة اتصالات المغرب", "cur", [], 0.95, 1);
  const list = [...catalogue, top];
  const sale = smartLine("تعبئة اتصالات المغرب 20 درهم", "sale", list);
  assert.deepEqual([sale.product?.id, sale.qty, sale.lineUnit, sale.amount, sale.explicit], ["t1", 20, "cur", null, true]);
  assert.equal(smartLine("تعبئة اتصالات المغرب 50", "sale", list).qty, 50);
  const buy = (line: string) => ((p) => [p.qty, p.costPrice, p.total])(smartLine(line, "purchase", list));
  assert.deepEqual(buy("تعبئة اتصالات المغرب 1000 ب 950"), [1000, 0.95, 950], "1000 of credit for 950");
  assert.deepEqual(buy("تعبئة اتصالات المغرب 1000 درهم 0.95"), [1000, 0.95, null], "a price under 2 is already the price of one");
  assert.deepEqual(buy("تعبئة اتصالات المغرب 500 دفعت 475"), [500, 0.95, 475]);
});
