/**
 * Subscriptions — the rules every screen uses (no Firebase here, so tests run it directly).
 *
 *   free     the platform owner's store ("main"), or an account the platform owner made free
 *   preview  an account that never paid: the app shows sample data and refuses every change
 *   active   paid until `until`; a reminder window opens `remindDays` before the end
 *   expired  the paid month is over: the app stops completely (online and offline)
 *   blocked  stopped by the platform owner
 *
 * The cloud enforces the same thing (firebase/firestore.rules refuse every read and write of a
 * store that is not free and not paid), and the server writes `paidUntil` (supabase/functions/billing), so a
 * changed app cannot pay itself. On the device the date is checked against a clock that never
 * goes back: turning the phone's date back does not give more days.
 *
 * Prices: PayPal does not take Moroccan dirhams, so a subscriber pays the USD amounts set by the
 * platform owner; the dirham amounts are what the pages show (≈ the same value).
 */

export const DAY = 86_400_000;

/** The subscriber's account document (tenants/{uid}); dates as ms since 1970. */
export type TenantDoc = {
  ownerUid: string;
  email: string | null;
  code: string;
  createdAt: number | null;
  name?: string | null;
  phone?: string | null;
  city?: string | null;
  /** written by the server (PayPal) or by the platform owner (cash payment, gift) */
  paidUntil: number | null;
  firstPaidAt: number | null;
  lastPaidAt: number | null;
  paidCount: number;
  /** total paid, in the platform's currency (USD) */
  paidTotal: number;
  free: boolean;
  blocked: boolean;
  note?: string | null;
};

export type Billing =
  | { kind: "free" }
  | { kind: "preview" }
  | { kind: "active"; until: number; daysLeft: number }
  | { kind: "expired"; until: number }
  | { kind: "blocked" }
  | { kind: "unknown" };

/** May this store be used now? */
export const usable = (b: Billing): boolean => b.kind === "free" || b.kind === "active";

/** Whole days left, rounded up (23 hours left = 1 day). */
export const daysLeft = (until: number, now: number): number => Math.max(0, Math.ceil((until - now) / DAY));

export function billingOf(storeId: string, t: TenantDoc | null, now: number): Billing {
  if (storeId === "main") return { kind: "free" };
  if (!t) return { kind: "unknown" };
  if (t.blocked) return { kind: "blocked" };
  if (t.free) return { kind: "free" };
  if (!t.paidUntil) return { kind: "preview" };
  if (t.paidUntil > now) return { kind: "active", until: t.paidUntil, daysLeft: daysLeft(t.paidUntil, now) };
  return { kind: "expired", until: t.paidUntil };
}

/** `ms` plus `n` calendar months (the 31st becomes the last day of a shorter month), same time of day (UTC). */
export function addMonths(ms: number, n: number): number {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + n;
  const day = d.getUTCDate();
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return Date.UTC(y, m, Math.min(day, last), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds());
}

/** A payment of `months` months: from the end of the paid time if it is still running (no day is lost), else from now. */
export const extendFrom = (paidUntil: number | null, now: number, months: number): number =>
  addMonths(Math.max(paidUntil ?? 0, now), months);

export type Plan = "monthly" | "yearly";

export type PlatformConfig = {
  /** what PayPal charges */
  currency: string;
  first: number;
  monthly: number;
  yearly: number;
  yearlyEnabled: boolean;
  /** what the pages show, in dirhams */
  firstMad: number;
  monthlyMad: number;
  yearlyMad: number;
  /** the reminder window opens this many days before the end */
  remindDays: number;
  /** support contact shown to subscribers (international number, digits only) */
  whatsapp: string;
  supportEmail: string;
};

export const DEFAULT_CONFIG: PlatformConfig = {
  currency: "USD",
  first: 1,
  monthly: 20,
  yearly: 200,
  yearlyEnabled: false,
  firstMad: 10,
  monthlyMad: 200,
  yearlyMad: 2000,
  remindDays: 5,
  whatsapp: "",
  supportEmail: "",
};

const money = (v: unknown, d: number, max = 100000) => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) && n > 0 && n <= max ? Math.round(n * 100) / 100 : d;
};

