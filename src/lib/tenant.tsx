"use client";

/**
 * Which store the signed-in account works in, and whether its subscription lets it work.
 *
 *   platform owner  an owner e-mail of firebase/firestore.rules → the first store ("main"), always free
 *   subscriber      any other confirmed e-mail → his own store stores/{uid}; at his first sign-in
 *                   the app creates his account document tenants/{uid} and a short store code
 *   worker          signs in with user name + store code → that store; works while it is paid
 *
 * The answer is kept on the device (per account), so the app opens offline too. The subscription
 * date comes from tenants/{uid} (written by the server after a PayPal payment, or by the platform
 * owner); it is compared with a clock that does not go back (lib/billing.ts → guardedNow).
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { doc, getDocFromServer, onSnapshot, serverTimestamp, writeBatch } from "firebase/firestore";
import { useAuth, type AuthUser } from "@/lib/auth";
import { BROWSER_URL, fb } from "@/lib/firebase";
import { DEFAULT_CONFIG, billingOf, cleanConfig, guardedNow, tenantFromData, type Billing, type PlatformConfig, type TenantDoc } from "@/lib/billing";
import { MAIN_STORE, newStoreCode, setCurrentStore } from "@/lib/tenancy";
import { isNative } from "@/lib/native";

export type TenantRole = "platform" | "owner" | "worker";
/**
 * resolving   first sign-in on this device, asking the cloud
 * need-online first sign-in on this device without internet (nothing saved yet)
 * no-store    a worker whose store code does not exist (any more)
 */
export type TenantState = "signed-out" | "resolving" | "ready" | "need-online" | "no-store" | "error";

type Resolved = { uid: string; storeId: string; code: string; role: TenantRole };
type Saved = Resolved & { tenant: TenantDoc | null; at: number };

export type TenantApi = {
  state: TenantState;
  storeId: string | null;
  /** the store code workers type at sign-in ("main" in the platform owner's store) */
  code: string | null;
  role: TenantRole | null;
  tenant: TenantDoc | null;
  billing: Billing;
  config: PlatformConfig;
  /** the protected clock (ms) */
  now: number;
  error: string | null;
  refresh: () => Promise<void>;
  /** the payment page: here in a browser, in the phone's/computer's own browser from the apps */
  openPayment: () => Promise<void>;
};

const LSK = {
  saved: (uid: string) => `tahiro.tenant.v1.${uid}`,
  clock: "tahiro.clock.v1",
  config: "tahiro.platform.v1",
};

function readLS<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function writeLS(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full / private mode */ }
}

const codeOf = (e: unknown): string => (typeof e === "object" && e && "code" in e ? String((e as { code: unknown }).code) : "");
const coded = (code: string) => Object.assign(new Error(code), { code });

/** Creates the subscriber's account document and claims a free store code (once). */
async function ensureTenant(user: AuthUser): Promise<{ code: string; tenant: TenantDoc | null }> {
  const { db } = fb();
  const ref = doc(db, "tenants", user.uid);
  const t = await getDocFromServer(ref);
  if (t.exists()) {
    const data = t.data() as Record<string, unknown>;
    if (typeof data.code === "string" && data.code) return { code: data.code, tenant: tenantFromData(user.uid, data) };
  }
  let lang: string | null = null;
  try { lang = (JSON.parse(localStorage.getItem("tahiro.i18n.v1") || "{}") as { lang?: string }).lang ?? null; } catch { /* ignore */ }
  for (let i = 0; i < 8; i++) {
    const code = newStoreCode();
    const cref = doc(db, "storeCodes", code);
    const taken = await getDocFromServer(cref).then((s) => s.exists()).catch(() => false);
    if (taken) continue;
    const b = writeBatch(db);
    b.set(cref, { storeId: user.uid, createdAt: serverTimestamp() });
    b.set(ref, { ownerUid: user.uid, email: user.email, code, createdAt: serverTimestamp(), ...(lang ? { lang } : {}) });
    try {
      await b.commit();
      return { code, tenant: null };
    } catch (e) {
      // someone took this code a moment ago: draw another one
      if (codeOf(e) !== "permission-denied") throw e;
    }
  }
  throw coded("no-store");
}

