/**
 * Regression tests for the sync engine shared by the website, the Android app
 * and the desktop program. Run: npm test
 *
 * Each "device" is a real SyncEngine with its own localStorage journal and
 * IndexedDB copy; all devices talk to one in-memory server (tests/fake-remote.ts).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Lists, SyncOp } from "../src/lib/types";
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

function fixture(): Lists {
  const s = buildEmptySnapshot({ name: "متجر الاختبار" });
  const shopId = s.shops[0].id;
  const at = new Date().toISOString();
  s.categories.push({ id: "cat-1", shopId, name: "بقالة", emoji: "🛒", color: "#f59e0b", updatedAt: at });
  s.categories.push({ id: OPEN_CATEGORY_ID, shopId, name: "Open", emoji: "💵", color: "#f59e0b", updatedAt: at });
  const product = (pid: string, stock: number, extra: Partial<Lists["products"][number]> = {}) => ({
    id: pid, shopId, name: `منتج ${pid}`, code: null, barcode: null, sku: null, categoryId: "cat-1",
    baseUnit: "piece", conversions: [], stock, purchasedQty: stock, costPrice: 12, sellPrice: 20, wholesalePrice: 18,
    minStock: 1, trackExpiry: false, expiryDate: null, trackSerial: false, serials: [], variants: [], emoji: "🥫",
    color: "#0ea5a4", active: true, updatedAt: at, ...extra,
  });
  s.products.push(product("p1", 10), product("p2", 5), product("p-open", 0, { categoryId: OPEN_CATEGORY_ID, sellPrice: 0 }));
  s.customers.push({ id: "k1", shopId, name: "زبون", code: null, phone: null, creditLimit: 1000, balance: 0, note: null, createdAt: at, updatedAt: at });
  return s;
}

class Device {
  journal: SyncJournal = emptyJournal();
  saved: SavedState | null = null;
  online = true;
  engine: SyncEngine;
  snap: Lists | null = null;

  refused: number[] = [];
  constructor(public name: string, public server: FakeServer, from?: Device, opts: { saveDelay?: number; uid?: string; scope?: (e: SyncOp["entity"]) => { field: string; value: string } | null; isolate?: boolean } = {}) {
    this.uid = opts.uid ?? "owner";
    this.scope = opts.scope;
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
        onRefused: (ops) => { this.refused.push(ops.length); },
      },
      {
        device: () => this.name, newBatchId: () => id(`bat-${this.name}`), online: () => this.online, saveDelay: opts.saveDelay ?? 0, reconcileDelay: 0, retryDelay: 5,
        storefront: (opts.uid ?? "owner") === "owner", isolate: Boolean(opts.isolate),
      },
    );
  }
  uid: string;
  scope?: (e: SyncOp["entity"]) => { field: string; value: string } | null;

  async boot() {
    this.engine.loadLocal(this.uid, this.saved, this.journal);
    await this.engine.attach(this.server.remote(this.scope, this.uid));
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
    const shopId = s.shops[0].id;
    const sale = { id: saleId, shopId, by: this.uid, ref: `INV-${saleId}`, customerId: credit?.customerId ?? null, customerName: null, staffId: null, staffName: null, subtotal: 20 * qty, discount: 0, tax: 0, total: 20 * qty, paidCash: credit ? 0 : 20 * qty, paidCard: 0, paidCredit: credit?.amount ?? 0, currency: "MAD", status: credit ? "credit" : "paid", note: null, device: this.name, tabLabel: null, createdAt: at, updatedAt: at };
    const item = { id: id("sit"), shopId, by: this.uid, saleId, productId: pid, name: pid, qty, displayQty: qty, unit: "piece", factor: 1, price: 20, cost: 12, discount: 0, total: 20 * qty, variant: null, serial: null, updatedAt: at };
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
  a2.engine.loadLocal(a2.uid, a2.saved, a2.journal);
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
  a2.engine.loadLocal(a2.uid, a2.saved, a2.journal);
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

/* ───────────── multi-shop, partial writes and worker devices ───────────── */

/** A stock-only change, the way the app sends it for a sale (lib/store.tsx counterOp). */
function sellPartial(d: Device, pid: string, qty: number) {
  const s = d.engine.snap!;
  const at = new Date().toISOString();
  const products = s.products.map((p) => (p.id === pid ? { ...p, stock: p.stock - qty, updatedAt: at } : p));
  d.engine.setLocal({ ...s, products });
  const p = products.find((x) => x.id === pid)!;
  d.engine.queue({ id: pid, entity: "products", action: "upsert", merge: true, data: { id: pid, shopId: p.shopId, stock: p.stock, updatedAt: at }, at, device: d.name });
}

