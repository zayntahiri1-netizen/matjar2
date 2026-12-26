/**
 * Regression tests for the sync engine shared by the website, the Android app
 * and the desktop program. Run: npm test
 *
 * Each "device" is a real SyncEngine with its own localStorage journal and
 * IndexedDB copy; all devices talk to one in-memory server (tests/fake-remote.ts).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Snapshot, SyncOp } from "../src/lib/types";
import { SyncEngine, type SavedState } from "../src/lib/sync/engine";
import { emptyJournal, type SyncJournal } from "../src/lib/sync/core";
import { buildEmptySnapshot, buildSeedSnapshot } from "../src/lib/seed";
import { OPEN_CATEGORY_ID } from "../src/lib/metrics";
import { FakeServer } from "./fake-remote";

const settle = async (rounds = 6) => {
  for (let i = 0; i < rounds; i++) await new Promise((r) => setTimeout(r, 5));
};

let n = 0;
const id = (p: string) => `${p}-${++n}`;

function fixture(): Snapshot {
  const s = buildEmptySnapshot({ name: "متجر الاختبار" });
  const at = new Date().toISOString();
  s.categories.push({ id: "cat-1", shopId: s.shop.id, name: "بقالة", emoji: "🛒", color: "#f59e0b", updatedAt: at });
  s.categories.push({ id: OPEN_CATEGORY_ID, shopId: s.shop.id, name: "Open", emoji: "💵", color: "#f59e0b", updatedAt: at });
  const product = (pid: string, stock: number, extra: Partial<Snapshot["products"][number]> = {}) => ({
    id: pid, shopId: s.shop.id, name: `منتج ${pid}`, code: null, barcode: null, sku: null, categoryId: "cat-1",
    baseUnit: "piece", conversions: [], stock, purchasedQty: stock, costPrice: 12, sellPrice: 20, wholesalePrice: 18,
    minStock: 1, trackExpiry: false, expiryDate: null, trackSerial: false, serials: [], variants: [], emoji: "🥫",
    color: "#0ea5a4", active: true, updatedAt: at, ...extra,
  });
  s.products.push(product("p1", 10), product("p2", 5), product("p-open", 0, { categoryId: OPEN_CATEGORY_ID, sellPrice: 0 }));
  s.customers.push({ id: "k1", shopId: s.shop.id, name: "زبون", code: null, phone: null, creditLimit: 1000, balance: 0, note: null, createdAt: at, updatedAt: at });
  return s;
}

class Device {
  journal: SyncJournal = emptyJournal();
  saved: SavedState | null = null;
  online = true;
  engine: SyncEngine;
  snap: Snapshot | null = null;

  constructor(public name: string, public server: FakeServer, from?: Device, opts: { saveDelay?: number } = {}) {
    if (from) {
      this.journal = JSON.parse(JSON.stringify(from.journal));
      this.saved = from.saved ? JSON.parse(JSON.stringify(from.saved)) : null;
    }
    this.engine = new SyncEngine(
      {
        onSnapshot: (s) => { this.snap = s; },
        onJournal: () => undefined,
        onStatus: () => undefined,
        saveJournal: (j) => { this.journal = JSON.parse(JSON.stringify(j)); },
        saveState: (s) => { this.saved = JSON.parse(JSON.stringify(s)); },
      },
      { device: () => this.name, newBatchId: () => id(`bat-${this.name}`), online: () => this.online, saveDelay: opts.saveDelay ?? 0, reconcileDelay: 0, retryDelay: 5 },
    );
  }

  async boot() {
    this.engine.loadLocal("owner", this.saved, this.journal);
    await this.engine.attach(this.server.remote());
    await settle();
  }

  /** what the app does on "kill": nothing more is saved, listeners vanish */
  kill() {
    this.engine.detach();
  }

  product(pid: string) {
    return this.snap!.products.find((p) => p.id === pid)!;
  }

  /** Mirrors StoreProvider.recordSale: sale + item + stock (+ customer debt for credit). */
  sell(pid: string, qty: number, credit?: { customerId: string; amount: number }) {
    const s = this.engine.snap!;
    const at = new Date().toISOString();
    const saleId = id("sal");
    const sale = { id: saleId, shopId: s.shop.id, ref: `INV-${saleId}`, customerId: credit?.customerId ?? null, customerName: null, staffId: null, staffName: null, subtotal: 20 * qty, discount: 0, tax: 0, total: 20 * qty, paidCash: credit ? 0 : 20 * qty, paidCard: 0, paidCredit: credit?.amount ?? 0, currency: "MAD", status: credit ? "credit" : "paid", note: null, device: this.name, tabLabel: null, createdAt: at, updatedAt: at };
    const item = { id: id("sit"), shopId: s.shop.id, saleId, productId: pid, name: pid, qty, displayQty: qty, unit: "piece", factor: 1, price: 20, cost: 12, discount: 0, total: 20 * qty, variant: null, serial: null, updatedAt: at };
    const products = s.products.map((p) => (p.id === pid ? { ...p, stock: p.stock - qty, updatedAt: at } : p));
    const customers = credit ? s.customers.map((c) => (c.id === credit.customerId ? { ...c, balance: c.balance + credit.amount, updatedAt: at } : c)) : s.customers;
    this.engine.setLocal({ ...s, products, customers, sales: [sale, ...s.sales], saleItems: [item, ...s.saleItems] });
    const q = (entity: SyncOp["entity"], data: Record<string, unknown>) => this.engine.queue({ id: String(data.id), entity, action: "upsert", data, at, device: this.name });
    q("sales", sale);
    q("saleItems", item);
    for (const p of products) q("products", p as unknown as Record<string, unknown>); // like voidSale: unchanged rows must cost nothing
    if (credit) q("customers", customers.find((c) => c.id === credit.customerId) as unknown as Record<string, unknown>);
  }

  pay(customerId: string, amount: number) {
    const s = this.engine.snap!;
    const at = new Date().toISOString();
    const customers = s.customers.map((c) => (c.id === customerId ? { ...c, balance: c.balance - amount, updatedAt: at } : c));
    this.engine.setLocal({ ...s, customers });
    this.engine.queue({ id: customerId, entity: "customers", action: "upsert", data: customers.find((c) => c.id === customerId) as unknown as Record<string, unknown>, at, device: this.name });
  }

  edit(pid: string, patch: Record<string, unknown>) {
    const s = this.engine.snap!;
    const at = new Date().toISOString();
    const products = s.products.map((p) => (p.id === pid ? { ...p, ...patch, updatedAt: at } : p));
    this.engine.setLocal({ ...s, products });
    this.engine.queue({ id: pid, entity: "products", action: "upsert", data: products.find((p) => p.id === pid) as unknown as Record<string, unknown>, at, device: this.name });
  }

  removeCustomer(cid: string) {
    const s = this.engine.snap!;
    const at = new Date().toISOString();
    this.engine.setLocal({ ...s, customers: s.customers.filter((c) => c.id !== cid) });
    this.engine.queue({ id: cid, entity: "customers", action: "delete", data: { id: cid }, at, device: this.name });
  }
}

