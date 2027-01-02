/**
 * The dashboard's scope (lib/shops.ts → scopeOf): every shop added up, one shop, one seller —
 * and the seller line of invoices (lib/seller.ts).
 * Run: npm test
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { scopeOf, viewOf } from "../src/lib/shops";
import { capital, kpis, periodSummary, rangeFor } from "../src/lib/metrics";
import { sellerLine } from "../src/lib/seller";
import { buildEmptySnapshot } from "../src/lib/seed";
import type { Lists, Sale } from "../src/lib/types";

const at = new Date().toISOString();

/** Two shops: the first with the owner and Ali, the second with Sara; each with its own cash, sales and stock. */
function twoShops(): Lists {
  const L = buildEmptySnapshot({ name: "الأول" });
  const a = L.shops[0];
  a.openingCash = 1000;
  a.bankCash = 200;
  const b = { ...a, id: "shop-b", shopId: "shop-b", name: "الثاني", publicId: "shop-b", openingCash: 500, bankCash: 50 };
  L.shops.push(b);
  const owner = L.staff.find((s) => s.role === "owner")!;
  L.staff.push({ ...owner, id: "stf-ali", name: "علي", role: "cashier", uid: "u-ali", username: "ali" } as Lists["staff"][number]);
  L.staff.push({ ...owner, id: "stf-sara", shopId: "shop-b", name: "سارة", role: "cashier", uid: "u-sara", username: "sara" } as Lists["staff"][number]);
  const sale = (id: string, shopId: string, staffId: string, total: number, credit = 0): Sale => ({
    id, shopId, ref: id, customerId: null, customerName: null, staffId, staffName: null, subtotal: total, discount: 0, tax: 0, total,
    paidCash: total - credit, paidCard: 0, paidCredit: credit, currency: "MAD", status: credit ? "partial" : "paid", note: null,
    device: "web", tabLabel: null, createdAt: at, updatedAt: at,
  });
  L.sales.push(sale("s1", a.id, owner.id, 100), sale("s2", a.id, "stf-ali", 60, 20), sale("s3", "shop-b", "stf-sara", 40));
  L.saleItems.push(
    { id: "i1", shopId: a.id, saleId: "s1", productId: "pa", name: "pa", qty: 1, displayQty: 1, unit: "piece", factor: 1, price: 100, cost: 70, discount: 0, total: 100, variant: null, serial: null, updatedAt: at },
    { id: "i2", shopId: a.id, saleId: "s2", productId: "pa", name: "pa", qty: 1, displayQty: 1, unit: "piece", factor: 1, price: 60, cost: 40, discount: 0, total: 60, variant: null, serial: null, updatedAt: at },
    { id: "i3", shopId: "shop-b", saleId: "s3", productId: "pb", name: "pb", qty: 1, displayQty: 1, unit: "piece", factor: 1, price: 40, cost: 30, discount: 0, total: 40, variant: null, serial: null, updatedAt: at },
  );
  const product = (id: string, shopId: string, stock: number, cost: number) => ({
    id, shopId, name: id, code: null, barcode: null, sku: null, categoryId: null, baseUnit: "piece", conversions: [], stock, purchasedQty: stock,
    costPrice: cost, sellPrice: cost * 1.5, wholesalePrice: 0, minStock: 0, trackExpiry: false, expiryDate: null, trackSerial: false, serials: [],
    variants: [], emoji: "📦", color: "#0ea5a4", active: true, updatedAt: at,
  });
  L.products.push(product("pa", a.id, 10, 70), product("pb", "shop-b", 4, 30));
  L.payments.push({ id: "pay1", shopId: a.id, partyType: "customer", partyId: "k", partyName: "k", direction: "in", amount: 15, method: "cash", staffId: "stf-ali", staffName: "علي", note: null, createdAt: at, updatedAt: at });
  L.expenses.push({ id: "e1", shopId: "shop-b", category: "x", amount: 5, method: "cash", staffId: "stf-sara", note: null, createdAt: at, updatedAt: at });
  return L;
}

test("all shops add up: sales, stock, cash and capital are the sums of each shop's", () => {
  const L = twoShops();
  const all = scopeOf(L, null)!;
  const a = viewOf(L, L.shops[0].id)!;
  const b = viewOf(L, "shop-b")!;
  const today = rangeFor("today");
  assert.equal(periodSummary(all, today).sales.total, 200);
  assert.equal(kpis(all, today).revenue, kpis(a, today).revenue + kpis(b, today).revenue);
  const ca = capital(a), cb = capital(b), call = capital(all);
  assert.equal(call.liquidity, Math.round((ca.liquidity + cb.liquidity) * 100) / 100, "opening cash and bank of both shops");
  assert.equal(call.stockValue, ca.stockValue + cb.stockValue);
  assert.equal(call.capital, Math.round((ca.capital + cb.capital) * 100) / 100);
  assert.equal(all.staff.filter((s) => s.role === "owner").length, 1, "the owner once, though every shop's view shows him");
  assert.equal(scopeOf(L, ["shop-b"])!.shop.name, "الثاني", "one shop: that shop alone");
  assert.equal(periodSummary(scopeOf(L, ["shop-b"])!, today).sales.total, 40);
});

test("one seller: only what he did, while stock and customers stay the shop's", () => {
  const L = twoShops();
  const today = rangeFor("today");
  const ali = scopeOf(L, null, "stf-ali")!;
  assert.deepEqual(ali.sales.map((s) => s.id), ["s2"]);
  assert.deepEqual(ali.saleItems.map((i) => i.id), ["i2"]);
  assert.deepEqual(ali.payments.map((p) => p.id), ["pay1"]);
  assert.equal(ali.expenses.length, 0);
  assert.equal(ali.products.length, 2, "the catalogue is not the seller's");
  const s = periodSummary(ali, today).sales;
  assert.deepEqual([s.total, s.cash, s.credit], [60, 40, 20]);
  assert.equal(kpis(ali, today).grossProfit, 20, "his sale's profit");
  const sara = scopeOf(L, ["shop-b"], "stf-sara")!;
  assert.equal(kpis(sara, today).netProfit, 5, "40 − 30 − her expense of 5");
  assert.equal(scopeOf(L, ["shop-b"], "stf-ali")!.sales.length, 0, "Ali sold nothing in the second shop");
});

test("the seller line: a real name, never the word for the owner", () => {
  for (const placeholder of ["المالك", "صاحب المحل", " Owner ", "Propriétaire", ""]) assert.equal(sellerLine(placeholder), null, placeholder);
  assert.equal(sellerLine(null), null);
  assert.equal(sellerLine(" أحمد "), "أحمد");
  assert.equal(sellerLine("علي"), "علي");
});

test("a product row cut short (a stock change after it was deleted) never stops the screens", () => {
  const L = twoShops();
  const shopId = L.shops[0].id;
  L.products.push({ id: "ghost", shopId, stock: 3, updatedAt: at } as unknown as Lists["products"][number]);
  L.products.push({ ...L.products[0], id: "half", name: "نصف", conversions: undefined, variants: undefined, serials: undefined } as unknown as Lists["products"][number]);
  const v = viewOf(L, shopId)!;
  assert.equal(v.products.some((p) => p.id === "ghost"), false, "no name: hidden");
  const half = v.products.find((p) => p.id === "half")!;
  assert.deepEqual([half.conversions, half.variants, half.serials], [[], [], []]);
  const one = viewOf({ ...L, shops: [L.shops[0]] }, shopId)!;
  assert.equal(one.products.some((p) => p.id === "ghost"), false, "a single shop too");
});