test("a sale's stock change never overwrites a price changed on another device meanwhile", async () => {
  const { server, a, b } = await shopWithTwoDevices();
  a.online = false;
  sellPartial(a, "p1", 2); // offline: sends only id + stock
  b.edit("p1", { sellPrice: 25, name: "جديد" }); // the owner reprices on the desktop
  await settle(10);
  assert.equal(server.row("products", "p1")!.sellPrice, 25);
  a.online = true;
  a.engine.setOnline(true);
  await settle(12);
  const row = server.row("products", "p1")!;
  assert.equal(row.stock, 8, "the sale counted");
  assert.equal(row.sellPrice, 25, "the new price survived the sale");
  assert.equal(row.name, "جديد");
  assert.equal(a.product("p1").sellPrice, 25);
  assert.equal(b.product("p1").stock, 8);
});

test("a partial op queued after a full edit keeps the edit (one pending row, both changes)", async () => {
  const { server, a } = await shopWithTwoDevices();
  a.online = false;
  a.edit("p1", { sellPrice: 30 });
  sellPartial(a, "p1", 1);
  const ops = a.engine.journal.outbox.filter((o) => o.entity === "products");
  assert.equal(ops.length, 1);
  assert.equal(ops[0].data.sellPrice, 30, "the edit is still in the pending row");
  assert.ok(!ops[0].merge, "full row: written whole");
  a.online = true;
  a.engine.setOnline(true);
  await settle(12);
  assert.equal(server.row("products", "p1")!.sellPrice, 30);
  assert.equal(server.row("products", "p1")!.stock, 9);
});

test("a worker's device receives only its shop's catalogue and its own rows", async () => {
  const { server, a } = await shopWithTwoDevices();
  a.sell("p1", 1); // the owner's own sale (by: owner)
  await settle(10);
  const shopId = a.snap!.shops[0].id;
  // the shop record carries its own id as shopId (what the worker's listener asks for)
  a.engine.queue({ id: shopId, entity: "shops", action: "upsert", merge: true, data: { id: shopId, shopId }, at: new Date().toISOString(), device: "phone" });
  await settle(10);
  const scope = (e: SyncOp["entity"]) =>
    e === "staff" ? { field: "uid", value: "w1" }
      : ["sales", "saleItems", "purchases", "purchaseItems", "payments", "expenses", "shifts", "audit"].includes(e) ? { field: "by", value: "w1" }
        : { field: "shopId", value: shopId };
  const w = new Device("tablet", server, undefined, { uid: "w1", scope, isolate: true });
  await w.boot();
  await settle(10);
  assert.equal(w.snap!.products.length, 3, "catalogue of the shop");
  assert.equal(w.snap!.shops.length, 1);
  assert.equal(w.snap!.sales.length, 0, "the owner's sale is not sent to the worker");
  w.sell("p1", 2);
  await settle(12);
  assert.equal(w.snap!.sales.length, 1, "his own sale");
  assert.equal(server.row("products", "p1")!.stock, 7);
  assert.equal(a.snap!.sales.length, 2, "the owner sees both");
});

test("a worker's change the rules refuse is dropped alone; his sale still lands", async () => {
  const { server, a } = await shopWithTwoDevices();
  const w = new Device("tablet", server, undefined, { uid: "w1", isolate: true });
  await w.boot();
  server.refuse = (op, who) => who === "w1" && op.entity === "products" && !op.merge; // may not edit products
  w.online = false;
  w.sell("p2", 1); // full product row: refused by the rules
  w.edit("p1", { sellPrice: 1 });
  w.online = true;
  w.engine.setOnline(true);
  await settle(20);
  assert.equal(w.engine.status.access, "granted", "the device keeps working");
  assert.equal([...server.docs.keys()].filter((k) => k.startsWith("sales/")).length, 1, "the sale landed");
  assert.equal(server.row("products", "p1")!.sellPrice, 20, "the forbidden price change did not");
  assert.ok(w.refused.reduce((x, y) => x + y, 0) >= 1, "the device was told");
  assert.equal(w.engine.journal.outbox.length + w.engine.journal.inflight.length, 0);
  assert.equal(a.snap!.sales.length, 1);
});

test("when everything a worker sends is refused (account stopped) nothing is dropped", async () => {
  const { server } = await shopWithTwoDevices();
  const w = new Device("tablet", server, undefined, { uid: "w1", isolate: true });
  await w.boot();
  server.refuse = (_op, who) => who === "w1";
  w.sell("p1", 1);
  await settle(20);
  assert.equal(w.engine.status.access, "denied");
  assert.ok(pendingCount(w) >= 2, "the sale waits on the device");
  server.refuse = null; // the owner turns the account back on
  const w2 = new Device("tablet", server, w, { uid: "w1", isolate: true });
  await w2.boot();
  await settle(20);
  assert.equal(pendingCount(w2), 0);
  assert.equal([...server.docs.keys()].filter((k) => k.startsWith("sales/")).length, 1, "sent once, after access came back");
});

