/** The PayPal client sends what the Orders v2 API expects (checked with a pretend network). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { paypalClient, PayPalError } from "../functions/_shared/paypal.mjs";
import { captureOf, capturedIdOfRefund } from "../functions/_shared/billing.mjs";

function fakeFetch(answers) {
  const calls = [];
  const f = async (url, init) => {
    calls.push({ url, init });
    const a = answers.shift();
    return { ok: a.status < 300, status: a.status, json: async () => a.body };
  };
  f.calls = calls;
  return f;
}

test("token once, then the order with the store as custom_id and no shipping address", async () => {
  const f = fakeFetch([
    { status: 200, body: { access_token: "AT", expires_in: 32400 } },
    { status: 201, body: { id: "5O190127TN364715T", status: "CREATED" } },
    { status: 201, body: { id: "5O190127TN364715T", status: "COMPLETED" } },
  ]);
  const pp = paypalClient({ clientId: "id", secret: "sec", env: "sandbox", fetchImpl: f });
  const o = await pp.createOrder({ amount: "20.00", currency: "USD", customId: "uid123", invoiceId: "TP-1", description: "Tahiro POS - 1 month" });
  assert.equal(o.id, "5O190127TN364715T");
  assert.equal(f.calls[0].url, "https://api-m.sandbox.paypal.com/v1/oauth2/token");
  assert.equal(f.calls[0].init.headers.Authorization, `Basic ${Buffer.from("id:sec").toString("base64")}`);
  const body = JSON.parse(f.calls[1].init.body);
  assert.equal(body.intent, "CAPTURE");
  assert.equal(body.purchase_units[0].custom_id, "uid123");
  assert.deepEqual(body.purchase_units[0].amount, { currency_code: "USD", value: "20.00" });
  assert.equal(body.payment_source.paypal.experience_context.shipping_preference, "NO_SHIPPING");
  assert.equal(f.calls[1].init.headers.Authorization, "Bearer AT");
  await pp.captureOrder("5O190127TN364715T");
  assert.equal(f.calls[2].url, "https://api-m.sandbox.paypal.com/v2/checkout/orders/5O190127TN364715T/capture");
  assert.equal(f.calls[2].init.headers["PayPal-Request-Id"], "capture-5O190127TN364715T");
  assert.equal(f.calls.length, 3, "the token is reused");
});

test("card button: no PayPal-only payment source; live host; errors carry PayPal's issue", async () => {
  const f = fakeFetch([
    { status: 200, body: { access_token: "AT", expires_in: 32400 } },
    { status: 201, body: { id: "X", status: "CREATED" } },
    { status: 422, body: { name: "UNPROCESSABLE_ENTITY", details: [{ issue: "INSTRUMENT_DECLINED" }] } },
  ]);
  const pp = paypalClient({ clientId: "id", secret: "sec", env: "live", fetchImpl: f });
  await pp.createOrder({ amount: "1.00", currency: "USD", customId: "u", invoiceId: "i", description: "d", source: "card" });
  const body = JSON.parse(f.calls[1].init.body);
  assert.equal(body.payment_source, undefined);
  assert.equal(body.application_context.shipping_preference, "NO_SHIPPING");
  assert.match(f.calls[1].url, /^https:\/\/api-m\.paypal\.com\//);
  await assert.rejects(pp.captureOrder("X"), (e) => e instanceof PayPalError && e.issue === "INSTRUMENT_DECLINED" && e.status === 422);
});

test("reading captures and refunds", () => {
  const order = { payer: { email_address: "p@x.com", payer_id: "P1" }, purchase_units: [{ custom_id: "u1", payments: { captures: [{ id: "C1", status: "COMPLETED", amount: { value: "20.00", currency_code: "USD" }, custom_id: "u1" }] } }] };
  assert.deepEqual(captureOf(order), { id: "C1", status: "COMPLETED", amount: "20.00", currency: "USD", customId: "u1", payerEmail: "p@x.com", payerId: "P1" });
  assert.equal(captureOf({ purchase_units: [{}] }), null);
  assert.equal(capturedIdOfRefund({ links: [{ rel: "self", href: "…/refunds/R" }, { rel: "up", href: "https://api-m.paypal.com/v2/payments/captures/2GG279541U471931P" }] }), "2GG279541U471931P");
});
