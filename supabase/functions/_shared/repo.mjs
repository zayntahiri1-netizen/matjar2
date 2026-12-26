/**
 * Where the payment server keeps things in Firestore (written by the billing robot; the security
 * rules let it touch only these fields and documents):
 *
 *   tenants/{storeId}                     paidUntil, firstPaidAt, lastPaidAt, paidCount, paidTotal
 *   tenants/{storeId}/charges/{captureId} one per payment (read by the owner and the platform owner)
 *   tenants/{storeId}/orders/{orderId}    PayPal orders this account started
 *   captures/{captureId}                  capture → store, for refunds
 *   checkouts/{sha256(token)}             24-hour payment links of the Android/Windows apps
 *   platform/config                       prices typed by the platform owner (public)
 *
 * Adding a payment is all-or-nothing and happens once per PayPal capture: the account, the payment
 * line and the capture index are written in one commit, and the commit only goes through if the
 * account is still the version that was read and the payment line does not exist yet.
 */
import { addMonths, extendFrom } from "./billing.mjs";
import { isConflict, seg, ts } from "./firestore.mjs";

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const round2 = (v) => Math.round(Number(v) * 100) / 100;

export function tenantOf(d) {
  if (!d) return null;
  return {
    email: typeof d.email === "string" ? d.email : null,
    paidUntil: num(d.paidUntil),
    firstPaidAt: num(d.firstPaidAt),
    paidCount: num(d.paidCount) ?? 0,
    paidTotal: num(d.paidTotal) ?? 0,
    free: d.free === true,
    blocked: d.blocked === true,
  };
}

const TRIES = 5;

export function restRepo(fs) {
  const tenant = (id) => `tenants/${seg(id)}`;
  const order = (storeId, id) => `${tenant(storeId)}/orders/${seg(id)}`;
  const charge = (storeId, id) => `${tenant(storeId)}/charges/${seg(id)}`;

  return {
    async getConfig() {
      const d = await fs.get("platform/config", { auth: false });
      return d ? d.data : null;
    },
    async getTenant(storeId) {
      const d = await fs.get(tenant(storeId));
      return d ? tenantOf(d.data) : null;
    },
    async saveOrder(storeId, orderId, data) {
      await fs.set(order(storeId, orderId), { ...data, createdAt: ts(data.createdAt) });
    },
    async getOrder(storeId, orderId) {
      const d = await fs.get(order(storeId, orderId));
      return d ? { id: d.id, ...d.data } : null;
    },
    async updateOrder(storeId, orderId, patch) {
      await fs.merge(order(storeId, orderId), { ...patch, updatedAt: ts(Date.now()) });
    },
    /** Orders not finished yet (newest first): a payment approved while the app was closed is completed. */
    async openOrders(storeId, sinceMs) {
      const rows = await fs.query(tenant(storeId), "orders", { where: ["createdAt", ">", ts(sinceMs)], orderBy: ["createdAt", "desc"], limit: 5 });
      return rows.map((d) => ({ id: d.id, ...d.data })).filter((o) => o.status === "created" || o.status === "pending");
    },
    /** Adds the months of one payment, once (a second call with the same capture changes nothing). */
    async credit(storeId, ch, now) {
      for (let i = 0; i < TRIES; i++) {
        const [t, c] = await Promise.all([fs.get(tenant(storeId)), fs.get(charge(storeId, ch.id))]);
        if (!t) throw new Error("no-tenant");
        const cur = tenantOf(t.data);
        if (c) return { credited: false, paidUntil: cur.paidUntil };
        const paidUntil = extendFrom(cur.paidUntil, now, ch.months);
        try {
          await fs.commit([
            fs.updateWrite(tenant(storeId), {
              paidUntil: ts(paidUntil),
              lastPaidAt: ts(now),
              ...(cur.firstPaidAt ? {} : { firstPaidAt: ts(now) }),
              paidCount: cur.paidCount + 1,
              paidTotal: round2(cur.paidTotal + Number(ch.amount)),
              updatedAt: ts(now),
            }, t.updateTime),
            fs.createWrite(charge(storeId, ch.id), {
              at: ts(now), amount: Number(ch.amount), currency: ch.currency, months: ch.months, kind: ch.kind,
              method: ch.method, orderId: ch.orderId ?? null, payerEmail: ch.payerEmail ?? null, status: "completed",
              paidUntil: ts(paidUntil),
            }),
            fs.setWrite(`captures/${seg(ch.id)}`, { storeId, orderId: ch.orderId ?? null, months: ch.months, amount: Number(ch.amount), at: ts(now) }),
          ]);
          return { credited: true, paidUntil };
        } catch (e) {
          if (!isConflict(e)) throw e;
          // the account changed meanwhile (another payment, the platform owner): read it again
        }
      }
      throw new Error("busy");
    },
    /** A refund or a chargeback takes the months of that payment back (once). */
    async refund(captureId, now, refundAmount) {
      for (let i = 0; i < TRIES; i++) {
        const idx = await fs.get(`captures/${seg(captureId)}`);
        if (!idx) return false;
        const storeId = String(idx.data.storeId ?? "");
        const [t, c] = await Promise.all([fs.get(tenant(storeId)), fs.get(charge(storeId, captureId))]);
        if (!t || !c || c.data.status === "refunded") return false;
        const paid = c.data;
        // a partial refund leaves the month as it is
        if (refundAmount !== undefined && refundAmount !== null && Math.round(Number(refundAmount) * 100) < Math.round(Number(paid.amount) * 100)) return false;
        const cur = tenantOf(t.data);
        const back = cur.paidUntil ? addMonths(cur.paidUntil, -Number(paid.months || 1)) : null;
        try {
          await fs.commit([
            fs.updateWrite(tenant(storeId), {
              paidUntil: back ? ts(back) : null,
              paidTotal: round2(cur.paidTotal - Number(paid.amount || 0)),
              updatedAt: ts(now),
            }, t.updateTime),
            fs.updateWrite(charge(storeId, captureId), { status: "refunded", refundedAt: ts(now) }, c.updateTime),
          ]);
          return true;
        } catch (e) {
          if (!isConflict(e)) throw e;
        }
      }
      throw new Error("busy");
    },
    async saveCheckout(hash, data) {
      await fs.set(`checkouts/${seg(hash)}`, { ...data, createdAt: ts(data.createdAt), expiresAt: ts(data.expiresAt) });
    },
    async getCheckout(hash) {
      const d = await fs.get(`checkouts/${seg(hash)}`);
      if (!d) return null;
      return { storeId: d.data.storeId, uid: d.data.uid ?? null, createdAt: num(d.data.createdAt), expiresAt: num(d.data.expiresAt) };
    },
    async charges(storeId, limit) {
      const rows = await fs.query(tenant(storeId), "charges", { orderBy: ["at", "desc"], limit });
      return rows.map((d) => {
        const x = d.data;
        return { id: d.id, at: num(x.at), amount: Number(x.amount ?? 0), currency: String(x.currency ?? ""), months: Number(x.months ?? 1), method: String(x.method ?? ""), status: String(x.status ?? "") };
      });
    },
  };
}