const pendingCount = (d: Device) => d.engine.journal.outbox.length + d.engine.journal.inflight.reduce((x, b) => x + b.ops.length, 0);

test("each shop has its own public storefront", async () => {
  const { server, a } = await shopWithTwoDevices();
  const at = new Date().toISOString();
  const s = a.engine.snap!;
  const shop2 = { ...s.shops[0], id: "shop-2", shopId: "shop-2", publicId: "shop-2", name: "المحل الثاني", createdAt: at, updatedAt: at };
  const p9 = { ...s.products[0], id: "p9", shopId: "shop-2", name: "منتج المحل الثاني", updatedAt: at };
  a.engine.setLocal({ ...s, shops: [...s.shops, shop2], products: [p9, ...s.products] });
  a.engine.queue({ id: "shop-2", entity: "shops", action: "upsert", data: shop2 as unknown as Record<string, unknown>, at, device: "phone" });
  a.engine.queue({ id: "p9", entity: "products", action: "upsert", data: p9 as unknown as Record<string, unknown>, at, device: "phone" });
  await settle(20);
  assert.ok(server.sf("shop-2").items.p9, "the second shop's product is on its own storefront");
  assert.equal(server.sf("shop-2").shop?.name, "المحل الثاني");
  assert.equal(server.storefront.items.p9, undefined, "…and not on the first shop's");
  assert.ok(server.storefront.items.p1, "the first shop keeps its own");
});

test("after a refused change the worker's screen shows what the cloud holds again", async () => {
  const { server } = await shopWithTwoDevices();
  const w = new Device("tablet", server, undefined, { uid: "w1", isolate: true });
  await w.boot();
  server.refuse = (op, who) => who === "w1" && op.entity === "products" && !op.merge;
  w.online = false;
  w.sell("p1", 1);
  w.edit("p2", { sellPrice: 1 });
  w.online = true;
  w.engine.setOnline(true);
  await settle(25);
  assert.equal(w.product("p2").sellPrice, 20, "the refused price is gone from the screen");
  assert.equal(w.product("p1").stock, 10, "…and so is the refused full-row stock change");
  assert.equal(w.snap!.sales.length, 1, "his sale stays");
});

/* ── a lost answer must never leave a counter counted twice on the device ──
   (seen on a phone on a weak 4G connection: a supplier owed 2,810, was paid 1,530, the cloud held
   1,280 but the phone showed an advance of 250 until its copy was downloaded again) */

/** recordPayment: a payment row and the balance moved by the amount */
function payRow(d: Device, customerId: string, amount: number) {
  const s = d.engine.snap!;
  const at = new Date().toISOString();
  const c = s.customers.find((x) => x.id === customerId)!;
  const row = { id: id("pay"), shopId: s.shops[0].id, partyType: "customer", partyId: customerId, partyName: c.name, direction: "in", amount, method: "cash", staffId: null, staffName: null, note: null, createdAt: at, updatedAt: at, by: d.uid };
  const changed = { ...c, balance: c.balance - amount, updatedAt: at };
  d.engine.setLocal({ ...s, payments: [row as never, ...s.payments], customers: s.customers.map((x) => (x.id === customerId ? changed : x)) });
  d.engine.queue({ id: row.id, entity: "payments", action: "upsert", data: row, at, device: d.name });
  d.engine.queue({ id: customerId, entity: "customers", action: "upsert", merge: true, data: { id: customerId, shopId: c.shopId, balance: changed.balance, updatedAt: at }, at, device: d.name });
}
const balanceOf = (d: Device, cid = "k1") => d.snap!.customers.find((c) => c.id === cid)!.balance;

test("a payment the server applied but whose answer was lost is counted once on the device", async () => {
  const { server, a } = await shopWithTwoDevices();
  a.sell("p1", 1, { customerId: "k1", amount: 2810 });
  await settle(10);
  server.failNextAck = true; // applied, then the connection dropped; the listener hears of it afterwards
  payRow(a, "k1", 1530);
  await settle(25);
  assert.equal(server.row("customers", "k1")!.balance, 1280, "the cloud counted it once");
  assert.equal(balanceOf(a), 1280, "…and so does the phone (it used to show -250)");
  assert.equal(a.engine.journal.inflight.length + a.engine.journal.outbox.length, 0);
});

