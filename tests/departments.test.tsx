/**
 * Departments in purchases, moving products between departments, and switching accounts inside
 * the app — through the real StoreProvider wired to the in-memory server.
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
import { departmentNameProblem, invoiceDepartment, lineDepartment, purchasesByDepartment, startDepartment } from "../src/lib/departments";
import { OPEN_CATEGORY_ID, rangeFor } from "../src/lib/metrics";
import { workerEmail } from "../src/lib/workers";
import { MIXED_DEPARTMENTS, type Entity, type Lists, type Member, type Purchase, type PurchaseItem } from "../src/lib/types";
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

/* ─────────────────────────── the rules, on their own ─────────────────────────── */

test("a line's department: its product's own, the one chosen, and when the product moves", () => {
  const dairy = { categoryId: "cat-2" };
  const open = { categoryId: OPEN_CATEGORY_ID };
  assert.deepEqual(lineDepartment({}, dairy), { dept: "cat-2", move: false }, "unset: the product's own");
  assert.deepEqual(lineDepartment({ categoryId: "cat-1" }, dairy), { dept: "cat-1", move: true }, "another one chosen: it moves");
  assert.deepEqual(lineDepartment({ categoryId: "cat-1" }, open), { dept: "cat-1", move: false }, "an open item stays with the open items");
  assert.deepEqual(lineDepartment({ categoryId: "cat-1" }, { categoryId: null }), { dept: "cat-1", move: true }, "a product without one gets it");
  assert.deepEqual(lineDepartment({ categoryId: null }, dairy), { dept: null, move: false }, "no department is never a move");
  assert.equal(startDepartment(dairy, "cat-1"), undefined, "a product keeps its own department");
  assert.equal(startDepartment(open, "cat-1"), "cat-1", "an open item follows the invoice");
  assert.equal(startDepartment(open, MIXED_DEPARTMENTS), undefined, "mixed: chosen line by line");
  assert.equal(invoiceDepartment(["cat-1", "cat-1", null]), "cat-1");
  assert.equal(invoiceDepartment(["cat-1", "cat-2"]), MIXED_DEPARTMENTS);
  assert.equal(invoiceDepartment([null, undefined]), null);
  assert.equal(departmentNameProblem("  ", []), "dept.err.empty");
  assert.equal(departmentNameProblem("ألبان ", [{ id: "a", name: "ألبان" }]), "dept.err.taken");
  assert.equal(departmentNameProblem("ألبان", [{ id: "a", name: "ألبان" }], "a"), "", "its own name is fine");
});

test("purchases per department: a mixed invoice is split by its lines, after its discount", () => {
  const at = new Date().toISOString();
  const purchases = [
    { id: "pu1", total: 50, status: "credit", createdAt: at },
    { id: "pu2", total: 10, status: "void", createdAt: at },
  ] as unknown as Purchase[];
  const purchaseItems = [
    { id: "i1", purchaseId: "pu1", productId: "p1", total: 24, categoryId: "cat-1" },
    { id: "i2", purchaseId: "pu1", productId: "x", total: 30, categoryId: "cat-2" },
    { id: "i3", purchaseId: "pu1", productId: "p2", total: 6 }, // an older line: its product's department
    { id: "i4", purchaseId: "pu2", productId: "p1", total: 10, categoryId: "cat-1" },
  ] as unknown as PurchaseItem[];
  const m = purchasesByDepartment({ purchases, purchaseItems, products: [{ id: "p2", categoryId: "cat-2" }] }, rangeFor("today"));
  // 60 of lines for an invoice of 50: each part shrinks in proportion, and the parts add up to 50
  assert.equal(m.get("cat-1"), 20);
  assert.equal(m.get("cat-2"), 30);
  assert.equal([...m.values()].reduce((a, b) => a + b, 0), 50);
});

/* ─────────────────────────── in the app ─────────────────────────── */

test("a purchase for one department: open items count there, products keep theirs, the invoice is mixed", async () => {
  const { server, desk } = await seededServer();
  const { root, api } = await mount(server, OWNER);
  try {
    await until(() => api()?.status === "online", "online");
    const p1 = api().snap!.products.find((p) => p.id === "p1")!;
    let open = null as ReturnType<StoreApi["openProduct"]>;
    await act(async () => { open = api().openProduct({ name: "شراء حر", unit: "piece", costPrice: 30, sellPrice: 35, kind: "purchase" }); });
    assert.ok(open);
    const freeProduct = open!;
    await act(async () => {
      const r = api().recordPurchase({
        lines: [
          { ...lineFrom(p1, { qty: 2, price: 12 }), categoryId: startDepartment(p1, "cat-2") },
          { ...lineFrom(freeProduct, { qty: 1, price: 30 }), categoryId: startDepartment(freeProduct, "cat-2") },
        ],
        discount: 0, supplierId: "f1", supplierName: "مورد", paidCash: 54, paidBank: 0,
      });
      assert.ok(r);
    });
    await until(() => api().pending.length === 0, "synced");
    const pur = api().snap!.purchases[0];
    assert.equal(pur.categoryId, MIXED_DEPARTMENTS, "its lines are in two departments");
    const items = api().snap!.purchaseItems.filter((i) => i.purchaseId === pur.id);
    assert.deepEqual(items.map((i) => i.categoryId).sort(), ["cat-1", "cat-2"]);
    assert.equal(server.row("products", "p1")!.categoryId, "cat-1", "a catalogue product keeps its department");
    assert.ok(String(server.row("products", freeProduct.id)!.categoryId).startsWith(OPEN_CATEGORY_ID), "the open item stays with the open items");
    const doc = [...server.docs.values()].find((d) => d.row?.purchaseId === pur.id && d.row?.productId === freeProduct.id)!.row!;
    assert.equal(doc.categoryId, "cat-2", "the cloud keeps the department of each line");
  } finally {
    await act(async () => root.unmount());
    desk.detach();
  }
});