/** Asks the cloud which store this account works in. */
async function resolveAccount(user: AuthUser): Promise<Resolved & { tenant?: TenantDoc | null }> {
  const { db } = fb();
  if (user.worker) {
    const { storeCodeOfWorker } = await import("@/lib/workers");
    const code = storeCodeOfWorker(user.email);
    if (!code) throw coded("no-store");
    if (code === MAIN_STORE) return { uid: user.uid, storeId: MAIN_STORE, code, role: "worker" };
    const s = await getDocFromServer(doc(db, "storeCodes", code));
    const storeId = s.exists() ? String((s.data() as { storeId?: string }).storeId ?? "") : "";
    if (!storeId) throw coded("no-store");
    return { uid: user.uid, storeId, code, role: "worker" };
  }
  // only the platform owner's accounts may read the first store
  try {
    await getDocFromServer(doc(db, "stores", MAIN_STORE));
    return { uid: user.uid, storeId: MAIN_STORE, code: MAIN_STORE, role: "platform" };
  } catch (e) {
    if (codeOf(e) !== "permission-denied") throw e;
  }
  const { code, tenant } = await ensureTenant(user);
  return { uid: user.uid, storeId: user.uid, code, role: "owner", tenant };
}

export const DEFAULT_API: TenantApi = {
  state: "ready", storeId: MAIN_STORE, code: MAIN_STORE, role: "platform", tenant: null, billing: { kind: "free" },
  config: DEFAULT_CONFIG, now: 0, error: null, refresh: async () => undefined, openPayment: async () => undefined,
};

/** Exported for tests (a store in a given subscription state); the app uses TenantProvider. */
export const TenantContext = createContext<TenantApi | null>(null);
const Ctx = TenantContext;

