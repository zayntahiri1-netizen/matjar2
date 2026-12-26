/**
 * PayPal REST API (Orders v2 + webhook signatures), with the app's client id and secret.
 * https://developer.paypal.com/docs/api/orders/v2/
 */

export class PayPalError extends Error {
  constructor(status, body) {
    const issue = body?.details?.[0]?.issue ?? body?.name ?? `HTTP_${status}`;
    super(`PayPal ${status}: ${issue}`);
    this.status = status;
    this.issue = issue;
    this.body = body;
  }
}

export function paypalClient({ clientId, secret, env = "live", fetchImpl = fetch, base: baseUrl }) {
  const base = baseUrl || (env === "sandbox" ? "https://api-m.sandbox.paypal.com" : "https://api-m.paypal.com");
  let token = null;
  let tokenUntil = 0;

  async function accessToken() {
    if (token && Date.now() < tokenUntil) return token;
    const res = await fetchImpl(`${base}/v1/oauth2/token`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${btoa(`${clientId}:${secret}`)}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: "grant_type=client_credentials",
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.access_token) throw new PayPalError(res.status, body);
    token = body.access_token;
    tokenUntil = Date.now() + Math.max(60, Number(body.expires_in ?? 300) - 120) * 1000;
    return token;
  }

  async function api(method, path, payload, headers = {}) {
    const res = await fetchImpl(`${base}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${await accessToken()}`,
        "Content-Type": "application/json",
        Prefer: "return=representation",
        ...headers,
      },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new PayPalError(res.status, body);
    return body;
  }

  return {
    /** One payment: amount as "20.00"; custom_id = the store it pays for. */
    createOrder({ amount, currency, customId, invoiceId, description, brand = "Tahiro POS", source = "paypal" }) {
      const experience = { brand_name: brand, shipping_preference: "NO_SHIPPING", user_action: "PAY_NOW" };
      return api("POST", "/v2/checkout/orders", {
        intent: "CAPTURE",
        purchase_units: [{
          reference_id: "subscription",
          custom_id: customId,
          invoice_id: invoiceId,
          description,
          soft_descriptor: "TAHIRO POS",
          amount: { currency_code: currency, value: amount },
        }],
        // PayPal's own button: the PayPal experience; the card button: no shipping address either
        ...(source === "paypal"
          ? { payment_source: { paypal: { experience_context: experience } } }
          : { application_context: experience }),
      });
    },
    /** Takes the money of an approved order; the same request id makes a repeated call harmless. */
    captureOrder(orderId) {
      return api("POST", `/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`, {}, { "PayPal-Request-Id": `capture-${orderId}` });
    },
    getOrder(orderId) {
      return api("GET", `/v2/checkout/orders/${encodeURIComponent(orderId)}`);
    },
    /** True when PayPal confirms that this webhook call comes from PayPal. */
    async verifyWebhook({ headers, event, webhookId }) {
      const h = (k) => headers[k] ?? headers[k.toLowerCase()] ?? "";
      const body = await api("POST", "/v1/notifications/verify-webhook-signature", {
        auth_algo: h("paypal-auth-algo"),
        cert_url: h("paypal-cert-url"),
        transmission_id: h("paypal-transmission-id"),
        transmission_sig: h("paypal-transmission-sig"),
        transmission_time: h("paypal-transmission-time"),
        webhook_id: webhookId,
        webhook_event: event,
      });
      return body.verification_status === "SUCCESS";
    },
  };
}
