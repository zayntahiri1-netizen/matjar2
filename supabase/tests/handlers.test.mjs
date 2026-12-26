/**
 * The payment server with an in-memory database and a pretend PayPal:
 * prices, the first month, idempotent credit, a capture that does not match its order,
 * payment links, refunds and webhook signatures.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeHandlers, maskEmail } from "../functions/_shared/handlers.mjs";
import { addMonths, cleanConfig, extendFrom, nextCharge } from "../functions/_shared/billing.mjs";

function memoryRepo() {
  const db = { config: null, tenants: new Map(), orders: new Map(), charges: new Map(), captures: new Map(), checkouts: new Map() };
  const key = (a, b) => `${a}/${b}`;
  return {
    db,
    async getConfig() { return db.config; },
    async getTenant(id) { return db.tenants.get(id) ?? null; },
    async saveOrder(s, o, d) { db.orders.set(key(s, o), { id: o, ...d }); },
    async getOrder(s, o) { return db.orders.get(key(s, o)) ?? null; },
    async updateOrder(s, o, p) { const cur = db.orders.get(key(s, o)); if (cur) db.orders.set(key(s, o), { ...cur, ...p }); },
    async openOrders(s, since) {
      return [...db.orders.entries()].filter(([k, v]) => k.startsWith(`${s}/`) && v.createdAt > since && (v.status === "created" || v.status === "pending"))
        .map(([, v]) => v).sort((a, b) => b.createdAt - a.createdAt);
    },
    async credit(s, ch, now) {
      const t = db.tenants.get(s);
      if (!t) throw new Error("no-tenant");
      if (db.charges.has(key(s, ch.id))) return { credited: false, paidUntil: t.paidUntil };
      const paidUntil = extendFrom(t.paidUntil, now, ch.months);
      db.tenants.set(s, { ...t, paidUntil, lastPaidAt: now, firstPaidAt: t.firstPaidAt ?? now, paidCount: (t.paidCount ?? 0) + 1, paidTotal: (t.paidTotal ?? 0) + Number(ch.amount) });
      db.charges.set(key(s, ch.id), { id: ch.id, at: now, amount: Number(ch.amount), currency: ch.currency, months: ch.months, method: ch.method, status: "completed" });
      db.captures.set(ch.id, { storeId: s, months: ch.months, amount: Number(ch.amount) });
      return { credited: true, paidUntil };
    },
    async refund(captureId, now, amount) {
      const i = db.captures.get(captureId);
      if (!i) return false;
      const c = db.charges.get(key(i.storeId, captureId));
      if (!c || c.status === "refunded") return false;
      if (amount !== undefined && amount !== null && Math.round(Number(amount) * 100) < Math.round(c.amount * 100)) return false;
      const t = db.tenants.get(i.storeId);
      db.tenants.set(i.storeId, { ...t, paidUntil: addMonths(t.paidUntil, -c.months), paidTotal: t.paidTotal - c.amount });
      db.charges.set(key(i.storeId, captureId), { ...c, status: "refunded" });
      return true;
    },
    async saveCheckout(h, d) { db.checkouts.set(h, d); },
    async getCheckout(h) { return db.checkouts.get(h) ?? null; },
    async charges(s) { return [...db.charges.entries()].filter(([k]) => k.startsWith(`${s}/`)).map(([, v]) => v).sort((a, b) => b.at - a.at); },
  };
}

function fakePayPal() {
  const orders = new Map();
  let n = 0;
  const pp = {
    orders,
    created: [],
    tamper: null,
    async createOrder(o) {
      const id = `ORDER${String(++n).padStart(8, "0")}`;
      orders.set(id, { id, status: "CREATED", unit: { custom_id: o.customId, amount: { currency_code: o.currency, value: o.amount } } });
      pp.created.push(o);
      return { id, status: "CREATED" };
    },
    approve(id) { orders.get(id).status = "APPROVED"; },
    async captureOrder(id) {
      const o = orders.get(id);
      if (!o) throw Object.assign(new Error("x"), { issue: "RESOURCE_NOT_FOUND", status: 404 });
      if (o.status === "COMPLETED") throw Object.assign(new Error("x"), { issue: "ORDER_ALREADY_CAPTURED", status: 422 });
      if (o.status !== "APPROVED") throw Object.assign(new Error("x"), { issue: "ORDER_NOT_APPROVED", status: 422 });
      o.status = "COMPLETED";
      const value = pp.tamper?.value ?? o.unit.amount.value;
      o.capture = { id: `CAP-${id}`, status: pp.tamper?.status ?? "COMPLETED", amount: { currency_code: o.unit.amount.currency_code, value }, custom_id: o.unit.custom_id };
      return pp.getOrder(id);
    },
    async getOrder(id) {
      const o = orders.get(id);
      return { id, status: o.status, payer: { email_address: "buyer@example.com" }, purchase_units: [{ custom_id: o.unit.custom_id, payments: o.capture ? { captures: [o.capture] } : undefined }] };
    },
    verified: true,
    async verifyWebhook() { return pp.verified; },
  };
  return pp;
}

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 11, 26, 15, 0, 0);
const owner = (uid, email = `${uid}@example.com`) => ({ uid, token: { email, email_verified: true } });

function setup() {
  const repo = memoryRepo();
  const pp = fakePayPal();
  let clock = T0;
  const h = makeHandlers({
    repo,
    paypal: () => pp,
    paypalInfo: () => ({ ready: true, clientId: "client-id", env: "sandbox" }),
    owners: () => ["boss@example.com"],
    browserUrl: () => "https://matjar1-a6721.firebaseapp.com",
    webhookId: () => "WH-1",
    randomToken: () => `tok-${Math.random().toString(36).slice(2)}-abcdefghijklmnop`,
    hashToken: (t) => `h:${t}`,
    now: () => clock,
  });
  return { repo, pp, h, setClock: (v) => { clock = v; } };
}

test("prices: the first month, then the normal month; config is cleaned", () => {
  const cfg = cleanConfig({ first: "1", monthly: 20, currency: "usd", remindDays: 99 });
  assert.equal(cfg.currency, "USD");
  assert.equal(cfg.remindDays, 5);
  assert.deepEqual(nextCharge(null, cfg), { plan: "monthly", kind: "first", months: 1, amount: 1, mad: 10, currency: "USD" });
  assert.equal(nextCharge({ paidCount: 3 }, cfg).amount, 20);
  assert.equal(nextCharge({ paidCount: 0 }, cfg, "yearly").plan, "monthly", "yearly only when the platform owner turned it on");
  assert.equal(nextCharge({ paidCount: 0 }, { ...cfg, yearlyEnabled: true }, "yearly").months, 12);
  // calendar months, the 31st clamped
  assert.equal(new Date(addMonths(Date.UTC(2027, 0, 31, 10), 1)).toISOString(), "2027-02-28T10:00:00.000Z");
  // paying early adds after the paid time; paying late starts now
  assert.equal(extendFrom(Date.UTC(2027, 0, 26), Date.UTC(2027, 0, 20), 1), Date.UTC(2027, 1, 26));
  assert.equal(extendFrom(Date.UTC(2027, 0, 1), Date.UTC(2027, 0, 20), 1), Date.UTC(2027, 1, 20));
});

test("first payment: 1 USD, one month from now; the second: 20 USD after the end of the first", async () => {
  const { repo, pp, h, setClock } = setup();
  repo.db.tenants.set("u1", { email: "a@example.com", paidUntil: null, paidCount: 0, paidTotal: 0 });
  const { orderId } = await h.start({ auth: owner("u1"), data: { plan: "monthly" } });
  assert.equal(pp.created[0].amount, "1.00");
  assert.equal(pp.created[0].customId, "u1");
  // not approved yet
  await assert.rejects(h.capture({ auth: owner("u1"), data: { orderId } }), /not-approved/);
  pp.approve(orderId);
  const st = await h.capture({ auth: owner("u1"), data: { orderId } });
  assert.equal(new Date(st.paidUntil).toISOString(), "2027-01-26T15:00:00.000Z");
  assert.equal(st.paidCount, 1);
  assert.equal(st.next.amount, 20);
  // a second capture call (double tap, retry) adds nothing
  const again = await h.capture({ auth: owner("u1"), data: { orderId } });
  assert.equal(again.paidUntil, st.paidUntil);
  assert.equal(repo.db.charges.size, 1);
  // renewal 5 days before the end: added after the end, at the normal price
  setClock(Date.UTC(2027, 0, 21, 9));
  const r2 = await h.start({ auth: owner("u1"), data: { plan: "monthly" } });
  assert.equal(pp.created[1].amount, "20.00");
  pp.approve(r2.orderId);
  const st2 = await h.capture({ auth: owner("u1"), data: { orderId: r2.orderId } });
  assert.equal(new Date(st2.paidUntil).toISOString(), "2027-02-26T15:00:00.000Z");
  assert.equal(repo.db.tenants.get("u1").paidTotal, 21);
});

test("who pays: workers and unconfirmed e-mails cannot, the platform owner is free, another account's order is not found", async () => {
  const { repo, pp, h } = setup();
  repo.db.tenants.set("u1", { email: "a@example.com", paidUntil: null, paidCount: 0 });
  repo.db.tenants.set("u2", { email: "b@example.com", paidUntil: null, paidCount: 0 });
  await assert.rejects(h.start({ auth: null, data: {} }), /sign-in/);
  await assert.rejects(h.start({ auth: { uid: "w", token: { email: "ali.k7q39p@staff.matjar1-a6721.firebaseapp.com", email_verified: true } }, data: {} }), /owner-only/);
  await assert.rejects(h.start({ auth: { uid: "u1", token: { email: "a@example.com", email_verified: false } }, data: {} }), /owner-only/);
  await assert.rejects(h.start({ auth: owner("boss", "Boss@Example.com"), data: {} }), /free/);
  const free = await h.sync({ auth: owner("boss", "boss@example.com"), data: {} });
  assert.equal(free.free, true);
  const { orderId } = await h.start({ auth: owner("u1"), data: {} });
  pp.approve(orderId);
  await assert.rejects(h.capture({ auth: owner("u2"), data: { orderId } }), /order/);
  assert.equal(repo.db.tenants.get("u2").paidCount, 0);
  repo.db.tenants.set("u3", { email: "c@example.com", paidUntil: null, paidCount: 0, free: true });
  await assert.rejects(h.start({ auth: owner("u3"), data: {} }), /free/);
  repo.db.tenants.set("u4", { email: "d@example.com", paidUntil: null, paidCount: 0, blocked: true });
  await assert.rejects(h.start({ auth: owner("u4"), data: {} }), /blocked/);
});

test("a capture with another amount than its order adds nothing", async () => {
  const { repo, pp, h } = setup();
  repo.db.tenants.set("u1", { email: "a@example.com", paidUntil: null, paidCount: 0 });
  const { orderId } = await h.start({ auth: owner("u1"), data: {} });
  pp.approve(orderId);
  pp.tamper = { value: "0.01" };
  await assert.rejects(h.capture({ auth: owner("u1"), data: { orderId } }), /mismatch/);
  assert.equal(repo.db.tenants.get("u1").paidUntil, null);
  assert.equal(repo.db.orders.get(`u1/${orderId}`).status, "mismatch");
});

test("a pending capture waits for PayPal (no months yet); sync completes an approved order later", async () => {
  const { repo, pp, h } = setup();
  repo.db.tenants.set("u1", { email: "a@example.com", paidUntil: null, paidCount: 0 });
  const a = await h.start({ auth: owner("u1"), data: {} });
  pp.approve(a.orderId);
  pp.tamper = { status: "PENDING" };
  await assert.rejects(h.capture({ auth: owner("u1"), data: { orderId: a.orderId } }), /pending/);
  assert.equal(repo.db.tenants.get("u1").paidUntil, null);
  pp.tamper = null;
  // another order approved while the app was closed: the next visit finishes it
  const b = await h.start({ auth: owner("u1"), data: {} });
  pp.approve(b.orderId);
  const st = await h.sync({ auth: owner("u1"), data: {} });
  assert.equal(st.paidCount, 1);
  assert.ok(st.paidUntil > T0);
});

test("payment link: works for 24 hours without signing in, shows a masked e-mail", async () => {
  const { repo, pp, h, setClock } = setup();
  repo.db.tenants.set("u1", { email: "zayn@example.com", paidUntil: null, paidCount: 0 });
  const { url } = await h.link({ auth: owner("u1") });
  assert.match(url, /^https:\/\/matjar1-a6721\.firebaseapp\.com\/subscribe\?c=/);
  const token = decodeURIComponent(url.split("c=")[1]);
  const st = await h.sync({ auth: null, data: { token } });
  assert.equal(st.email, "z***@example.com");
  const { orderId } = await h.start({ auth: null, data: { token } });
  pp.approve(orderId);
  const done = await h.capture({ auth: null, data: { token, orderId } });
  assert.equal(done.paidCount, 1);
  setClock(T0 + DAY + 1);
  await assert.rejects(h.sync({ auth: null, data: { token } }), /link-expired/);
  await assert.rejects(h.sync({ auth: null, data: { token: "short" } }), /link/);
  assert.equal(maskEmail("ab@x.com"), "a**@x.com");
});

test("webhooks: refused without PayPal's signature; completed and refunded payments", async () => {
  const { repo, pp, h } = setup();
  repo.db.tenants.set("u1", { email: "a@example.com", paidUntil: null, paidCount: 0, paidTotal: 0 });
  const { orderId } = await h.start({ auth: owner("u1"), data: {} });
  pp.verified = false;
  assert.equal((await h.webhook({ headers: {}, body: { event_type: "PAYMENT.CAPTURE.COMPLETED" } })).status, 400);
  pp.verified = true;
  // completed by PayPal while nobody was on the page
  const ev = { event_type: "PAYMENT.CAPTURE.COMPLETED", resource: { id: "CAP-W1", custom_id: "u1", amount: { value: "1.00", currency_code: "USD" }, supplementary_data: { related_ids: { order_id: orderId } } } };
  assert.equal((await h.webhook({ headers: {}, body: ev })).status, 200);
  assert.equal(repo.db.tenants.get("u1").paidCount, 1);
  const until = repo.db.tenants.get("u1").paidUntil;
  // the same message again changes nothing
  await h.webhook({ headers: {}, body: ev });
  assert.equal(repo.db.tenants.get("u1").paidUntil, until);
  // a partial refund keeps the month, a full refund takes it back
  const refund = (v) => ({ event_type: "PAYMENT.CAPTURE.REFUNDED", resource: { id: "R1", amount: { value: v }, links: [{ rel: "up", href: "https://api-m.paypal.com/v2/payments/captures/CAP-W1" }] } });
  await h.webhook({ headers: {}, body: refund("0.50") });
  assert.equal(repo.db.tenants.get("u1").paidUntil, until);
  await h.webhook({ headers: {}, body: refund("1.00") });
  assert.equal(repo.db.tenants.get("u1").paidUntil, T0);
});
