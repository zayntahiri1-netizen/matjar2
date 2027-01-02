"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { CartLine, Coupon, Entity, Lists, Member, Perms, Product, Sale, SaleItem, SaleTab, Session, Shop, Snapshot, Staff, SyncOp } from "@/lib/types";
import { ENTITIES } from "@/lib/types";
import { OPEN_CATEGORY_NAME, isOpenCategory, openCategoryId, partyTotals, shiftExpectation } from "@/lib/metrics";
import { cartTotals, isAdHoc, lineBaseQty, lineTotal, splitPayment } from "@/lib/cart";
import { couponForSale, couponProblem, localDay, newCouponCode, saleTotals } from "@/lib/coupons";
import { allocate, round2, round3, round6, sum2 } from "@/lib/money";
import { nextCode } from "@/lib/recall";
import { useAuth } from "@/lib/auth";
import { fb } from "@/lib/firebase";
import {
  activeShops, catalogGroup, catalogKeyOf, homeShopId, isShareable, mirrorCategory, mirrorProduct, toLists, viewOf,
} from "@/lib/shops";
import { emptyJournal, pendingOps, type PendingOp, type SyncJournal } from "@/lib/sync/core";
import { SyncEngine, type Access, type EngineStatus, type SavedState, type Setup } from "@/lib/sync/engine";
import { firestoreRemote, type Remote, type Scope } from "@/lib/sync/remote";
import { idbDel, idbGet, idbSet } from "@/lib/sync/idb";
import { invoiceDepartment, lineDepartment } from "@/lib/departments";
import { planSaleErase } from "@/lib/sale-delete";
import { OWNER_PERMS } from "@/lib/seed-perms";
import { useTenant } from "@/lib/tenant";
import { usable } from "@/lib/billing";
import { homePublicId } from "@/lib/tenancy";

/* ─────────────────────────── helpers ─────────────────────────── */

