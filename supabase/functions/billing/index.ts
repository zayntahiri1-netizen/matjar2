/**
 * Tahiro POS payment server — Supabase Edge Function "billing" (free plan, no card).
 * Deployed by GitHub Actions (.github/workflows/build.yml → payment-server); its settings are
 * written by scripts/termux-deploy.sh into the project's secrets (Supabase → Edge Functions → Secrets):
 *
 *   PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET, PAYPAL_ENV (live | sandbox), PAYPAL_WEBHOOK_ID
 *   BILLING_ROBOT_EMAIL, BILLING_ROBOT_PASSWORD   the Firebase account it writes Firestore with
 *   FIREBASE_PROJECT_ID, FIREBASE_API_KEY, PLATFORM_OWNERS, BROWSER_URL
 *
 * POST {action, data} with the signed-in account's Firebase ID token (Authorization: Bearer …):
 *   config · sync · start · capture · link · ping (keeps the free project awake)
 * POST …/billing/paypal-webhook   PayPal's own signed messages
 */
import postgres from "npm:postgres@3.4.5";
import { makeHandlers } from "../_shared/handlers.mjs";
import { BillingError, httpStatus } from "../_shared/errors.mjs";
import { paypalClient } from "../_shared/paypal.mjs";
import { firestoreClient } from "../_shared/firestore.mjs";
import { restRepo } from "../_shared/repo.mjs";
import { firebaseVerifier, GOOGLE_KEYS } from "../_shared/verify.mjs";

/** Settings are read on every call, so a new secret works without a new deployment. */
const env = (k: string, fallback = "") => (Deno.env.get(k) ?? "").trim() || fallback;

const PROJECT = env("FIREBASE_PROJECT_ID", "matjar1-a6721");
const BROWSER = () => env("BROWSER_URL", `https://${PROJECT}.firebaseapp.com`).replace(/\/+$/, "");
// the website's public key (src/lib/firebase.ts); it only identifies the project
const API_KEY = () => env("FIREBASE_API_KEY", "AIzaSyDfUVCOnGpYD1JwQdGAMEfVEGk7yckU2mE");

const verify = firebaseVerifier({ projectId: PROJECT, keysUrl: env("GOOGLE_KEYS_URL", GOOGLE_KEYS) });

let fsClient: ReturnType<typeof firestoreClient> | null = null;
let fsKey = "";
function firestore() {
  const key = `${env("BILLING_ROBOT_EMAIL")}|${env("BILLING_ROBOT_PASSWORD")}`;
  if (!fsClient || fsKey !== key) {
    fsClient = firestoreClient({
      projectId: PROJECT,
      apiKey: API_KEY(),
      email: env("BILLING_ROBOT_EMAIL"),
      password: env("BILLING_ROBOT_PASSWORD"),
      referer: `https://${PROJECT}.web.app/`,
      firestoreBase: env("FIRESTORE_BASE", "https://firestore.googleapis.com"),
      identityBase: env("IDENTITY_BASE", "https://identitytoolkit.googleapis.com"),
    });
    fsKey = key;
  }
  return fsClient;
}

const ppEnv = () => (env("PAYPAL_ENV") === "sandbox" ? "sandbox" : "live");
let ppClient: ReturnType<typeof paypalClient> | null = null;
let ppKey = "";
function paypal() {
  const id = env("PAYPAL_CLIENT_ID");
  const secret = env("PAYPAL_CLIENT_SECRET");
  // without the robot the server could not write the paid months: not ready either
  if (!id || !secret || secret === "none" || !env("BILLING_ROBOT_EMAIL") || !env("BILLING_ROBOT_PASSWORD")) return null;
  const key = `${id}|${secret}|${ppEnv()}`;
  if (!ppClient || ppKey !== key) {
    ppClient = paypalClient({ clientId: id, secret, env: ppEnv(), base: env("PAYPAL_BASE") || undefined });
    ppKey = key;
  }
  return ppClient;
}

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

