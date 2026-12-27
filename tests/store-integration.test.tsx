/**
 * The real StoreProvider (the same code the website, the Android app and the
 * desktop program run) wired to the in-memory server, next to a second device.
 * Checks that the app's own recordSale / recordPurchase / recordPayment / voidSale /
 * recordReturn go through the sync engine correctly, for the owner and for a worker.
 * Run: npm test
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { AuthContext, type AuthApi, type AuthUser } from "../src/lib/auth";
import { StoreProvider, useStore, type SaleResult, type StoreApi } from "../src/lib/store";
import { FakeServer } from "./fake-remote";
import { SyncEngine } from "../src/lib/sync/engine";
import { buildEmptySnapshot, buildSeedSnapshot } from "../src/lib/seed";
import { CASHIER_PERMS } from "../src/lib/seed-perms";
import { amountLine, lineFrom } from "../src/lib/cart";
import type { Entity, Lists, Member } from "../src/lib/types";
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

function shop(): Lists {
  const s = buildEmptySnapshot({ name: "متجر" });
  const shopId = s.shops[0].id;
  const at = new Date().toISOString();
  s.categories.push({ id: "cat-1", shopId, name: "بقالة", emoji: "🛒", color: "#f59e0b", updatedAt: at });
  for (const [id, stock] of [["p1", 10], ["p2", 7]] as const) {
    s.products.push({ id, shopId, name: id, code: "101", barcode: null, sku: null, categoryId: "cat-1", baseUnit: "piece", conversions: [], stock, purchasedQty: stock, costPrice: 12, sellPrice: 20, wholesalePrice: 18, minStock: 1, trackExpiry: false, expiryDate: null, trackSerial: false, serials: [], variants: [], emoji: "🥫", color: "#0ea5a4", active: true, updatedAt: at });
  }
  s.products.push({ id: "dates", shopId, name: "تمر", code: "102", barcode: null, sku: null, categoryId: "cat-1", baseUnit: "kg", conversions: [{ unit: "box", factor: 5, price: 145 }], stock: 50, purchasedQty: 50, costPrice: 30, sellPrice: 45, wholesalePrice: 0, minStock: 1, trackExpiry: false, expiryDate: null, trackSerial: false, serials: [], variants: [], emoji: "🌴", color: "#0ea5a4", active: true, updatedAt: at });
  s.customers.push({ id: "k1", shopId, name: "زبون", code: null, phone: null, creditLimit: 1000, balance: 0, note: null, createdAt: at, updatedAt: at });
  s.suppliers.push({ id: "f1", shopId, name: "مورد", code: null, phone: null, balance: 100, note: null, createdAt: at, updatedAt: at });
  return s;
}

const authFor = (user: AuthUser | null): AuthApi => ({
  ready: true, user,
  signIn: async () => undefined, signInWorker: async () => undefined, checkLogin: async () => "", changePassword: async () => undefined,
  // the owner's password is "owner-pass"; a worker account has none that opens owner actions
  confirmOwnerPassword: async (password: string) => {
    if (!user || user.worker) throw Object.assign(new Error("not the owner"), { code: "not-owner" });
    if (password !== "owner-pass") throw Object.assign(new Error("wrong"), { code: "auth/wrong-password" });
  },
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

async function mount(server: FakeServer, user: AuthUser, member?: Member) {
  let api: StoreApi | null = null;
  const Probe = () => { api = useStore(); return null; };
  const root = createRoot(document.getElementById("root")!);
  const remote = (scope?: (e: Entity) => Scope | null) => server.remote(scope, user.uid);
  const memberSource = (_uid: string, ok: (m: Member | null) => void) => { queueMicrotask(() => ok(member ?? null)); return () => undefined; };
  await act(async () => {
    root.render(
      <AuthContext.Provider value={authFor(user)}>
        <StoreProvider remote={remote} memberSource={memberSource}><Probe /></StoreProvider>
      </AuthContext.Provider>,
    );
  });
  return { root, api: () => api! };
}

test("the app's own sale, payment and void go through the cloud correctly", async () => {
  const { server, desk } = await seededServer();
  assert.equal(server.row("products", "p1")!.stock, 10);
  const { root, api: phone } = await mount(server, OWNER);
  try {
    await until(() => phone()?.status === "online", "phone online");
    assert.equal(phone().snap!.products.find((p) => p.id === "p1")!.stock, 10);
    // codes were missing on the customer: the phone fills them after the first download (server used to)
    await until(() => Boolean(server.row("customers", "k1")?.code), "recall code assigned");
    await until(() => server.row("shops", "shop-main")?.shopId === "shop-main", "the shop record gets its shopId");

    // a credit sale on the phone and, at the same moment, a sale of the same item on the desktop
    let ref = "";
    await act(async () => {
      const r = phone().recordSale({
        lines: [{ id: "l1", productId: "p1", name: "p1", unit: "piece", factor: 1, displayQty: 3, price: 20, cost: 12, discount: 0 }],
        discount: 0, discountIsPct: false, customerId: "k1", customerName: "زبون", received: 20, card: 0,
      });
      ref = r!.ref;
      assert.equal(r!.sale.paidCredit, 40);
      const s = desk.snap!;
      const at = new Date().toISOString();
      const products = s.products.map((p) => (p.id === "p1" ? { ...p, stock: p.stock - 2, updatedAt: at } : p));
      desk.setLocal({ ...s, products });
      desk.queue({ id: "p1", entity: "products", action: "upsert", data: products.find((p) => p.id === "p1") as unknown as Record<string, unknown>, at, device: "desktop" });
    });
    await until(() => server.row("products", "p1")!.stock === 5 && phone().pending.length === 0, "both sales counted");
    assert.equal(phone().snap!.products.find((p) => p.id === "p1")!.stock, 5);
    assert.equal(server.row("customers", "k1")!.balance, 40, "credit part of the sale became debt");
    assert.ok([...server.docs.keys()].some((k) => k.startsWith("audit/")), "audit trail synced");
    await until(() => desk.snap!.products.find((p) => p.id === "p1")!.stock === 5, "desktop sees 5");

    // the customer pays 15 on the phone
    await act(async () => { phone().recordPayment({ partyType: "customer", partyId: "k1", amount: 15, method: "cash" }); });
    await until(() => server.row("customers", "k1")!.balance === 25, "payment reached the debt");

    // void the phone's sale: stock and debt come back, untouched products are not rewritten
    const writesBefore = server.writes;
    const saleId = phone().snap!.sales.find((s) => s.ref === ref)!.id;
    await act(async () => { assert.equal(phone().voidSale(saleId, "test"), true); });
    await until(() => server.row("products", "p1")!.stock === 8 && phone().pending.length === 0, "void restocked");
    assert.equal(server.row("sales", saleId)!.status, "void");
    assert.equal(server.row("customers", "k1")!.balance, -15, "the 15 paid on a voided debt is kept as the customer's credit (before: floored at 0 and lost)");
    const productWrites = server.writes - writesBefore;
    assert.ok(productWrites <= 6, `void wrote ${productWrites} docs (sale, p1, customer, audit, receipt, storefront)`);
    assert.equal(server.row("products", "p2")!.stock, 7, "p2 untouched");
  } finally {
    await act(async () => root.unmount());
    desk.detach();
  }
});

test("money in the app: change, 5 kg box, 10 dirhams of dates, supplier overpayment, returns", async () => {
  const { server, desk } = await seededServer();
  const { root, api } = await mount(server, OWNER);
  try {
    await until(() => api()?.status === "online", "online");
    const dates = () => api().snap!.products.find((p) => p.id === "dates")!;
    // 100 handed over for 77.22: the drawer keeps 77.22, 22.78 is change
    let res: ReturnType<StoreApi["recordSale"]> = null;
    await act(async () => {
      res = api().recordSale({
        lines: [lineFrom(dates(), { unit: "box" }), amountLine(dates(), 10)!, lineFrom(dates(), { unit: "kg", qty: 0.5 })],
        discount: 0, discountIsPct: false, customerId: null, customerName: null, received: 200, card: 0,
      });
    });
    assert.ok(res);
    const r = res as unknown as NonNullable<ReturnType<StoreApi["recordSale"]>>;
    assert.equal(r.total, 177.5, "145 + 10 + 22.50");
    assert.equal(r.sale.paidCash, 177.5, "only the invoice stays in the drawer");
    assert.equal(r.change, 22.5);
    assert.deepEqual(r.items.map((i) => i.total), [145, 10, 22.5]);
    assert.deepEqual(r.items.map((i) => i.qty), [5, 0.222, 0.5]);
    await until(() => server.row("products", "dates")!.stock === 44.278, "50 − 5 − 0.222 − 0.5 kg");

    // the supplier is owed 100; a purchase of 60 paid with 80 → the extra 20 lowers the old debt
    await act(async () => {
      const p = api().recordPurchase({
        lines: [lineFrom(dates(), { unit: "box", price: 120, qty: 0.5 })], // half a box (2.5 kg) at 120 a box
        discount: 0, supplierId: "f1", supplierName: "مورد", paidCash: 80, paidBank: 0,
      });
      assert.ok(p);
      assert.equal(p!.total, 60);
      assert.equal(p!.excess, 20);
    });
    await until(() => server.row("suppliers", "f1")!.balance === 80 && api().pending.length === 0, "100 − 20");
    const pur = api().snap!.purchases[0];
    assert.equal(pur.paidCash, 60, "the invoice itself is paid");
    assert.equal(pur.paidCredit, 0);
    const excess = api().snap!.payments.find((p) => p.partyId === "f1")!;
    assert.equal(excess.amount, 20, "the extra is a payment on the supplier's account");
    assert.equal(excess.ref, pur.ref);
    // cost becomes the weighted average: 44.278 kg at 30 + 2.5 kg at 24
    const cost = server.row("products", "dates")!.costPrice as number;
    assert.ok(Math.abs(cost - (44.278 * 30 + 60) / 46.778) < 1e-6, `weighted cost ${cost}`);

    // return the 10-dirham line twice: the second time nothing is left to return
    const lineId = r.items[1].id;
    assert.equal(api().returnable(lineId), 0.222);
    await act(async () => { assert.ok(api().recordReturn(r.saleId, [{ itemId: lineId, displayQty: 1 }], "x", "cash")); });
    assert.equal(api().returnable(lineId), 0);
    await act(async () => { assert.equal(api().recordReturn(r.saleId, [{ itemId: lineId, displayQty: 1 }], "x", "cash"), null, "already returned"); });
    const ret = api().snap!.sales.find((s) => s.status === "return")!;
    assert.equal(ret.total, -10, "refund = what was paid for the line");
    await act(async () => { assert.equal(api().voidSale(r.saleId, "x"), false, "an invoice with a return cannot be voided on top"); });
  } finally {
    await act(async () => root.unmount());
    desk.detach();
  }
});

test("the owner corrects a balance no invoice or payment explains, as an increment; a worker cannot", async () => {
  const { server, desk } = await seededServer();
  const owner = await mount(server, OWNER);
  const api = owner.api;
  try {
    await until(() => api()?.status === "online", "online");
    // the supplier was added owing 100 (no invoice behind it); 30 is paid on his account
    await act(async () => { api().recordPayment({ partyType: "supplier", partyId: "f1", amount: 30, method: "cash" }); });
    await until(() => server.row("suppliers", "f1")!.balance === 70 && api().pending.length === 0, "100 − 30");
    let res: ReturnType<StoreApi["correctPartyBalance"]> = null;
    await act(async () => { res = api().correctPartyBalance("supplier", "f1"); });
    assert.deepEqual(res, { from: 70, to: -30 }, "no invoice and 30 paid: an advance of 30");
    // the desktop records a credit purchase of 50 on the same supplier at the same moment
    await act(async () => {
      const s = desk.snap!;
      const at = new Date().toISOString();
      const suppliers = s.suppliers.map((x) => (x.id === "f1" ? { ...x, balance: x.balance + 50, updatedAt: at } : x));
      desk.setLocal({ ...s, suppliers });
      desk.queue({ id: "f1", entity: "suppliers", action: "upsert", merge: true, data: { id: "f1", shopId: "shop-main", balance: suppliers.find((x) => x.id === "f1")!.balance, updatedAt: at }, at, device: "desktop" });
    });
    await until(() => server.row("suppliers", "f1")!.balance === 20 && api().pending.length === 0, "−30 + 50: neither change is lost");
    await until(() => api().snap!.suppliers.find((x) => x.id === "f1")!.balance === 20, "the phone sees 20");
    assert.ok(api().snap!.audit.some((a) => (a.summary ?? "").startsWith("تصحيح رصيد مورد: 70 ← -30")), "written to the activity log");
  } finally {
    await act(async () => owner.root.unmount());
  }
  const member: Member = {
    uid: "w1", shopId: "shop-main", staffId: "stf-w1", username: "ali", name: "علي", role: "cashier",
    perms: { ...CASHIER_PERMS, canManageDebt: true }, active: true, createdAt: "", updatedAt: "",
  };
  const w = await mount(server, { uid: "w1", email: "ali.main@staff.x", verified: false, worker: true }, member);
  try {
    await until(() => w.api()?.status === "online", "worker online");
    let res: ReturnType<StoreApi["correctPartyBalance"]> = { from: 0, to: 0 };
    await act(async () => { res = w.api().correctPartyBalance("supplier", "f1"); });
    assert.equal(res, null, "a worker only has his own invoices and payments: he cannot correct");
    assert.equal(server.row("suppliers", "f1")!.balance, 20);
  } finally {
    await act(async () => w.root.unmount());
    desk.detach();
  }
});

test("wiping a store that started as the demo keeps its shop, what the owner typed and the worker accounts", async () => {
  const server = new FakeServer();
  const desk = new SyncEngine(
    { onSnapshot: () => undefined, onJournal: () => undefined, onStatus: () => undefined, saveJournal: () => undefined, saveState: () => undefined },
    { device: () => "desktop", newBatchId: () => `d-${Math.random()}`, saveDelay: 0, reconcileDelay: 0, retryDelay: 5 },
  );
  desk.loadLocal("owner", null, null, "owner");
  await desk.attach(server.remote());
  await desk.setupStore("demo", buildSeedSnapshot());
  await wait(80);
  const owner = await mount(server, OWNER);
  const api = owner.api;
  const SHOP = "shop-tahiro-demo";
  try {
    await until(() => api()?.status === "online" && api().snap!.products.length > 0, "demo loaded");
    // the owner typed his phone, made a worker account and a PIN seller, and started a sale
    await act(async () => {
      const shop = api().lists!.shops.find((x) => x.id === SHOP)!;
      api().upsert("shops", { ...shop, phone: "+212 600 000 000" } as unknown as Record<string, unknown>);
      const at = new Date().toISOString();
      api().upsert("staff", { id: "stf-ali", shopId: SHOP, name: "علي", pin: "0000", role: "cashier", color: "#000", emoji: null, active: true, commissionPct: 0, perms: CASHIER_PERMS, uid: "w1", username: "ali", updatedAt: at });
      api().upsert("staff", { id: "stf-pin", shopId: SHOP, name: "كريم", pin: "5555", role: "cashier", color: "#000", emoji: null, active: true, commissionPct: 0, perms: CASHIER_PERMS, updatedAt: at });
      const p = api().snap!.products[0];
      api().addLine(api().tabs[0].id, lineFrom(p, { qty: 1 }));
    });
    await until(() => api().pending.length === 0 && Boolean(server.row("staff", "stf-pin")), "set-up synced");
    assert.ok(server.row("products", "prd-001"), "demo products are in the cloud");

    // only the account owner: a wrong password erases nothing
    let refused = "";
    await act(async () => { await api().resetEmpty("1111").catch((e: { code?: string }) => { refused = e.code ?? "?"; }); });
    assert.equal(refused, "auth/wrong-password");
    await wait(60);
    assert.ok(server.row("products", "prd-001") && api().snap!.products.length > 0, "nothing erased after a wrong password");

    await act(async () => { await api().resetEmpty("owner-pass"); });
    await until(() => api().pending.length === 0 && !server.row("products", "prd-001"), "wipe reached the cloud");
    for (const e of ["products", "categories", "customers", "suppliers", "sales", "saleItems", "purchases", "purchaseItems", "payments", "expenses", "shifts"] as const) {
      assert.equal(api().snap![e].length, 0, `${e} emptied on the phone`);
    }
    const shop = server.row("shops", SHOP)!;
    assert.ok(shop, "the shop keeps its id: worker accounts still point at it");
    assert.equal(shop.name, "متجري", "the demo's shop name is replaced");
    assert.equal(shop.phone, "+212 600 000 000", "what the owner typed stays");
    assert.equal(shop.receiptFooter, null, "the demo's receipt line goes");
    assert.equal(shop.openingCash, 0);
    const staff = api().lists!.staff.map((x) => x.id).sort();
    assert.deepEqual(staff, ["stf-ali", "stf-owner", "stf-pin"], "the demo's cashiers go; the owner, the account and the PIN seller stay");
    assert.equal(api().lists!.staff.find((x) => x.id === "stf-owner")!.name, "صاحب المحل", "the demo's owner name becomes the plain word, never printed on invoices");
    assert.ok(!server.row("staff", "stf-c1"), "demo cashier removed in the cloud");
    assert.equal(api().tabs.length, 1);
    assert.equal(api().tabs[0].lines.length, 0, "the open sale no longer holds a deleted product");
    assert.equal(api().snap!.audit.length, 1, "one log line says what happened");
  } finally {
    await act(async () => owner.root.unmount());
  }
  // the worker account made before the wipe still opens its shop
  const member: Member = { uid: "w1", shopId: SHOP, staffId: "stf-ali", username: "ali", name: "علي", role: "cashier", perms: CASHIER_PERMS, active: true, createdAt: "", updatedAt: "" };
  const w = await mount(server, { uid: "w1", email: "ali.main@staff.x", verified: false, worker: true }, member);
  try {
    await until(() => w.api()?.status === "online", "worker online after the wipe");
    assert.equal(w.api().snap!.shop.id, SHOP);
    assert.equal(w.api().snap!.products.length, 0);
    // a worker cannot wipe, put the demo back or restore, even with the owner's password
    const codes: string[] = [];
    await act(async () => {
      for (const run of [() => w.api().resetEmpty("owner-pass"), () => w.api().resetDemo("owner-pass"), () => w.api().replaceSnapshot(buildSeedSnapshot(), "owner-pass")]) {
        await run().catch((e: { code?: string }) => { codes.push(e.code ?? "?"); });
      }
    });
    assert.deepEqual(codes, ["not-owner", "not-owner", "not-owner"]);
    await wait(60);
    assert.ok(!server.row("products", "prd-001"), "the demo did not come back");
    assert.equal(server.row("staff", "stf-ali")!.uid, "w1");
  } finally {
    await act(async () => w.root.unmount());
    desk.detach();
  }
});

test("next-visit coupons: earned by an invoice, used once, freed by a void, cancelled by a void or a return, used by a worker", async () => {
  const { server, desk } = await seededServer();
  const owner = await mount(server, OWNER);
  const api = owner.api;
  const line = (unit: "box" | "kg", qty: number) => ({
    id: `l-${Math.random()}`, productId: "dates", name: "تمر", unit, factor: unit === "box" ? 5 : 1,
    displayQty: qty, price: unit === "box" ? 145 : 45, cost: 30, discount: 0,
  });
  const sale = (lines: ReturnType<typeof line>[], extra: Partial<Parameters<StoreApi["recordSale"]>[0]> = {}) =>
    ({ lines, discount: 0, discountIsPct: false, customerId: null, customerName: null, received: 10000, card: 0, ...extra });
  let ids: string[] = [];
  try {
    await until(() => api()?.status === "online", "online");
    await until(() => server.row("shops", "shop-main")?.shopId === "shop-main", "shop migrated");
    // two levels: from 100 → 5 %, from 300 → 10 % at most 20 on a next purchase of 100 or more; 30 days
    await act(async () => {
      const shop = api().lists!.shops[0];
      api().upsert("shops", { ...shop, coupons: { enabled: true, days: 30, chain: false, tiers: [
        { minSpend: 100, kind: "pct", value: 5 }, { minSpend: 300, kind: "pct", value: 10, maxDiscount: 20, minNext: 100 },
      ] } } as unknown as Record<string, unknown>);
    });
    await until(() => Boolean((server.row("shops", "shop-main") as { coupons?: { enabled?: boolean } } | undefined)?.coupons?.enabled), "rule in the cloud");

    // 1) 2 boxes + 1 kg = 335.00 reaches the 300 level
    let first: SaleResult | null = null;
    await act(async () => { first = api().recordSale(sale([line("box", 2), line("kg", 1)])); });
    const a = first! as SaleResult;
    assert.equal(a.total, 335);
    const c = a.coupon!;
    assert.deepEqual([c.kind, c.value, c.maxDiscount, c.minNext, c.earnedOn, c.invoiceNo], ["pct", 10, 20, 100, 300, a.ref]);
    await until(() => Boolean(server.row("coupons", c.id)) && api().pending.length === 0, "coupon in the cloud");
    ids.push(a.saleId);

    // 2) 90.00 is under its 100 minimum: refused; box + 2.5 kg = 257.50 → 10 % = 25.75, at most 20 → 237.50
    await act(async () => { assert.equal(api().recordSale(sale([line("kg", 2)], { couponId: c.id })), null); });
    let second: SaleResult | null = null;
    await act(async () => { second = api().recordSale(sale([line("box", 1), line("kg", 2.5)], { couponId: c.id, discount: 50, discountIsPct: true })); });
    const b = second! as SaleResult;
    assert.equal(b.sale.subtotal, 257.5);
    assert.equal(b.sale.discount, 20, "the coupon, not the 50 % typed by hand");
    assert.equal(b.total, 237.5);
    assert.equal(b.items.reduce((x, i) => x + (i.net ?? 0), 0), 237.5, "the lines' shares add up to what was paid");
    assert.equal(b.sale.couponCode, c.code);
    assert.equal(b.coupon, null, "an invoice that used a coupon earns none (not chained)");
    await until(() => server.row("coupons", c.id)?.usedBy === b.saleId && api().pending.length === 0, "used in the cloud");
    assert.equal(server.row("coupons", c.id)!.usedInvoice, b.ref);
    await act(async () => { assert.equal(api().recordSale(sale([line("box", 1)], { couponId: c.id })), null, "once only"); });

    // 3) voiding the sale that used it frees it; voiding the invoice that earned it cancels it
    await act(async () => { assert.ok(api().voidSale(b.saleId, "test")); });
    await until(() => server.row("coupons", c.id)?.usedBy === null && api().pending.length === 0, "freed in the cloud");
    await act(async () => { assert.ok(api().voidSale(a.saleId, "test")); });
    await until(() => server.row("coupons", c.id)?.voided === true && api().pending.length === 0, "cancelled in the cloud");
    await act(async () => { assert.equal(api().recordSale(sale([line("box", 1)], { couponId: c.id })), null, "a cancelled coupon"); });

    // 4) returned below its level: 335 − 145 = 190 < 300 → cancelled
    let third: SaleResult | null = null;
    await act(async () => { third = api().recordSale(sale([line("box", 2), line("kg", 1)])); });
    const d = third! as SaleResult;
    const boxLine = d.items.find((i) => i.unit === "box")!;
    await act(async () => { assert.ok(api().recordReturn(d.saleId, [{ itemId: boxLine.id, displayQty: 1 }], "عيب", "cash")); });
    await until(() => server.row("coupons", d.coupon!.id)?.voided === true && api().pending.length === 0, "returned below its level");
    assert.equal(api().snap!.sales.find((x) => x.status === "return")!.couponId, null, "a return carries no coupon");

    // 5) an invoice by the owner; a worker of the same shop uses its coupon
    let fourth: SaleResult | null = null;
    await act(async () => { fourth = api().recordSale(sale([line("box", 3)])); }); // 435
    ids = [(fourth! as SaleResult).coupon!.id];
    await until(() => Boolean(server.row("coupons", ids[0])) && api().pending.length === 0, "owner's coupon in the cloud");
  } finally {
    await act(async () => owner.root.unmount());
  }
  const member: Member = { uid: "w1", shopId: "shop-main", staffId: "stf-w1", username: "ali", name: "علي", role: "cashier", perms: CASHIER_PERMS, active: true, createdAt: "", updatedAt: "" };
  const w = await mount(server, { uid: "w1", email: "ali.main@staff.x", verified: false, worker: true }, member);
  try {
    await until(() => w.api()?.status === "online" && w.api().snap!.coupons.some((x) => x.id === ids[0]), "the worker sees the shop's coupons");
    let res: SaleResult | null = null;
    await act(async () => { res = w.api().recordSale(sale([line("kg", 4)], { couponId: ids[0] })); }); // 180 → −18
    const r = res! as SaleResult;
    assert.equal(r.sale.discount, 18);
    assert.equal(r.total, 162);
    await until(() => server.row("coupons", ids[0])?.usedByUid === "w1" && w.api().pending.length === 0, "used by the worker in the cloud");
  } finally {
    await act(async () => w.root.unmount());
    desk.detach();
  }
});

test("a worker sells in his shop; his rows carry his account and his own invoice numbers", async () => {
  const { server, desk } = await seededServer();
  const owner = await mount(server, OWNER);
  await until(() => server.row("shops", "shop-main")?.shopId === "shop-main", "shop migrated by the owner");
  await act(async () => owner.root.unmount());
  const member: Member = {
    uid: "w1", shopId: "shop-main", staffId: "stf-w1", username: "ali", name: "علي", role: "cashier",
    perms: CASHIER_PERMS, active: true, createdAt: "", updatedAt: "",
  };
  const w = await mount(server, { uid: "w1", email: "ali.main@staff.x", verified: false, worker: true }, member);
  try {
    await until(() => w.api()?.status === "online", "worker online");
    assert.equal(w.api().session?.kind, "worker");
    assert.equal(w.api().can("canManageStock"), false);
    assert.equal(w.api().snap!.sales.length, 0);
    let ref = "";
    await act(async () => {
      const r = w.api().recordSale({
        lines: [lineFrom(w.api().snap!.products.find((p) => p.id === "p1")!, { qty: 2 })],
        discount: 0, discountIsPct: false, customerId: null, customerName: null, received: 40, card: 0,
      });
      ref = r!.ref;
    });
    assert.equal(ref, "INV-ALI-0001");
    await until(() => server.row("products", "p1")!.stock === 8 && w.api().pending.length === 0, "worker sale synced");
    const saleDoc = [...server.docs.entries()].find(([k, v]) => k.startsWith("sales/") && v.row?.ref === ref)![1].row!;
    assert.equal(saleDoc.by, "w1");
    assert.equal(saleDoc.shopId, "shop-main");
    const productDoc = server.row("products", "p1")!;
    assert.equal(productDoc.sellPrice, 20, "the worker's sale only moved stock");
    // signing out with nothing pending removes his copy from the device
    const out = await act(async () => w.api().signOut());
    void out;
    assert.equal(localStorage.getItem("tahiro.sync.v2.w1"), null);
  } finally {
    await act(async () => w.root.unmount());
    desk.detach();
  }
});

test("a second shop: its own sales, and a shared catalogue copies products with their own stock", async () => {
  const { server, desk } = await seededServer();
  const { root, api } = await mount(server, OWNER);
  try {
    await until(() => api()?.status === "online", "online");
    let id: string | null = null;
    await act(async () => { id = api().addShop({ name: "فرع 2", catalogOf: "shop-main" }); });
    assert.ok(id);
    await act(async () => { api().setShopId(id!); });
    await until(() => api().snap?.shop.id === id, "switched");
    const copies = api().snap!.products;
    assert.equal(copies.length, 3, "the shared catalogue arrived");
    assert.ok(copies.every((p) => p.stock === 0), "with this shop's own stock");
    // a price change in the second shop reaches the first; stock stays apart
    const copy = copies.find((p) => p.name === "p1")!;
    await act(async () => { api().upsert("products", { ...copy, sellPrice: 22 }); });
    await until(() => server.row("products", "p1")!.sellPrice === 22, "the price is shared");
    assert.equal(server.row("products", "p1")!.stock, 10, "…but not the stock");
    await act(async () => {
      api().recordPurchase({ lines: [{ ...lineFrom(api().snap!.products.find((p) => p.name === "p1")!, { qty: 4, price: 12 }) }], discount: 0, supplierId: null, supplierName: null, paidCash: 48, paidBank: 0 });
    });
    await until(() => server.row("products", copy.id)!.stock === 4, "the branch's stock");
    assert.equal(server.row("products", "p1")!.stock, 10);
    assert.equal(api().snap!.purchases.length, 1);
    await act(async () => { api().setShopId("shop-main"); });
    await until(() => api().snap?.shop.id === "shop-main", "back to the first shop");
    assert.equal(api().snap!.purchases.length, 0, "each shop sees its own purchases");
    assert.ok(server.sf(id!).items[copy.id], "the branch has its own public storefront");
  } finally {
    await act(async () => root.unmount());
    desk.detach();
  }
});

test("an account whose e-mail is not confirmed never opens the cloud data", async () => {
  let opened = 0;
  const server = new FakeServer();
  const remote = () => { opened++; return server.remote(); };
  let api: StoreApi | null = null;
  const Probe = () => { api = useStore(); return null; };
  const root = createRoot(document.getElementById("root")!);
  const render = (verified: boolean) => act(async () => {
    root.render(
      <AuthContext.Provider value={authFor({ ...OWNER, verified })}>
        <StoreProvider remote={remote}><Probe /></StoreProvider>
      </AuthContext.Provider>,
    );
  });
  try {
    await render(false);
    await wait(120);
    assert.equal(opened, 0, "no connection before the e-mail is confirmed");
    assert.equal(api!.snap, null, "no shop data on screen");
    await render(true); // the owner tapped the link
    await until(() => opened === 1, "connects once confirmed");
  } finally {
    await act(async () => root.unmount());
  }
});

test("a worker account without an active member document opens nothing", async () => {
  let opened = 0;
  const server = new FakeServer();
  const remote = () => { opened++; return server.remote(); };
  let api: StoreApi | null = null;
  const Probe = () => { api = useStore(); return null; };
  const root = createRoot(document.getElementById("root")!);
  const stopped: Member = { uid: "w9", shopId: "shop-main", staffId: "s", username: "x", name: "x", role: "cashier", perms: CASHIER_PERMS, active: false, createdAt: "", updatedAt: "" };
  try {
    await act(async () => {
      root.render(
        <AuthContext.Provider value={authFor({ uid: "w9", email: "x.main@staff.x", verified: false, worker: true })}>
          <StoreProvider remote={remote} memberSource={(_u, ok) => { queueMicrotask(() => ok(stopped)); return () => undefined; }}><Probe /></StoreProvider>
        </AuthContext.Provider>,
      );
    });
    await wait(120);
    assert.equal(opened, 0);
    assert.equal(api!.memberState, "inactive");
  } finally {
    await act(async () => root.unmount());
  }
});
