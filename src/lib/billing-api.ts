/**
 * The payment server (supabase/functions/billing, a Supabase Edge Function), as the app calls it.
 * Every call is checked there: who is signed in (the account's Firebase ID token), which store,
 * which price, and with PayPal itself that the money arrived — the app only asks.
 * Its address comes with the build (NEXT_PUBLIC_BILLING_URL, set by scripts/termux-deploy.sh);
 * without it the app takes payments by hand (WhatsApp, the platform page).
 */
import { fb } from "@/lib/firebase";
import type { Plan } from "@/lib/billing";

export const BILLING_URL = (process.env.NEXT_PUBLIC_BILLING_URL ?? "").trim().replace(/\/+$/, "");

export type BillingServerConfig = {
  /** false until the platform owner has entered his PayPal keys (scripts/termux-deploy.sh) */
  ready: boolean;
  clientId: string;
  env: "live" | "sandbox";
  currency: string;
  first: number;
  monthly: number;
  yearly: number;
  yearlyEnabled: boolean;
  firstMad: number;
  monthlyMad: number;
  yearlyMad: number;
};

export type BillingStatus = {
  storeId: string;
  email: string | null;
  paidUntil: number | null;
  paidCount: number;
  free: boolean;
  blocked: boolean;
  /** what the next payment costs */
  next: { plan: Plan; kind: "first" | "renewal"; months: number; amount: number; mad: number; currency: string };
  charges: { id: string; at: number; amount: number; currency: string; months: number; method: string; status: string }[];
};

/** The server's refusal: `code` like "functions/permission-denied", `message` one word (payErrorKey). */
const failure = (code: string, message: string) => Object.assign(new Error(message), { code: `functions/${code}` });

async function call<O>(action: string, data: Record<string, unknown> = {}): Promise<O> {
  if (!BILLING_URL) throw failure("not-found", "not-ready-server");
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const user = fb().auth.currentUser;
  if (user) headers.Authorization = `Bearer ${await user.getIdToken()}`;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 60_000);
  let res: Response;
  try {
    res = await fetch(BILLING_URL, { method: "POST", headers, body: JSON.stringify({ action, data }), signal: ctl.signal });
  } catch {
    throw failure("unavailable", "network");
  } finally {
    clearTimeout(timer);
  }
  const body = (await res.json().catch(() => null)) as { result?: O; error?: { code?: string; message?: string } } | null;
  if (!res.ok || !body || body.error || body.result === undefined) {
    throw failure(String(body?.error?.code ?? (res.status >= 500 ? "unavailable" : "internal")), String(body?.error?.message ?? `http-${res.status}`));
  }
  return body.result;
}

/** Prices and the PayPal client id (public). */
export const billingConfig = () => call<BillingServerConfig>("config");

/** The account's subscription and its payments; also completes a payment that was approved but not finished. */
export const billingSync = (token?: string | null) => call<BillingStatus>("sync", { token: token ?? null });

/** A PayPal order for the next payment of this account (or of the account the link belongs to). */
export const billingStart = (plan: Plan, token?: string | null, source?: string) =>
  call<{ orderId: string }>("start", { plan, token: token ?? null, source: source ?? "paypal" });

/** Takes the approved payment and extends the subscription. */
export const billingCapture = (orderId: string, token?: string | null) =>
  call<BillingStatus>("capture", { orderId, token: token ?? null });

/** A link to the payment page that works without signing in (24 hours), for the Android/Windows apps. */
export const billingLink = () => call<{ url: string }>("link");