test("a payment that landed just before a reload is counted once even when the download is slow", async () => {
  const { server, a } = await shopWithTwoDevices();
  a.sell("p1", 1, { customerId: "k1", amount: 2810 });
  await settle(10);
  server.dropNextAck = true;
  payRow(a, "k1", 1530);
  await settle(8);
  a.kill();
  server.listenDelay = 12; // the resend is refused (receipt) before the first documents arrive
  const a2 = new Device("phone", server, a);
  await a2.boot();
  await settle(30);
  assert.equal(balanceOf(a2), 1280);
});

test("a copy saved by the previous version is downloaded again, putting a double count right", async () => {
  const { server, a } = await shopWithTwoDevices();
  a.sell("p1", 1, { customerId: "k1", amount: 2810 });
  await settle(10);
  payRow(a, "k1", 1530);
  await settle(10);
  a.engine.saveNow();
  a.kill();
  // what an affected phone kept: the payment counted twice, saved in the old format
  const old = JSON.parse(JSON.stringify(a.saved)) as SavedState;
  old.v = 2;
  old.snap.customers = old.snap.customers.map((c) => (c.id === "k1" ? { ...c, balance: -250 } : c));
  a.saved = old;
  const a2 = new Device("phone", server, a);
  a2.engine.loadLocal(a2.uid, a2.saved, a2.journal);
  assert.equal(balanceOf(a2), -250, "the old copy still shows at once (works offline)");
  await a2.engine.attach(server.remote());
  await settle(15);
  assert.equal(balanceOf(a2), 1280, "…and is put right by the download");
  assert.equal(a2.saved!.v, 3);
});

test("random weak-connection trouble on two devices never leaves a balance or a stock off", async () => {
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let round = 0; round < 6; round++) {
    const { server, a, b } = await shopWithTwoDevices();
    let devices = [a, b];
    for (let step = 0; step < 24; step++) {
      const i = rnd() < 0.5 ? 0 : 1;
      const d = devices[i];
      const r = rnd();
      // the answer to this device's next write is lost (applied on the server, then a network
      // error), or the page dies right after the server applied it
      const lost = r < 0.15, dies = !lost && r < 0.22;
      if (lost) server.failNextAck = d.name;
      if (dies) server.dropNextAck = d.name;
      const op = rnd();
      if (op < 0.35) d.sell("p1", 1, rnd() < 0.5 ? { customerId: "k1", amount: Math.round(rnd() * 500) } : undefined);
      else if (op < 0.7) payRow(d, "k1", Math.round(rnd() * 300) + 1);
      else d.sell("p2", 1);
      await settle(rnd() < 0.5 ? 2 : 8);
      if (dies || rnd() < 0.15) {
        // the page is reloaded (Chrome on Android drops tabs in the background)
        d.kill();
        if (server.dropNextAck === d.name) server.dropNextAck = false; // it never got to send
        if (server.failNextAck === d.name) server.failNextAck = false;
        server.listenDelay = rnd() < 0.5 ? 10 : 0;
        const again = new Device(d.name, server, d);
        devices = devices.map((x, k) => (k === i ? again : x));
        await again.boot();
        server.listenDelay = 0;
      }
    }
    server.failNextAck = server.dropNextAck = false;
    await settle(40);
    for (const d of devices) d.engine.setOnline(true);
    await settle(60);
    // the cloud agrees with its own rows…
    const rows = [...server.docs.entries()];
    const credit = rows.filter(([k, v]) => k.startsWith("sales/") && v.row).reduce((x, [, v]) => x + Number(v.row!.paidCredit ?? 0), 0);
    const paid = rows.filter(([k, v]) => k.startsWith("payments/") && v.row).reduce((x, [, v]) => x + Number(v.row!.amount ?? 0), 0);
    assert.equal(server.row("customers", "k1")!.balance, Math.round((credit - paid) * 100) / 100, `round ${round}: cloud balance = credit sales − payments`);
    // …and every device, once its journal is empty, shows exactly what the cloud holds
    for (const d of devices) {
      assert.equal(d.engine.journal.outbox.length + d.engine.journal.inflight.length, 0, `round ${round}: ${d.name} sent everything`);
      assert.equal(balanceOf(d), server.row("customers", "k1")!.balance, `round ${round}: ${d.name} balance`);
      assert.equal(d.product("p1").stock, server.row("products", "p1")!.stock, `round ${round}: ${d.name} stock p1`);
      assert.equal(d.product("p2").stock, server.row("products", "p2")!.stock, `round ${round}: ${d.name} stock p2`);
      assert.equal(d.snap!.payments.length, rows.filter(([k, v]) => k.startsWith("payments/") && v.row).length, `round ${round}: ${d.name} payments`);
    }
  }
});