export function TenantProvider({ children }: { children: React.ReactNode }) {
  const auth = useAuth();
  const user = auth.user;
  const [saved, setSaved] = useState<Saved | null>(null);
  const [state, setState] = useState<TenantState>("signed-out");
  const [error, setError] = useState<string | null>(null);
  const [config, setConfig] = useState<PlatformConfig>(DEFAULT_CONFIG);
  const [nowMs, setNowMs] = useState(0);
  const clock = useRef<{ lastSeen: number; offset: number | null }>({ lastSeen: 0, offset: null });
  const [round, setRound] = useState(0);

  /** the protected clock, and what this device remembers of it */
  const tickClock = useCallback(() => {
    const c = clock.current;
    const device = Date.now();
    // online, the server's time decides (a clock set forward by mistake is corrected); offline, it never goes back
    const n = c.offset !== null ? device + c.offset : guardedNow(device, c.lastSeen, null);
    if (c.offset !== null || n > c.lastSeen) {
      c.lastSeen = n;
      writeLS(LSK.clock, n);
    }
    setNowMs(n);
    return n;
  }, []);

  // the clock: what was seen last on this device, then the server's time (Date header of the site)
  useEffect(() => {
    clock.current.lastSeen = readLS<number>(LSK.clock, 0);
    queueMicrotask(tickClock);
    let alive = true;
    const sync = async () => {
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      try {
        const t0 = Date.now();
        const res = await fetch(`${window.location.origin}/manifest.webmanifest`, { method: "HEAD", cache: "no-store" });
        const t1 = Date.now();
        const server = Date.parse(res.headers.get("date") ?? "");
        if (alive && Number.isFinite(server)) {
          clock.current.offset = server + 500 - (t0 + t1) / 2; // the header has whole seconds
          tickClock();
        }
      } catch { /* offline: the saved clock is used */ }
    };
    void sync();
    const minute = setInterval(tickClock, 60_000);
    const half = setInterval(() => void sync(), 30 * 60_000);
    const back = () => { if (document.visibilityState === "visible") { tickClock(); void sync(); } };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("online", back);
    return () => {
      alive = false;
      clearInterval(minute);
      clearInterval(half);
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("online", back);
    };
  }, [tickClock]);

  // prices and support contact (public), kept on the device
  useEffect(() => {
    queueMicrotask(() => setConfig(cleanConfig(readLS<Record<string, unknown> | null>(LSK.config, null))));
    let off: () => void = () => undefined;
    try {
      off = onSnapshot(
        doc(fb().db, "platform", "config"),
        (s) => {
          const raw = s.exists() ? (s.data() as Record<string, unknown>) : null;
          writeLS(LSK.config, raw);
          setConfig(cleanConfig(raw));
        },
        () => undefined,
      );
    } catch { /* no Firestore (pre-rendering) */ }
    return () => off();
  }, []);

  // which store: saved answer first (offline start), then the cloud
  const uid = user?.uid ?? null;
  const worker = user?.worker ?? false;
  const verified = user?.verified ?? false;
  useEffect(() => {
    if (!user || (!worker && !verified)) {
      queueMicrotask(() => { setSaved(null); setState("signed-out"); setError(null); });
      return;
    }
    let alive = true;
    const cached = readLS<Saved | null>(LSK.saved(user.uid), null);
    const usableCache = cached && cached.uid === user.uid && cached.storeId && cached.code ? cached : null;
    queueMicrotask(() => {
      if (!alive) return;
      if (usableCache) {
        setCurrentStore(usableCache.storeId, usableCache.code);
        setSaved(usableCache);
        setState("ready");
      } else {
        setSaved(null);
        setState("resolving");
      }
    });
    (async () => {
      try {
        const r = await resolveAccount(user);
        if (!alive) return;
        const next: Saved = { uid: r.uid, storeId: r.storeId, code: r.code, role: r.role, tenant: r.tenant ?? usableCache?.tenant ?? null, at: Date.now() };
        writeLS(LSK.saved(user.uid), next);
        setCurrentStore(next.storeId, next.code);
        setSaved((prev) => (prev && prev.storeId === next.storeId && prev.tenant && !r.tenant ? { ...next, tenant: prev.tenant } : next));
        setState("ready");
        setError(null);
      } catch (e) {
        if (!alive) return;
        const code = codeOf(e) || "error";
        if (code === "no-store") { setState("no-store"); return; }
        if (usableCache) return; // offline or a passing error: keep working with what this device knows
        const offline = typeof navigator !== "undefined" && navigator.onLine === false;
        setState(offline || code === "unavailable" || code === "auth/network-request-failed" ? "need-online" : "error");
        setError(code);
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `user` changes identity on every token refresh; these fields decide
  }, [uid, worker, verified, round]);

  // the subscription document of a subscriber's store, live
  const storeId = saved?.storeId ?? null;
  const resolvedUid = saved?.uid ?? null;
  useEffect(() => {
    if (!storeId || storeId === MAIN_STORE || !resolvedUid) return;
    let off: () => void = () => undefined;
    try {
      off = onSnapshot(
        doc(fb().db, "tenants", storeId),
        (s) => {
          const t = s.exists() ? tenantFromData(storeId, s.data() as Record<string, unknown>) : null;
          setSaved((prev) => {
            if (!prev || prev.storeId !== storeId) return prev;
            const next = { ...prev, tenant: t, at: Date.now() };
            writeLS(LSK.saved(prev.uid), next);
            return next;
          });
        },
        () => undefined, // offline or no access: the saved copy stays
      );
    } catch { /* ignore */ }
    return () => off();
  }, [storeId, resolvedUid]);

  const refresh = useCallback(async () => {
    tickClock();
    setRound((r) => r + 1);
  }, [tickClock]);

  const openPayment = useCallback(async () => {
    if (typeof window === "undefined") return;
    if (!isNative()) {
      window.location.assign("/subscribe");
      return;
    }
    // inside the Android/Windows app: the phone's/computer's browser (PayPal does not run in an app's web view)
    let url = `${BROWSER_URL}/subscribe`;
    try {
      const api = await import("@/lib/billing-api");
      const r = await api.billingLink();
      if (r.url) url = r.url;
    } catch { /* the page asks for the e-mail and password instead */ }
    window.location.href = url;
  }, []);

  const tenant = saved?.tenant ?? null;
  const billing: Billing = useMemo(() => {
    if (!saved) return { kind: "unknown" };
    if (saved.storeId === MAIN_STORE) return { kind: "free" };
    if (!nowMs) return { kind: "unknown" };
    return billingOf(saved.storeId, tenant ?? (saved.role === "owner" ? tenantFromData(saved.storeId, { ownerUid: saved.uid, code: saved.code }) : null), nowMs);
  }, [saved, tenant, nowMs]);

  const value = useMemo<TenantApi>(() => ({
    state, storeId: saved?.storeId ?? null, code: saved?.code ?? null, role: saved?.role ?? null, tenant, billing, config,
    now: nowMs, error, refresh, openPayment,
  }), [state, saved, tenant, billing, config, nowMs, error, refresh, openPayment]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Outside a TenantProvider (tests of the store): the platform owner's free store. */
export function useTenant(): TenantApi {
  return useContext(Ctx) ?? DEFAULT_API;
}
