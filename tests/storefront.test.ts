/** Public storefront: order message, WhatsApp number, escaping and search. Run: npm test */
import { test } from "node:test";
import assert from "node:assert/strict";
import { orderMessage, orderTotal, waLink, waNumber, type Line } from "../storefront/src/order";
import { esc, grid, norm, visibleItems } from "../storefront/src/view";
import type { PublicItem, Storefront } from "../src/lib/sync/core";

const item = (name: string, price: number, inStock = true, cat = "c1"): PublicItem => ({
  name, price, emoji: "🥫", color: "#0ea5a4", cat, unit: "piece", inStock, variants: [],
});

test("WhatsApp numbers: international, 00-prefixed and Moroccan local formats", () => {
  assert.equal(waNumber("+212 522 000 111"), "212522000111");
  assert.equal(waNumber("00212 661-23-45-67"), "212661234567");
  assert.equal(waNumber("0661234567", "MAD"), "212661234567");
  assert.equal(waNumber("0661234567", "EUR"), "0661234567", "outside Morocco a local number is passed through");
  assert.equal(waNumber(""), null);
  assert.equal(waNumber(null), null);
  assert.equal(waNumber("12 34"), null, "too short to be a phone number");
});

test("order message lists available items with totals and leaves sold-out ones out", () => {
  const lines: Line[] = [
    { id: "a", qty: 2, item: item("دقيق أبيض", 7.5) },
    { id: "b", qty: 1, item: item("زيت", 74, false) },
  ];
  assert.equal(orderTotal(lines), 15);
  const msg = orderMessage(lines, { name: "سعيد", address: "حي الملاح", note: "" }, "MAD", "ar");
  assert.match(msg, /السلام عليكم/);
  assert.match(msg, /2 × دقيق أبيض/);
  assert.doesNotMatch(msg, /زيت/);
  assert.match(msg, /الاسم: سعيد/);
  assert.match(msg, /العنوان: حي الملاح/);
  assert.doesNotMatch(msg, /ملاحظة/, "empty fields are skipped");
  const fr = orderMessage(lines, {}, "MAD", "fr");
  assert.match(fr, /Bonjour/);
  assert.match(waLink("212522000111", msg), /^https:\/\/wa\.me\/212522000111\?text=/);
});

test("product names from the shop are escaped before they reach the page", () => {
  assert.equal(esc(`<img src=x onerror="alert(1)">`), "&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
  const html = grid([["x", item(`<script>alert(1)</script>`, 10)]], {}, "MAD", "ar", "");
  assert.doesNotMatch(html, /<script>/);
});

test("Arabic search ignores harakat and hamza/ta-marbuta spelling variants", () => {
  assert.equal(norm("أَرُزّ"), norm("ارز"));
  assert.equal(norm("قهوة"), norm("قهوه"));
  const sf: Storefront = { categories: {}, items: { a: item("أرز بسمتي", 24), b: item("سكر", 14), c: item("أرز بلدي", 20, false) } };
  const found = visibleItems(sf, "ارز", "all", "ar").map(([id]) => id);
  assert.deepEqual(found, ["a", "c"], "matches, available first");
  assert.deepEqual(visibleItems(sf, "", "other", "ar"), [], "category filter");
});