async function shopWithTwoDevices() {
  const server = new FakeServer();
  const a = new Device("phone", server);
  await a.boot();
  assert.equal(a.engine.status.setup, "choose", "an empty cloud store asks how to start");
  await a.engine.setupStore("empty", fixture());
  await settle(10);
  const b = new Device("desktop", server);
  await b.boot();
  await settle(10);
  assert.equal(b.product("p1").stock, 10);
  return { server, a, b };
}

test("two devices selling the same product at the same moment both count", async () => {
  const { server, a, b } = await shopWithTwoDevices();
  a.sell("p1", 2); // both start from stock 10, before either hears from the other
  b.sell("p1", 3);
  await settle(12);
  assert.equal(server.row("products", "p1")!.stock, 5);
  assert.equal(a.product("p1").stock, 5);
  assert.equal(b.product("p1").stock, 5);
  assert.equal(a.snap!.sales.length, 2);
  assert.equal(b.snap!.saleItems.length, 2);
});

test("a device that is offline keeps selling and merges correctly when it is back", async () => {
  const { server, a, b } = await shopWithTwoDevices();
  a.online = false;
  a.sell("p1", 2);
  a.sell("p1", 1);
  const outbox = a.engine.journal.outbox.filter((o) => o.entity === "products");
  assert.equal(outbox.length, 1, "two sales of one product → one pending row");
  assert.deepEqual(outbox[0].inc, { stock: -3, purchasedQty: 0 });
  b.sell("p1", 4); // the other device keeps working online
  await settle(10);
  assert.equal(server.row("products", "p1")!.stock, 6);
  assert.equal(a.product("p1").stock, 3, "offline screen = server 6 + own unsent −3");
  a.online = true;
  a.engine.setOnline(true);
  await settle(12);
  assert.equal(server.row("products", "p1")!.stock, 3);
  assert.equal(b.product("p1").stock, 3);
  assert.equal(server.docs.size > 0 && [...server.docs.keys()].filter((k) => k.startsWith("sales/")).length, 3);
});