const handlers = makeHandlers({
  repo: new Proxy({}, { get: (_t, k) => (restRepo(firestore()) as Record<string | symbol, unknown>)[k] }),
  paypal,
  paypalInfo: () => ({ ready: Boolean(paypal()), clientId: env("PAYPAL_CLIENT_ID"), env: ppEnv() }),
  owners: () => env("PLATFORM_OWNERS").toLowerCase().split(",").map((s) => s.trim()).filter(Boolean),
  browserUrl: BROWSER,
  webhookId: () => (env("PAYPAL_WEBHOOK_ID") === "none" ? "" : env("PAYPAL_WEBHOOK_ID")),
  randomToken: () => b64url(crypto.getRandomValues(new Uint8Array(24))),
  hashToken: async (t: string) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(t)))),
  log: (msg: string, data: unknown) => console.warn(msg, JSON.stringify(data)),
});

/** One small write in the project's database: Supabase pauses free projects that stay idle a week. */
async function heartbeat(): Promise<boolean> {
  const url = Deno.env.get("SUPABASE_DB_URL");
  if (!url) return false;
  const sql = postgres(url, { prepare: false, max: 1, idle_timeout: 2, connect_timeout: 10 });
  try {
    await sql`create schema if not exists tahiro`;
    await sql`create table if not exists tahiro.heartbeat (id int primary key, at timestamptz not null default now())`;
    await sql`insert into tahiro.heartbeat (id, at) values (1, now()) on conflict (id) do update set at = excluded.at`;
    return true;
  } finally {
    await sql.end({ timeout: 2 });
  }
}

/** The sites that may call (website, and the Android and Windows apps, which load the same origin). */
function corsFor(origin: string): Record<string, string> {
  const ok = /^https:\/\/matjar1-a6721\.(web\.app|firebaseapp\.com)$/.test(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  return {
    "Access-Control-Allow-Origin": ok ? origin : `https://${PROJECT}.web.app`,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, content-type, x-client-info, apikey",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

const reply = (body: unknown, status: number, headers: Record<string, string>) =>
  new Response(JSON.stringify(body), { status, headers: { ...headers, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const cors = corsFor(req.headers.get("origin") ?? "");
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

  if (url.pathname.endsWith("/paypal-webhook")) {
    if (req.method !== "POST") return new Response("POST only", { status: 405 });
    const body = await req.json().catch(() => null);
    const headers = Object.fromEntries([...req.headers].map(([k, v]) => [k.toLowerCase(), v]));
    const r = await handlers.webhook({ headers, body }).catch((e: unknown) => {
      console.error("webhook", String((e as Error)?.message ?? e));
      return { status: 500 };
    });
    return new Response(null, { status: r.status });
  }

  if (req.method !== "POST") return reply({ error: { code: "invalid-argument", message: "post" } }, 405, cors);
  const body = await req.json().catch(() => null) as { action?: string; data?: Record<string, unknown> } | null;
  const action = String(body?.action ?? "");
  const data = body?.data && typeof body.data === "object" ? body.data : {};
  const bearer = /^Bearer\s+(\S+)$/i.exec(req.headers.get("authorization") ?? "")?.[1];
  const auth = bearer ? await verify(bearer).catch(() => null) : null;

  try {
    let result: unknown;
    switch (action) {
      case "config": result = await handlers.config(); break;
      case "sync": result = await handlers.sync({ auth, data }); break;
      case "start": result = await handlers.start({ auth, data }); break;
      case "capture": result = await handlers.capture({ auth, data }); break;
      case "link": result = await handlers.link({ auth }); break;
      case "ping": result = { ok: true, awake: await heartbeat().catch(() => false), at: new Date().toISOString() }; break;
      default: throw new BillingError("invalid-argument", "action");
    }
    return reply({ result }, 200, cors);
  } catch (e) {
    if (e instanceof BillingError) return reply({ error: { code: e.code, message: e.message } }, httpStatus(e.code), cors);
    console.error(action, String((e as Error)?.message ?? e));
    return reply({ error: { code: "internal", message: "internal" } }, 500, cors);
  }
});