test("a mixed purchase moves the product given another department; moving sends only the department", async () => {
  const { server, desk } = await seededServer();
  const { root, api } = await mount(server, OWNER);
  try {
    await until(() => api()?.status === "online", "online");
    const p2 = api().snap!.products.find((p) => p.id === "p2")!;
    await act(async () => {
      assert.ok(api().recordPurchase({
        lines: [{ ...lineFrom(p2, { qty: 3, price: 11 }), categoryId: "cat-2" }],
        discount: 0, supplierId: "f1", supplierName: "مورد", paidCash: 33, paidBank: 0,
      }));
    });
    await until(() => server.row("products", "p2")?.categoryId === "cat-2" && api().pending.length === 0, "p2 moved with its purchase");
    assert.equal(server.row("products", "p2")!.stock, 10, "and its stock went up");
    assert.equal(api().snap!.purchases[0].categoryId, "cat-2");

    // moving a product: only its department travels, so a sale made meanwhile elsewhere is kept
    server.setOnline(false);
    let moved = 0;
    await act(async () => { moved = api().moveToCategory(["p1"], "cat-2", "test"); });
    assert.equal(moved, 1);
    const op = api().pending.find((o) => o.entity === "products" && o.id === "p1")!;
    assert.equal(op.merge, true);
    assert.deepEqual(Object.keys(op.data).sort(), ["categoryId", "id", "shopId", "updatedAt"]);
    await act(async () => { assert.equal(api().moveToCategory(["p1"], "cat-2"), 0, "already there"); });
    server.setOnline(true);
    await until(() => server.row("products", "p1")?.categoryId === "cat-2" && api().pending.length === 0, "p1 moved");
    assert.equal(server.row("products", "p1")!.stock, 10, "its stock untouched");
  } finally {
    await act(async () => root.unmount());
    desk.detach();
  }
});

test("a seller who may buy but not edit the stock records the department without moving products", async () => {
  const { server, desk } = await seededServer();
  const owner = await mount(server, OWNER);
  await until(() => server.row("shops", "shop-main")?.shopId === "shop-main", "shop migrated by the owner");
  await act(async () => owner.root.unmount());
  const member: Member = {
    uid: "w1", shopId: "shop-main", staffId: "stf-w1", username: "ali", name: "علي", role: "cashier",
    perms: { ...CASHIER_PERMS, canPurchase: true, canManageStock: false }, active: true, createdAt: "", updatedAt: "",
  };
  const w = await mount(server, { uid: "w1", email: "ali.main@staff.x", verified: false, worker: true }, member);
  try {
    await until(() => w.api()?.status === "online", "worker online");
    const p2 = w.api().snap!.products.find((p) => p.id === "p2")!;
    await act(async () => {
      assert.ok(w.api().recordPurchase({
        lines: [{ ...lineFrom(p2, { qty: 1, price: 11 }), categoryId: "cat-2" }],
        discount: 0, supplierId: "f1", supplierName: "مورد", paidCash: 11, paidBank: 0,
      }));
    });
    await until(() => w.api().pending.length === 0, "worker purchase synced");
    assert.equal(server.row("products", "p2")!.categoryId, "cat-1", "the product stays where it is");
    assert.equal(server.row("products", "p2")!.stock, 8);
    const line = [...server.docs.values()].find((d) => d.row?.productId === "p2" && d.row?.purchaseId)!.row!;
    assert.equal(line.categoryId, "cat-2", "the line still says what it was bought for");
    await act(async () => { assert.equal(w.api().moveToCategory(["p1"], "cat-2"), 0, "moving needs the stock right"); });
  } finally {
    await act(async () => w.root.unmount());
    desk.detach();
  }
});

test("switching to a seller: a wrong password changes nothing; the right one keeps the owner's work on the device", async () => {
  const { server, desk } = await seededServer();
  const calls: AuthCalls = { signIn: [], signOut: 0 };
  const { root, api } = await mount(server, OWNER, undefined, calls);
  try {
    await until(() => api()?.status === "online", "online");
    // the owner sells something, so his device holds a journal for his account
    await act(async () => {
      assert.ok(api().recordSale({
        lines: [lineFrom(api().snap!.products.find((p) => p.id === "p1")!, { qty: 1 })],
        discount: 0, discountIsPct: false, customerId: null, customerName: null, received: 20, card: 0,
      }));
    });
    await until(() => api().pending.length === 0, "sale synced");
    assert.notEqual(localStorage.getItem("tahiro.sync.v2.owner"), null);
    assert.equal(api().currentStaffId, api().snap!.staff.find((s) => s.role === "owner")?.id, "the owner sells as himself");

    let r = await act(async () => api().switchAccount({ kind: "worker", username: "ali", password: "nope" }));
    assert.deepEqual(r, { ok: false, error: "wk.err.credentials" });
    assert.equal(calls.signIn.length, 0, "nobody was signed in");
    assert.ok(api().snap, "the owner's shop is still open");

    r = await act(async () => api().switchAccount({ kind: "worker", username: " Ali ", password: "ali-pass" }));
    assert.deepEqual(r, { ok: true, unsent: 0 });
    assert.deepEqual(calls.signIn, [workerEmail("ali")], "the seller signs in with the address of his user name");
    assert.equal(calls.signOut, 0, "no sign-out in between");
    assert.notEqual(localStorage.getItem("tahiro.sync.v2.owner"), null, "the owner's journal stays on the device");
  } finally {
    await act(async () => root.unmount());
    desk.detach();
  }
});
