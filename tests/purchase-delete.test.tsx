/**
 * Deleting a purchase (store.deletePurchase): stock, average cost, supplier debt, the overpayment
 * and the cloud documents come back to what they were before it; only the owner may delete.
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
import { buildEmptySnapshot } from "../src/lib/seed";
import { CASHIER_PERMS } from "../src/lib/seed-perms";
import { lineFrom } from "../src/lib/cart";
import { workerEmail } from "../src/lib/workers";
import { type Entity, type Lists, type Member } from "../src/lib/types";
import type { Scope } from "../src/lib/sync/remote";

const dom = new JSDOM("<!doctype html><html><body><div id='root'></div></body></html>", { url: "https://matjar1-a6721.web.app/purchases" });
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
  s.categories.push({ id: "cat-2", shopId, name: "ألبان", emoji: "🥛", color: "#0ea5e9", updatedAt: at });
  for (const [id, stock] of [["p1", 10], ["p2", 7]] as const) {
    s.products.push({ id, shopId, name: id, code: "101", barcode: null, sku: null, categoryId: "cat-1", baseUnit: "piece", conversions: [], stock, purchasedQty: stock, costPrice: 12, sellPrice: 20, wholesalePrice: 18, minStock: 1, trackExpiry: false, expiryDate: null, trackSerial: false, serials: [], variants: [], emoji: "🥫", color: "#0ea5a4", active: true, updatedAt: at });
  }
  s.suppliers.push({ id: "f1", shopId, name: "مورد", code: null, phone: null, balance: 0, note: null, createdAt: at, updatedAt: at });
  return s;
}

type AuthCalls = { signIn: string[]; signOut: number };
const authFor = (user: AuthUser | null, calls: AuthCalls = { signIn: [], signOut: 0 }): AuthApi => ({
  ready: true, user,
  signIn: async (email: string) => { calls.signIn.push(email); },
  signInWorker: async () => undefined,
  // the seller "ali" has the password "ali-pass"; the owner's is "owner-pass"
  checkLogin: async (email: string, password: string) => {
    if (email === workerEmail("ali") && password === "ali-pass") return "w1";
    if (email === "owner@example.com" && password === "owner-pass") return "owner";
    throw Object.assign(new Error("wrong"), { code: "auth/invalid-credential" });
  },
  changePassword: async () => undefined,
  confirmOwnerPassword: async () => undefined,
  signUp: async () => undefined, resetPassword: async () => undefined, signOut: async () => { calls.signOut++; },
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

async function mount(server: FakeServer, user: AuthUser, member?: Member, calls?: AuthCalls) {
  let api: StoreApi | null = null;
  const Probe = () => { api = useStore(); return null; };
  const root = createRoot(document.getElementById("root")!);
  const remote = (scope?: (e: Entity) => Scope | null) => server.remote(scope, user.uid);
  const memberSource = (_uid: string, ok: (m: Member | null) => void) => { queueMicrotask(() => ok(member ?? null)); return () => undefined; };
  await act(async () => {
    root.render(
      <AuthContext.Provider value={authFor(user, calls)}>
        <StoreProvider remote={remote} memberSource={memberSource}><Probe /></StoreProvider>
      </AuthContext.Provider>,
    );
  });
  return { root, api: () => api! };
}


const totalStock = (api: () => StoreApi, id: string) => api().snap!.products.find((p) => p.id === id)!;

test("deleting a purchase on credit puts the stock, the average cost and the supplier's debt back", async () => {
  const { server, desk } = await seededServer();
  const { root, api } = await mount(server, OWNER);
  try {
    await until(() => api()?.status === "online", "online");
    const p1 = totalStock(api, "p1");
    await act(async () => {
      assert.ok(api().recordPurchase({ lines: [lineFrom(p1, { qty: 5, price: 20 })], discount: 0, supplierId: "f1", supplierName: "مورد", paidCash: 0, paidBank: 0 }));
    });
    await until(() => api().pending.length === 0, "purchase synced");
    const pur = api().snap!.purchases[0];
    assert.equal(totalStock(api, "p1").stock, 15);
    assert.ok(Math.abs(totalStock(api, "p1").costPrice - (10 * 12 + 100) / 15) < 1e-6, "weighted average cost");
    assert.equal(api().snap!.suppliers.find((s) => s.id === "f1")!.balance, 100);
    let res = null as ReturnType<StoreApi["deletePurchase"]>;
    await act(async () => { res = api().deletePurchase(pur.id, "أُدخل مرتين"); });
    assert.deepEqual(res, { ref: pur.ref, negative: [] });
    assert.equal(totalStock(api, "p1").stock, 10, "the goods left the stock");
    assert.equal(totalStock(api, "p1").costPrice, 12, "the cost is what it was");
    assert.equal(totalStock(api, "p1").purchasedQty, 10);
    assert.equal(api().snap!.suppliers.find((s) => s.id === "f1")!.balance, 0, "no debt any more");
    assert.equal(api().snap!.purchases.length, 0);
    assert.equal(api().snap!.purchaseItems.length, 0);
    await until(() => api().pending.length === 0, "deletion synced");
    assert.equal(server.row("purchases", pur.id), null, "gone from the cloud");
    assert.equal([...server.docs.values()].filter((d) => d.row?.purchaseId === pur.id).length, 0, "its lines too");
    assert.equal(server.row("products", "p1")!.stock, 10);
    assert.equal(server.row("suppliers", "f1")!.balance, 0);
    const log = api().snap!.audit.find((a) => a.action === "delete" && a.entity === "purchases");
    assert.ok(String(log?.summary ?? "").includes(pur.ref) && String(log?.summary ?? "").includes("أُدخل مرتين"), "the log says what and why");
  } finally {
    await act(async () => root.unmount());
    desk.detach();
  }
});

test("an overpayment recorded with the purchase is undone with it; sold goods leave a negative stock", async () => {
  const { server, desk } = await seededServer();
  const { root, api } = await mount(server, OWNER);
  try {
    await until(() => api()?.status === "online", "online");
    const p2 = totalStock(api, "p2");
    // an old debt of 50, then a purchase of 30 paid 60 in cash: 30 pays the old debt
    await act(async () => { assert.ok(api().recordPurchase({ lines: [lineFrom(p2, { qty: 4, price: 12.5 })], discount: 0, supplierId: "f1", supplierName: "مورد", paidCash: 0, paidBank: 0 })); });
    await act(async () => { assert.ok(api().recordPurchase({ lines: [lineFrom(p2, { qty: 3, price: 10 })], discount: 0, supplierId: "f1", supplierName: "مورد", paidCash: 60, paidBank: 0 })); });
    await until(() => api().pending.length === 0, "synced");
    assert.equal(api().snap!.suppliers.find((s) => s.id === "f1")!.balance, 20, "50 − 30 paid above the invoice");
    const second = [...api().snap!.purchases].sort((a, b) => (a.ref < b.ref ? 1 : -1))[0];
    const pay = api().snap!.payments.find((x) => (x as { ref?: string }).ref === second.ref)!;
    assert.ok(pay, "the overpayment line");
    // the goods of both purchases are sold, and more: 7 + 7 = 14 in stock, 13 sold
    await act(async () => {
      assert.ok(api().recordSale({ lines: [lineFrom(totalStock(api, "p2"), { qty: 13 })], discount: 0, discountIsPct: false, customerId: null, customerName: null, received: 260, card: 0 }));
    });
    assert.equal(totalStock(api, "p2").stock, 1);
    let res = null as ReturnType<StoreApi["deletePurchase"]>;
    await act(async () => { res = api().deletePurchase(second.id, ""); });
    assert.deepEqual(res?.negative, ["p2"], "part of it was sold: the stock goes below zero");
    assert.equal(totalStock(api, "p2").stock, -2);
    assert.equal(api().snap!.suppliers.find((s) => s.id === "f1")!.balance, 50, "the old debt is back: the overpayment is undone");
    assert.equal(api().snap!.payments.some((x) => x.id === pay.id), false);
    await until(() => api().pending.length === 0, "synced");
    assert.equal(server.row("payments", pay.id), null);
  } finally {
    await act(async () => root.unmount());
    desk.detach();
  }
});

test("a seller without 'delete purchases' cannot delete a purchase, even his own", async () => {
  const { server, desk } = await seededServer();
  const owner = await mount(server, OWNER);
  await until(() => server.row("shops", "shop-main")?.shopId === "shop-main", "shop migrated by the owner");
  await act(async () => owner.root.unmount());
  const member: Member = {
    uid: "w1", shopId: "shop-main", staffId: "stf-w1", username: "ali", name: "علي", role: "cashier",
    perms: { ...CASHIER_PERMS, canPurchase: true, canManageStock: true }, active: true, createdAt: "", updatedAt: "",
  };
  const w = await mount(server, { uid: "w1", email: "ali.main@staff.x", verified: false, worker: true }, member);
  try {
    await until(() => w.api()?.status === "online", "worker online");
    const p1 = totalStock(w.api, "p1");
    await act(async () => { assert.ok(w.api().recordPurchase({ lines: [lineFrom(p1, { qty: 1, price: 12 })], discount: 0, supplierId: "f1", supplierName: "مورد", paidCash: 12, paidBank: 0 })); });
    const purId = w.api().snap!.purchases[0].id;
    await act(async () => { assert.equal(w.api().deletePurchase(purId, "x"), null); });
    assert.ok(w.api().snap!.purchases.some((p) => p.id === purId), "still there");
    assert.equal(totalStock(w.api, "p1").stock, 11);
  } finally {
    await act(async () => w.root.unmount());
    desk.detach();
  }
});
