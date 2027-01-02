/**
 * Sales, purchases and stock agree in every unit: cartons, kilos, grams, an amount of money, and
 * credit counted in money (phone top-up). Deleting a sale or a purchase gives back exactly what it
 * took; the dashboard's comparisons count the same windows.
 * Run: npm test
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { AuthContext, type AuthApi, type AuthUser } from "../src/lib/auth";
import { StoreProvider, useStore, type StoreApi } from "../src/lib/store";
import { FakeServer } from "./fake-remote";
import { SyncEngine } from "../src/lib/sync/engine";
import { buildEmptySnapshot, buildSeedSnapshot } from "../src/lib/seed";
import { unitDef } from "../src/lib/units";
import { CASHIER_PERMS } from "../src/lib/seed-perms";
import { amountLine, costFor, factorFor, lineFrom, lineTotal, needsSellChoice, qtyForAmount, sellOptions, stockViews, stockWorth } from "../src/lib/cart";
import { smartLine } from "../src/lib/ai/smartline";
import { capitalAt, changePct, compareWindows, comparisons, liquidityAt, shiftMonths } from "../src/lib/compare";
import { capital, kpis } from "../src/lib/metrics";
import { type Entity, type Lists, type Member, type Product, type Snapshot } from "../src/lib/types";
import type { Scope } from "../src/lib/sync/remote";

const dom = new JSDOM("<!doctype html><html><body><div id='root'></div></body></html>", { url: "https://matjar1-a6721.web.app/pos" });
const g = globalThis as unknown as Record<string, unknown>;
for (const k of ["window", "document", "localStorage", "HTMLElement", "Node", "CustomEvent", "Event", "KeyboardEvent"]) {
  Object.defineProperty(globalThis, k, { value: (dom.window as unknown as Record<string, unknown>)[k], configurable: true, writable: true });
}
Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
g.IS_REACT_ACT_ENVIRONMENT = true;

const wait = async (ms = 20) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
async function until(cond: () => boolean, label: string, tries = 150) {
  for (let i = 0; i < tries; i++) { if (cond()) return; await wait(20); }
  assert.fail(`timed out waiting for: ${label}`);
}

const at0 = new Date().toISOString();
const product = (shopId: string, o: Partial<Product> & { id: string; name: string }): Product => ({
  shopId, code: null, barcode: null, sku: null, categoryId: null, baseUnit: "piece", conversions: [], stock: 0, purchasedQty: 0,
  costPrice: 0, sellPrice: 0, wholesalePrice: 0, minStock: 0, trackExpiry: false, expiryDate: null, trackSerial: false, serials: [],
  variants: [], emoji: "📦", color: "#0ea5a4", active: true, updatedAt: at0, ...o,
} as Product);

function shop(): Lists {
  const s = buildEmptySnapshot({ name: "متجر" });
  const shopId = s.shops[0].id;
  // dates by the kilo, in cartons of 5 kg sold at their own 180; credit counted in dirhams
  s.products.push(product(shopId, { id: "dates", name: "تمر شطبة", baseUnit: "kg", conversions: [{ unit: "carton", factor: 5, price: 180 }], costPrice: 32, sellPrice: 45 }));
  s.products.push(product(shopId, { id: "top", name: "تعبئة اتصالات المغرب", baseUnit: "cur", stock: 400, purchasedQty: 400, costPrice: 0.95, sellPrice: 1 }));
  s.suppliers.push({ id: "f1", shopId, name: "مورد", code: null, phone: null, balance: 0, note: null, createdAt: at0, updatedAt: at0 });
  s.customers.push({ id: "c1", shopId, name: "زبون", code: null, phone: null, creditLimit: 0, balance: 0, note: null, createdAt: at0, updatedAt: at0 });
  return s;
}

const authFor = (user: AuthUser | null): AuthApi => ({
  ready: true, user,
  signIn: async () => undefined, signInWorker: async () => undefined,
  checkLogin: async () => { throw Object.assign(new Error("wrong"), { code: "auth/invalid-credential" }); },
  changePassword: async () => undefined, confirmOwnerPassword: async () => undefined,
  signUp: async () => undefined, resetPassword: async () => undefined, signOut: async () => undefined,
  resendConfirmation: async () => undefined, refresh: async () => Boolean(user?.verified),
  inspectEmailCode: async () => ({ operation: "VERIFY_EMAIL", email: null }), applyEmailCode: async () => undefined, setNewPassword: async () => undefined,
});
const OWNER: AuthUser = { uid: "owner", email: "owner@example.com", verified: true, worker: false };

async function seededServer() {
  const server = new FakeServer();
  const desk = new SyncEngine(
    { onSnapshot: () => undefined, onJournal: () => undefined, onStatus: () => undefined, saveJournal: () => undefined, saveState: () => undefined },
    { device: () => "desktop", newBatchId: () => `d-${Math.random()}`, saveDelay: 0, reconcileDelay: 0, retryDelay: 5 },
  );
  desk.loadLocal("owner", null, null, "owner");
  await desk.attach(server.remote());
  await desk.setupStore("empty", shop());
  await wait(80);
  return { server, desk };
}

/** Hands the store to the test after each render (a layout effect: inside the same act()). */
function Probe({ set }: { set: (api: StoreApi) => void }) {
  const api = useStore();
  React.useLayoutEffect(() => set(api));
  return null;
}

