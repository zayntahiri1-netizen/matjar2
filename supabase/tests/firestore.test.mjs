/**
 * The payment server's Firestore access (REST, as the billing robot): values in and out, documents,
 * queries, and the once-only credit and refund of a payment, also when the account changes meanwhile.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { decode, encode, encodeFields, firestoreClient, seg, ts } from "../functions/_shared/firestore.mjs";
import { restRepo } from "../functions/_shared/repo.mjs";
import { addMonths } from "../functions/_shared/billing.mjs";
import { fakeGoogle } from "./fakes.mjs";

const T0 = Date.UTC(2026, 11, 26, 15, 0, 0);
const setup = () => {
  const g = fakeGoogle();
  const fs = firestoreClient({ projectId: "matjar1-a6721", apiKey: "AIza-test", email: "robot@example.com", password: "robot-pass", fetchImpl: g.fetch, firestoreBase: "https://fs.test", identityBase: "https://id.test" });
  return { g, fs, repo: restRepo(fs) };
};

test("values go to Firestore with their types and come back the same", () => {
  assert.deepEqual(encode(ts(T0)), { timestampValue: new Date(T0).toISOString() });
  assert.deepEqual(encode(3), { integerValue: "3" });
  assert.deepEqual(encode(19.5), { doubleValue: 19.5 });
  assert.deepEqual(encode(null), { nullValue: null });
  assert.deepEqual(encodeFields({ a: "x", skip: undefined, ok: true }), { a: { stringValue: "x" }, ok: { booleanValue: true } });
  const round = { s: "نص", n: 42, d: 0.1, b: false, z: null, at: T0, list: [1, "a"], map: { k: 2 } };
  const encoded = encodeFields({ ...round, at: ts(T0) });
  assert.deepEqual(Object.fromEntries(Object.entries(encoded).map(([k, v]) => [k, decode(v)])), round);
  assert.throws(() => encode(Number.NaN));
  assert.throws(() => seg("a/b"));
  assert.throws(() => seg("../x"));
  assert.equal(seg("ORDER-12_ab"), "ORDER-12_ab");
});

test("documents: the robot signs in once, public prices are read without it", async () => {
  const { g, repo } = setup();
  g.put("platform/config", { monthly: 25, firstMad: 15 });
  g.put("tenants/u1", { email: "a@example.com", paidCount: 0, code: "k7q39p" });
  assert.deepEqual(await repo.getConfig(), { monthly: 25, firstMad: 15 });
  assert.equal(g.calls.at(-1).auth, false);
  const t = await repo.getTenant("u1");
  assert.equal(t.email, "a@example.com");
  assert.equal(t.paidUntil, null);
  assert.equal(await repo.getTenant("nobody"), null);
  await repo.getTenant("u1");
  assert.equal(g.calls.filter((c) => c.path === "/v1/accounts:signInWithPassword").length, 1, "the robot's token is kept");
});

test("orders: saved, changed, and the unfinished ones found newest first", async () => {
  const { repo } = setup();
  await repo.saveOrder("u1", "ORDER1", { createdAt: T0 - 5000, amount: 20, currency: "USD", months: 1, kind: "renewal", plan: "monthly", status: "created" });
  await repo.saveOrder("u1", "ORDER2", { createdAt: T0 - 1000, amount: 20, currency: "USD", months: 1, kind: "renewal", plan: "monthly", status: "created" });
  await repo.saveOrder("u1", "ORDER0", { createdAt: T0 - 9 * 86400000, amount: 20, currency: "USD", months: 1, kind: "renewal", plan: "monthly", status: "created" });
  await repo.updateOrder("u1", "ORDER1", { status: "captured", captureId: "CAP1" });
  const o = await repo.getOrder("u1", "ORDER1");
  assert.equal(o.status, "captured");
  assert.equal(o.createdAt, T0 - 5000);
  const open = await repo.openOrders("u1", T0 - 3 * 86400000);
  assert.deepEqual(open.map((x) => x.id), ["ORDER2"]);
});

test("a payment adds its months once, even when the same capture comes twice", async () => {
  const { g, repo } = setup();
  g.put("tenants/u1", { email: "a@example.com", paidCount: 0, paidTotal: 0 });
  const ch = { id: "CAP1", orderId: "ORDER1", amount: 1, currency: "USD", months: 1, kind: "first", method: "paypal", payerEmail: "p@example.com" };
  const r1 = await repo.credit("u1", ch, T0);
  assert.equal(r1.credited, true);
  assert.equal(r1.paidUntil, addMonths(T0, 1));
  const r2 = await repo.credit("u1", ch, T0 + 1000);
  assert.equal(r2.credited, false);
  const t = g.read("tenants/u1");
  assert.equal(t.paidCount, 1);
  assert.equal(t.paidTotal, 1);
  assert.equal(t.paidUntil, addMonths(T0, 1));
  assert.equal(t.firstPaidAt, T0);
  assert.equal(g.read("tenants/u1/charges/CAP1").status, "completed");
  assert.equal(g.read("captures/CAP1").storeId, "u1");
  // paying early adds the month after the last paid day
  await repo.credit("u1", { ...ch, id: "CAP2", orderId: "ORDER2", amount: 20, kind: "renewal" }, T0 + 86400000);
  assert.equal(g.read("tenants/u1").paidUntil, addMonths(addMonths(T0, 1), 1));
  assert.equal(g.read("tenants/u1").paidTotal, 21);
  const list = await repo.charges("u1", 24);
  assert.deepEqual(list.map((c) => c.id), ["CAP2", "CAP1"]);
});

test("when the account changes between the read and the write, the payment is written on the new version", async () => {
  const { g, fs } = setup();
  g.put("tenants/u1", { email: "a@example.com", paidCount: 0, paidTotal: 0 });
  // the platform owner records a cash month while PayPal's payment is being written
  let once = true;
  const racing = {
    ...fs,
    commit: async (writes) => {
      if (once) {
        once = false;
        g.put("tenants/u1", { email: "a@example.com", paidCount: 1, paidTotal: 0, paidUntil: addMonths(T0, 1) });
      }
      return fs.commit(writes);
    },
  };
  const repo = restRepo(racing);
  const r = await repo.credit("u1", { id: "CAP9", orderId: "ORDER9", amount: 20, currency: "USD", months: 1, kind: "renewal", method: "paypal" }, T0);
  assert.equal(r.credited, true);
  const t = g.read("tenants/u1");
  assert.equal(t.paidCount, 2, "both payments count");
  assert.equal(t.paidUntil, addMonths(addMonths(T0, 1), 1), "the month is added after the cash month");
});

test("a full refund takes the months back once; a partial one changes nothing", async () => {
  const { g, repo } = setup();
  g.put("tenants/u1", { email: "a@example.com", paidCount: 0, paidTotal: 0 });
  await repo.credit("u1", { id: "CAP1", orderId: "O1", amount: 20, currency: "USD", months: 1, kind: "first", method: "paypal" }, T0);
  assert.equal(await repo.refund("CAP1", T0 + 5, "5.00"), false);
  assert.equal(g.read("tenants/u1").paidUntil, addMonths(T0, 1));
  assert.equal(await repo.refund("CAP1", T0 + 10, "20.00"), true);
  assert.equal(g.read("tenants/u1").paidUntil, T0);
  assert.equal(g.read("tenants/u1").paidTotal, 0);
  assert.equal(g.read("tenants/u1/charges/CAP1").status, "refunded");
  assert.equal(await repo.refund("CAP1", T0 + 20), false, "a second message changes nothing");
  assert.equal(await repo.refund("UNKNOWN", T0), false);
});

test("payment links are stored under their hash only", async () => {
  const { g, repo } = setup();
  await repo.saveCheckout("abc123", { storeId: "u1", uid: "u1", createdAt: T0, expiresAt: T0 + 86400000 });
  const c = await repo.getCheckout("abc123");
  assert.deepEqual(c, { storeId: "u1", uid: "u1", createdAt: T0, expiresAt: T0 + 86400000 });
  assert.equal(await repo.getCheckout("nothere"), null);
  assert.ok(g.docs.has("checkouts/abc123"));
});