test("credit sale and a payment on two devices at once both reach the customer's debt", async () => {
  const { server, a, b } = await shopWithTwoDevices();
  a.sell("p1", 1, { customerId: "k1", amount: 30 });
  b.pay("k1", 10);
  await settle(12);
  assert.equal(server.row("customers", "k1")!.balance, 20);
  assert.equal(a.snap!.customers.find((c) => c.id === "k1")!.balance, 20);
  assert.equal(b.snap!.customers.find((c) => c.id === "k1")!.balance, 20);
});

test("a batch that reached the server just before the app was killed is never applied twice", async () => {
  const { server, a } = await shopWithTwoDevices();
  server.dropNextAck = true;
  a.sell("p1", 2);
  await settle(8);
  assert.equal(server.row("products", "p1")!.stock, 8, "server applied it");
  assert.equal(a.engine.journal.inflight.length, 1, "…but the phone never heard back");
  a.kill();
  const a2 = new Device("phone", server, a);
  await a2.boot();
  await settle(12);
  assert.equal(server.row("products", "p1")!.stock, 8, "the replay was refused by its receipt");
  assert.equal(a2.engine.journal.inflight.length, 0);
  assert.equal(a2.engine.journal.outbox.length, 0);
  assert.equal(a2.product("p1").stock, 8);
});

test("a batch that never reached the server is sent exactly once after a restart", async () => {
  const { server, a } = await shopWithTwoDevices();
  server.setOnline(false);
  a.sell("p1", 2);
  await settle(6);
  a.kill();
  const a2 = new Device("phone", server, a);
  a2.engine.loadLocal("owner", a2.saved, a2.journal);
  assert.equal(a2.engine.snap!.products.find((p) => p.id === "p1")!.stock, 8, "restored copy shows the sale while offline");
  server.setOnline(true); // the killed page's request and the restarted app's resend race
  await a2.engine.attach(server.remote());
  await settle(14);
  assert.equal(server.row("products", "p1")!.stock, 8);
  assert.equal([...server.docs.keys()].filter((k) => k.startsWith("sales/")).length, 1);
});

test("the saved copy is rebuilt from the journal when its last save was lost", async () => {
  const server = new FakeServer();
  const a = new Device("phone", server, undefined, { saveDelay: 0 });
  await a.boot();
  await a.engine.setupStore("empty", fixture());
  await settle(10);
  a.engine.saveNow();
  const savedBefore = JSON.parse(JSON.stringify(a.saved));
  a.online = false;
  a.sell("p2", 1);
  a.kill();
  a.saved = savedBefore; // IndexedDB write lost, localStorage journal survived
  const a2 = new Device("phone", server, a);
  a2.online = false;
  a2.engine.loadLocal("owner", a2.saved, a2.journal);
  assert.equal(a2.engine.snap!.products.find((p) => p.id === "p2")!.stock, 4);
  assert.equal(a2.engine.snap!.sales.length, 1);
  a2.online = true;
  await a2.engine.attach(server.remote());
  await settle(12);
  assert.equal(server.row("products", "p2")!.stock, 4);
});

test("rows that did not change are not sent at all", async () => {
  const { a } = await shopWithTwoDevices();
  a.online = false;
  a.sell("p1", 1);
  const products = a.engine.journal.outbox.filter((o) => o.entity === "products");
  assert.deepEqual(products.map((o) => o.id), ["p1"], "p2 and the open item were re-queued unchanged and skipped");
});