async function mount(server: FakeServer, user: AuthUser, member?: Member) {
  let api: StoreApi | null = null;
  const set = (a: StoreApi) => { api = a; };
  const root = createRoot(document.getElementById("root")!);
  const remote = (scope?: (e: Entity) => Scope | null) => server.remote(scope, user.uid);
  const memberSource = (_uid: string, ok: (m: Member | null) => void) => { queueMicrotask(() => ok(member ?? null)); return () => undefined; };
  await act(async () => {
    root.render(
      <AuthContext.Provider value={authFor(user)}>
        <StoreProvider remote={remote} memberSource={memberSource}><Probe set={set} /></StoreProvider>
      </AuthContext.Provider>,
    );
  });
  return { root, api: () => api! };
}

const P = (api: () => StoreApi, id: string) => api().snap!.products.find((p) => p.id === id)!;
const sale = (lines: ReturnType<typeof lineFrom>[], o: Partial<Parameters<StoreApi["recordSale"]>[0]> = {}) =>
  ({ lines, discount: 0, discountIsPct: false, customerId: null, customerName: null, received: 0, card: 0, ...o });
const near = (a: number, b: number, label: string, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${label}: ${a} ≠ ${b}`);

test("cartons, kilos, grams and an amount of money: purchases and sales move the stock by the same base quantity", async () => {
  const { server, desk } = await seededServer();
  const { root, api } = await mount(server, OWNER);
  try {
    await until(() => api()?.status === "online", "online");
    const d = P(api, "dates");
    // bought: 2 cartons at 160, 500 g, and 100 dirhams of it at 32 the kilo
    const byAmount = { ...lineFrom(d, { unit: "kg", qty: qtyForAmount(100, 32), price: 32 }), amount: 100, byAmount: true };
    assert.equal(byAmount.displayQty, 3.125);
    assert.equal(lineTotal(byAmount), 100, "a line bought by amount is worth exactly the amount");
    await act(async () => {
      assert.ok(api().recordPurchase({
        lines: [lineFrom(d, { unit: "carton", qty: 2, price: 160 }), lineFrom(d, { unit: "g", qty: 500, price: costFor(d, "g") }), byAmount],
        discount: 0, supplierId: "f1", supplierName: "مورد", paidCash: 436, paidBank: 0,
      }));
    });
    const pur = api().snap!.purchases[0];
    assert.equal(pur.total, 320 + 16 + 100);
    near(P(api, "dates").stock, 13.625, "10 kg + 0.5 kg + 3.125 kg");
    near(P(api, "dates").costPrice, 32, "the same 32 the kilo in every unit");
    assert.deepEqual(stockViews(P(api, "dates")), [{ unit: "kg", qty: 13.625 }, { unit: "carton", qty: 2.725 }, { unit: "g", qty: 13625 }]);
    assert.deepEqual(stockWorth(P(api, "dates")), { cost: 436, retail: 613.13 });

    // sold: 1 carton at its own 180, 250 g at 45 the kilo, and "10 dirhams of it"
    const d2 = P(api, "dates");
    await act(async () => {
      assert.ok(api().recordSale(sale([lineFrom(d2, { unit: "carton", qty: 1 }), lineFrom(d2, { unit: "g", qty: 250 }), amountLine(d2, 10)!], { received: 201.25 })));
    });
    const s = api().snap!.sales[0];
    assert.equal(s.total, 180 + 11.25 + 10);
    near(P(api, "dates").stock, 13.625 - 5 - 0.25 - 0.222, "the carton, the grams and the amount left the stock in kilos");
    const k = kpis(api().snap!, { from: 0, to: Number.MAX_SAFE_INTEGER, label: "" });
    near(k.cogs, round2x((5 + 0.25 + 0.222) * 32), "the cost of what was sold, in kilos at 32", 0.006);

    // the cloud holds the same stock
    await until(() => api().pending.length === 0, "synced");
    near(server.row("products", "dates")!.stock as number, P(api, "dates").stock, "cloud stock");
  } finally {
    await act(async () => root.unmount());
    desk.detach();
  }
});

const round2x = (v: number) => Math.round(v * 100) / 100;

test("credit counted in money: 400 of top-up goes down when sold and up when bought, in dirhams", async () => {
  const { server, desk } = await seededServer();
  const { root, api } = await mount(server, OWNER);
  try {
    await until(() => api()?.status === "online", "online");
    const top = P(api, "top");
    // the till asks how much credit; there is no second "by amount" way (the quantity is money)
    assert.equal(needsSellChoice(top), true);
    assert.deepEqual(sellOptions(top).map((o) => o.kind), ["unit"]);
    const plan = smartLine("تعبئة اتصالات المغرب 20 درهم", "sale", api().snap!.products);
    assert.equal(plan.product?.id, "top");
    assert.equal(plan.qty, 20);
    assert.equal(plan.lineUnit, "cur");
    assert.equal(plan.amount, null, "20 dirhams of credit, not 20 dirhams' worth of something");

    await act(async () => { assert.ok(api().recordSale(sale([lineFrom(top, { qty: plan.qty })], { received: 20 }))); });
    assert.equal(P(api, "top").stock, 380, "400 − 20");
    assert.equal(api().snap!.sales[0].total, 20);

    // bought: 1000 of credit for 950 (the line total typed: 0.95 each)
    const buy = smartLine("تعبئة اتصالات المغرب 1000 ب 950", "purchase", api().snap!.products);
    assert.equal(buy.qty, 1000);
    assert.equal(buy.costPrice, 0.95);
    assert.equal(buy.total, 950);
    await act(async () => {
      assert.ok(api().recordPurchase({
        lines: [{ ...lineFrom(P(api, "top"), { qty: 1000, price: buy.linePrice! }), amount: buy.total! }],
        discount: 0, supplierId: "f1", supplierName: "مورد", paidCash: 950, paidBank: 0,
      }));
    });
    assert.equal(P(api, "top").stock, 1380, "380 + 1000");
    near(P(api, "top").costPrice, 0.95, "still 0.95 a dirham of credit");
    assert.equal(api().snap!.purchases[0].total, 950);
    assert.deepEqual(stockWorth(P(api, "top")), { cost: 1311, retail: 1380 });
  } finally {
    await act(async () => root.unmount());
    desk.detach();
  }
});

test("the owner deletes a sale for good with its return: stock, debt, overpayment and coupons come back", async () => {
  const { server, desk } = await seededServer();
  const { root, api } = await mount(server, OWNER);
  try {
    await until(() => api()?.status === "online", "online");
    // stock: 2 cartons bought (10 kg)
    await act(async () => { assert.ok(api().recordPurchase({ lines: [lineFrom(P(api, "dates"), { unit: "carton", qty: 2, price: 160 })], discount: 0, supplierId: "f1", supplierName: "مورد", paidCash: 320, paidBank: 0 })); });
    // the customer owes 100 from before
    await act(async () => { assert.ok(api().recordSale(sale([lineFrom(P(api, "dates"), { unit: "kg", qty: 2, price: 50 })], { customerId: "c1", customerName: "زبون" }))); });
    assert.equal(api().snap!.customers[0].balance, 100);
    near(P(api, "dates").stock, 8, "10 − 2");
    // 1 carton at its own 180 + 1 kg at 45 = 225: 160 paid, 65 left on his debt
    await act(async () => {
      assert.ok(api().recordSale(sale([lineFrom(P(api, "dates"), { unit: "carton", qty: 1 }), lineFrom(P(api, "dates"), { unit: "kg", qty: 1 })], { customerId: "c1", customerName: "زبون", received: 160 })));
    });
    const inv = [...api().snap!.sales].sort((a, b) => (a.ref < b.ref ? 1 : -1))[0];
    assert.equal(inv.total, 225);
    assert.equal(inv.paidCredit, 65);
    assert.equal(api().snap!.customers[0].balance, 165);
    near(P(api, "dates").stock, 2, "8 − 5 − 1");
    // the kilo comes back, put on his debt
    const kiloItem = api().snap!.saleItems.find((i) => i.saleId === inv.id && i.unit === "kg")!;
    await act(async () => { assert.ok(api().recordReturn(inv.id, [{ itemId: kiloItem.id, displayQty: 1 }], "رجع", "credit")); });
    near(P(api, "dates").stock, 3, "the kilo is back");
    assert.equal(api().snap!.customers[0].balance, 120, "165 − 45");

    let res = null as ReturnType<StoreApi["deleteSale"]>;
    await act(async () => { res = api().deleteSale(inv.id, "فاتورة تجريبية"); });
    assert.equal(res?.ref, inv.ref);
    near(P(api, "dates").stock, 8, "the carton of the invoice is back; its returned kilo was already");
    assert.equal(api().snap!.customers[0].balance, 100, "his debt is what it was before the invoice");
    assert.equal(api().snap!.sales.some((x) => x.id === inv.id || x.returnOf === inv.id), false, "the invoice and its return are gone");
    assert.equal(api().snap!.saleItems.some((i) => i.saleId === inv.id), false);
    await until(() => api().pending.length === 0, "synced");
    assert.equal(server.row("sales", inv.id), null, "gone from the cloud");
    near(server.row("products", "dates")!.stock as number, 8, "cloud stock");
    assert.equal(server.row("customers", "c1")!.balance, 100, "cloud debt");
    const log = api().snap!.audit.find((a) => a.action === "delete" && a.entity === "sales");
    assert.ok(String(log?.summary ?? "").includes("فاتورة تجريبية"), "the log says why");

    // paid above the invoice toward the old debt: erasing the invoice puts that debt back
    await act(async () => { assert.ok(api().recordSale(sale([lineFrom(P(api, "dates"), { unit: "kg", qty: 1 })], { customerId: "c1", customerName: "زبون", received: 100, excessToDebt: true }))); });
    assert.equal(api().snap!.customers[0].balance, 45, "100 − 55 paid above the 45");
    const over = [...api().snap!.sales].sort((a, b) => (a.ref < b.ref ? 1 : -1))[0];
    assert.ok(api().snap!.payments.some((p) => (p as { ref?: string }).ref === over.ref));
    await act(async () => { assert.ok(api().deleteSale(over.id, "")); });
    assert.equal(api().snap!.customers[0].balance, 100, "the 55 is owed again");
    assert.equal(api().snap!.payments.some((p) => (p as { ref?: string }).ref === over.ref), false);
    near(P(api, "dates").stock, 8, "its kilo is back");

    // a cancelled invoice gave everything back already: erasing it changes nothing more
    await act(async () => { assert.ok(api().recordSale(sale([lineFrom(P(api, "dates"), { unit: "kg", qty: 2 })], { received: 90 }))); });
    const v = [...api().snap!.sales].sort((a, b) => (a.ref < b.ref ? 1 : -1))[0];
    await act(async () => { assert.equal(api().voidSale(v.id, "خطأ"), true); });
    near(P(api, "dates").stock, 8, "cancelled: back");
    await act(async () => { assert.ok(api().deleteSale(v.id, "")); });
    near(P(api, "dates").stock, 8, "not given back twice");
    assert.equal(api().snap!.sales.some((x) => x.id === v.id), false);
  } finally {
    await act(async () => root.unmount());
    desk.detach();
  }
});

test("a seller deletes his own purchase only with 'delete purchases'; he never erases a sale", async () => {
  const { server, desk } = await seededServer();
  const owner = await mount(server, OWNER);
  await until(() => server.row("shops", "shop-main")?.shopId === "shop-main", "shop migrated by the owner");
  await act(async () => owner.root.unmount());
  const base: Member = {
    uid: "w1", shopId: "shop-main", staffId: "stf-w1", username: "ali", name: "علي", role: "cashier",
    perms: { ...CASHIER_PERMS, canPurchase: true, canDelete: true }, active: true, createdAt: "", updatedAt: "",
  };
  for (const allowed of [false, true]) {
    const member = { ...base, perms: { ...base.perms, canDeletePurchases: allowed } };
    const w = await mount(server, { uid: "w1", email: "ali.main@staff.x", verified: false, worker: true }, member);
    try {
      await until(() => w.api()?.status === "online", "worker online");
      const before = P(w.api, "dates").stock;
      await act(async () => { assert.ok(w.api().recordPurchase({ lines: [lineFrom(P(w.api, "dates"), { unit: "carton", qty: 1, price: 160 })], discount: 0, supplierId: "f1", supplierName: "مورد", paidCash: 160, paidBank: 0 })); });
      const purId = [...w.api().snap!.purchases].sort((a, b) => (a.ref < b.ref ? 1 : -1))[0].id;
      near(P(w.api, "dates").stock, before + 5, "a carton in");
      let res = null as ReturnType<StoreApi["deletePurchase"]>;
      await act(async () => { res = w.api().deletePurchase(purId, "خطأ"); });
      if (allowed) {
        assert.ok(res, "allowed: deleted");
        near(P(w.api, "dates").stock, before, "the carton left again");
        await until(() => w.api().pending.length === 0, "synced");
        assert.equal(server.row("purchases", purId), null);
      } else {
        assert.equal(res, null, "not allowed");
        assert.ok(w.api().snap!.purchases.some((p) => p.id === purId));
      }
      // his sale: he may cancel it (it stays for the owner), never erase it
      await act(async () => { assert.ok(w.api().recordSale(sale([lineFrom(P(w.api, "dates"), { unit: "kg", qty: 1 })], { received: 45 }))); });
      const sid = [...w.api().snap!.sales].sort((a, b) => (a.ref < b.ref ? 1 : -1))[0].id;
      await act(async () => { assert.equal(w.api().deleteSale(sid, "x"), null); });
      await act(async () => { assert.equal(w.api().voidSale(sid, "خطأ"), true); });
      assert.equal(w.api().snap!.sales.find((x) => x.id === sid)?.status, "void", "cancelled, still listed");
    } finally {
      await act(async () => w.root.unmount());
    }
  }
  desk.detach();
});

/* ─────────────── the dashboard's comparisons ─────────────── */

function board(): Snapshot {
  const L = shop();
  const shopRow = L.shops[0];
  return { ...L, shop: shopRow } as Snapshot;
}
const at = (ms: number) => new Date(ms).toISOString();
function addSale(v: Snapshot, id: string, t: number, total: number, cost: number) {
  v.sales.push({
    id, shopId: v.shop.id, ref: id, customerId: null, customerName: null, staffId: null, staffName: null, subtotal: total, discount: 0, tax: 0, total,
    paidCash: total, paidCard: 0, paidCredit: 0, currency: "MAD", status: "paid", note: null, device: "desktop", tabLabel: null, createdAt: at(t), updatedAt: at(t),
  } as Snapshot["sales"][number]);
  v.saleItems.push({ id: `${id}-i`, shopId: v.shop.id, saleId: id, productId: "dates", name: "تمر", qty: 1, displayQty: 1, unit: "kg", factor: 1, price: total, cost, discount: 0, total, variant: null, serial: null, updatedAt: at(t) } as Snapshot["saleItems"][number]);
}

test("comparisons: today up to now against yesterday and the same day last month up to the same hour", () => {
  const now = new Date(2026, 11, 15, 14, 30).getTime(); // 15 Dec 2026, 14:30
  const w = compareWindows("today", now);
  assert.equal(w.prev.from, new Date(2026, 11, 14).getTime());
  assert.equal(w.prev.to, new Date(2026, 11, 14, 14, 30).getTime());
  assert.equal(w.prevB.from, new Date(2026, 10, 15).getTime(), "the 15th of last month");
  assert.equal(shiftMonths(new Date(2026, 2, 31, 9).getTime(), -1), new Date(2026, 1, 28, 9).getTime(), "31 March → 28 February");
  const wk = compareWindows("week", now);
  assert.equal(wk.cur.from, new Date(2026, 11, 9).getTime(), "7 days with today");
  assert.equal(wk.prev.from, new Date(2026, 11, 2).getTime());
  const mo = compareWindows("month", now);
  assert.equal(mo.prevB.to, new Date(2025, 11, 15, 14, 30).getTime(), "30 days: the same days last year");

  const v = board();
  addSale(v, "t1", new Date(2026, 11, 15, 10).getTime(), 300, 200); // today morning
  addSale(v, "y1", new Date(2026, 11, 14, 9).getTime(), 200, 150);  // yesterday morning
  addSale(v, "y2", new Date(2026, 11, 14, 18).getTime(), 900, 600); // yesterday evening: after the hour
  addSale(v, "m1", new Date(2026, 10, 15, 11).getTime(), 100, 50);  // same day last month
  v.shop.openingCash = 1000;
  const c = comparisons(v, v, "today", now);
  const row = (k: string) => c.rows.find((r) => r.key === k)!;
  assert.deepEqual([row("sales").now, row("sales").prev, row("sales").prevB], [300, 200, 100]);
  assert.equal(row("sales").pct, 50, "300 against 200 at the same hour, not against the whole day");
  assert.equal(row("sales").pctB, 200);
  assert.deepEqual([row("profit").now, row("profit").prev, row("profit").prevB], [100, 50, 50]);
  // money: now 1000 + everything; yesterday 14:30: 1000 + m1 + y1
  assert.equal(row("liquidity").now, 1000 + 300 + 200 + 900 + 100);
  assert.equal(row("liquidity").prev, liquidityAt(v, w.prev.to));
  assert.equal(row("liquidity").prev, 1000 + 100 + 200);
  // capital now less what was earned since yesterday 14:30 (y2 and t1: 300 + 100)
  const capNow = capital(v).capital;
  assert.equal(row("capital").prev, capitalAt(v, w.prev.to, now));
  assert.equal(row("capital").prev, Math.round((capNow - 300 - 100) * 100) / 100);
  assert.equal(changePct(50, 0), null, "nothing to compare with");
  assert.equal(changePct(0, 0), 0);
  assert.equal(changePct(-50, -100), 50, "a smaller loss is better");
  // a seller picked: only his sales, purchases and profit
  assert.deepEqual(comparisons(v, null, "today", now).rows.map((r) => r.key), ["sales", "purchases", "profit"]);
});

test("the demo catalogue agrees with the units: known factors, whole pieces, nothing recorded after now", () => {
  const s = buildSeedSnapshot();
  for (const p of s.products) {
    for (const c of p.conversions) {
      const a = unitDef(c.unit), b = unitDef(p.baseUnit);
      if (a.family === b.family && a.family !== "count") near(c.factor, a.factor / b.factor, `${p.name}: 1 ${c.unit}`);
    }
    if (unitDef(p.baseUnit).family === "count") assert.equal(p.stock, Math.round(p.stock), `${p.name}: whole pieces`);
  }
  for (const i of s.saleItems) if (unitDef(i.unit).family === "count") assert.equal(i.displayQty, Math.round(i.displayQty), `${i.name}: whole ${i.unit}`);
  const cement = s.products.find((p) => p.name.startsWith("إسمنت"))!;
  near(factorFor(cement, "kg"), 0.02, "1 kg of a 50 kg bag");
  near(factorFor(cement, "ton"), 20, "1 t = 20 bags of 50 kg");
  near(factorFor(s.products.find((p) => p.name.startsWith("حديد"))!, "m"), 1 / 12, "1 m of a 12 m bar", 1e-6);
  const now = Date.now() + 1000;
  assert.ok([...s.sales, ...s.payments, ...s.purchases, ...s.expenses].every((x) => new Date(x.createdAt).getTime() <= now), "today's records are before now");
});
