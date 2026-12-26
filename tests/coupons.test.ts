/**
 * Next-visit discounts: which level an invoice reaches, what a coupon takes off a later sale
 * (to the cent), and when it cannot be used. Run: npm test
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cleanTiers, couponDiscount, couponForSale, couponProblem, expiryDay, localDay, looksLikeCoupon,
  newCouponCode, normalizeCouponCode, saleTotals, tierFor,
} from "../src/lib/coupons";
import { lineFrom } from "../src/lib/cart";
import type { Coupon, CouponRule, Product } from "../src/lib/types";

const rule: CouponRule = {
  enabled: true, days: 30, chain: false,
  tiers: [
    { minSpend: 300, kind: "pct", value: 10, maxDiscount: 20, minNext: 100 },
    { minSpend: 100, kind: "pct", value: 5 },
    { minSpend: 1000, kind: "amount", value: 75 },
  ],
};

test("an invoice prints the highest level it reached; below the first level, nothing", () => {
  assert.equal(tierFor(rule, 99.99), null);
  assert.equal(tierFor(rule, 100)?.value, 5);
  assert.equal(tierFor(rule, 299.99)?.value, 5);
  assert.equal(tierFor(rule, 300)?.value, 10);
  assert.equal(tierFor(rule, 1500)?.kind, "amount");
  assert.equal(tierFor({ ...rule, enabled: false }, 1500), null, "switched off");
  assert.equal(tierFor(rule, 0), null);
  assert.equal(tierFor(rule, -50), null, "a return earns nothing");
});

test("levels are cleaned: no zero discount, a percentage at most 100, lowest first", () => {
  const t = cleanTiers([
    { minSpend: 50, kind: "pct", value: 0 },
    { minSpend: 20, kind: "pct", value: 150, maxDiscount: -3 },
    { minSpend: -10, kind: "amount", value: 12.345, maxDiscount: 9 },
  ]);
  assert.deepEqual(t, [
    { minSpend: 0, kind: "amount", value: 12.35, maxDiscount: null, minNext: 0 },
    { minSpend: 20, kind: "pct", value: 100, maxDiscount: null, minNext: 0 },
  ]);
});

test("what a coupon takes off: a percentage to the cent, its limit, a fixed amount, never more than the sale", () => {
  const pct = { kind: "pct" as const, value: 10, maxDiscount: 20 };
  assert.equal(couponDiscount(pct, 150), 15);
  assert.equal(couponDiscount(pct, 199.99), 20, "19.999 → 20.00, under the limit");
  assert.equal(couponDiscount(pct, 450), 20, "45 capped at 20");
  assert.equal(couponDiscount({ kind: "pct", value: 7.5, maxDiscount: null }, 33.33), 2.5, "2.49975 → 2.50");
  assert.equal(couponDiscount({ kind: "pct", value: 5, maxDiscount: null }, 0.3), 0.02, "0.015 → 0.02 (half away from zero)");
  assert.equal(couponDiscount({ kind: "amount", value: 75, maxDiscount: null }, 40), 40, "never more than the sale");
  assert.equal(couponDiscount({ kind: "amount", value: 75, maxDiscount: null }, 0), 0);
});

test("the sale totals with a coupon: it replaces the manual discount, the lines still add up", () => {
  const p = { id: "p", baseUnit: "kg", sellPrice: 45, costPrice: 30, conversions: [{ unit: "box", factor: 5, price: 145 }], stock: 50 } as unknown as Product;
  const lines = [lineFrom(p, { unit: "box", qty: 2 }), lineFrom(p, { unit: "kg", qty: 1.5 })]; // 290 + 67.50
  const T = saleTotals(lines, { discount: 50, discountIsPct: true, coupon: { kind: "pct", value: 10, maxDiscount: 20 }, taxEnabled: false, taxRate: 0 });
  assert.equal(T.subtotal, 357.5);
  assert.equal(T.couponDiscount, 20);
  assert.equal(T.discount, 20, "the 50% typed by hand is not added on top");
  assert.equal(T.total, 337.5);
  assert.equal(T.lineNets.reduce((a, b) => a + b, 0), 337.5, "each line's share adds up to the total");
  const none = saleTotals(lines, { discount: 10, discountIsPct: false, coupon: null, taxEnabled: false, taxRate: 0 });
  assert.equal(none.total, 347.5);
});

const base: Coupon = {
  id: "c1", shopId: "s", code: "CP-K7Q39P", saleId: "sal-1", invoiceNo: "INV-00012", kind: "pct", value: 10, maxDiscount: 20,
  minNext: 100, earnedOn: 300, expiresOn: "2027-01-25", customerId: null, customerName: null,
  usedBy: null, usedInvoice: null, usedAt: null, usedByUid: null, voided: false, createdAt: "2026-12-26T10:00:00.000Z", updatedAt: "",
};

test("when a coupon cannot be used, and why", () => {
  const ok = { shopId: "s", subtotal: 150, today: "2027-01-25" };
  assert.equal(couponProblem(base, ok), null, "its last day is still valid");
  assert.equal(couponProblem(base, { ...ok, today: "2027-01-26" }), "expired");
  assert.equal(couponProblem(base, { ...ok, subtotal: 99.99 }), "minNext");
  assert.equal(couponProblem({ ...base, usedBy: "sal-9" }, ok), "used");
  assert.equal(couponProblem({ ...base, usedBy: "sal-9" }, { ...ok, saleId: "sal-9" }), null, "checked again for the sale that holds it");
  assert.equal(couponProblem({ ...base, voided: true }, ok), "voided");
  assert.equal(couponProblem(base, { ...ok, shopId: "other" }), "otherShop");
  assert.equal(couponProblem(undefined, ok), "missing");
});

test("a coupon is built from the invoice: its level, its last day, unused; none after a used coupon unless chained", () => {
  const sale = { id: "sal-1", shopId: "s", ref: "INV-00012", total: 350, createdAt: new Date(2026, 11, 26, 18, 30).toISOString(), customerId: "c", customerName: "سعيد", by: "u1" };
  const c = couponForSale(rule, sale, { id: "cpn-1", code: "CP-AAAAAA", usedCoupon: false })!;
  assert.equal(c.value, 10);
  assert.equal(c.maxDiscount, 20);
  assert.equal(c.minNext, 100);
  assert.equal(c.earnedOn, 300);
  assert.equal(c.expiresOn, "2027-01-25", "26 December + 30 days");
  assert.equal(c.usedBy, null);
  assert.equal(c.by, "u1");
  assert.equal(couponForSale(rule, sale, { id: "x", code: "CP-AAAAAA", usedCoupon: true }), null);
  assert.ok(couponForSale({ ...rule, chain: true }, sale, { id: "x", code: "CP-AAAAAA", usedCoupon: true }));
  assert.equal(couponForSale(rule, { ...sale, total: 80 }, { id: "x", code: "CP-AAAAAA", usedCoupon: false }), null);
});

test("days are counted on the calendar, across months and years", () => {
  assert.equal(expiryDay(new Date(2027, 0, 31, 23, 59).toISOString(), 1), "2027-02-01");
  assert.equal(expiryDay(new Date(2028, 1, 28, 9).toISOString(), 1), "2028-02-29", "leap year");
  assert.equal(expiryDay(new Date(2026, 11, 31, 9).toISOString(), 365), "2027-12-31");
  assert.equal(localDay(new Date(2026, 4, 7, 0, 5)), "2026-05-07");
});

test("codes: six characters that cannot be misread, unique, and read back however they are typed", () => {
  const taken = new Set<string>();
  for (let i = 0; i < 500; i++) {
    const c = newCouponCode(taken);
    assert.match(c, /^CP-[ACDEFGHJKMNPQRTUVWXY34679]{6}$/);
    assert.ok(!taken.has(c));
    taken.add(c);
  }
  let k = 0;
  const seq = [0, 0, 0, 0, 0, 0, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
  const fixed = () => seq[k++ % seq.length];
  assert.equal(newCouponCode(new Set(["CP-AAAAAA"]), fixed), "CP-QQQQQQ", "a code already given is skipped");
  assert.equal(normalizeCouponCode("cp-k7q39p"), "CP-K7Q39P");
  assert.equal(normalizeCouponCode(" CP K7Q 39P "), "CP-K7Q39P");
  assert.equal(normalizeCouponCode("K7Q39P"), "CP-K7Q39P");
  assert.equal(normalizeCouponCode("CPK7Q39P"), "CP-K7Q39P");
  assert.equal(normalizeCouponCode("K7Q3"), null);
  assert.ok(looksLikeCoupon("CP-K7Q39P"));
  assert.ok(!looksLikeCoupon("6111234567890"), "a product barcode is not a coupon");
});
