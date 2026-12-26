/**
 * The payment server's answers. Every call decides on the server which account pays and how much:
 * the app sends only "monthly or yearly" and PayPal's order id.
 *
 *   config   prices + PayPal client id (public)
 *   sync     the account's subscription; completes a payment approved but not finished (app closed…)
 *   start    creates the PayPal order of the next payment (first month or a normal month)
 *   capture  takes the approved money, checks it with PayPal (amount, currency, account), adds the months
 *   link     a 24-hour link to the payment page for the Android/Windows apps (no sign-in in the browser)
 *   webhook  PayPal's own messages (signed): approved, completed, refunded, reversed
 */
import { BillingError as HttpsError } from "./errors.mjs";
import { WORKER_DOMAIN_RE, captureOf, capturedIdOfRefund, cleanConfig, nextCharge, sameAmount } from "./billing.mjs";

export const DAY = 86_400_000;
const MAIN = "main";

/** a***@gmail.com — the payment page opened from a link shows whose account it pays, not the whole address */
export const maskEmail = (e) => {
  if (!e || typeof e !== "string" || !e.includes("@")) return null;
  const [u, d] = e.split("@");
  return `${u.slice(0, 1)}${"*".repeat(Math.max(2, Math.min(6, u.length - 1)))}@${d}`;
};

/**
 * @param {{
 *   repo: any, paypal: () => any, paypalInfo: () => { ready: boolean, clientId: string, env: string },
 *   owners: () => string[], browserUrl: () => string, webhookId: () => string,
 *   randomToken: () => string | Promise<string>, hashToken: (t: string) => string | Promise<string>,
 *   now?: () => number, log?: (msg: string, data?: unknown) => void,
 * }} deps
 */
