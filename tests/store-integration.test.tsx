/**
 * The real StoreProvider (the same code the website, the Android app and the
 * desktop program run) wired to the in-memory server, next to a second device.
 * Checks that the app's own recordSale / recordPayment / voidSale go through
 * the sync engine correctly. Run: npm test
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { AuthContext, type AuthApi } from "../src/lib/auth";
import { StoreProvider, useStore, type StoreApi } from "../src/lib/store";
import { FakeServer } from "./fake-remote";
import { SyncEngine } from "../src/lib/sync/engine";
import { buildEmptySnapshot } from "../src/lib/seed";
import type { Snapshot } from "../src/lib/types";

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

function shop(): Snapshot {
  const s = buildEmptySnapshot({ name: "متجر" });
  const at = new Date().toISOString();
  s.categories.push({ id: "cat-1", shopId: s.shop.id, name: "بقالة", emoji: "🛒", color: "#f59e0b", updatedAt: at });
  for (const [id, stock] of [["p1", 10], ["p2", 7]] as const) {
    s.products.push({ id, shopId: s.shop.id, name: id, code: "101", barcode: null, sku: null, categoryId: "cat-1", baseUnit: "piece", conversions: [], stock, purchasedQty: stock, costPrice: 12, sellPrice: 20, wholesalePrice: 18, minStock: 1, trackExpiry: false, expiryDate: null, trackSerial: false, serials: [], variants: [], emoji: "🥫", color: "#0ea5a4", active: true, updatedAt: at });
  }
  s.customers.push({ id: "k1", shopId: s.shop.id, name: "زبون", code: null, phone: null, creditLimit: 1000, balance: 0, note: null, createdAt: at, updatedAt: at });
  return s;
}

test("the app's own sale, payment and void go through the cloud correctly", async () => {
  const server = new FakeServer();

  // device 1: the desktop program, seeds the shop
  const desk = new SyncEngine(
    { onSnapshot: () => undefined, onJournal: () => undefined, onStatus: () => undefined, saveJournal: () => undefined, saveState: () => undefined },
    { device: () => "desktop", newBatchId: () => `d-${Math.random()}`, saveDelay: 0, reconcileDelay: 0, retryDelay: 5 },
  );
  desk.loadLocal("owner", null, null);
  await desk.attach(server.remote());
  await desk.setupStore("empty", shop());
  await wait(80);
  assert.equal(server.row("products", "p1")!.stock, 10);

  // device 2: the phone, running the real StoreProvider
  const auth: AuthApi = {
    ready: true, user: { uid: "owner", email: "owner@example.com", verified: true },
    signIn: async () => undefined, signUp: async () => undefined, resetPassword: async () => undefined, signOut: async () => undefined,
    resendConfirmation: async () => undefined, refresh: async () => true,
    inspectEmailCode: async () => ({ operation: "VERIFY_EMAIL", email: null }), applyEmailCode: async () => undefined, setNewPassword: async () => undefined,
  };
  let api: StoreApi | null = null;
  const Probe = () => { api = useStore(); return null; };
  const root = createRoot(document.getElementById("root")!);
  const remote = () => server.remote();
  try {
  await act(async () => {
    root.render(
      <AuthContext.Provider value={auth}>
        <StoreProvider remote={remote}><Probe /></StoreProvider>
      </AuthContext.Provider>,
    );
  });
  await until(() => api?.status === "online", "phone online");
  const phone = () => api!;
  assert.equal(phone().snap!.products.find((p) => p.id === "p1")!.stock, 10);
  // codes were missing on the customer: the phone fills them after the first download (server used to)
  await until(() => Boolean(server.row("customers", "k1")?.code), "recall code assigned");

  // a cash sale on the phone and, at the same moment, a sale of the same item on the desktop
  let ref = "";
  await act(async () => {
    const r = phone().recordSale({
      lines: [{ id: "l1", productId: "p1", name: "p1", unit: "piece", factor: 1, displayQty: 3, price: 20, cost: 12, discount: 0 }],
      discount: 0, discountIsPct: false, customerId: "k1", customerName: "زبون", tax: 0, paidCash: 20, paidCard: 0, paidCredit: 40,
    });
    ref = r!.ref;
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
  await act(async () => { phone().voidSale(saleId, "test"); });
  await until(() => server.row("products", "p1")!.stock === 8 && phone().pending.length === 0, "void restocked");
  assert.equal(server.row("sales", saleId)!.status, "void");
  assert.equal(server.row("customers", "k1")!.balance, 0, "debt removed (25 − 40, floored at 0 by the app)");
  const productWrites = server.writes - writesBefore;
  assert.ok(productWrites <= 6, `void wrote ${productWrites} docs (sale, p1, customer, audit, receipt, storefront)`);
  assert.equal(server.row("products", "p2")!.stock, 7, "p2 untouched");
  } finally {
    await act(async () => root.unmount());
    desk.detach();
  }
});

test("an account whose e-mail is not confirmed never opens the cloud data", async () => {
  let opened = 0;
  const server = new FakeServer();
  const remote = () => { opened++; return server.remote(); };
  const make = (verified: boolean): AuthApi => ({
    ready: true, user: { uid: "owner", email: "owner@example.com", verified },
    signIn: async () => undefined, signUp: async () => undefined, resetPassword: async () => undefined, signOut: async () => undefined,
    resendConfirmation: async () => undefined, refresh: async () => verified,
    inspectEmailCode: async () => ({ operation: "VERIFY_EMAIL", email: null }), applyEmailCode: async () => undefined, setNewPassword: async () => undefined,
  });
  let api: StoreApi | null = null;
  const Probe = () => { api = useStore(); return null; };
  const root = createRoot(document.getElementById("root")!);
  const render = (auth: AuthApi) => act(async () => {
    root.render(
      <AuthContext.Provider value={auth}>
        <StoreProvider remote={remote}><Probe /></StoreProvider>
      </AuthContext.Provider>,
    );
  });
  try {
    await render(make(false));
    await wait(120);
    assert.equal(opened, 0, "no connection before the e-mail is confirmed");
    assert.equal(api!.snap, null, "no shop data on screen");
    await render(make(true)); // the owner tapped the link
    await until(() => opened === 1, "connects once confirmed");
  } finally {
    await act(async () => root.unmount());
  }
});