test("restoring a backup makes every device equal to it (absolute values, removed rows)", async () => {
  const { server, a, b } = await shopWithTwoDevices();
  b.sell("p1", 4);
  await settle(10);
  const backup = fixture();
  backup.products = backup.products.map((p) => (p.id === "p1" ? { ...p, stock: 50 } : p));
  backup.customers = [];
  a.engine.replaceAll(backup);
  await settle(14);
  assert.equal(server.row("products", "p1")!.stock, 50);
  assert.equal(server.row("customers", "k1"), null, "tombstone");
  assert.equal(b.product("p1").stock, 50);
  assert.equal(b.snap!.customers.length, 0);
  assert.equal(b.snap!.sales.length, 0, "the sale made after the backup is gone too");
});

test("a deleted row disappears on every device", async () => {
  const { a, b } = await shopWithTwoDevices();
  a.removeCustomer("k1");
  await settle(10);
  assert.equal(b.snap!.customers.length, 0);
});

test("restarting downloads only what changed since the last session", async () => {
  const server = new FakeServer();
  const a = new Device("phone", server);
  await a.boot();
  await a.engine.setupStore("demo", buildSeedSnapshot());
  await settle(30);
  const b = new Device("desktop", server);
  await b.boot();
  await settle(20);
  const total = [...server.docs.keys()].length;
  assert.ok(total > 2000, "demo shop has thousands of rows");
  server.tick(60_000); // a normal day goes on…
  a.sell(a.snap!.products[0].id, 1);
  await settle(10); // …and the desktop follows it live (its cursor moves forward)
  b.engine.saveNow();
  b.kill();
  server.tick(60_000); // the desktop stays closed for a minute
  a.sell(a.snap!.products[0].id, 1);
  await settle(10);
  const before = server.reads;
  const b2 = new Device("desktop", server, b);
  await b2.boot();
  await settle(12);
  const used = server.reads - before;
  // only the rows changed while it was closed + a 2 s safety overlap at each list's cursor
  // (here: the last demo-seed batch, written within 2 s of the end of the seed)
  assert.ok(used < total / 8, `restart read ${used} docs instead of ${total}`);
  assert.equal(b2.snap!.sales.length, a.snap!.sales.length);
  assert.equal(b2.snap!.products[0].stock, a.snap!.products[0].stock);
});

test("only one of two devices opened on an empty store seeds it", async () => {
  const server = new FakeServer();
  const a = new Device("phone", server);
  const b = new Device("desktop", server);
  await Promise.all([a.boot(), b.boot()]);
  assert.equal(a.engine.status.setup, "choose");
  assert.equal(b.engine.status.setup, "choose");
  await Promise.all([a.engine.setupStore("empty", fixture()), b.engine.setupStore("demo", buildSeedSnapshot())]);
  await settle(30);
  const products = [...server.docs.keys()].filter((k) => k.startsWith("products/")).length;
  assert.ok(products === 3 || products > 20, "one seed only, never a mix");
  assert.equal(a.snap!.products.length, b.snap!.products.length);
});

test("the public storefront gets customer-safe data only and follows stock", async () => {
  const { server, a } = await shopWithTwoDevices();
  await settle(10);
  const sf = server.storefront;
  assert.ok(sf.items.p1, "active product published");
  assert.equal(sf.items["p-open"], undefined, "open-amount items stay private");
  assert.equal(sf.categories[OPEN_CATEGORY_ID], undefined);
  assert.equal(sf.items.p1.price, 20);
  assert.equal(sf.items.p1.inStock, true);
  for (const field of ["costPrice", "stock", "purchasedQty", "wholesalePrice", "minStock"]) {
    assert.equal((sf.items.p1 as Record<string, unknown>)[field], undefined, `${field} must not be public`);
  }
  assert.equal(sf.shop?.name, "متجر الاختبار");
  a.sell("p2", 5);
  await settle(10);
  assert.equal(server.storefront.items.p2.inStock, false, "sold out → shown as unavailable");
  a.edit("p1", { active: false });
  await settle(10);
  assert.equal(server.storefront.items.p1, undefined, "inactive → removed from the storefront");
});
