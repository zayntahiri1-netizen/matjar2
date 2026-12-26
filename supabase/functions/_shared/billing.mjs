/**
 * Subscription rules of the payment server (Supabase Edge Function) — the same rules as the app
 * (src/lib/billing.ts):
 * the first payment of an account costs `first` (one month), every other month `monthly`;
 * a payment adds calendar months after the end of the paid time (no day is lost when paying early).
 */

export const DEFAULTS = Object.freeze({
  currency: "USD",
  first: 1,
  monthly: 20,
  yearly: 200,
  yearlyEnabled: false,
  firstMad: 10,
  monthlyMad: 200,
  yearlyMad: 2000,
  remindDays: 5,
});

const amount = (v, d, max = 100000) => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) && n > 0 && n <= max ? Math.round(n * 100) / 100 : d;
};

/** platform/config as the platform owner typed it → safe values. */
export function cleanConfig(raw) {
  const r = raw ?? {};
  const days = Number(r.remindDays);
  return {
    currency: typeof r.currency === "string" && /^[A-Z]{3}$/.test(r.currency) ? r.currency : DEFAULTS.currency,
    first: amount(r.first, DEFAULTS.first),
    monthly: amount(r.monthly, DEFAULTS.monthly),
    yearly: amount(r.yearly, DEFAULTS.yearly),
    yearlyEnabled: r.yearlyEnabled === true,
    firstMad: amount(r.firstMad, DEFAULTS.firstMad, 1_000_000),
    monthlyMad: amount(r.monthlyMad, DEFAULTS.monthlyMad, 1_000_000),
    yearlyMad: amount(r.yearlyMad, DEFAULTS.yearlyMad, 1_000_000),
    remindDays: Number.isInteger(days) && days >= 1 && days <= 30 ? days : DEFAULTS.remindDays,
  };
}

/** What the next payment of an account costs. */
export function nextCharge(tenant, cfg, plan = "monthly") {
  if (plan === "yearly" && cfg.yearlyEnabled) {
    return { plan: "yearly", kind: "renewal", months: 12, amount: cfg.yearly, mad: cfg.yearlyMad, currency: cfg.currency };
  }
  const first = !tenant || !tenant.paidCount;
  return {
    plan: "monthly",
    kind: first ? "first" : "renewal",
    months: 1,
    amount: first ? cfg.first : cfg.monthly,
    mad: first ? cfg.firstMad : cfg.monthlyMad,
    currency: cfg.currency,
  };
}

/** `ms` plus `n` calendar months (UTC; the 31st becomes the last day of a shorter month). */
export function addMonths(ms, n) {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + n;
  const day = d.getUTCDate();
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return Date.UTC(y, m, Math.min(day, last), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds());
}

export const extendFrom = (paidUntil, now, months) => addMonths(Math.max(paidUntil ?? 0, now), months);

/** Two money values are the same amount (PayPal sends "20.00", the order kept 20). */
export const sameAmount = (a, b) => Math.round(Number(a) * 100) === Math.round(Number(b) * 100);

export const WORKER_DOMAIN_RE = /@staff\.[a-z0-9.-]+$/i;

/** The capture inside an order or capture response of PayPal. */
export function captureOf(order) {
  const pu = order?.purchase_units?.[0];
  const c = pu?.payments?.captures?.[0];
  if (!c) return null;
  return {
    id: String(c.id ?? ""),
    status: String(c.status ?? ""),
    amount: c.amount?.value ?? null,
    currency: c.amount?.currency_code ?? null,
    customId: c.custom_id ?? pu?.custom_id ?? null,
    payerEmail: order?.payer?.email_address ?? null,
    payerId: order?.payer?.payer_id ?? null,
  };
}

/** The capture id a refund points to (its "up" link). */
export function capturedIdOfRefund(refund) {
  const up = (refund?.links ?? []).find((l) => l?.rel === "up" && /\/captures\//.test(String(l.href ?? "")));
  if (!up) return null;
  const m = /\/captures\/([^/?#]+)/.exec(String(up.href));
  return m ? m[1] : null;
}