export const uid = (p = "id") =>
  `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

const LS = {
  /** journal of changes not yet confirmed by the cloud (synchronous = never lost), one per account */
  journal: (user: string) => `tahiro.sync.v2.${user}`,
  /** journal of versions before worker accounts (one account per device) */
  legacyJournal: "tahiro.sync.v2",
  /** pre-Firebase outbox, migrated into the journal once */
  legacyOutbox: "tahiro.outbox.v1",
  tabs: "tahiro.tabs.v1",
  staff: "tahiro.activeStaff.v1",
  device: "tahiro.device.v1",
  /** the shop the owner last worked in on this device */
  shop: "tahiro.shop.v1",
  /** last known member document of a worker (so he can work offline after a restart) */
  member: (user: string) => `tahiro.member.v1.${user}`,
};
/** IndexedDB key of this device's copy of the data (+ sync cursors), one per account */
const IDB_STATE = (user: string) => `state.v2.${user}`;
const IDB_LEGACY = "state.v2";

function readLS<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function writeLS(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    /* quota / private mode — the app still works in memory */
    return false;
  }
}
function removeLS(key: string) {
  try { localStorage.removeItem(key); } catch { /* ignore */ }
}

/** The account's journal; the one-account journal of earlier versions is taken over by the owner who made it. */
function readJournal(user: string, legacyOwner: string | null): SyncJournal {
  const j = readLS<SyncJournal | null>(LS.journal(user), null);
  if (j && j.v === 2) return j;
  if (legacyOwner === user) {
    const old = readLS<SyncJournal | null>(LS.legacyJournal, null);
    if (old && old.v === 2) return old;
    const legacy = readLS<SyncOp[]>(LS.legacyOutbox, []);
    const out = emptyJournal();
    for (const op of legacy) out.outbox.push({ ...op, seq: ++out.seq } as PendingOp);
    return out;
  }
  return emptyJournal();
}

export function detectDevice(): string {
  if (typeof navigator === "undefined") return "desktop";
  const ua = navigator.userAgent;
  const stored = typeof localStorage !== "undefined" ? localStorage.getItem(LS.device) : null;
  if (stored) return stored;
  if (/tablet|ipad|playbook|silk/i.test(ua)) return "tablet";
  if (/mobi|iphone|android.*mobile|windows phone/i.test(ua)) return "phone";
  return "desktop";
}
export const DEVICE_ICON: Record<string, string> = {
  phone: "📱", tablet: "📲", desktop: "🖥️", web: "🌐", server: "☁️", "pos-terminal": "🧾",
};

export type SyncStatus = "booting" | "online" | "offline" | "syncing";

type Row = Record<string, unknown>;

/** Rows a worker only ever sees when he created them himself. */
const OWN_ROWS: Entity[] = ["sales", "saleItems", "purchases", "purchaseItems", "payments", "expenses", "shifts", "audit"];

/** What a worker's device asks the cloud for (the rules refuse anything wider). */
export function workerScope(member: Pick<Member, "uid" | "shopId">) {
  return (entity: Entity): Scope =>
    entity === "staff" ? { field: "uid", value: member.uid }
      : OWN_ROWS.includes(entity) ? { field: "by", value: member.uid }
        : { field: "shopId", value: member.shopId };
}

/** Upserts rows (by id) into one list: changed rows stay in place, new rows go first. */
function putRows<K extends keyof Lists>(L: Lists, key: K, rows: Lists[K][number][]): Lists {
  if (!rows.length) return L;
  const byId = new Map(rows.map((r) => [(r as { id: string }).id, r]));
  const list = L[key] as Lists[K][number][];
  const kept = list.map((r) => {
    const id = (r as { id: string }).id;
    const n = byId.get(id);
    if (n) byId.delete(id);
    return n ?? r;
  });
  return { ...L, [key]: [...byId.values(), ...kept] } as Lists;
}
function dropRows<K extends keyof Lists>(L: Lists, key: K, ids: Set<string>): Lists {
  return { ...L, [key]: (L[key] as { id: string }[]).filter((r) => !ids.has(r.id)) } as Lists;
}

/** Keeps only the given fields (a partial op: the rest of the cloud document is not touched). */
const pick = (row: object, fields: string[]): Row => {
  const out: Row = {};
  for (const f of fields) if (f in row) out[f] = (row as Row)[f];
  return out;
};

/** Short tag that keeps invoice numbers of different workers apart (INV-ALI-0007). */
function refTag(session: Session | null): string {
  if (!session || session.kind === "owner") return "";
  const raw = (session.member.username || session.member.name || session.uid).normalize("NFKD").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  return (raw || session.uid.replace(/[^A-Za-z0-9]/g, "").toUpperCase()).slice(0, 6);
}

/** Next invoice number: one more than the highest already used with this tag (gaps after deletions never repeat a number). */
export function nextRef(prefix: string, refs: string[], tag: string, pad = 5): string {
  const re = tag ? new RegExp(`^${prefix}-${tag}-(\\d+)$`) : new RegExp(`^${prefix}-(\\d+)$`);
  let max = 0;
  for (const r of refs) {
    const m = re.exec(r);
    if (m) max = Math.max(max, Number(m[1]));
  }
  const n = String(max + 1).padStart(tag ? 4 : pad, "0");
  return tag ? `${prefix}-${tag}-${n}` : `${prefix}-${n}`;
}

/* ─────────────────────────── domain payloads ─────────────────────────── */

export type SaleInput = {
  lines: CartLine[];
  discount: number;
  discountIsPct: boolean;
  customerId: string | null;
  customerName: string | null;
  note?: string;
  /** cash the customer handed over (may be more than the invoice: the rest is change) */
  received: number;
  /** paid by card / bank transfer */
  card: number;
  /** with a customer: cash above the invoice pays down his old debt instead of being change */
  excessToDebt?: boolean;
  tabLabel?: string;
  /** a next-visit coupon shown by the customer: its discount replaces `discount` */
  couponId?: string | null;
};

export type SaleResult = {
  saleId: string; ref: string; total: number; sale: Sale; items: SaleItem[]; change: number; toDebt: number;
  /** the next-visit coupon this invoice earned (printed on it) */
  coupon: Coupon | null;
};

export type PurchaseInput = {
  lines: CartLine[];
  discount: number;
  supplierId: string | null;
  supplierName: string | null;
  note?: string;
  paidCash: number;
  paidBank: number;
  /** the supplier's own invoice number and date (typed or read from the photo) */
  supplierRef?: string | null;
  invoiceDate?: string | null;
};

export type PurchaseResult = { purchaseId: string; ref: string; total: number; credit: number; excess: number };

export type ShopInput = { name: string; type?: string; currency?: string; catalogOf?: string | null };

export type WorkerInput = {
  /** existing staff row when editing */
  staffId?: string;
  name: string;
  username: string;
  /** required for a new worker; for an existing one only with `currentPassword` (password change) */
  password?: string;
  currentPassword?: string;
  shopId: string;
  role: "manager" | "cashier";
  perms: Perms;
  commissionPct: number;
  color?: string;
  emoji?: string | null;
  active: boolean;
};

export type StoreApi = {
  /** the current shop, as every screen sees it */
  snap: Snapshot | null;
  /** every shop (owner devices): for totals across shops */
  lists: Lists | null;
  shops: Shop[];
  shopId: string | null;
  setShopId: (id: string) => void;
  addShop: (s: ShopInput) => string | null;
  /** who is signed in on this device */
  session: Session | null;
  isOwner: boolean;
  /** permission of the signed-in worker (the owner can do everything) */
  can: (p: keyof Perms) => boolean;
  status: SyncStatus;
  pending: SyncOp[];
  lastSync: string | null;
  device: string;
  setDevice: (d: string) => void;
  tabs: SaleTab[];
  activeTabId: string;
  setActiveTab: (id: string) => void;
  newTab: (name?: string) => string;
  closeTab: (id: string) => void;
  renameTab: (id: string, label: string) => void;
  updateTab: (id: string, patch: Partial<SaleTab>) => void;
  addLine: (tabId: string, line: CartLine) => void;
  updateLine: (tabId: string, lineId: string, patch: Partial<CartLine>) => void;
  removeLine: (tabId: string, lineId: string) => void;
  clearTab: (tabId: string) => void;
  /** the seller: the signed-in worker's staff row, or the owner's */
  currentStaffId: string | null;
  upsert: (entity: Entity, data: Record<string, unknown>, auditSummary?: string) => void;
  remove: (entity: Entity, id: string, auditSummary?: string) => void;
  recordSale: (input: SaleInput) => SaleResult | null;
  recordPurchase: (input: PurchaseInput) => PurchaseResult | null;
  /**
   * Deletes a purchase: the owner any of them, a seller with "delete purchases" (and "purchases") his
   * own. Its goods leave the stock, its cost leaves the average cost when the rest of the stock can
   * carry it, the supplier's debt and any overpayment it recorded are undone, and the money paid with
   * it no longer counts as spent. `negative` = products whose stock goes below zero (sold meanwhile).
   */
  deletePurchase: (purchaseId: string, reason: string) => { ref: string; negative: string[] } | null;
  /**
   * Erases a sale for good (the owner only), with its returns: see planSaleErase. A seller cancels
   * (voidSale) instead — the owner keeps seeing the cancelled invoice, who cancelled it and why.
   */
  deleteSale: (saleId: string, reason: string) => { ref: string; negative: string[] } | null;
  recordPayment: (p: {
    partyType: "customer" | "supplier"; partyId: string; amount: number;
    method: "cash" | "bank" | "outside"; note?: string;
  }) => void;
  /**
   * owner: sets a customer's / supplier's balance to what its invoices and payments add up to
   * (invoices − everything paid). Returns the balance before and after, or null when refused.
   */
  correctPartyBalance: (partyType: "customer" | "supplier", partyId: string) => { from: number; to: number } | null;
  recordExpense: (p: { category: string; amount: number; method: "cash" | "bank"; note?: string }) => void;
  /**
   * Moves products to a department (null: none). Only the department field is sent, so a stock change
   * made meanwhile on another device is kept. Returns how many moved (0 when not allowed).
   */
  moveToCategory: (productIds: string[], categoryId: string | null, auditSummary?: string) => number;
  /** Creates (or reuses) a real catalogue product for an open amount, so a free-price
   *  sale/purchase affects inventory, reports, staff stats and ratios exactly like a normal item. */
  openProduct: (input: { name?: string; unit?: string; sellPrice?: number; costPrice?: number; kind?: "sale" | "purchase" }) => Product | null;
  openShift: (p: { staffId: string; openingCash: number }) => void;
  closeShift: (p: { shiftId: string; actualCash: number; note?: string }) => void;
  /** false when the invoice already has returns (void them first) */
  voidSale: (saleId: string, reason: string) => boolean;
  recordReturn: (
    saleId: string,
    items: { itemId: string; displayQty: number }[],
    reason: string,
    refund: "cash" | "credit",
  ) => { saleId: string; ref: string; total: number } | null;
  /** quantity of a sold line not yet returned */
  returnable: (itemId: string) => number;
  syncNow: () => Promise<void>;
  /*
   * The three actions that replace all data on every device. Only the owner account may do them,
   * and only after typing its password again (checked by Firebase), so a seller using the owner's
   * signed-in device cannot. They throw: not-owner, offline, or the sign-in error of a wrong password.
   */
  resetDemo: (password: string) => Promise<void>;
  /** wipes every shop's data (every device) and keeps the shops and staff */
  resetEmpty: (password: string) => Promise<void>;
  replaceSnapshot: (s: Lists, password: string) => Promise<void>;
  toast: { msg: string; tone: "ok" | "warn" | "err" } | null;
  notify: (msg: string, tone?: "ok" | "warn" | "err") => void;
  /* ── cloud account (Firebase) ── */
  /** "denied" = the signed-in account has no access (not an owner, or a worker who was stopped) */
  access: Access;
  /** "choose" = the cloud store is still empty: start empty or with the demo shop */
  setup: Setup;
  startStore: (mode: "demo" | "empty", opts?: { name?: string; currency?: string; locale?: string }) => Promise<void>;
  /** Sends what is pending (when online), then signs this device out. With changes still unsent
   *  it stops and reports them unless `force`: they then stay saved on this device for this account
   *  and are sent at its next sign-in here. */
  signOut: (opts?: { force?: boolean }) => Promise<{ signedOut: boolean; unsent: number }>;
  /**
   * Another account takes over this device without signing out first: a seller with his user name
   * (in this store) or the owner with his e-mail, and the password. The password is checked before
   * anything changes. What this account did stays on the device (its copy and anything not sent
   * yet), so switching back is quick and loses nothing. Needs internet.
   */
  switchAccount: (who: { kind: "worker"; username: string; password: string } | { kind: "owner"; email: string; password: string }) =>
    Promise<{ ok: true; unsent: number } | { ok: false; error: string }>;
  account: { email: string | null; username: string | null } | null;
  /** worker account state on a worker device */
  memberState: "none" | "loading" | "ok" | "missing" | "inactive";
  /** owner: create or change a worker account (needs internet) */
  saveWorker: (w: WorkerInput) => Promise<{ ok: true } | { ok: false; error: string }>;
  /**
   * What the subscription allows (lib/billing.ts):
   *   cloud    paid or free: everything works and syncs
   *   preview  never paid: sample data on this device only, every change opens the payment window
   *   locked   expired or stopped: nothing works (the gate shows the payment screen)
   *   pending  still finding the account's store
   */
  billingMode: "none" | "pending" | "cloud" | "preview" | "locked";
  /** the "subscribe to use this" window (opened by a refused change in preview) */
  paywall: boolean;
  setPaywall: (open: boolean) => void;
};

const Ctx = createContext<StoreApi | null>(null);

type MemberSource = (uid: string, onData: (m: Member | null) => void, onError: (code: string) => void) => () => void;

export function StoreProvider({ children, remote: remoteFactory, memberSource }: {
  children: React.ReactNode;
  /** tests: an in-memory server instead of Firestore */
  remote?: (scope?: (entity: Entity) => Scope | null) => Remote;
  /** tests: worker member documents */
  memberSource?: MemberSource;
}) {
  const auth = useAuth();
  const tenant = useTenant();
  const [lists, setLists] = useState<Lists | null>(null);
  const [engineStatus, setEngineStatus] = useState<EngineStatus | null>(null);
  const [pending, setPending] = useState<SyncOp[]>([]);
  const [online, setOnline] = useState(true);
  const [device, setDeviceState] = useState("desktop");
  const [tabs, setTabsState] = useState<SaleTab[]>([]);
  // the open sales as last written: two changes in one moment (a fast scanner) both count
  const tabsRef = useRef<SaleTab[]>([]);
  const setTabs = useCallback((next: SaleTab[]) => { tabsRef.current = next; setTabsState(next); }, []);
  const [activeTabId, setActiveTabId] = useState<string>("");
  const [toast, setToast] = useState<StoreApi["toast"]>(null);
  const [chosenShop, setChosenShop] = useState<string | null>(null);
  const [member, setMember] = useState<{ uid: string; m: Member | null; loaded: boolean } | null>(null);

  /** latest data for synchronous reads inside mutations (kept in step by the engine's onSnapshot) */
  const listsRef = useRef<Lists | null>(null);
  const deviceRef = useRef("desktop");
  useEffect(() => { deviceRef.current = device; }, [device]);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const readyHook = useRef<() => void>(() => undefined);
  const refusedHook = useRef<(n: number) => void>(() => undefined);
  const sessionRef = useRef<Session | null>(null);

  // a change refused because the subscription does not allow it: the payment window answers, not an error toast
  const blockedAt = useRef(0);
  const [paywall, setPaywallState] = useState(false);
  const setPaywall = useCallback((open: boolean) => setPaywallState(open), []);

  const notify = useCallback((msg: string, tone: "ok" | "warn" | "err" = "ok") => {
    if (tone !== "ok" && Date.now() - blockedAt.current < 1500) return;
    setToast({ msg, tone });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2600);
  }, []);

  /* ── who is signed in ── */
  const user = auth.user;
  const workerUid = user?.worker ? user.uid : null;

  // a worker's member document: cached copy first (offline start), then the live one (in his store)
  const memberStore = tenant.state === "ready" ? tenant.storeId : null;
  useEffect(() => {
    if (!workerUid || !memberStore) return;
    let alive = true;
    const cached = readLS<Member | null>(LS.member(workerUid), null);
    queueMicrotask(() => { if (alive) setMember({ uid: workerUid, m: cached, loaded: Boolean(cached) }); });
    const source: MemberSource = memberSource ?? ((u, ok, err) => {
      let off: () => void = () => undefined;
      let stopped = false;
      void import("@/lib/workers").then((w) => { if (!stopped) off = w.listenMember(u, ok, err, memberStore); });
      return () => { stopped = true; off(); };
    });
    const off = source(
      workerUid,
      (m) => {
        if (!alive) return;
        if (m) writeLS(LS.member(workerUid), m); else removeLS(LS.member(workerUid));
        setMember({ uid: workerUid, m, loaded: true });
      },
      (code) => {
        if (!alive) return;
        // no access to his own member document = the owner removed the account
        if (code === "permission-denied") { removeLS(LS.member(workerUid)); setMember({ uid: workerUid, m: null, loaded: true }); }
      },
    );
    return () => { alive = false; off(); };
  }, [workerUid, memberSource, memberStore]);

  const memberNow = member && member.uid === workerUid ? member : null;
  const session: Session | null = useMemo(() => {
    if (!user) return null;
    if (!user.worker) return user.verified ? { kind: "owner", uid: user.uid, email: user.email } : null;
    const m = memberNow?.m;
    return m && m.active && m.uid === user.uid ? { kind: "worker", uid: user.uid, member: m } : null;
  }, [user, memberNow]);
  useEffect(() => { sessionRef.current = session; }, [session]);
  const memberState: StoreApi["memberState"] = !user?.worker ? "none" : !memberNow || !memberNow.loaded ? "loading" : !memberNow.m ? "missing" : !memberNow.m.active ? "inactive" : "ok";

  /* ── what the subscription allows on this device ── */
  const billingMode: StoreApi["billingMode"] = !session
    ? "none"
    : tenant.state !== "ready"
      ? "pending"
      : usable(tenant.billing)
        ? "cloud"
        : tenant.billing.kind === "unknown"
          ? "pending"
          : tenant.billing.kind === "preview" && session.kind === "owner"
            ? "preview"
            : "locked";
  const modeRef = useRef(billingMode);
  useEffect(() => { modeRef.current = billingMode; }, [billingMode]);
  /** A change the subscription does not allow: the payment window opens instead. */
  const refuse = useCallback(() => {
    blockedAt.current = Date.now();
    setPaywallState(true);
  }, []);

  /** shop shown on this device: a worker's own shop, or the one the owner picked */
  const shopId = session?.kind === "worker" ? session.member.shopId : chosenShop;
  const shopIdRef = useRef<string | null>(shopId);
  useEffect(() => { shopIdRef.current = shopId; }, [shopId]);

  /* ── the sync engine (one per app; survives re-renders) ── */
  const [engine] = useState(
    // eslint-disable-next-line react-hooks/refs -- the hooks below read the refs later, in callbacks, never during render
    () =>
      new SyncEngine(
      {
        onSnapshot: (s) => {
          // screens expect at least one shop: wait until its record has arrived
          const usable = s && s.shops.length ? s : null;
          listsRef.current = usable;
          setLists(usable);
        },
        onJournal: (j) => setPending(pendingOps(j)),
        onStatus: (s) => setEngineStatus(s),
        saveJournal: (j) => {
          const who = sessionRef.current?.uid;
          if (who && !writeLS(LS.journal(who), j)) console.warn("[sync] journal could not be saved (storage full?)");
        },
        saveState: (s: SavedState) => idbSet(IDB_STATE(s.uid), s),
        onReady: () => readyHook.current(),
        onRefused: (ops) => refusedHook.current(ops.length),
      },
      {
        device: () => deviceRef.current,
        newBatchId: () => uid("bat"),
        online: () => typeof navigator === "undefined" || navigator.onLine !== false,
        // workers may not write the public storefront
        get storefront() { return sessionRef.current?.kind !== "worker"; },
        // a worker's change outside his permissions is dropped alone instead of blocking his sales
        get isolate() { return sessionRef.current?.kind === "worker"; },
      },
    ),
  );

  const snap = useMemo(() => (lists ? viewOf(lists, shopId) : null), [lists, shopId]);

  /** Local mutation → screen now, cloud as soon as possible. */
  const persist = useCallback((next: Lists) => {
    listsRef.current = next;
    engine.setLocal(next);
  }, [engine]);

  const queue = useCallback((op: SyncOp) => engine.queue(op), [engine]);

  /* ── boot: device, tabs, cashier, shop ── */
  useEffect(() => {
    setDeviceState(detectDevice());
    const cachedTabs = readLS<SaleTab[]>(LS.tabs, []);
    if (cachedTabs.length) {
      setTabs(cachedTabs);
      setActiveTabId(cachedTabs[0].id);
    } else {
      const first = blankTab("فاتورة 1");
      setTabs([first]);
      setActiveTabId(first.id);
    }
    // earlier versions kept a seller picked with a PIN: the seller is now the signed-in account
    removeLS(LS.staff);
    setChosenShop(readLS<string | null>(LS.shop, null));
    setOnline(navigator.onLine !== false);

    const onOnline = () => { setOnline(true); engine.setOnline(true); };
    const onOffline = () => { setOnline(false); engine.setOnline(false); };
    const flush = () => { if (document.visibilityState === "hidden") engine.saveNow(); };
    const onHide = () => engine.saveNow();
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", flush);
    window.addEventListener("pagehide", onHide);
    const iv = setInterval(() => {
      if (engine.journal.outbox.length || engine.journal.inflight.length) void engine.push();
    }, 20000);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", flush);
      window.removeEventListener("pagehide", onHide);
      clearInterval(iv);
    };
  }, [engine, setTabs]);

  /* ── signed in (owner with a confirmed e-mail, or an active worker) → local copy first, then the cloud ── */
  const cloudStore = tenant.storeId;
  const sessionKey = session
    ? `${session.kind === "owner" ? `owner:${session.uid}` : `worker:${session.uid}:${session.member.shopId}`}:${cloudStore}:${billingMode}`
    : null;
  useEffect(() => {
    if (!auth.ready) return;
    const s = sessionRef.current;
    if (!s || !sessionKey) {
      engine.detach();
      return;
    }
    if (billingMode === "pending" || billingMode === "locked" || billingMode === "none") {
      // not paid (any more): no listener, no upload; this device's copy and its unsent changes stay for later
      engine.detach();
      return;
    }
    let alive = true;
    if (billingMode === "preview") {
      // before the first payment: the sample shop, on this device only (nothing is saved or sent)
      engine.detach();
      void import("@/lib/seed").then((seed) => {
        if (!alive) return;
        const who = `${s.uid}#preview`;
        engine.loadLocal(who, { v: 3, uid: who, scope: "preview", snap: seed.buildSeedSnapshot(), appliedSeq: 0, cursors: {} } as unknown as SavedState, emptyJournal(), "preview");
      });
      return () => { alive = false; engine.detach(); };
    }
    (async () => {
      const scope = s.kind === "owner" ? "owner" : `shop:${s.member.shopId}`;
      const saved = await idbGet<SavedState>(IDB_STATE(s.uid));
      // earlier versions kept one journal per device: the owner signed in now takes it over
      const legacyOwner = s.kind === "owner" && !readLS(LS.journal(s.uid), null) ? s.uid : null;
      if (!alive) return;
      const journal = readJournal(s.uid, legacyOwner);
      if (legacyOwner) {
        if (journal.outbox.length || journal.inflight.length) writeLS(LS.journal(s.uid), journal);
        removeLS(LS.legacyJournal);
        removeLS(LS.legacyOutbox);
        void idbDel(IDB_LEGACY);
      }
      engine.loadLocal(s.uid, saved, journal, scope);
      const scopeFn = s.kind === "worker" ? workerScope(s.member) : undefined;
      await engine.attach(remoteFactory ? remoteFactory(scopeFn) : firestoreRemote(fb().db, { scope: scopeFn, storeId: cloudStore ?? undefined }));
    })();
    return () => {
      alive = false;
      engine.detach();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sessionKey carries the store and the mode
  }, [auth.ready, sessionKey, engine, remoteFactory]);

  /* ── the staff member working on this device ── */
  // the seller is whoever signed in: a worker's own staff row, or the owner's
  const ownerStaffId = useMemo(() => {
    if (session?.kind !== "owner" || !lists) return null;
    const here = snap?.shop.id ?? null;
    return (lists.staff.find((x) => x.role === "owner" && !x.uid && x.shopId === here) ?? lists.staff.find((x) => x.role === "owner" && !x.uid))?.id ?? null;
  }, [session, lists, snap?.shop.id]);
  const currentStaffId = session?.kind === "worker" ? session.member.staffId : ownerStaffId;

  /** Everything a mutation needs, read synchronously (nothing while the subscription does not allow changes). */
  const ctx = useCallback(() => {
    if (modeRef.current !== "cloud") { refuse(); return null; }
    const L = listsRef.current;
    if (!L) return null;
    const v = viewOf(L, shopIdRef.current);
    if (!v) return null;
    const s = sessionRef.current;
    // the seller of every row is the signed-in account: the worker, or the owner's own staff row
    const st: Staff | null = s?.kind === "worker"
      ? v.staff.find((x) => x.id === s.member.staffId) ?? ({ id: s.member.staffId, name: s.member.name, role: s.member.role } as Staff)
      : v.staff.find((x) => x.role === "owner" && !x.uid) ?? L.staff.find((x) => x.role === "owner" && !x.uid) ?? v.staff.find((x) => x.role === "owner") ?? v.staff[0] ?? null;
    return { L, v, shop: v.shop, by: s?.uid ?? null, st, tag: refTag(s), at: new Date().toISOString(), worker: s?.kind === "worker" };
  }, [refuse]);

  const auditRow = useCallback(
    (action: string, entity: string, entityId: string | null, summary: string) => {
      const c = ctx();
      if (!c) return;
      const row = {
        id: uid("aud"), shopId: c.shop.id, staffId: c.st?.id ?? null, staffName: c.st?.name ?? "—",
        action, entity, entityId, summary, device, at: c.at, by: c.by,
      };
      persist(putRows(listsRef.current!, "audit", [row]));
      queue({ id: row.id, entity: "audit", action: "upsert", data: row, at: row.at, device });
    },
    [ctx, device, persist, queue],
  );

  /** Copies of a product/category edit for the other shops of a shared catalogue (owner devices). */
  const mirrorOps = useCallback((L: Lists, entity: "products" | "categories", row: Row, at: string): { next: Lists; ops: SyncOp[] } => {
    const ops: SyncOp[] = [];
    if (sessionRef.current?.kind !== "owner") return { next: L, ops };
    const shopOfRow = String(row.shopId ?? "");
    const group = catalogGroup(L, shopOfRow).filter((id) => id !== shopOfRow);
    if (!group.length) return { next: L, ops };
    let next = L;
    if (entity === "categories") {
      if (isOpenCategory(String(row.id))) return { next: L, ops };
      const key = catalogKeyOf(row as { id: string; catalogKey?: string | null });
      for (const peerShop of group) {
        const peer = next.categories.find((c) => c.shopId === peerShop && catalogKeyOf(c) === key);
        const copy = mirrorCategory(row as unknown as Lists["categories"][number], peer, peerShop, () => uid("cat"), at);
        next = putRows(next, "categories", [copy]);
        ops.push({ id: copy.id, entity: "categories", action: "upsert", data: copy as unknown as Row, at, device: deviceRef.current });
      }
      return { next, ops };
    }
    const p = row as unknown as Product;
    if (!isShareable(p)) return { next: L, ops };
    const key = catalogKeyOf(p);
    const srcCat = p.categoryId ? next.categories.find((c) => c.id === p.categoryId) : undefined;
    for (const peerShop of group) {
      let categoryId: string | null = null;
      if (srcCat) {
        const ck = catalogKeyOf(srcCat);
        let peerCat = next.categories.find((c) => c.shopId === peerShop && catalogKeyOf(c) === ck);
        if (!peerCat) {
          peerCat = mirrorCategory(srcCat, undefined, peerShop, () => uid("cat"), at);
          next = putRows(next, "categories", [peerCat]);
          ops.push({ id: peerCat.id, entity: "categories", action: "upsert", data: peerCat as unknown as Row, at, device: deviceRef.current });
        }
        categoryId = peerCat.id;
      }
      const peer = next.products.find((x) => x.shopId === peerShop && catalogKeyOf(x) === key);
      const copy = mirrorProduct(p, peer, peerShop, categoryId, () => uid("prd"), at);
      next = putRows(next, "products", [copy]);
      ops.push({ id: copy.id, entity: "products", action: "upsert", data: copy as unknown as Row, at, device: deviceRef.current });
    }
    return { next, ops };
  }, []);

  /* ── generic entity mutations (optimistic + offline safe) ── */
  const upsert = useCallback(
    (entity: Entity, data: Record<string, unknown>, auditSummary?: string) => {
      const c = ctx();
      if (!c) return;
      const key = entity as keyof Lists;
      const list = c.L[key] as unknown as Row[];
      const prev = list.find((x) => x.id === data.id);
      const row: Row = { ...(prev ?? {}), ...data, updatedAt: c.at };
      if (entity === "shops") row.shopId = row.id;
      else row.shopId = (data.shopId as string) ?? (prev?.shopId as string) ?? c.shop.id;
      if (!prev && !row.by && c.by) row.by = c.by;
      if ((entity === "products" || entity === "categories") && !row.catalogKey && catalogGroup(c.L, String(row.shopId)).length > 1) {
        row.catalogKey = row.id; // first copy of a shared product: its id links the copies
      }
      let next = putRows(c.L, key, [row as never]);
      let extra: SyncOp[] = [];
      if (entity === "products" || entity === "categories") {
        const m = mirrorOps(next, entity, row, c.at);
        next = m.next;
        extra = m.ops;
      }
      persist(next);
      queue({ id: String(row.id), entity, action: "upsert", data: row, at: c.at, device });
      for (const op of extra) queue(op);
      if (auditSummary) auditRow(prev ? "update" : "create", entity, String(row.id), auditSummary);
    },
    [ctx, persist, queue, auditRow, device, mirrorOps],
  );

  const remove = useCallback(
    (entity: Entity, id: string, auditSummary?: string) => {
      const c = ctx();
      if (!c || entity === "shops") return;
      const key = entity as keyof Lists;
      const row = (c.L[key] as unknown as Row[]).find((x) => x.id === id);
      if (!row) return;
      const gone = [row];
      // a product removed from a shared catalogue leaves every shop of it
      if ((entity === "products" || entity === "categories") && c.L.shops.length > 1 && sessionRef.current?.kind === "owner") {
        const group = new Set(catalogGroup(c.L, String(row.shopId ?? c.shop.id)));
        const ck = catalogKeyOf(row as { id: string; catalogKey?: string | null });
        for (const r of c.L[key] as unknown as Row[]) {
          if (r.id !== id && group.has(String(r.shopId)) && r.catalogKey && catalogKeyOf(r as { id: string; catalogKey?: string | null }) === ck) gone.push(r);
        }
      }
      persist(dropRows(c.L, key, new Set(gone.map((r) => String(r.id)))));
      for (const r of gone) queue({ id: String(r.id), entity, action: "delete", data: { id: r.id, shopId: r.shopId, by: r.by }, at: c.at, device });
      if (auditSummary) auditRow("delete", entity, id, auditSummary);
    },
    [ctx, persist, queue, auditRow, device],
  );

  /** A change of stock / balance only: the cloud document keeps every other field as it is. */
  const counterOp = useCallback((entity: "products" | "customers" | "suppliers", row: object, fields: string[], at: string): SyncOp => ({
    id: String((row as Row).id), entity, action: "upsert", merge: true, at, device: deviceRef.current,
    data: pick(row, ["id", "shopId", ...fields, "updatedAt"]),
  }), []);
  /** A coupon change that touches only these fields (using it, freeing it, cancelling it). */
  const couponOp = useCallback((row: Coupon, fields: (keyof Coupon)[], at: string): SyncOp => ({
    id: row.id, entity: "coupons", action: "upsert", merge: true, at, device: deviceRef.current,
    data: pick(row, ["id", "shopId", ...fields, "updatedAt"]),
  }), []);

  /* ── open amount → real catalogue product (full accounting impact) ── */
  const openProduct = useCallback<StoreApi["openProduct"]>(
    (input) => {
      const c = ctx();
      if (!c) return null;
      const { at, shop } = c;
      const name = (input.name ?? "").trim();
      const unit = input.unit ?? "unit_service";
      const ops: SyncOp[] = [];
      let L = c.L;

      // 1) make sure this shop's "open items" category exists
      const catId = openCategoryId(shop.id, homeShopId(L));
      if (!L.categories.some((x) => x.id === catId)) {
        const cat = { id: catId, shopId: shop.id, name: OPEN_CATEGORY_NAME, emoji: "💵", color: "#f59e0b", updatedAt: at, by: c.by };
        L = putRows(L, "categories", [cat]);
        ops.push({ id: cat.id, entity: "categories", action: "upsert", data: cat as unknown as Row, at, device });
      }

      // 2) reuse an existing open item with the same name, otherwise create it
      const key = name.toLowerCase();
      const found = c.v.products.find((p) => isOpenCategory(p.categoryId) && (!key || p.name.toLowerCase() === key));
      const product: Product = found
        ? {
            ...found,
            baseUnit: found.baseUnit || unit,
            sellPrice: input.sellPrice !== undefined && input.sellPrice > 0 ? round6(input.sellPrice) : found.sellPrice,
            costPrice: input.costPrice !== undefined && input.costPrice >= 0 ? round6(input.costPrice) : found.costPrice,
            emoji: found.emoji || "💵",
            updatedAt: at,
          }
        : ({
            id: uid("prd"),
            shopId: shop.id,
            name: name || "صنف حرّ · Open item",
            code: nextCode(c.v.products.map((p) => p.code), "product"),
            barcode: null,
            sku: `FREE-${Date.now().toString().slice(-5)}`,
            categoryId: catId,
            baseUnit: unit,
            conversions: [],
            stock: 0,
            purchasedQty: 0,
            costPrice: round6(input.costPrice ?? 0),
            sellPrice: round6(input.sellPrice ?? 0),
            wholesalePrice: round6(input.sellPrice ?? 0),
            minStock: 0,
            trackExpiry: false,
            expiryDate: null,
            trackSerial: false,
            serials: [],
            variants: [],
            emoji: input.kind === "purchase" ? "🧾" : "💵",
            color: "#f59e0b",
            active: true,
            updatedAt: at,
            by: c.by,
          } as Product);

      const exists = Boolean(found);
      if (exists && sessionRef.current?.kind === "worker" && !(sessionRef.current.member.perms.canManageStock)) {
        // a worker without catalogue rights reuses the open item as it is (prices are set on the line)
        return found!;
      }
      L = putRows(L, "products", [product]);
      persist(L);
      for (const op of ops) queue(op);
      queue({ id: product.id, entity: "products", action: "upsert", data: product as unknown as Row, at, device });
      auditRow(
        exists ? "update" : "create",
        "products",
        product.id,
        `${exists ? "تحديث" : "إنشاء"} صنف حرّ: ${product.name} · بيع ${product.sellPrice} · شراء ${product.costPrice} · ${unit}`,
      );
      return product;
    },
    [ctx, persist, queue, auditRow, device],
  );

  /* ── sale ── */
  const recordSale = useCallback(
    (input: SaleInput): SaleResult | null => {
      const c = ctx();
      if (!c || !input.lines.length) return null;
      const { L, v, shop, at, by, st } = c;
      // a coupon is checked again here: the screen already said why one cannot be used
      const used = input.couponId ? v.coupons.find((x) => x.id === input.couponId) ?? null : null;
      if (input.couponId && couponProblem(used, { shopId: shop.id, subtotal: sum2(input.lines.map(lineTotal)), today: localDay(new Date(at)) })) return null;
      const T = saleTotals(input.lines, { discount: input.discount, discountIsPct: input.discountIsPct, coupon: used, taxEnabled: shop.taxEnabled, taxRate: shop.taxRate });
      const customer = input.customerId ? v.customers.find((x) => x.id === input.customerId) ?? null : null;
      const pay = splitPayment(T.total, input.received, input.card, Boolean(input.excessToDebt && customer));
      if (pay.credit > 0 && !customer) return null; // credit needs a named customer
      const ref = nextRef("INV", v.sales.map((s) => s.ref), c.tag);
      const saleId = uid("sal");
      const status = pay.credit > 0 ? (pay.cash + pay.other > 0 ? "partial" : "credit") : "paid";

      const sale: Sale = {
        id: saleId, shopId: shop.id, ref, customerId: customer?.id ?? null, customerName: customer?.name ?? input.customerName ?? null,
        staffId: st?.id ?? null, staffName: st?.name ?? null, subtotal: T.subtotal, discount: T.discount, tax: T.tax, total: T.total,
        paidCash: pay.cash, paidCard: pay.other, paidCredit: pay.credit,
        currency: shop.currency, status, note: input.note ?? null, device,
        tabLabel: input.tabLabel ?? null, createdAt: at, updatedAt: at,
        by, tendered: round2(input.received), change: pay.change,
        couponId: used?.id ?? null, couponCode: used?.code ?? null,
      };
      // the next-visit discount this invoice earns, and the coupon it used (now spent)
      const earned = couponForSale(shop.coupons, sale, {
        id: uid("cpn"), code: newCouponCode(new Set(L.coupons.map((x) => x.code))), usedCoupon: Boolean(used),
      });
      const spent: Coupon | null = used ? { ...used, usedBy: saleId, usedInvoice: ref, usedAt: at, usedByUid: by ?? null, updatedAt: at } : null;

      const items: SaleItem[] = input.lines.map((l, k) => ({
        id: uid("sit"), shopId: shop.id, saleId, productId: l.productId, name: l.name,
        qty: lineBaseQty(l), displayQty: round3(l.displayQty), unit: l.unit, factor: l.factor,
        price: round6(l.price), cost: round6(l.cost), discount: round2(Math.max(0, l.discount || 0)),
        total: T.lineTotals[k], net: T.lineNets[k], amount: l.amount != null && l.amount > 0 ? round2(l.amount) : null,
        variant: l.variant ?? null, serial: l.serial ?? null, updatedAt: at, by,
      }));

      const sold = new Map<string, number>();
      for (const it of items) if (!isAdHoc(it.productId)) sold.set(it.productId, (sold.get(it.productId) ?? 0) + it.qty);
      const products = v.products.filter((p) => sold.has(p.id)).map((p) => ({ ...p, stock: round3(p.stock - (sold.get(p.id) ?? 0)), updatedAt: at }));
      const cust = customer && (pay.credit > 0 || pay.toDebt > 0)
        ? { ...customer, balance: round2(customer.balance + pay.credit - pay.toDebt), updatedAt: at }
        : null;
      const excessPay = customer && pay.toDebt > 0 ? {
        id: uid("pay"), shopId: shop.id, partyType: "customer", partyId: customer.id, partyName: customer.name,
        direction: "in", amount: pay.toDebt, method: "cash", staffId: st?.id ?? null, staffName: st?.name ?? null,
        note: `فائض دفع ${ref} · خُصم من الدين القديم`, ref, createdAt: at, updatedAt: at, by,
      } : null;

      let next = putRows(L, "sales", [sale]);
      next = putRows(next, "saleItems", items);
      next = putRows(next, "products", products);
      if (cust) next = putRows(next, "customers", [cust]);
      if (excessPay) next = putRows(next, "payments", [excessPay]);
      if (earned || spent) next = putRows(next, "coupons", [earned, spent].filter((x): x is Coupon => Boolean(x)));
      persist(next);
      queue({ id: saleId, entity: "sales", action: "upsert", data: sale as unknown as Row, at, device });
      for (const it of items) queue({ id: it.id, entity: "saleItems", action: "upsert", data: it as unknown as Row, at, device });
      for (const p of products) queue(counterOp("products", p, ["stock"], at));
      if (cust) queue(counterOp("customers", cust, ["balance"], at));
      if (excessPay) queue({ id: excessPay.id, entity: "payments", action: "upsert", data: excessPay as unknown as Row, at, device });
      if (earned) queue({ id: earned.id, entity: "coupons", action: "upsert", data: earned as unknown as Row, at, device });
      if (spent) queue(couponOp(spent, ["usedBy", "usedInvoice", "usedAt", "usedByUid"], at));
      auditRow("create", "sales", saleId, `فاتورة ${ref} · ${items.length} صنف · إجمالي ${T.total} ${shop.currency} (${status === "paid" ? "كاش" : status === "credit" ? "دين" : "مختلط"})${pay.toDebt > 0 ? ` · فائض ${pay.toDebt} خُصم من الدين` : ""}${used ? ` · قسيمة ${used.code} −${T.discount}` : ""}${earned ? ` · أعطت قسيمة ${earned.code}` : ""}`);
      return { saleId, ref, total: T.total, sale, items, change: pay.change, toDebt: pay.toDebt, coupon: earned };
    },
    [ctx, device, persist, queue, auditRow, counterOp, couponOp],
  );

  /* ── purchase ── */
  const recordPurchase = useCallback(
    (input: PurchaseInput): PurchaseResult | null => {
      const c = ctx();
      if (!c || !input.lines.length) return null;
      const { L, v, shop, at, by, st } = c;
      const T = cartTotals(input.lines, input.discount, false, false, 0);
      const supplier = input.supplierId ? v.suppliers.find((x) => x.id === input.supplierId) ?? null : null;
      // the invoice is paid first; what is paid above it pays down the supplier's old debt
      const cashIn = Math.max(0, round2(input.paidCash));
      const bankIn = Math.max(0, round2(input.paidBank));
      const invoiceCash = Math.min(cashIn, T.total);
      const invoiceBank = Math.min(bankIn, round2(T.total - invoiceCash));
      const credit = round2(T.total - invoiceCash - invoiceBank);
      const excessCash = round2(cashIn - invoiceCash);
      const excessBank = round2(bankIn - invoiceBank);
      const excess = round2(excessCash + excessBank);
      if ((excess > 0 || credit > 0) && !supplier) return null; // a debt (or a payment on one) needs the supplier
      const ref = nextRef("PUR", v.purchases.map((p) => p.ref), c.tag, 4);
      const purchaseId = uid("pur");
      // the department of each line (its product's own, or the one chosen on the form)
      const deptOf = input.lines.map((l) => lineDepartment(l, v.products.find((p) => p.id === l.productId)));
      const purchase = {
        id: purchaseId, shopId: shop.id, ref, supplierId: supplier?.id ?? null, supplierName: supplier?.name ?? input.supplierName ?? null,
        staffId: st?.id ?? null, staffName: st?.name ?? null, subtotal: T.subtotal, discount: T.discount, total: T.total,
        paidCash: invoiceCash, paidBank: invoiceBank, paidCredit: credit,
        status: credit > 0 ? (invoiceCash + invoiceBank > 0 ? "partial" : "credit") : "paid",
        note: input.note ?? null, device, createdAt: at, updatedAt: at, by,
        supplierRef: input.supplierRef?.trim() || null, invoiceDate: input.invoiceDate || null,
        categoryId: invoiceDepartment(deptOf.map((d) => d.dept)),
      };
      const items = input.lines.map((l, k) => ({
        id: uid("pit"), shopId: shop.id, purchaseId, productId: l.productId, name: l.name,
        qty: lineBaseQty(l), displayQty: round3(l.displayQty), unit: l.unit, factor: l.factor,
        price: round6(l.price), total: T.lineTotals[k], categoryId: deptOf[k].dept, updatedAt: at, by,
      }));
      // a catalogue product given another department on its line moves there (a worker needs the stock right)
      const s0 = sessionRef.current;
      const mayMove = s0?.kind !== "worker" || Boolean(s0.member.perms.canManageStock);
      const moveTo = new Map<string, string>();
      if (mayMove) input.lines.forEach((l, k) => { if (deptOf[k].move && deptOf[k].dept) moveTo.set(l.productId, deptOf[k].dept!); });
      // weighted average cost (CMUP): old stock at its cost + this delivery at what it really cost
      // (after the invoice discount), per base unit
      const got = new Map<string, { qty: number; value: number }>();
      items.forEach((it, k) => {
        if (isAdHoc(it.productId)) return;
        const g = got.get(it.productId) ?? { qty: 0, value: 0 };
        g.qty += it.qty;
        g.value += T.lineNets[k];
        got.set(it.productId, g);
      });
      const products = v.products.filter((p) => got.has(p.id)).map((p) => {
        const g = got.get(p.id)!;
        const old = Math.max(0, p.stock);
        const cost = g.qty > 0
          ? (old > 0 ? (old * p.costPrice + g.value) / (old + g.qty) : g.value / g.qty)
          : p.costPrice;
        return {
          ...p, stock: round3(p.stock + g.qty), purchasedQty: round3(p.purchasedQty + g.qty), costPrice: round6(cost),
          categoryId: moveTo.get(p.id) ?? p.categoryId, updatedAt: at,
        };
      });
      const sup = supplier && (credit > 0 || excess > 0)
        ? { ...supplier, balance: round2(supplier.balance + credit - excess), updatedAt: at }
        : null;
      const excessPays = supplier ? ([["cash", excessCash], ["bank", excessBank]] as const).filter(([, a]) => a > 0).map(([method, amount]) => ({
        id: uid("pay"), shopId: shop.id, partyType: "supplier", partyId: supplier.id, partyName: supplier.name,
        direction: "out", amount, method, staffId: st?.id ?? null, staffName: st?.name ?? null,
        note: `فائض دفع ${ref} · خُصم من الدين القديم`, ref, createdAt: at, updatedAt: at, by,
      })) : [];

      let next = putRows(L, "purchases", [purchase]);
      next = putRows(next, "purchaseItems", items);
      next = putRows(next, "products", products);
      if (sup) next = putRows(next, "suppliers", [sup]);
      if (excessPays.length) next = putRows(next, "payments", excessPays);
      // a moved product's copies in the other shops of a shared catalogue move too
      const mirrored: SyncOp[] = [];
      for (const p of products) {
        if (!moveTo.has(p.id)) continue;
        const m = mirrorOps(next, "products", p as unknown as Row, at);
        next = m.next;
        mirrored.push(...m.ops);
      }
      persist(next);
      queue({ id: purchaseId, entity: "purchases", action: "upsert", data: purchase as unknown as Row, at, device });
      for (const it of items) queue({ id: it.id, entity: "purchaseItems", action: "upsert", data: it as unknown as Row, at, device });
      for (const p of products) queue(counterOp("products", p, moveTo.has(p.id) ? ["stock", "purchasedQty", "costPrice", "categoryId"] : ["stock", "purchasedQty", "costPrice"], at));
      for (const op of mirrored) queue(op);
      if (sup) queue(counterOp("suppliers", sup, ["balance"], at));
      for (const pay of excessPays) queue({ id: pay.id, entity: "payments", action: "upsert", data: pay as unknown as Row, at, device });
      auditRow("create", "purchases", purchaseId, `شراء ${ref} من ${purchase.supplierName ?? "—"} بقيمة ${T.total}${excess > 0 ? ` · فائض ${excess} خُصم من الدين القديم` : ""}${moveTo.size ? ` · نُقل ${moveTo.size} صنف إلى قسمه` : ""}`);
      return { purchaseId, ref, total: T.total, credit, excess };
    },
    [ctx, device, persist, queue, auditRow, counterOp, mirrorOps],
  );

  const deletePurchase = useCallback<StoreApi["deletePurchase"]>(
    (purchaseId, reason) => {
      const c = ctx();
      const s0 = sessionRef.current;
      if (!c || !s0) return null;
      const { L, v, at } = c;
      const pur = v.purchases.find((x) => x.id === purchaseId);
      if (!pur) return null;
      // a seller: only with both permissions, and only what he bought himself (the cloud checks it too)
      if (s0.kind !== "owner" && !(s0.member.perms.canDeletePurchases && s0.member.perms.canPurchase && pur.by && pur.by === c.by)) return null;
      const items = v.purchaseItems.filter((i) => i.purchaseId === purchaseId);
      // what each line really cost after the invoice discount (the value it added to the average cost)
      const nets = items.length ? allocate(pur.total, items.map((i) => i.total)) : [];
      const out = new Map<string, { qty: number; value: number }>();
      items.forEach((it, k) => {
        if (isAdHoc(it.productId)) return;
        const g = out.get(it.productId) ?? { qty: 0, value: 0 };
        g.qty += it.qty;
        g.value += nets[k] ?? it.total;
        out.set(it.productId, g);
      });
      const otherIds = new Set(v.purchases.filter((x) => x.id !== purchaseId).map((x) => x.id));
      const lastOtherCost = (productId: string) => {
        const before = v.purchaseItems
          .filter((i) => i.productId === productId && otherIds.has(i.purchaseId) && i.qty > 0)
          .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))[0];
        return before ? before.total / before.qty : null;
      };
      const negative: string[] = [];
      const products = v.products.filter((p) => out.has(p.id)).map((p) => {
        const g = out.get(p.id)!;
        const stock = round3(p.stock - g.qty);
        if (stock < 0) negative.push(p.name);
        // average cost without this delivery: (value of the stock − its value) ÷ what is left
        const held = Math.max(0, p.stock);
        const rest = round3(held - g.qty);
        const value = held * p.costPrice - g.value;
        let cost = rest > 0.0005 && value > 0 ? value / rest : lastOtherCost(p.id) ?? p.costPrice;
        // the stored average had 6 decimals: 12.0000005 is the 12 it was
        const c4 = Math.round(cost * 1e4) / 1e4;
        if (Math.abs(cost - c4) < 5e-6) cost = c4;
        return { ...p, stock, purchasedQty: round3(Math.max(0, p.purchasedQty - g.qty)), costPrice: round6(cost), updatedAt: at };
      });
      // what was paid above the invoice went to the supplier's old debt: it is undone with it
      const extraPays = v.payments.filter((x) => x.partyType === "supplier" && x.partyId === pur.supplierId
        && (x as { ref?: string | null }).ref === pur.ref && (x.note ?? "").startsWith("فائض دفع"));
      const excess = round2(sum2(extraPays.map((x) => x.amount)));
      const supplier = pur.supplierId ? v.suppliers.find((x) => x.id === pur.supplierId) ?? null : null;
      const sup = supplier && (pur.paidCredit > 0 || excess > 0)
        ? { ...supplier, balance: round2(supplier.balance - pur.paidCredit + excess), updatedAt: at }
        : null;

      let next = dropRows(L, "purchases", new Set([pur.id]));
      if (items.length) next = dropRows(next, "purchaseItems", new Set(items.map((i) => i.id)));
      if (extraPays.length) next = dropRows(next, "payments", new Set(extraPays.map((x) => x.id)));
      next = putRows(next, "products", products);
      if (sup) next = putRows(next, "suppliers", [sup]);
      persist(next);
      const gone = (entity: Entity, r: { id: string; shopId: string; by?: string | null }) =>
        queue({ id: r.id, entity, action: "delete", data: { id: r.id, shopId: r.shopId, by: r.by ?? null }, at, device });
      gone("purchases", pur);
      for (const it of items) gone("purchaseItems", it);
      for (const x of extraPays) gone("payments", x);
      for (const p of products) queue(counterOp("products", p, ["stock", "purchasedQty", "costPrice"], at));
      if (sup) queue(counterOp("suppliers", sup, ["balance"], at));
      const goods = items.slice(0, 6).map((i) => `${i.name} ${round3(i.displayQty)} ${i.unit}`).join("، ");
      auditRow("delete", "purchases", pur.id,
        `حذف شراء ${pur.ref} من ${pur.supplierName ?? "—"} بقيمة ${pur.total} (نقدًا ${pur.paidCash} · بنك ${pur.paidBank} · دين ${pur.paidCredit})`
        + `${excess > 0 ? ` · أُلغي فائض دفع ${excess}` : ""} · خرج من المخزون: ${goods || "—"}${items.length > 6 ? "…" : ""}`
        + `${negative.length ? ` · مخزون سالب: ${negative.join("، ")}` : ""}${reason.trim() ? ` — السبب: ${reason.trim()}` : ""}`);
      return { ref: pur.ref, negative };
    },
    [ctx, device, persist, queue, auditRow, counterOp],
  );

  /* ── departments ── */
  const moveToCategory = useCallback<StoreApi["moveToCategory"]>(
    (productIds, categoryId, auditSummary) => {
      const c = ctx();
      if (!c || !productIds.length) return 0;
      const s0 = sessionRef.current;
      if (s0?.kind === "worker" && !s0.member.perms.canManageStock) return 0;
      const want = new Set(productIds);
      const moved = c.v.products
        .filter((p) => want.has(p.id) && (p.categoryId ?? null) !== (categoryId ?? null))
        .map((p) => ({ ...p, categoryId, updatedAt: c.at }));
      if (!moved.length) return 0;
      let next = putRows(c.L, "products", moved);
      const ops: SyncOp[] = moved.map((p) => counterOp("products", p, ["categoryId"], c.at));
      for (const p of moved) {
        const m = mirrorOps(next, "products", p as unknown as Row, c.at);
        next = m.next;
        ops.push(...m.ops);
      }
      persist(next);
      for (const op of ops) queue(op);
      if (auditSummary) auditRow("update", "products", null, auditSummary);
      return moved.length;
    },
    [ctx, persist, queue, auditRow, counterOp, mirrorOps],
  );

  /* ── payments / expenses / shifts ── */
  const recordPayment = useCallback<StoreApi["recordPayment"]>(
    (p) => {
      const c = ctx();
      const amount = round2(p.amount);
      if (!c || !(amount > 0)) return;
      const { L, v, shop, at, by, st } = c;
      const party = p.partyType === "customer" ? v.customers.find((x) => x.id === p.partyId) : v.suppliers.find((x) => x.id === p.partyId);
      if (!party) return;
      const row = {
        id: uid("pay"), shopId: shop.id, partyType: p.partyType, partyId: p.partyId,
        partyName: party.name, direction: p.partyType === "customer" ? "in" : "out",
        amount, method: p.method, staffId: st?.id ?? null, staffName: st?.name ?? null,
        note: p.note ?? null, createdAt: at, updatedAt: at, by,
      };
      // more than the debt is kept as an advance (negative balance), never silently lost
      const changed = { ...party, balance: round2(party.balance - amount), updatedAt: at };
      let next = putRows(L, "payments", [row]);
      next = p.partyType === "customer" ? putRows(next, "customers", [changed as Lists["customers"][number]]) : putRows(next, "suppliers", [changed as Lists["suppliers"][number]]);
      persist(next);
      queue({ id: row.id, entity: "payments", action: "upsert", data: row as unknown as Row, at, device });
      queue(counterOp(p.partyType === "customer" ? "customers" : "suppliers", changed, ["balance"], at));
      auditRow("create", "payments", row.id, `${p.partyType === "customer" ? "قبض" : "تسديد"} ${amount} من/إلى ${row.partyName} (${p.method})`);
    },
    [ctx, device, persist, queue, auditRow, counterOp],
  );

  const correctPartyBalance = useCallback<StoreApi["correctPartyBalance"]>(
    (partyType, partyId) => {
      const c = ctx();
      // only the owner's device holds every invoice and payment of the shop (a worker sees his own)
      if (!c || sessionRef.current?.kind !== "owner") return null;
      const { L, v, at } = c;
      const party = partyType === "customer" ? v.customers.find((x) => x.id === partyId) : v.suppliers.find((x) => x.id === partyId);
      if (!party) return null;
      const totals = partyTotals(v, partyType, partyId);
      const to = round2(totals.total - totals.paidCash - totals.collected);
      const from = round2(party.balance);
      if (Math.abs(round2(to - from)) < 0.01) return { from, to: from };
      // sent as an increment (to − from), so a sale or payment another device makes meanwhile is kept
      const changed = { ...party, balance: to, updatedAt: at };
      persist(partyType === "customer"
        ? putRows(L, "customers", [changed as Lists["customers"][number]])
        : putRows(L, "suppliers", [changed as Lists["suppliers"][number]]));
      queue(counterOp(partyType === "customer" ? "customers" : "suppliers", changed, ["balance"], at));
      auditRow("update", partyType === "customer" ? "customers" : "suppliers", partyId,
        `تصحيح رصيد ${party.name}: ${from} ← ${to} (الفواتير ${totals.total} − المدفوع ${round2(totals.paidCash + totals.collected)})`);
      return { from, to };
    },
    [ctx, persist, queue, auditRow, counterOp],
  );

  const recordExpense = useCallback<StoreApi["recordExpense"]>(
    (p) => {
      const c = ctx();
      const amount = round2(p.amount);
      if (!c || !(amount > 0)) return;
      const row = {
        id: uid("exp"), shopId: c.shop.id, category: p.category, amount,
        method: p.method, staffId: c.st?.id ?? null, note: p.note ?? null, createdAt: c.at, updatedAt: c.at, by: c.by,
      };
      upsert("expenses", row as unknown as Row, `مصروف ${p.category}: ${amount}`);
    },
    [ctx, upsert],
  );

  const openShift = useCallback<StoreApi["openShift"]>(
    (p) => {
      const c = ctx();
      if (!c) return;
      const st = c.v.staff.find((x) => x.id === p.staffId) ?? (c.st?.id === p.staffId ? c.st : null);
      upsert("shifts", {
        id: uid("shf"), shopId: c.shop.id, staffId: p.staffId, staffName: st?.name ?? "—",
        openedAt: c.at, closedAt: null, openingCash: round2(p.openingCash), expectedCash: 0, actualCash: null,
        variance: null, invoices: 0, note: null, updatedAt: c.at, by: c.by,
      } as unknown as Row, `فتح وردية ${st?.name ?? ""} بكاش ${p.openingCash}`);
    },
    [ctx, upsert],
  );

  const closeShift = useCallback<StoreApi["closeShift"]>(
    (p) => {
      const c = ctx();
      const sh = c?.v.shifts.find((x) => x.id === p.shiftId);
      if (!c || !sh) return;
      // the drawer the shift should hold, counted at the moment it closes
      const exp = shiftExpectation(c.v, sh.staffId, sh.openedAt, sh.openingCash, c.at);
      const actual = round2(p.actualCash);
      upsert("shifts", {
        ...sh, closedAt: c.at, expectedCash: exp.expected, actualCash: actual, variance: round2(actual - exp.expected),
        invoices: exp.invoices, note: p.note ?? sh.note, updatedAt: c.at,
      } as unknown as Row, `إغلاق وردية ${sh.staffName}: فرق ${round2(actual - exp.expected)}`);
    },
    [ctx, upsert],
  );

  const voidSale = useCallback(
    (saleId: string, reason: string) => {
      const c = ctx();
      const sale = c?.v.sales.find((x) => x.id === saleId);
      if (!c || !sale || sale.status === "void" || sale.status === "return") return false;
      // its returns already put goods back and money out: voiding on top would count them twice
      if (c.v.sales.some((x) => x.status === "return" && (x.returnOf === saleId || (!x.returnOf && (x.note ?? "").startsWith(`${sale.ref} ·`))))) return false;
      const { L, v, at } = c;
      const items = v.saleItems.filter((i) => i.saleId === saleId);
      const back = new Map<string, number>();
      for (const i of items) if (!isAdHoc(i.productId)) back.set(i.productId, (back.get(i.productId) ?? 0) + i.qty);
      const products = v.products.filter((p) => back.has(p.id)).map((p) => ({ ...p, stock: round3(p.stock + (back.get(p.id) ?? 0)), updatedAt: at }));
      const customer = sale.customerId && sale.paidCredit ? v.customers.find((x) => x.id === sale.customerId) : undefined;
      const cust = customer ? { ...customer, balance: round2(customer.balance - sale.paidCredit), updatedAt: at } : null;
      const voided = { ...sale, status: "void", note: reason, updatedAt: at };
      // the coupon it earned is cancelled (unless already spent); the one it used can be used again
      const cancelled = v.coupons.filter((x) => x.saleId === saleId && !x.voided && !x.usedBy).map((x) => ({ ...x, voided: true, updatedAt: at }));
      const freed = v.coupons.filter((x) => x.usedBy === saleId).map((x) => ({ ...x, usedBy: null, usedInvoice: null, usedAt: null, usedByUid: null, updatedAt: at }));
      let next = putRows(L, "sales", [voided]);
      next = putRows(next, "products", products);
      if (cust) next = putRows(next, "customers", [cust]);
      if (cancelled.length || freed.length) next = putRows(next, "coupons", [...cancelled, ...freed]);
      persist(next);
      queue({ id: saleId, entity: "sales", action: "upsert", data: voided as unknown as Row, at, device });
      for (const p of products) queue(counterOp("products", p, ["stock"], at));
      if (cust) queue(counterOp("customers", cust, ["balance"], at));
      for (const x of cancelled) queue(couponOp(x, ["voided"], at));
      for (const x of freed) queue(couponOp(x, ["usedBy", "usedInvoice", "usedAt", "usedByUid"], at));
      auditRow("void", "sales", saleId, `إلغاء فاتورة ${sale.ref} — السبب: ${reason}${cancelled.length ? ` · أُلغيت قسيمتها ${cancelled[0].code}` : ""}${freed.length ? ` · عادت القسيمة ${freed[0].code} صالحة` : ""}`);
      return true;
    },
    [ctx, persist, queue, auditRow, device, counterOp, couponOp],
  );

  const deleteSale = useCallback<StoreApi["deleteSale"]>(
    (saleId, reason) => {
      const c = ctx();
      if (!c || sessionRef.current?.kind !== "owner") return null;
      const { L, v, at } = c;
      const plan = planSaleErase(v, saleId);
      if (!plan) return null;
      const { sale, group, items, stock, excess } = plan;
      const backOf = new Map(stock.map((x) => [x.productId, x.back]));
      const negative: string[] = [];
      const products = v.products.filter((p) => backOf.has(p.id)).map((p) => {
        const next = round3(p.stock + (backOf.get(p.id) ?? 0));
        if (next < 0) negative.push(p.name);
        return { ...p, stock: next, updatedAt: at };
      });
      // the debt: what the invoices left on credit comes off, a return put on the debt comes back on,
      // and the part paid above the invoice toward the old debt is owed again
      const custDelta = round2(-plan.credit + plan.excessTotal);
      const customer = sale.customerId ? v.customers.find((x) => x.id === sale.customerId) ?? null : null;
      const cust = customer && Math.abs(custDelta) > 0.001 ? { ...customer, balance: round2(customer.balance + custDelta), updatedAt: at } : null;
      const freed = plan.couponsFreed.map((x) => ({ ...x, usedBy: null, usedInvoice: null, usedAt: null, usedByUid: null, updatedAt: at }));

      let next = dropRows(L, "sales", new Set(group.map((x) => x.id)));
      if (items.length) next = dropRows(next, "saleItems", new Set(items.map((i) => i.id)));
      if (excess.length) next = dropRows(next, "payments", new Set(excess.map((x) => x.id)));
      if (plan.couponsGone.length) next = dropRows(next, "coupons", new Set(plan.couponsGone.map((x) => x.id)));
      next = putRows(next, "products", products);
      if (cust) next = putRows(next, "customers", [cust]);
      if (freed.length) next = putRows(next, "coupons", freed);
      persist(next);
      const gone = (entity: Entity, r: { id: string; shopId: string; by?: string | null }) =>
        queue({ id: r.id, entity, action: "delete", data: { id: r.id, shopId: r.shopId, by: r.by ?? null }, at, device });
      for (const x of group) gone("sales", x);
      for (const i of items) gone("saleItems", i);
      for (const x of excess) gone("payments", x);
      for (const x of plan.couponsGone) gone("coupons", x);
      for (const p of products) queue(counterOp("products", p, ["stock"], at));
      if (cust) queue(counterOp("customers", cust, ["balance"], at));
      for (const x of freed) queue(couponOp(x, ["usedBy", "usedInvoice", "usedAt", "usedByUid"], at));
      const goods = stock.slice(0, 6).map((x) => `${x.name} ${x.back > 0 ? "+" : ""}${x.back}`).join("، ");
      const rets = group.slice(1).map((x) => x.ref).join("، ");
      auditRow("delete", "sales", sale.id,
        `حذف نهائي للفاتورة ${sale.ref}${sale.status === "void" ? " (كانت ملغاة)" : ""}${rets ? ` مع مرتجعاتها ${rets}` : ""} بقيمة ${sale.total}`
        + ` (نقدًا ${plan.cash} · بطاقة ${plan.card} · دين ${plan.credit})${plan.excessTotal > 0 ? ` · أُلغي فائض دفع ${plan.excessTotal}` : ""}`
        + ` · رجع إلى المخزون: ${goods || "—"}${stock.length > 6 ? "…" : ""}`
        + `${plan.couponsGone.length ? ` · حُذفت القسيمة ${plan.couponsGone.map((x) => x.code).join("، ")}` : ""}`
        + `${freed.length ? ` · عادت القسيمة ${freed.map((x) => x.code).join("، ")} صالحة` : ""}`
        + `${negative.length ? ` · مخزون سالب: ${negative.join("، ")}` : ""}${reason.trim() ? ` — السبب: ${reason.trim()}` : ""}`);
      return { ref: sale.ref, negative };
    },
    [ctx, device, persist, queue, auditRow, counterOp, couponOp],
  );

  /** Quantity of a sold line (display unit) that was not returned yet. */
  const returnedOf = useCallback((v: Snapshot, item: SaleItem) => {
    const sale = v.sales.find((s) => s.id === item.saleId);
    const rets = v.sales.filter((s) => s.status === "return" && (s.returnOf === item.saleId || (!s.returnOf && sale && (s.note ?? "").startsWith(`${sale.ref} ·`))));
    const ids = new Set(rets.map((s) => s.id));
    const lines = v.saleItems.filter((i) => ids.has(i.saleId) && (i.sourceItemId ? i.sourceItemId === item.id : i.productId === item.productId && i.unit === item.unit && (i.variant ?? null) === (item.variant ?? null)));
    return {
      qty: round3(lines.reduce((a, i) => a + Math.abs(i.displayQty), 0)),
      money: round2(lines.reduce((a, i) => a + Math.abs(i.net ?? i.total), 0)),
    };
  }, []);

  const returnable = useCallback((itemId: string) => {
    const L = listsRef.current;
    const v = L ? viewOf(L, shopIdRef.current) : null;
    const it = v?.saleItems.find((i) => i.id === itemId);
    if (!v || !it) return 0;
    return Math.max(0, round3(it.displayQty - returnedOf(v, it).qty));
  }, [returnedOf]);

  /* ── sales returns (restock + refund, keeps the audit trail) ── */
  const recordReturn = useCallback<StoreApi["recordReturn"]>(
    (saleId, picks, reason, refund) => {
      const c = ctx();
      if (!c) return null;
      const { L, v, at, by, st, shop } = c;
      const orig = v.sales.find((x) => x.id === saleId);
      if (!orig || orig.status === "void" || orig.status === "return") return null;
      const origItems = v.saleItems.filter((i) => i.saleId === saleId);
      // what the customer really paid for each line (after the invoice discount)
      const paidFor = new Map<string, number>();
      const nets = origItems.every((i) => typeof i.net === "number") ? origItems.map((i) => i.net as number) : allocate(orig.total, origItems.map((i) => i.total));
      origItems.forEach((i, k) => paidFor.set(i.id, nets[k]));
      const picked = picks
        .map((p) => {
          const oi = origItems.find((x) => x.id === p.itemId);
          if (!oi) return null;
          const done = returnedOf(v, oi);
          const left = round3(oi.displayQty - done.qty);
          const displayQty = round3(Math.min(Math.max(0, p.displayQty), left));
          if (displayQty <= 0) return null;
          const linePaid = paidFor.get(oi.id) ?? oi.total;
          // the last part returned gets exactly what is left of the line (no cent lost to rounding)
          const total = displayQty >= left ? round2(linePaid - done.money) : round2((linePaid * displayQty) / (oi.displayQty || 1));
          return { oi, displayQty, baseQty: round3(displayQty * oi.factor), total: Math.max(0, total) };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
      if (!picked.length) return null;

      const amount = round2(picked.reduce((a, x) => a + x.total, 0));
      const customer = orig.customerId ? v.customers.find((x) => x.id === orig.customerId) : undefined;
      const toCredit = refund === "credit" && customer;
      const id = uid("sal");
      const ref = nextRef("RET", v.sales.map((x) => x.ref), c.tag, 4);
      const tax = orig.tax && orig.total ? round2((orig.tax * amount) / orig.total) : 0;
      const sale: Sale = {
        ...orig,
        id, ref, status: "return", note: `${orig.ref} · ${reason}`, returnOf: orig.id,
        subtotal: -amount, discount: 0, tax: -tax, total: -amount,
        paidCash: toCredit ? 0 : -amount, paidCard: 0, paidCredit: toCredit ? -amount : 0,
        staffId: st?.id ?? null, staffName: st?.name ?? null, tendered: null, change: null,
        device, createdAt: at, updatedAt: at, by, shopId: shop.id, couponId: null, couponCode: null,
      };
      const newItems: SaleItem[] = picked.map((x) => ({
        ...x.oi, id: uid("sit"), saleId: id, sourceItemId: x.oi.id, amount: null,
        qty: -x.baseQty, displayQty: -x.displayQty, total: -x.total, net: -x.total, discount: 0, updatedAt: at, by,
      }));
      const back = new Map<string, number>();
      for (const x of picked) if (!isAdHoc(x.oi.productId)) back.set(x.oi.productId, (back.get(x.oi.productId) ?? 0) + x.baseQty);
      const products = v.products.filter((p) => back.has(p.id)).map((p) => ({ ...p, stock: round3(p.stock + (back.get(p.id) ?? 0)), updatedAt: at }));
      const cust = toCredit ? { ...customer!, balance: round2(customer!.balance - amount), updatedAt: at } : null;
      // what the invoice is still worth after its returns: below the level its coupon needed, the coupon goes
      const returnedBefore = sum2(v.sales.filter((x) => x.status === "return" && x.returnOf === orig.id).map((x) => Math.abs(x.total)));
      const kept = round2(orig.total - returnedBefore - amount);
      const cancelled = v.coupons
        .filter((x) => x.saleId === orig.id && !x.voided && !x.usedBy && kept < x.earnedOn)
        .map((x) => ({ ...x, voided: true, updatedAt: at }));

      let next = putRows(L, "sales", [sale]);
      next = putRows(next, "saleItems", newItems);
      next = putRows(next, "products", products);
      if (cust) next = putRows(next, "customers", [cust]);
      if (cancelled.length) next = putRows(next, "coupons", cancelled);
      persist(next);
      queue({ id, entity: "sales", action: "upsert", data: sale as unknown as Row, at, device });
      for (const it of newItems) queue({ id: it.id, entity: "saleItems", action: "upsert", data: it as unknown as Row, at, device });
      for (const p of products) queue(counterOp("products", p, ["stock"], at));
      if (cust) queue(counterOp("customers", cust, ["balance"], at));
      for (const x of cancelled) queue(couponOp(x, ["voided"], at));
      auditRow("return", "sales", id, `مرتجع ${amount} من فاتورة ${orig.ref} (${reason}) — ${toCredit ? "خصم من الدين" : "نقداً"}${cancelled.length ? ` · أُلغيت قسيمتها ${cancelled[0].code}` : ""}`);
      return { saleId: id, ref, total: amount };
    },
    [ctx, device, persist, queue, auditRow, counterOp, couponOp, returnedOf],
  );

  /* ── shops ── */
  const setShopId = useCallback((id: string) => {
    setChosenShop(id);
    writeLS(LS.shop, id);
  }, []);

  const addShop = useCallback<StoreApi["addShop"]>((input) => {
    const c = ctx();
    if (!c || sessionRef.current?.kind !== "owner") return null;
    const { L, at } = c;
    const id = uid("shop");
    const base = c.shop;
    const shop: Shop = {
      ...base,
      id, shopId: id, publicId: id, active: true, createdAt: at, updatedAt: at,
      name: input.name.trim() || "محل جديد", type: input.type ?? base.type, currency: input.currency ?? base.currency,
      catalogOf: input.catalogOf && L.shops.some((s) => s.id === input.catalogOf) ? input.catalogOf : null,
      openingCash: 0, bankCash: 0, address: null, phone: null, receiptHeader: null,
    };
    let next = putRows(L, "shops", [shop]);
    const ops: SyncOp[] = [{ id, entity: "shops", action: "upsert", data: shop as unknown as Row, at, device }];
    if (shop.catalogOf) {
      // shared catalogue: the new shop starts with every product of the source, stock 0
      const src = shop.catalogOf;
      const linkCats = next.categories.filter((x) => x.shopId === src && !isOpenCategory(x.id));
      const linkProds = next.products.filter((p) => p.shopId === src && isShareable(p));
      const keyed: SyncOp[] = [];
      const srcCats = linkCats.map((x) => (x.catalogKey ? x : { ...x, catalogKey: x.id, updatedAt: at }));
      const srcProds = linkProds.map((p) => (p.catalogKey ? p : { ...p, catalogKey: p.id, updatedAt: at }));
      for (const x of srcCats) if (!linkCats.find((o) => o.id === x.id)?.catalogKey) keyed.push({ id: x.id, entity: "categories", action: "upsert", data: pick(x, ["id", "shopId", "catalogKey", "updatedAt"]), merge: true, at, device });
      for (const p of srcProds) if (!linkProds.find((o) => o.id === p.id)?.catalogKey) keyed.push({ id: p.id, entity: "products", action: "upsert", data: pick(p, ["id", "shopId", "catalogKey", "updatedAt"]), merge: true, at, device });
      next = putRows(next, "categories", srcCats);
      next = putRows(next, "products", srcProds);
      const catMap = new Map<string, string>();
      const cats = srcCats.map((x) => { const copy = mirrorCategory(x, undefined, id, () => uid("cat"), at); catMap.set(x.id, copy.id); return copy; });
      const prods = srcProds.map((p) => mirrorProduct(p, undefined, id, p.categoryId ? catMap.get(p.categoryId) ?? null : null, () => uid("prd"), at));
      next = putRows(next, "categories", cats);
      next = putRows(next, "products", prods);
      ops.push(...keyed);
      for (const x of cats) ops.push({ id: x.id, entity: "categories", action: "upsert", data: x as unknown as Row, at, device });
      for (const p of prods) ops.push({ id: p.id, entity: "products", action: "upsert", data: p as unknown as Row, at, device });
    }
    persist(next);
    for (const op of ops) queue(op);
    auditRow("create", "shops", id, `إضافة محل: ${shop.name}${shop.catalogOf ? " · كتالوج مشترك" : " · مستقل"}`);
    return id;
  }, [ctx, persist, queue, auditRow, device]);

  /* ── POS multi-window tabs ── */
  const persistTabs = useCallback((next: SaleTab[], active?: string) => {
    setTabs(next);
    writeLS(LS.tabs, next);
    if (active) {
      setActiveTabId(active);
    }
  }, [setTabs]);

  const newTab = useCallback(
    (name?: string) => {
      const id = uid("tab");
      const label = name ?? `فاتورة ${tabsRef.current.length + 1}`;
      const tab = blankTab(label, id, currentStaffId);
      persistTabs([...tabsRef.current, tab], id);
      return id;
    },
    [persistTabs, currentStaffId],
  );

  const closeTab = useCallback(
    (id: string) => {
      let next = tabsRef.current.filter((t) => t.id !== id);
      if (!next.length) next = [blankTab("فاتورة 1")];
      persistTabs(next, next[0].id === id ? next[0].id : activeTabId === id ? next[0].id : undefined);
      if (activeTabId === id || !next.some((t) => t.id === activeTabId)) setActiveTabId(next[0].id);
    },
    [persistTabs, activeTabId],
  );

  const renameTab = useCallback(
    (id: string, label: string) => persistTabs(tabsRef.current.map((t) => (t.id === id ? { ...t, label } : t))),
    [persistTabs],
  );

  const updateTab = useCallback(
    (id: string, patch: Partial<SaleTab>) => {
      persistTabs(tabsRef.current.map((t) => (t.id === id ? { ...t, ...patch } : t)));
    },
    [persistTabs],
  );

  const addLine = useCallback(
    (tabId: string, line: CartLine) => {
      persistTabs(
        tabsRef.current.map((t) => {
          if (t.id !== tabId) return t;
          // lines sold by amount keep their exact total: never merged with another line
          const existing = line.noMerge || line.amount
            ? undefined
            : t.lines.find((l) => !l.amount && !l.noMerge && l.productId === line.productId && l.unit === line.unit && (l.variant ?? null) === (line.variant ?? null) && l.price === line.price);
          if (existing)
            return { ...t, lines: t.lines.map((l) => (l.id === existing.id ? { ...l, displayQty: round3(l.displayQty + line.displayQty) } : l)) };
          return { ...t, lines: [...t.lines, line] };
        }),
      );
    },
    [persistTabs],
  );

  const updateLine = useCallback(
    (tabId: string, lineId: string, patch: Partial<CartLine>) =>
      persistTabs(tabsRef.current.map((t) => (t.id === tabId ? { ...t, lines: t.lines.map((l) => (l.id === lineId ? { ...l, ...patch } : l)) } : t))),
    [persistTabs],
  );

  const removeLine = useCallback(
    (tabId: string, lineId: string) =>
      persistTabs(tabsRef.current.map((t) => (t.id === tabId ? { ...t, lines: t.lines.filter((l) => l.id !== lineId) } : t))),
    [persistTabs],
  );

  const clearTab = useCallback(
    (tabId: string) => persistTabs(tabsRef.current.map((t) => (t.id === tabId ? { ...t, lines: [], discount: 0, customerId: null, customerName: null, note: "", couponId: null } : t))),
    [persistTabs],
  );

  const setDevice = useCallback((d: string) => {
    setDeviceState(d);
    writeLS(LS.device, d);
  }, []);

  /* ── cloud: sync, resets, restore, first set-up, sign-out ── */
  const syncNow = useCallback(async () => {
    await engine.push();
  }, [engine]);

  /** Before replacing all data: an owner session, online, and the owner account's password again. */
  const ownerOnly = useCallback(async (password: string) => {
    if (modeRef.current !== "cloud") { refuse(); throw Object.assign(new Error("subscription"), { code: "locked" }); }
    if (sessionRef.current?.kind !== "owner" || auth.user?.worker) throw Object.assign(new Error("not the owner"), { code: "not-owner" });
    if (typeof navigator !== "undefined" && navigator.onLine === false) throw Object.assign(new Error("offline"), { code: "offline" });
    await auth.confirmOwnerPassword(password);
    // the session may have changed while Firebase was answering
    if (sessionRef.current?.kind !== "owner") throw Object.assign(new Error("not the owner"), { code: "not-owner" });
  }, [auth, refuse]);

  const resetDemo = useCallback(async (password: string) => {
    await ownerOnly(password);
    const { buildSeedSnapshot } = await import("@/lib/seed");
    engine.replaceAll(buildSeedSnapshot());
    const tab = blankTab("فاتورة 1");
    persistTabs([tab], tab.id);
    notify("تمت إعادة تعيين البيانات التجريبية");
  }, [engine, ownerOnly, notify, persistTabs]);

  /**
   * "Wipe all data and start with an empty shop". Every product, category, customer, supplier, sale,
   * purchase, payment, expense, shift and log line goes, on every device. What stays: the shops
   * (their id, so worker accounts still open them, and what the owner typed in their settings) and
   * the staff the owner added himself, with every sign-in account. The demo's own cashiers go, and a
   * shop field still holding the demo's text (its name, phone, receipt lines…) is emptied. Before,
   * wiping a store that started as the demo replaced its shop by a new one, which cut off every
   * worker account created in it.
   */
  const resetEmpty = useCallback(async (password: string) => {
    await ownerOnly(password);
    const L = listsRef.current;
    const seed = await import("@/lib/seed");
    if (!L || !L.shops.length) {
      engine.replaceAll(seed.buildEmptySnapshot());
    } else {
      const at = new Date().toISOString();
      const demo = seed.buildSeedSnapshot();
      const demoShop = demo.shops[0] as unknown as Row;
      const blankShop = seed.buildEmptySnapshot().shops[0] as unknown as Row;
      const DEMO_FIELDS = ["name", "phone", "address", "receiptHeader", "receiptFooter", "secondaryCurrency", "fxRate", "taxRate"];
      const shops = L.shops.map((sh) => {
        const out: Row = { ...sh, openingCash: 0, bankCash: 0, updatedAt: at };
        if (sh.id === demoShop.id) for (const f of DEMO_FIELDS) if (out[f] === demoShop[f]) out[f] = blankShop[f];
        return out as unknown as Shop;
      });
      const ids = new Set(shops.map((sh) => sh.id));
      const demoStaff = new Map(demo.staff.map((x) => [x.id, x]));
      const blankOwner = seed.buildEmptySnapshot().staff[0];
      const staff = L.staff
        .filter((x) => ids.has(x.shopId) && (Boolean(x.uid) || x.role === "owner" || !demoStaff.has(x.id)))
        .map((x) => (demoStaff.get(x.id)?.name === x.name && !x.uid ? { ...x, name: blankOwner.name, updatedAt: at } : x));
      const home = shops.find((sh) => sh.active !== false) ?? shops[0];
      const fresh = seed.buildEmptySnapshot({ shopId: home.id });
      fresh.shops = shops;
      if (staff.length) fresh.staff = staff;
      const owner = fresh.staff.find((x) => x.role === "owner" && x.shopId === home.id) ?? fresh.staff[0];
      fresh.audit = [{
        id: uid("aud"), shopId: home.id, staffId: owner?.id ?? null, staffName: owner?.name ?? "صاحب المحل", action: "delete", entity: "shops",
        entityId: null, summary: "مسح كل البيانات والبدء بمتجر فارغ (بقيت المحلات وحسابات البائعين)", device, at, by: sessionRef.current?.uid ?? null,
      } as Lists["audit"][number]];
      engine.replaceAll(fresh);
      // an open sale must not keep lines of products that no longer exist
      const tab = blankTab("فاتورة 1", uid("tab"), null);
      persistTabs([tab], tab.id);
    }
    notify("تم مسح البيانات · متجر فارغ");
  }, [engine, ownerOnly, notify, device, persistTabs]);

  const replaceSnapshot = useCallback(async (s: Lists, password: string) => {
    await ownerOnly(password);
    engine.replaceAll(toLists(s));
  }, [engine, ownerOnly]);

  const startStore = useCallback<StoreApi["startStore"]>(
    async (mode, opts) => {
      if (modeRef.current !== "cloud") { refuse(); return; }
      const seed = await import("@/lib/seed");
      const base = mode === "demo" ? seed.buildSeedSnapshot() : seed.buildEmptySnapshot(opts);
      // a subscriber's first shop gets its own storefront address (storefront/{store code})
      const pid = homePublicId();
      const lists = pid === "main" ? base : { ...base, shops: base.shops.map((x) => (x.publicId === "main" ? { ...x, publicId: pid } : x)) };
      await engine.setupStore(mode, lists);
    },
    [engine, refuse],
  );

  const signOut = useCallback(async (opts: { force?: boolean } = {}) => {
    const s = sessionRef.current;
    const left = () => engine.journal.outbox.length + engine.journal.inflight.reduce((a, b) => a + b.ops.length, 0);
    // last chance to send what is pending (a few seconds at most)
    if (left() && (typeof navigator === "undefined" || navigator.onLine !== false)) {
      await Promise.race([engine.push(), new Promise((r) => setTimeout(r, 6000))]);
    }
    const unsent = left();
    if (unsent && !opts.force && s) return { signedOut: false, unsent };
    const who = s?.uid ?? user?.uid ?? null;
    sessionRef.current = null; // clearing must not overwrite this account's saved journal
    engine.clearLocal();
    if (who) {
      // this account's copy leaves the device; its unsent changes stay, for its next sign-in here
      await idbDel(IDB_STATE(who));
      if (!unsent) removeLS(LS.journal(who));
      if (s?.kind === "worker") removeLS(LS.member(who));
    }
    await auth.signOut();
    return { signedOut: true, unsent };
  }, [engine, auth, user]);

  const switchAccount = useCallback<StoreApi["switchAccount"]>(async (who) => {
    if (typeof navigator !== "undefined" && navigator.onLine === false) return { ok: false, error: "wk.err.offline" };
    const { authErrorKey } = await import("@/lib/auth");
    const { normalizeUsername, workerEmail } = await import("@/lib/workers");
    if (who.kind === "worker" && !normalizeUsername(who.username)) return { ok: false, error: "wk.err.userShort" };
    const email = who.kind === "worker" ? workerEmail(who.username) : who.email.trim();
    // 1) the password first, in a separate sign-in: a wrong one leaves this account as it is
    let target: string;
    try {
      target = await auth.checkLogin(email, who.password);
    } catch (e) {
      const key = authErrorKey(e);
      // a seller types a user name, not an e-mail
      return { ok: false, error: who.kind === "worker" && key === "auth.err.credentials" ? "wk.err.credentials" : key };
    }
    const s = sessionRef.current;
    if (s && target === s.uid) return { ok: true, unsent: 0 };
    // 2) what is waiting is sent (a few seconds at most); what is left stays saved for this account here
    const left = () => engine.journal.outbox.length + engine.journal.inflight.reduce((a, b) => a + b.ops.length, 0);
    if (left()) await Promise.race([engine.push(), new Promise((r) => setTimeout(r, 6000))]);
    const unsent = left();
    // 3) this account leaves the screen; its copy and its journal stay on the device for its next turn
    sessionRef.current = null; // clearing must not overwrite this account's saved journal
    engine.clearLocal();
    // 4) the other account signs in (the app then opens its own data)
    try {
      await auth.signIn(email, who.password);
    } catch (e) {
      // the check passed a moment ago: only the network can fail here. The sign-in screen shows
      // (this account's copy is still on the device for when it signs in again).
      await auth.signOut().catch(() => undefined);
      return { ok: false, error: authErrorKey(e) };
    }
    return { ok: true, unsent };
  }, [engine, auth]);

  /* ── worker accounts (owner) ── */
  const saveWorker = useCallback<StoreApi["saveWorker"]>(async (w) => {
    const c = ctx();
    if (!c || sessionRef.current?.kind !== "owner") return { ok: false, error: "wk.err.owner" };
    if (typeof navigator !== "undefined" && navigator.onLine === false) return { ok: false, error: "wk.err.offline" };
    const workers = await import("@/lib/workers");
    const username = workers.normalizeUsername(w.username);
    const problem = workers.usernameProblem(username);
    if (problem) return { ok: false, error: problem };
    const at = new Date().toISOString();
    const existing = w.staffId ? c.L.staff.find((s) => s.id === w.staffId) : undefined;
    const taken = c.L.staff.find((s) => s.username === username && s.id !== existing?.id);
    if (taken) return { ok: false, error: "wk.err.userTaken" };
    try {
      let workerUid = existing?.uid ?? null;
      if (!workerUid) {
        if (!w.password || w.password.length < 6) return { ok: false, error: "auth.err.weak" };
        workerUid = await workers.createWorkerLogin(username, w.password);
      } else if (w.password) {
        if (w.password.length < 6) return { ok: false, error: "auth.err.weak" };
        if (!w.currentPassword) return { ok: false, error: "wk.err.currentPw" };
        await workers.changeWorkerPassword(existing?.username ?? username, w.currentPassword, w.password);
      }
      const staffId = existing?.id ?? uid("stf");
      const staffRow: Staff = {
        ...(existing ?? { pin: "0000" }),
        id: staffId, shopId: w.shopId, name: w.name.trim() || username, role: w.role, color: w.color ?? existing?.color ?? "#0ea5a4",
        emoji: w.emoji ?? existing?.emoji ?? null, active: w.active, commissionPct: round2(w.commissionPct || 0),
        perms: w.perms, uid: workerUid, username, updatedAt: at,
      } as Staff;
      const memberDoc: Member = {
        uid: workerUid, shopId: w.shopId, staffId, username, name: staffRow.name, role: w.role, perms: w.perms,
        active: w.active, createdAt: existing ? at : at, updatedAt: at,
      };
      await workers.writeMember(memberDoc);
      // the worker's device finds its shop by shopId: make sure the shop record carries it
      const shop = c.L.shops.find((s) => s.id === w.shopId);
      if (shop && shop.shopId !== shop.id) upsert("shops", { ...shop, shopId: shop.id });
      upsert("staff", staffRow as unknown as Row, `${existing ? "تعديل" : "إضافة"} حساب عامل: ${staffRow.name} (${username})`);
      return { ok: true };
    } catch (e) {
      const { authErrorKey } = await import("@/lib/auth");
      const code = typeof e === "object" && e && "code" in e ? String((e as { code: unknown }).code) : "";
      if (code === "auth/email-already-in-use") return { ok: false, error: "wk.err.userTaken" };
      if (code === "permission-denied") return { ok: false, error: "wk.err.rules" };
      return { ok: false, error: authErrorKey(e) };
    }
  }, [ctx, upsert]);

  /* ── after the first full download (owner): records written by earlier versions get the
        fields multi-shop needs, and every product/customer/supplier a recall code ── */
  const ensureShape = useCallback(() => {
    const L = listsRef.current;
    if (!L || sessionRef.current?.kind !== "owner") return;
    const at = new Date().toISOString();
    const home = homeShopId(L);
    const ops: SyncOp[] = [];
    let next = L;
    const shops = L.shops.filter((s) => s.shopId !== s.id || !s.publicId || s.active === undefined || !s.createdAt).map((s) => ({
      ...s, shopId: s.id, publicId: s.publicId || (s.id === home ? homePublicId() : s.id), active: s.active ?? true, createdAt: s.createdAt ?? s.updatedAt ?? at, updatedAt: at,
    }));
    if (shops.length) {
      next = putRows(next, "shops", shops);
      for (const s of shops) ops.push({ id: s.id, entity: "shops", action: "upsert", data: s as unknown as Row, at, device: deviceRef.current });
    }
    if (home) {
      for (const k of ENTITIES) {
        if (k === "shops") continue;
        const key = k as keyof Lists;
        const missing = (next[key] as unknown as Row[]).filter((r) => !r.shopId);
        if (!missing.length) continue;
        const fixed: Row[] = missing.map((r) => ({ ...r, shopId: home }));
        next = putRows(next, key, fixed as never[]);
        for (const r of fixed) ops.push({ id: String(r.id), entity: k, action: "upsert", data: pick(r, ["id", "shopId"]), merge: true, at, device: deviceRef.current });
      }
    }
    const order = <T extends { id: string }>(rows: T[]) =>
      [...rows].sort((a, b) => {
        const ka = String((a as Record<string, unknown>).createdAt ?? a.id);
        const kb = String((b as Record<string, unknown>).createdAt ?? b.id);
        return ka < kb ? -1 : ka > kb ? 1 : 0;
      });
    for (const shop of next.shops) {
      const v = viewOf(next, shop.id);
      if (!v) continue;
      const fill = <T extends { id: string; code: string | null }>(rows: T[], series: "product" | "customer" | "supplier", entity: "products" | "customers" | "suppliers") => {
        if (!rows.some((r) => !r.code)) return;
        const taken: (string | null)[] = rows.map((r) => r.code);
        const fixed: T[] = [];
        for (const r of order(rows)) {
          if (r.code) continue;
          const code = nextCode(taken, series);
          taken.push(code);
          fixed.push({ ...r, code, updatedAt: at });
        }
        next = putRows(next, entity, fixed as never[]);
        for (const r of fixed) ops.push({ id: r.id, entity, action: "upsert", data: pick(r, ["id", "shopId", "code", "updatedAt"]), merge: true, at, device: deviceRef.current });
      };
      fill(v.products, "product", "products");
      fill(v.customers, "customer", "customers");
      fill(v.suppliers, "supplier", "suppliers");
    }
    if (!ops.length) return;
    persist(next);
    for (const op of ops) queue(op);
  }, [persist, queue]);
  useEffect(() => { readyHook.current = ensureShape; }, [ensureShape]);
  useEffect(() => {
    refusedHook.current = (n) => notify(`رفضت السحابة ${n} تعديلًا خارج صلاحياتك · ${n} change(s) refused`, "warn");
  }, [notify]);

  // the owner's picked shop was closed or does not exist (any more): show the first open shop
  useEffect(() => {
    if (!lists || session?.kind !== "owner" || !chosenShop) return;
    if (!lists.shops.some((s) => s.id === chosenShop && s.active !== false)) {
      const first = activeShops(lists)[0];
      if (first) queueMicrotask(() => setShopId(first.id));
    }
  }, [lists, session, chosenShop, setShopId]);

  const can = useCallback((p: keyof Perms) => {
    const s = sessionRef.current ?? session;
    if (!s) return false;
    if (s.kind === "owner") return true;
    return Boolean(s.member.perms?.[p]);
  }, [session]);

  const status: SyncStatus = !snap
    ? "booting"
    : !online || engineStatus?.connected === false
      ? "offline"
      : engineStatus?.pushing || pending.length || !engineStatus?.ready
        ? "syncing"
        : "online";
  const lastSync = engineStatus?.lastSync ?? null;
  const access: Access = engineStatus?.access ?? "unknown";
  const setup: Setup = engineStatus?.setup ?? "unknown";
  const account = useMemo(
    () => (auth.user ? { email: auth.user.worker ? null : auth.user.email, username: session?.kind === "worker" ? session.member.username : null } : null),
    [auth.user, session],
  );
  const shops = useMemo(() => (lists ? activeShops(lists) : []), [lists]);
  const isOwner = session?.kind === "owner";
  const ownerLists = isOwner ? lists : null;
  const shownShopId = snap?.shop.id ?? null;

  const value = useMemo<StoreApi>(
    () => ({
      snap, lists: ownerLists, shops, shopId: shownShopId, setShopId, addShop, session, isOwner, can,
      status, pending, lastSync, device, setDevice, tabs, activeTabId, setActiveTab: setActiveTabId,
      newTab, closeTab, renameTab, updateTab, addLine, updateLine, removeLine, clearTab,
      currentStaffId, upsert, remove, recordSale, recordPurchase, deletePurchase, deleteSale, recordPayment, correctPartyBalance,
      recordExpense, openProduct, moveToCategory, openShift, closeShift, voidSale, recordReturn, returnable, syncNow, resetDemo, resetEmpty,
      replaceSnapshot, toast, notify, access, setup, startStore, signOut, switchAccount, account, memberState, saveWorker,
      billingMode, paywall, setPaywall,
    }),
    [snap, ownerLists, shops, shownShopId, setShopId, addShop, session, isOwner, can, status, pending, lastSync, device, setDevice,
      tabs, activeTabId, newTab, closeTab, renameTab, updateTab, addLine, updateLine, removeLine, clearTab, currentStaffId,
      upsert, remove, recordSale, recordPurchase, deletePurchase, deleteSale, recordPayment, correctPartyBalance, recordExpense, openProduct, moveToCategory, openShift,
      closeShift, voidSale, recordReturn, returnable, syncNow, resetDemo, resetEmpty, replaceSnapshot, toast, notify, access,
      setup, startStore, signOut, switchAccount, account, memberState, saveWorker, billingMode, paywall, setPaywall],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function blankTab(label: string, id?: string, staffId?: string | null): SaleTab {
  return {
    id: id ?? uid("tab"),
    label,
    customerId: null,
    customerName: null,
    lines: [],
    discount: 0,
    discountIsPct: false,
    note: "",
    staffId: staffId ?? null,
    openedAt: new Date().toISOString(),
  };
}

export function useStore(): StoreApi {
  const v = useContext(Ctx);
  if (!v) throw new Error("useStore must be used inside StoreProvider");
  return v;
}

/** Permissions of the signed-in account (the owner has all of them). */
export function usePerms(): Perms {
  const { session } = useStore();
  return session?.kind === "worker" ? { ...session.member.perms } : OWNER_PERMS;
}

export { ENTITIES };
