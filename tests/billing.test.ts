/**
 * Subscription rules on the device: states, the protected clock, the reminder window,
 * prices, store codes and worker sign-in addresses.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DAY, DEFAULT_CONFIG, addMonths, billingOf, cleanConfig, dayKey, daysLeft, extendFrom, guardedNow, nextCharge, reminderDue, tenantFromData, usable,
  type TenantDoc,
} from "../src/lib/billing";
import { MAIN_STORE, homePublicId, isStoreCode, newStoreCode, normalizeStoreCode, setCurrentStore, STORE_CODE_ALPHABET } from "../src/lib/tenancy";
import { storeCodeOfWorker, workerEmail } from "../src/lib/workers";
import { publicIdOf } from "../src/lib/shops";

const T0 = Date.UTC(2026, 11, 26, 15, 0, 0);
const tenant = (p: Partial<TenantDoc> = {}): TenantDoc => ({
  ownerUid: "u1", email: "a@example.com", code: "k7q39p", createdAt: T0, paidUntil: null, firstPaidAt: null, lastPaidAt: null,
  paidCount: 0, paidTotal: 0, free: false, blocked: false, ...p,
});

test("states: main is free; never paid = preview; paid = active with days left; then expired; blocked wins", () => {
  assert.deepEqual(billingOf(MAIN_STORE, null, T0), { kind: "free" });
  assert.deepEqual(billingOf("u1", null, T0), { kind: "unknown" });
  assert.deepEqual(billingOf("u1", tenant(), T0), { kind: "preview" });
  const until = addMonths(T0, 1);
  assert.deepEqual(billingOf("u1", tenant({ paidUntil: until }), T0), { kind: "active", until, daysLeft: 31 });
  assert.equal((billingOf("u1", tenant({ paidUntil: until }), until - 5 * DAY + 1) as { daysLeft: number }).daysLeft, 5);
  assert.equal((billingOf("u1", tenant({ paidUntil: until }), until - 1) as { daysLeft: number }).daysLeft, 1, "the last hours count as one day");
  assert.deepEqual(billingOf("u1", tenant({ paidUntil: until }), until), { kind: "expired", until });
  assert.deepEqual(billingOf("u1", tenant({ paidUntil: until, blocked: true }), T0), { kind: "blocked" });
  assert.deepEqual(billingOf("u1", tenant({ free: true }), T0), { kind: "free" });
  assert.deepEqual(billingOf("u1", tenant({ free: true, blocked: true }), T0), { kind: "blocked" });
  assert.equal(usable({ kind: "active", until, daysLeft: 3 }), true);
  assert.equal(usable({ kind: "preview" }), false);
  assert.equal(daysLeft(T0 - 1, T0), 0);
});

test("months and early payments", () => {
  assert.equal(new Date(addMonths(Date.UTC(2026, 11, 26, 15), 1)).toISOString(), "2027-01-26T15:00:00.000Z");
  assert.equal(new Date(addMonths(Date.UTC(2027, 0, 31), 1)).toISOString(), "2027-02-28T00:00:00.000Z");
  assert.equal(new Date(addMonths(Date.UTC(2028, 0, 31), 1)).toISOString(), "2028-02-29T00:00:00.000Z");
  assert.equal(new Date(addMonths(Date.UTC(2026, 10, 30), 3)).toISOString(), "2027-02-28T00:00:00.000Z");
  // 5 days early: the new month starts after the old one, no day lost
  const end = Date.UTC(2027, 0, 26, 15);
  assert.equal(extendFrom(end, end - 5 * DAY, 1), Date.UTC(2027, 1, 26, 15));
  // late: from the day of payment (29 January + 1 month = 28 February, no 29th in 2027)
  assert.equal(extendFrom(end, end + 3 * DAY, 1), Date.UTC(2027, 1, 28, 15));
});

test("the clock never goes back offline; the server's time wins online", () => {
  const seen = T0 + 10 * DAY;
  // the phone's date was put back 10 days: the last time seen counts
  assert.equal(guardedNow(T0, seen, null), seen);
  assert.equal(guardedNow(T0 + 20 * DAY, seen, null), T0 + 20 * DAY);
  // online: server time = device time + offset
  assert.equal(guardedNow(T0, 0, 10 * DAY), T0 + 10 * DAY);
});

test("reminder: inside the last days, once a day, owner pays the normal price", () => {
  const until = Date.UTC(2027, 0, 26, 15);
  const at = until - 4 * DAY;
  const b = billingOf("u1", tenant({ paidUntil: until, paidCount: 1 }), at);
  assert.equal(reminderDue(b, DEFAULT_CONFIG, null, at), true);
  assert.equal(reminderDue(b, DEFAULT_CONFIG, dayKey(at), at), false, "already shown today");
  assert.equal(reminderDue(b, DEFAULT_CONFIG, dayKey(at), at + DAY), true, "again the next day");
  const early = billingOf("u1", tenant({ paidUntil: until, paidCount: 1 }), until - 9 * DAY);
  assert.equal(reminderDue(early, DEFAULT_CONFIG, null, until - 9 * DAY), false);
  assert.equal(reminderDue({ kind: "preview" }, DEFAULT_CONFIG, null, at), false);
  assert.equal(nextCharge(tenant({ paidCount: 1 }), DEFAULT_CONFIG).mad, 200);
  assert.equal(nextCharge(tenant(), DEFAULT_CONFIG).mad, 10);
  assert.equal(nextCharge(tenant(), DEFAULT_CONFIG).amount, 1);
});

test("platform settings are cleaned; Firestore dates are read", () => {
  const c = cleanConfig({ monthly: "-5", first: "2.5", whatsapp: "+212 6 00-00-00-00", supportEmail: "bad", remindDays: 7, currency: "EUR" });
  assert.equal(c.monthly, 20);
  assert.equal(c.first, 2.5);
  assert.equal(c.whatsapp, "212600000000");
  assert.equal(c.supportEmail, "");
  assert.equal(c.remindDays, 7);
  assert.equal(c.currency, "EUR");
  const t = tenantFromData("u9", { code: "abcdef", paidUntil: { toMillis: () => T0 }, firstPaidAt: { seconds: T0 / 1000 }, paidCount: 2, free: "yes" });
  assert.equal(t!.paidUntil, T0);
  assert.equal(t!.firstPaidAt, T0);
  assert.equal(t!.ownerUid, "u9");
  assert.equal(t!.free, false, "only true is free");
  assert.equal(tenantFromData("x", null), null);
});

test("store codes and worker sign-in addresses", () => {
  let i = 0;
  const code = newStoreCode(() => (i++ % 7) / 7);
  assert.equal(code.length, 6);
  assert.ok([...code].every((ch) => STORE_CODE_ALPHABET.includes(ch)));
  assert.ok(!/[01ilo]/.test(STORE_CODE_ALPHABET));
  assert.equal(normalizeStoreCode(" K7Q-39P "), "k7q39p");
  assert.equal(isStoreCode("k7q39p"), true);
  assert.equal(isStoreCode("main"), true);
  assert.equal(isStoreCode("k7q39"), false);
  assert.equal(isStoreCode("k7q39p!"), false);
  const e = workerEmail("Ali", "k7q39p");
  assert.equal(e, "ali.k7q39p@staff.matjar1-a6721.firebaseapp.com");
  assert.equal(storeCodeOfWorker(e), "k7q39p");
  assert.equal(storeCodeOfWorker(workerEmail("ali", "main")), "main");
  assert.equal(storeCodeOfWorker(workerEmail("علي", "k7q39p")), "k7q39p", "Arabic user names keep the code too");
  assert.ok(workerEmail("علي", "k7q39p").split("@")[0].length <= 64);
  assert.equal(storeCodeOfWorker("someone@gmail.com"), null);
  // the first shop's storefront id follows the store
  setCurrentStore(MAIN_STORE, MAIN_STORE);
  assert.equal(homePublicId(), "main");
  assert.equal(publicIdOf({ publicId: null }), "main");
  setCurrentStore("uid123", "k7q39p");
  assert.equal(homePublicId(), "k7q39p");
  assert.equal(publicIdOf({ publicId: null }), "k7q39p");
  assert.equal(publicIdOf({ publicId: "shp-2" }), "shp-2");
  assert.equal(workerEmail("ali"), "ali.k7q39p@staff.matjar1-a6721.firebaseapp.com", "default: the current store's code");
  setCurrentStore(MAIN_STORE, MAIN_STORE);
});