/** The platform document as typed by the owner → safe values (a missing or wrong field keeps its default). */
export function cleanConfig(raw: Record<string, unknown> | null | undefined): PlatformConfig {
  const r = raw ?? {};
  const days = Number(r.remindDays);
  const currency = typeof r.currency === "string" && /^[A-Z]{3}$/.test(r.currency) ? r.currency : DEFAULT_CONFIG.currency;
  return {
    currency,
    first: money(r.first, DEFAULT_CONFIG.first),
    monthly: money(r.monthly, DEFAULT_CONFIG.monthly),
    yearly: money(r.yearly, DEFAULT_CONFIG.yearly),
    yearlyEnabled: r.yearlyEnabled === true,
    firstMad: money(r.firstMad, DEFAULT_CONFIG.firstMad, 1_000_000),
    monthlyMad: money(r.monthlyMad, DEFAULT_CONFIG.monthlyMad, 1_000_000),
    yearlyMad: money(r.yearlyMad, DEFAULT_CONFIG.yearlyMad, 1_000_000),
    remindDays: Number.isInteger(days) && days >= 1 && days <= 30 ? days : DEFAULT_CONFIG.remindDays,
    whatsapp: typeof r.whatsapp === "string" ? r.whatsapp.replace(/[^\d]/g, "").slice(0, 15) : "",
    supportEmail: typeof r.supportEmail === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.supportEmail.trim()) ? r.supportEmail.trim() : "",
  };
}

/** What the next payment of this account costs: the first month has its own price (monthly plan only). */
export function nextCharge(t: Pick<TenantDoc, "paidCount"> | null, cfg: PlatformConfig, plan: Plan = "monthly") {
  if (plan === "yearly" && cfg.yearlyEnabled) {
    return { plan, kind: "renewal" as const, months: 12, amount: cfg.yearly, mad: cfg.yearlyMad, currency: cfg.currency };
  }
  const first = !t || !t.paidCount;
  return {
    plan: "monthly" as const,
    kind: first ? ("first" as const) : ("renewal" as const),
    months: 1,
    amount: first ? cfg.first : cfg.monthly,
    mad: first ? cfg.firstMad : cfg.monthlyMad,
    currency: cfg.currency,
  };
}

/** Today as YYYY-MM-DD on this device (for "show the reminder once a day"). */
export const dayKey = (ms: number): string => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** The reminder window: open when the end is near, at most once a day. */
export function reminderDue(b: Billing, cfg: Pick<PlatformConfig, "remindDays">, lastShownDay: string | null, now: number): boolean {
  if (b.kind !== "active") return false;
  if (b.daysLeft > cfg.remindDays) return false;
  return lastShownDay !== dayKey(now);
}

/**
 * A clock that never goes back: the largest of the device's time, the last time seen on this
 * device and the server's time (when known). Turning the date back cannot reopen an expired month.
 */
export function guardedNow(deviceNow: number, lastSeen: number, serverOffset: number | null): number {
  const server = serverOffset === null ? 0 : deviceNow + serverOffset;
  return Math.max(deviceNow, lastSeen, server);
}

/** The account document from Firestore (Timestamps or numbers) → TenantDoc. */
export function tenantFromData(id: string, d: Record<string, unknown> | null | undefined): TenantDoc | null {
  if (!d) return null;
  const ms = (v: unknown): number | null => {
    if (v === null || v === undefined) return null;
    if (typeof v === "number") return Number.isFinite(v) ? v : null;
    if (typeof v === "object" && v && "toMillis" in v && typeof (v as { toMillis: unknown }).toMillis === "function") {
      return (v as { toMillis: () => number }).toMillis();
    }
    if (typeof v === "object" && v && "seconds" in v) return Number((v as { seconds: number }).seconds) * 1000;
    if (typeof v === "string") { const n = Date.parse(v); return Number.isFinite(n) ? n : null; }
    return null;
  };
  return {
    ownerUid: typeof d.ownerUid === "string" ? d.ownerUid : id,
    email: typeof d.email === "string" ? d.email : null,
    code: typeof d.code === "string" ? d.code : "",
    createdAt: ms(d.createdAt),
    name: typeof d.name === "string" ? d.name : null,
    phone: typeof d.phone === "string" ? d.phone : null,
    city: typeof d.city === "string" ? d.city : null,
    paidUntil: ms(d.paidUntil),
    firstPaidAt: ms(d.firstPaidAt),
    lastPaidAt: ms(d.lastPaidAt),
    paidCount: typeof d.paidCount === "number" ? d.paidCount : 0,
    paidTotal: typeof d.paidTotal === "number" ? d.paidTotal : 0,
    free: d.free === true,
    blocked: d.blocked === true,
    note: typeof d.note === "string" ? d.note : null,
  };
}