export function makeHandlers({ repo, paypal, paypalInfo, owners, browserUrl, webhookId, randomToken, hashToken, now = () => Date.now(), log = () => undefined }) {
  /** Which store this call is about: a payment link, or the signed-in owner (never a worker). */
  async function storeFor(auth, token) {
    if (token !== undefined && token !== null && token !== "") {
      if (typeof token !== "string" || token.length < 20 || token.length > 120) throw new HttpsError("invalid-argument", "link");
      const c = await repo.getCheckout(await hashToken(token));
      if (!c || !c.expiresAt || c.expiresAt < now()) throw new HttpsError("permission-denied", "link-expired");
      return { storeId: c.storeId, viaLink: true };
    }
    if (!auth?.uid) throw new HttpsError("unauthenticated", "sign-in");
    const email = String(auth.token?.email ?? "").toLowerCase();
    if (auth.token?.email_verified !== true || !email || WORKER_DOMAIN_RE.test(email)) throw new HttpsError("permission-denied", "owner-only");
    if (owners().includes(email)) return { storeId: MAIN, viaLink: false };
    return { storeId: auth.uid, viaLink: false };
  }

  async function status(storeId, viaLink) {
    const cfg = cleanConfig(await repo.getConfig());
    if (storeId === MAIN) {
      return { storeId, email: null, paidUntil: null, paidCount: 0, free: true, blocked: false, next: nextCharge(null, cfg), charges: [] };
    }
    const t = await repo.getTenant(storeId);
    if (!t) throw new HttpsError("failed-precondition", "no-account");
    return {
      storeId,
      email: viaLink ? maskEmail(t.email) : t.email,
      paidUntil: t.paidUntil ?? null,
      paidCount: t.paidCount ?? 0,
      free: t.free === true,
      blocked: t.blocked === true,
      next: nextCharge(t, cfg, "monthly"),
      charges: await repo.charges(storeId, 24),
    };
  }

  /** Captures (or reads the capture of) an order and adds its months — once. */
  async function settle(storeId, orderId, o, pp) {
    let res;
    try {
      res = await pp.captureOrder(orderId);
    } catch (e) {
      const issue = e?.issue ?? "";
      if (issue === "ORDER_ALREADY_CAPTURED") {
        res = await pp.getOrder(orderId);
      } else if (issue === "INSTRUMENT_DECLINED" || issue === "PAYER_ACTION_REQUIRED") {
        await repo.updateOrder(storeId, orderId, { status: "declined" });
        throw new HttpsError("failed-precondition", "declined");
      } else if (issue === "ORDER_NOT_APPROVED") {
        throw new HttpsError("failed-precondition", "not-approved");
      } else {
        log("capture failed", { storeId, orderId, issue, status: e?.status });
        throw new HttpsError("unavailable", "paypal");
      }
    }
    const cap = captureOf(res);
    if (!cap) throw new HttpsError("failed-precondition", "not-approved");
    if (cap.status === "PENDING") {
      // PayPal is still checking the payment: its webhook completes it later
      await repo.updateOrder(storeId, orderId, { status: "pending", captureId: cap.id });
      throw new HttpsError("failed-precondition", "pending");
    }
    if (cap.status !== "COMPLETED") {
      await repo.updateOrder(storeId, orderId, { status: "failed", captureId: cap.id, captureStatus: cap.status });
      throw new HttpsError("failed-precondition", "not-completed");
    }
    if ((cap.customId && cap.customId !== storeId) || !sameAmount(cap.amount, o.amount) || cap.currency !== o.currency) {
      log("capture does not match its order", { storeId, orderId, cap, o });
      await repo.updateOrder(storeId, orderId, { status: "mismatch", captureId: cap.id });
      throw new HttpsError("failed-precondition", "mismatch");
    }
    const r = await repo.credit(storeId, {
      id: cap.id, orderId, amount: o.amount, currency: o.currency, months: o.months, kind: o.kind, method: "paypal", payerEmail: cap.payerEmail,
    }, now());
    await repo.updateOrder(storeId, orderId, { status: "captured", captureId: cap.id });
    return r;
  }

  const needPayPal = () => {
    const pp = paypal();
    if (!pp) throw new HttpsError("failed-precondition", "not-ready");
    return pp;
  };

  return {
    async config() {
      const cfg = cleanConfig(await repo.getConfig());
      const info = paypalInfo();
      return { ready: info.ready, clientId: info.ready ? info.clientId : "", env: info.env, ...cfg };
    },

    async sync({ auth, data }) {
      const { storeId, viaLink } = await storeFor(auth, data?.token);
      if (storeId !== MAIN) {
        const pp = paypal();
        if (pp) {
          const open = await repo.openOrders(storeId, now() - 3 * DAY);
          for (const o of open.slice(0, 3)) {
            try {
              const order = await pp.getOrder(o.id);
              if (order?.status === "APPROVED" || order?.status === "COMPLETED") await settle(storeId, o.id, o, pp);
              else if (order?.status === "VOIDED") await repo.updateOrder(storeId, o.id, { status: "voided" });
            } catch { /* tried again at the next visit */ }
          }
        }
      }
      return status(storeId, viaLink);
    },

    async start({ auth, data }) {
      const { storeId } = await storeFor(auth, data?.token);
      if (storeId === MAIN) throw new HttpsError("failed-precondition", "free");
      const pp = needPayPal();
      const t = await repo.getTenant(storeId);
      if (!t) throw new HttpsError("failed-precondition", "no-account");
      if (t.free) throw new HttpsError("failed-precondition", "free");
      if (t.blocked) throw new HttpsError("permission-denied", "blocked");
      const cfg = cleanConfig(await repo.getConfig());
      const plan = data?.plan === "yearly" && cfg.yearlyEnabled ? "yearly" : "monthly";
      const ch = nextCharge(t, cfg, plan);
      const at = now();
      const invoiceId = `TP-${storeId.slice(0, 10)}-${at.toString(36)}`.toUpperCase();
      const order = await pp.createOrder({
        amount: ch.amount.toFixed(2), currency: ch.currency, customId: storeId, invoiceId,
        description: ch.months === 12 ? "Tahiro POS - 12 months" : "Tahiro POS - 1 month",
        source: data?.source === "card" ? "card" : "paypal",
      }).catch((e) => {
        log("create order failed", { storeId, issue: e?.issue, status: e?.status });
        throw new HttpsError("unavailable", "paypal");
      });
      if (!order?.id) throw new HttpsError("unavailable", "paypal");
      await repo.saveOrder(storeId, order.id, {
        createdAt: at, amount: ch.amount, currency: ch.currency, months: ch.months, kind: ch.kind, plan: ch.plan, status: "created", invoiceId,
      });
      return { orderId: order.id };
    },

    async capture({ auth, data }) {
      const { storeId, viaLink } = await storeFor(auth, data?.token);
      const orderId = String(data?.orderId ?? "");
      if (!/^[A-Z0-9-]{8,40}$/i.test(orderId)) throw new HttpsError("invalid-argument", "order");
      const pp = needPayPal();
      const o = await repo.getOrder(storeId, orderId);
      if (!o) throw new HttpsError("not-found", "order");
      if (o.status !== "captured") await settle(storeId, orderId, o, pp);
      return status(storeId, viaLink);
    },

    async link({ auth }) {
      const { storeId } = await storeFor(auth, null);
      if (storeId === MAIN) throw new HttpsError("failed-precondition", "free");
      const token = await randomToken();
      const at = now();
      await repo.saveCheckout(await hashToken(token), { storeId, uid: auth.uid, createdAt: at, expiresAt: at + DAY });
      return { url: `${browserUrl()}/subscribe?c=${encodeURIComponent(token)}` };
    },

    /** PayPal's messages: answered 200 once checked (even when there is nothing to do), 400 when not from PayPal. */
    async webhook({ headers, body }) {
      const pp = paypal();
      const id = webhookId();
      if (!pp || !id) return { status: 503 };
      const ok = await pp.verifyWebhook({ headers, event: body, webhookId: id }).catch(() => false);
      if (!ok) return { status: 400 };
      const type = String(body?.event_type ?? "");
      const r = body?.resource ?? {};
      try {
        if (type === "CHECKOUT.ORDER.APPROVED") {
          const storeId = r.purchase_units?.[0]?.custom_id;
          const orderId = r.id;
          if (storeId && orderId) {
            const o = await repo.getOrder(storeId, orderId);
            if (o && o.status !== "captured") await settle(storeId, orderId, o, pp).catch(() => undefined);
          }
        } else if (type === "PAYMENT.CAPTURE.COMPLETED") {
          const storeId = r.custom_id;
          const orderId = r.supplementary_data?.related_ids?.order_id;
          if (storeId && orderId) {
            const o = await repo.getOrder(storeId, orderId);
            if (o && o.status !== "captured" && sameAmount(r.amount?.value, o.amount) && r.amount?.currency_code === o.currency) {
              await repo.credit(storeId, {
                id: String(r.id), orderId, amount: o.amount, currency: o.currency, months: o.months, kind: o.kind, method: "paypal",
                payerEmail: null,
              }, now());
              await repo.updateOrder(storeId, orderId, { status: "captured", captureId: String(r.id) });
            }
          }
        } else if (type === "PAYMENT.CAPTURE.REFUNDED" || type === "PAYMENT.CAPTURE.REVERSED") {
          const captureId = capturedIdOfRefund(r) ?? (r.resource_type === "capture" || type === "PAYMENT.CAPTURE.REVERSED" ? r.id : null);
          if (captureId) await repo.refund(String(captureId), now(), type === "PAYMENT.CAPTURE.REFUNDED" ? r.amount?.value : undefined);
        }
      } catch (e) {
        log("webhook handling failed", { type, error: String(e?.message ?? e) });
        return { status: 500 }; // PayPal sends it again later
      }
      return { status: 200 };
    },
  };
}
