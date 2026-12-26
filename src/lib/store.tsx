"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { CartLine, Entity, Product, SaleTab, Snapshot, SyncOp } from "@/lib/types";
import { ENTITIES } from "@/lib/types";
import { OPEN_CATEGORY_ID, OPEN_CATEGORY_NAME, round2, round3 } from "@/lib/metrics";
import { nextCode } from "@/lib/recall";
import { useAuth } from "@/lib/auth";
import { fb } from "@/lib/firebase";
import { emptyJournal, pendingOps, type PendingOp, type SyncJournal } from "@/lib/sync/core";
import { SyncEngine, type Access, type EngineStatus, type SavedState, type Setup } from "@/lib/sync/engine";
import { firestoreRemote, type Remote } from "@/lib/sync/remote";
import { idbDel, idbGet, idbSet } from "@/lib/sync/idb";

/* ─────────────────────────── helpers ─────────────────────────── */

export const uid = (p = "id") =>
  `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

const LS = {
  /** journal of changes not yet confirmed by the cloud (synchronous = never lost) */
  journal: "tahiro.sync.v2",
  /** pre-Firebase outbox, migrated into the journal once */
  legacyOutbox: "tahiro.outbox.v1",
  tabs: "tahiro.tabs.v1",
  staff: "tahiro.activeStaff.v1",
  device: "tahiro.device.v1",
};
/** IndexedDB key of this device's copy of the shop (+ sync cursors) */
const IDB_STATE = "state.v2";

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

function readJournal(): SyncJournal {
  const j = readLS<SyncJournal | null>(LS.journal, null);
  if (j && j.v === 2) return j;
  // migrate an outbox written by the previous (server) version: every op is sent as an absolute row
  const legacy = readLS<SyncOp[]>(LS.legacyOutbox, []);
  const out = emptyJournal();
  for (const op of legacy) out.outbox.push({ ...op, seq: ++out.seq } as PendingOp);
  return out;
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

const EMPTY_SNAP: Snapshot | null = null;

/* ─────────────────────────── domain payloads ─────────────────────────── */

export type SaleInput = {
  lines: CartLine[];
  discount: number;
  discountIsPct: boolean;
  customerId: string | null;
  customerName: string | null;
  note?: string;
  tax: number;
  paidCash: number;
  paidCard: number;
  paidCredit: number;
  tabLabel?: string;
};

export type PurchaseInput = {
  lines: CartLine[];
  discount: number;
  supplierId: string | null;
  supplierName: string | null;
  note?: string;
  paidCash: number;
  paidBank: number;
  paidCredit: number;
};

export type StoreApi = {
  snap: Snapshot | null;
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
  currentStaffId: string | null;
  setCurrentStaff: (id: string | null) => void;
  upsert: (entity: Entity, data: Record<string, unknown>, auditSummary?: string) => void;
  remove: (entity: Entity, id: string, auditSummary?: string) => void;
  recordSale: (input: SaleInput) => { saleId: string; ref: string; total: number } | null;
  recordPurchase: (input: PurchaseInput) => { purchaseId: string; ref: string; total: number } | null;
  recordPayment: (p: {
    partyType: "customer" | "supplier"; partyId: string; amount: number;
    method: "cash" | "bank" | "outside"; note?: string;
  }) => void;
  recordExpense: (p: { category: string; amount: number; method: "cash" | "bank"; note?: string }) => void;
  /** Creates (or reuses) a real catalogue product for an open amount, so a free-price
   *  sale/purchase affects inventory, reports, staff stats and ratios exactly like a normal item. */
  openProduct: (input: { name?: string; unit?: string; sellPrice?: number; costPrice?: number; kind?: "sale" | "purchase" }) => Product | null;
  openShift: (p: { staffId: string; openingCash: number }) => void;
  closeShift: (p: { shiftId: string; actualCash: number; note?: string }) => void;
  voidSale: (saleId: string, reason: string) => void;
  recordReturn: (
    saleId: string,
    items: { itemId: string; displayQty: number }[],
    reason: string,
    refund: "cash" | "credit",
  ) => { saleId: string; ref: string; total: number } | null;
  syncNow: () => Promise<void>;
  resetDemo: () => Promise<void>;
  /** wipes the shop (every device) and starts again with an empty shop */
  resetEmpty: () => Promise<void>;
  replaceSnapshot: (s: Snapshot) => void;
  toast: { msg: string; tone: "ok" | "warn" | "err" } | null;
  notify: (msg: string, tone?: "ok" | "warn" | "err") => void;
  /* ── cloud account (Firebase) ── */
  /** "denied" = the signed-in account is not one of the shop's owner accounts */
  access: Access;
  /** "choose" = the cloud store is still empty: start empty or with the demo shop */
  setup: Setup;
  startStore: (mode: "demo" | "empty", opts?: { name?: string; currency?: string; locale?: string }) => Promise<void>;
  /** signs this device out and removes its local copy (asks first when changes are unsent) */
  signOut: () => Promise<boolean>;
  account: { email: string | null } | null;
};

const Ctx = createContext<StoreApi | null>(null);

export function StoreProvider({ children, remote: remoteFactory }: { children: React.ReactNode; remote?: () => Remote }) {
  const auth = useAuth();
  const [snap, setSnap] = useState<Snapshot | null>(EMPTY_SNAP);
  const [engineStatus, setEngineStatus] = useState<EngineStatus | null>(null);
  const [pending, setPending] = useState<SyncOp[]>([]);
  const [online, setOnline] = useState(true);
  const [device, setDeviceState] = useState("desktop");
  const [tabs, setTabs] = useState<SaleTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string>("");
  const [currentStaffId, setCurrentStaffId] = useState<string | null>(null);
  const [toast, setToast] = useState<StoreApi["toast"]>(null);

  /** latest snapshot for synchronous reads inside mutations (kept in step by the engine's onSnapshot) */
  const snapRef = useRef<Snapshot | null>(null);
  const deviceRef = useRef("desktop");
  useEffect(() => { deviceRef.current = device; }, [device]);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const readyHook = useRef<() => void>(() => undefined);

  const notify = useCallback((msg: string, tone: "ok" | "warn" | "err" = "ok") => {
    setToast({ msg, tone });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2600);
  }, []);

  /* ── the sync engine (one per app; survives re-renders) ── */
  const [engine] = useState(
    // eslint-disable-next-line react-hooks/refs -- the hooks below read the refs later, in callbacks, never during render
    () =>
      new SyncEngine(
      {
        onSnapshot: (s) => {
          // pages expect a complete shop: wait until its record has arrived
          const usable = s && s.shop && s.shop.id ? s : null;
          snapRef.current = usable;
          setSnap(usable);
        },
        onJournal: (j) => setPending(pendingOps(j)),
        onStatus: (s) => setEngineStatus(s),
        saveJournal: (j) => {
          if (!writeLS(LS.journal, j)) console.warn("[sync] journal could not be saved (storage full?)");
        },
        saveState: (s: SavedState) => idbSet(IDB_STATE, s),
        onReady: () => readyHook.current(),
      },
      {
        device: () => deviceRef.current,
        newBatchId: () => uid("bat"),
        online: () => typeof navigator === "undefined" || navigator.onLine !== false,
      },
    ),
  );

  /** Local mutation → screen now, cloud as soon as possible. */
  const persistSnap = useCallback((next: Snapshot) => {
    snapRef.current = next;
    engine.setLocal(next);
  }, [engine]);

  const queue = useCallback((op: SyncOp) => engine.queue(op), [engine]);

  /* ── boot: device, tabs, cashier ── */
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
    setCurrentStaffId(readLS<string | null>(LS.staff, null));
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
  }, [engine]);

  /* ── signed in (e-mail confirmed) → local copy first (works offline), then the live cloud ── */
  const userId = auth.user?.verified ? auth.user.uid : null;
  useEffect(() => {
    if (!auth.ready) return;
    if (!userId) {
      engine.detach();
      return;
    }
    let alive = true;
    (async () => {
      const saved = await idbGet<SavedState>(IDB_STATE);
      if (!alive) return;
      engine.loadLocal(userId, saved, readJournal());
      await engine.attach(remoteFactory ? remoteFactory() : firestoreRemote(fb().db));
    })();
    return () => {
      alive = false;
      engine.detach();
    };
  }, [auth.ready, userId, engine, remoteFactory]);

  const auditRow = useCallback(
    (action: string, entity: string, entityId: string | null, summary: string) => {
      const s = snapRef.current;
      if (!s) return;
      const st = s.staff.find((x) => x.id === currentStaffId) ?? null;
      const row = {
        id: uid("aud"), shopId: s.shop.id, staffId: st?.id ?? null, staffName: st?.name ?? "—",
        action, entity, entityId, summary, device, at: new Date().toISOString(),
      };
      queue({ id: row.id, entity: "audit", action: "upsert", data: row, at: row.at, device });
    },
    [currentStaffId, device, queue],
  );

  /* ── generic entity mutations (optimistic + offline safe) ── */
  const upsert = useCallback(
    (entity: Entity, data: Record<string, unknown>, auditSummary?: string) => {
      const s = snapRef.current;
      if (!s) return;
      const at = new Date().toISOString();
      const row = { ...data, updatedAt: at, shopId: (data.shopId as string) ?? s.shop.id } as Record<string, unknown>;
      const listKey = entity as keyof Snapshot;
      const next: Snapshot = { ...s };
      let existed = false;
      if (entity === "shops") {
        next.shop = { ...s.shop, ...(row as Partial<Snapshot["shop"]>) } as Snapshot["shop"];
        existed = true;
      } else {
        const list = (s[listKey] ?? []) as unknown as Record<string, unknown>[];
        const idx = list.findIndex((x) => x.id === row.id);
        existed = idx >= 0;
        const copy = [...list];
        if (idx >= 0) copy[idx] = { ...copy[idx], ...row };
        else copy.unshift(row);
        (next as unknown as Record<string, unknown>)[listKey] = copy;
      }
      persistSnap(next);
      queue({ id: String(row.id), entity, action: "upsert", data: row, at, device });
      if (auditSummary) auditRow(existed ? "update" : "create", entity, String(row.id), auditSummary);
    },
    [persistSnap, queue, auditRow, device],
  );

  const remove = useCallback(
    (entity: Entity, id: string, auditSummary?: string) => {
      const s = snapRef.current;
      if (!s) return;
      const next: Snapshot = { ...s };
      if (entity === "shops") return;
      const listKey = entity as keyof Snapshot;
      const list = (s[listKey] ?? []) as unknown as Record<string, unknown>[];
      (next as unknown as Record<string, unknown>)[listKey] = list.filter((x) => x.id !== id);
      persistSnap(next);
      queue({ id, entity, action: "delete", data: { id }, at: new Date().toISOString(), device });
      if (auditSummary) auditRow("delete", entity, id, auditSummary);
    },
    [persistSnap, queue, auditRow, device],
  );

  /* ── open amount → real catalogue product (full accounting impact) ── */
  const openProduct = useCallback<StoreApi["openProduct"]>(
    (input) => {
      const s = snapRef.current;
      if (!s) return null;
      const at = new Date().toISOString();
      const name = (input.name ?? "").trim();
      const unit = input.unit ?? "unit_service";

      // 1) make sure the "open items" category exists
      let categories = s.categories;
      let cat = s.categories.find((c) => c.id === OPEN_CATEGORY_ID);
      if (!cat) {
        cat = { id: OPEN_CATEGORY_ID, shopId: s.shop.id, name: OPEN_CATEGORY_NAME, emoji: "💵", color: "#f59e0b", updatedAt: at };
        categories = [...s.categories, cat];
        queue({ id: cat.id, entity: "categories", action: "upsert", data: cat as unknown as Record<string, unknown>, at, device });
      }

      // 2) reuse an existing open item with the same name, otherwise create it
      const key = name.toLowerCase();
      const found = s.products.find((p) => p.categoryId === OPEN_CATEGORY_ID && (!key || p.name.toLowerCase() === key));
      const product: Product = found
        ? {
            ...found,
            baseUnit: found.baseUnit || unit,
            sellPrice: input.sellPrice !== undefined && input.sellPrice > 0 ? round2(input.sellPrice) : found.sellPrice,
            costPrice: input.costPrice !== undefined && input.costPrice >= 0 ? round2(input.costPrice) : found.costPrice,
            emoji: found.emoji || "💵",
            updatedAt: at,
          }
        : ({
            id: uid("prd"),
            shopId: s.shop.id,
            name: name || "صنف حرّ · Open item",
            code: nextCode(s.products.map((p) => p.code), "product"),
            barcode: null,
            sku: `FREE-${Date.now().toString().slice(-5)}`,
            categoryId: OPEN_CATEGORY_ID,
            baseUnit: unit,
            conversions: [],
            stock: 0,
            purchasedQty: 0,
            costPrice: round2(input.costPrice ?? 0),
            sellPrice: round2(input.sellPrice ?? 0),
            wholesalePrice: round2(input.sellPrice ?? 0),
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
          } as Product);

      const exists = Boolean(found);
      const products = exists ? s.products.map((p) => (p.id === product.id ? product : p)) : [product, ...s.products];
      persistSnap({ ...s, categories, products });
      queue({ id: product.id, entity: "products", action: "upsert", data: product as unknown as Record<string, unknown>, at, device });
      auditRow(
        exists ? "update" : "create",
        "products",
        product.id,
        `${exists ? "تحديث" : "إنشاء"} صنف حرّ: ${product.name} · بيع ${product.sellPrice} · شراء ${product.costPrice} · ${unit}`,
      );
      return product;
    },
    [persistSnap, queue, auditRow, device],
  );

  /* ── sale ── */
  const recordSale = useCallback(
    (input: SaleInput) => {
      const s = snapRef.current;
      if (!s || !input.lines.length) return null;
      const at = new Date().toISOString();
      const st = s.staff.find((x) => x.id === currentStaffId) ?? s.staff[0] ?? null;
      const subtotal = round2(input.lines.reduce((a, l) => a + l.displayQty * l.price - l.discount, 0));
      const discount = round2(input.discountIsPct ? (subtotal * input.discount) / 100 : input.discount);
      const total = round2(subtotal - discount + input.tax);
      const ref = `INV-${String(s.sales.length + 1).padStart(5, "0")}`;
      const saleId = uid("sal");
      const paidCredit = round2(Math.max(0, total - input.paidCash - input.paidCard));
      const status = paidCredit > 0 ? (input.paidCash + input.paidCard > 0 ? "partial" : "credit") : "paid";

      const sale = {
        id: saleId, shopId: s.shop.id, ref, customerId: input.customerId, customerName: input.customerName,
        staffId: st?.id ?? null, staffName: st?.name ?? null, subtotal, discount, tax: round2(input.tax), total,
        paidCash: round2(input.paidCash), paidCard: round2(input.paidCard), paidCredit,
        currency: s.shop.currency, status, note: input.note ?? null, device,
        tabLabel: input.tabLabel ?? null, createdAt: at, updatedAt: at,
      };

      const items = input.lines.map((l) => ({
        id: uid("sit"), shopId: s.shop.id, saleId, productId: l.productId, name: l.name,
        qty: round3(l.displayQty * l.factor), displayQty: round3(l.displayQty), unit: l.unit, factor: l.factor,
        price: round2(l.price), cost: round2(l.cost), discount: round2(l.discount),
        total: round2(l.displayQty * l.price - l.discount), variant: l.variant ?? null, serial: l.serial ?? null,
        updatedAt: at,
      }));

      const products = s.products.map((p) => {
        const sold = items.filter((i) => i.productId === p.id).reduce((a, i) => a + i.qty, 0);
        return sold ? { ...p, stock: round3(p.stock - sold), updatedAt: at } : p;
      });
      const customers = input.customerId
        ? s.customers.map((c) => (c.id === input.customerId ? { ...c, balance: round2(c.balance + paidCredit), updatedAt: at } : c))
        : s.customers;

      const next: Snapshot = { ...s, products, customers, sales: [sale, ...s.sales], saleItems: [...items, ...s.saleItems] };
      persistSnap(next);
      queue({ id: saleId, entity: "sales", action: "upsert", data: sale as unknown as Record<string, unknown>, at, device });
      for (const it of items)
        queue({ id: it.id, entity: "saleItems", action: "upsert", data: it as unknown as Record<string, unknown>, at, device });
      for (const p of products.filter((p) => s.products.find((o) => o.id === p.id)?.stock !== p.stock))
        queue({ id: p.id, entity: "products", action: "upsert", data: p as unknown as Record<string, unknown>, at, device });
      if (input.customerId) {
        const c = customers.find((x) => x.id === input.customerId);
        if (c) queue({ id: c.id, entity: "customers", action: "upsert", data: c as unknown as Record<string, unknown>, at, device });
      }
      auditRow("create", "sales", saleId, `فاتورة ${ref} · ${items.length} صنف · إجمالي ${total} ${s.shop.currency} (${status === "paid" ? "كاش" : status === "credit" ? "دين" : "مختلط"})`);
      return { saleId, ref, total };
    },
    [currentStaffId, device, persistSnap, queue, auditRow],
  );

  /* ── purchase ── */
  const recordPurchase = useCallback(
    (input: PurchaseInput) => {
      const s = snapRef.current;
      if (!s || !input.lines.length) return null;
      const at = new Date().toISOString();
      const st = s.staff.find((x) => x.id === currentStaffId) ?? s.staff[0] ?? null;
      const subtotal = round2(input.lines.reduce((a, l) => a + l.displayQty * l.price - l.discount, 0));
      const total = round2(subtotal - input.discount);
      const paidCredit = round2(Math.max(0, total - input.paidCash - input.paidBank));
      const ref = `PUR-${String(s.purchases.length + 1).padStart(4, "0")}`;
      const purchaseId = uid("pur");
      const purchase = {
        id: purchaseId, shopId: s.shop.id, ref, supplierId: input.supplierId, supplierName: input.supplierName,
        staffId: st?.id ?? null, staffName: st?.name ?? null, subtotal, discount: round2(input.discount), total,
        paidCash: round2(input.paidCash), paidBank: round2(input.paidBank), paidCredit,
        status: paidCredit > 0 ? (input.paidCash + input.paidBank > 0 ? "partial" : "credit") : "paid",
        note: input.note ?? null, device, createdAt: at, updatedAt: at,
      };
      const items = input.lines.map((l) => ({
        id: uid("pit"), shopId: s.shop.id, purchaseId, productId: l.productId, name: l.name,
        qty: round3(l.displayQty * l.factor), displayQty: round3(l.displayQty), unit: l.unit, factor: l.factor,
        price: round2(l.price), total: round2(l.displayQty * l.price - l.discount), updatedAt: at,
      }));
      const products = s.products.map((p) => {
        const line = items.find((i) => i.productId === p.id);
        if (!line) return p;
        return {
          ...p,
          stock: round3(p.stock + line.qty),
          purchasedQty: round3(p.purchasedQty + line.qty),
          costPrice: line.factor > 0 ? round2(line.price / line.factor) : p.costPrice,
          updatedAt: at,
        };
      });
      const suppliers = input.supplierId
        ? s.suppliers.map((x) => (x.id === input.supplierId ? { ...x, balance: round2(x.balance + paidCredit), updatedAt: at } : x))
        : s.suppliers;
      const next: Snapshot = { ...s, products, suppliers, purchases: [purchase, ...s.purchases], purchaseItems: [...items, ...s.purchaseItems] };
      persistSnap(next);
      queue({ id: purchaseId, entity: "purchases", action: "upsert", data: purchase as unknown as Record<string, unknown>, at, device });
      for (const it of items)
        queue({ id: it.id, entity: "purchaseItems", action: "upsert", data: it as unknown as Record<string, unknown>, at, device });
      for (const p of products.filter((p) => s.products.find((o) => o.id === p.id)?.stock !== p.stock))
        queue({ id: p.id, entity: "products", action: "upsert", data: p as unknown as Record<string, unknown>, at, device });
      if (input.supplierId) {
        const sup = suppliers.find((x) => x.id === input.supplierId);
        if (sup) queue({ id: sup.id, entity: "suppliers", action: "upsert", data: sup as unknown as Record<string, unknown>, at, device });
      }
      auditRow("create", "purchases", purchaseId, `شراء ${ref} من ${input.supplierName ?? "—"} بقيمة ${total}`);
      return { purchaseId, ref, total };
    },
    [currentStaffId, device, persistSnap, queue, auditRow],
  );

  /* ── payments / expenses / shifts ── */
  const recordPayment = useCallback<StoreApi["recordPayment"]>(
    (p) => {
      const s = snapRef.current;
      if (!s) return;
      const at = new Date().toISOString();
      const st = s.staff.find((x) => x.id === currentStaffId) ?? null;
      const party =
        p.partyType === "customer" ? s.customers.find((c) => c.id === p.partyId) : s.suppliers.find((c) => c.id === p.partyId);
      const row = {
        id: uid("pay"), shopId: s.shop.id, partyType: p.partyType, partyId: p.partyId,
        partyName: party?.name ?? "—", direction: p.partyType === "customer" ? "in" : "out",
        amount: round2(p.amount), method: p.method, staffId: st?.id ?? null, staffName: st?.name ?? null,
        note: p.note ?? null, createdAt: at, updatedAt: at,
      };
      let next: Snapshot;
      if (p.partyType === "customer") {
        next = {
          ...s,
          payments: [row, ...s.payments],
          customers: s.customers.map((c) => (c.id === p.partyId ? { ...c, balance: round2(Math.max(0, c.balance - p.amount)), updatedAt: at } : c)),
        };
      } else {
        next = {
          ...s,
          payments: [row, ...s.payments],
          suppliers: s.suppliers.map((c) => (c.id === p.partyId ? { ...c, balance: round2(Math.max(0, c.balance - p.amount)), updatedAt: at } : c)),
        };
      }
      persistSnap(next);
      queue({ id: row.id, entity: "payments", action: "upsert", data: row as unknown as Record<string, unknown>, at, device });
      const changed = p.partyType === "customer" ? next.customers.find((c) => c.id === p.partyId) : next.suppliers.find((c) => c.id === p.partyId);
      if (changed)
        queue({ id: changed.id, entity: p.partyType === "customer" ? "customers" : "suppliers", action: "upsert", data: changed as unknown as Record<string, unknown>, at, device });
      auditRow("create", "payments", row.id, `${p.partyType === "customer" ? "قبض" : "تسديد"} ${row.amount} من/إلى ${row.partyName} (${p.method})`);
    },
    [currentStaffId, device, persistSnap, queue, auditRow],
  );

  const recordExpense = useCallback<StoreApi["recordExpense"]>(
    (p) => {
      const at = new Date().toISOString();
      const st = snapRef.current?.staff.find((x) => x.id === currentStaffId) ?? null;
      const row = {
        id: uid("exp"), shopId: snapRef.current?.shop.id ?? "", category: p.category, amount: round2(p.amount),
        method: p.method, staffId: st?.id ?? null, note: p.note ?? null, createdAt: at, updatedAt: at,
      };
      upsert("expenses", row as unknown as Record<string, unknown>, `مصروف ${p.category}: ${p.amount}`);
    },
    [currentStaffId, upsert],
  );

  const openShift = useCallback<StoreApi["openShift"]>(
    (p) => {
      const st = snapRef.current?.staff.find((x) => x.id === p.staffId);
      const at = new Date().toISOString();
      upsert("shifts", {
        id: uid("shf"), shopId: snapRef.current?.shop.id ?? "", staffId: p.staffId, staffName: st?.name ?? "—",
        openedAt: at, closedAt: null, openingCash: p.openingCash, expectedCash: 0, actualCash: null,
        variance: null, invoices: 0, note: null, updatedAt: at,
      } as unknown as Record<string, unknown>, `فتح وردية ${st?.name ?? ""} بكاش ${p.openingCash}`);
    },
    [upsert],
  );

  const closeShift = useCallback<StoreApi["closeShift"]>(
    (p) => {
      const s = snapRef.current;
      const sh = s?.shifts.find((x) => x.id === p.shiftId);
      if (!sh) return;
      const at = new Date().toISOString();
      upsert("shifts", {
        ...sh, closedAt: at, actualCash: round2(p.actualCash), variance: round2(p.actualCash - sh.expectedCash),
        note: p.note ?? sh.note, updatedAt: at,
      } as unknown as Record<string, unknown>, `إغلاق وردية ${sh.staffName}: فرق ${round2(p.actualCash - sh.expectedCash)}`);
    },
    [upsert],
  );

  const voidSale = useCallback(
    (saleId: string, reason: string) => {
      const s = snapRef.current;
      const sale = s?.sales.find((x) => x.id === saleId);
      if (!s || !sale) return;
      const at = new Date().toISOString();
      const items = s.saleItems.filter((i) => i.saleId === saleId);
      const products = s.products.map((p) => {
        const back = items.filter((i) => i.productId === p.id).reduce((a, i) => a + i.qty, 0);
        return back ? { ...p, stock: round3(p.stock + back), updatedAt: at } : p;
      });
      const customers = sale.customerId
        ? s.customers.map((c) => (c.id === sale.customerId ? { ...c, balance: round2(Math.max(0, c.balance - sale.paidCredit)), updatedAt: at } : c))
        : s.customers;
      persistSnap({ ...s, products, customers, sales: s.sales.map((x) => (x.id === saleId ? { ...x, status: "void", note: reason, updatedAt: at } : x)) });
      queue({ id: saleId, entity: "sales", action: "upsert", data: { ...sale, status: "void", note: reason, updatedAt: at } as unknown as Record<string, unknown>, at, device });
      for (const p of products) queue({ id: p.id, entity: "products", action: "upsert", data: p as unknown as Record<string, unknown>, at, device });
      // the customer's debt change must reach the other devices too (it was only changed on this screen)
      const cust = sale.customerId ? customers.find((c) => c.id === sale.customerId) : null;
      if (cust) queue({ id: cust.id, entity: "customers", action: "upsert", data: cust as unknown as Record<string, unknown>, at, device });
      auditRow("void", "sales", saleId, `إلغاء فاتورة ${sale.ref} — السبب: ${reason}`);
    },
    [persistSnap, queue, auditRow, device],
  );

  /* ── sales returns (restock + refund, keeps the audit trail) ── */
  const recordReturn = useCallback<StoreApi["recordReturn"]>(
    (saleId, items, reason, refund) => {
      const s = snapRef.current;
      if (!s) return null;
      const orig = s.sales.find((x) => x.id === saleId);
      if (!orig || orig.status === "void" || orig.status === "return") return null;
      const origItems = s.saleItems.filter((i) => i.saleId === saleId);
      const picked = items
        .map((it) => {
          const oi = origItems.find((x) => x.id === it.itemId);
          if (!oi) return null;
          const displayQty = Math.min(Math.max(0, it.displayQty), oi.displayQty);
          if (displayQty <= 0) return null;
          const share = oi.displayQty > 0 ? displayQty / oi.displayQty : 0;
          return { oi, displayQty, share, baseQty: round3(displayQty * oi.factor), total: round2(oi.total * share) };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
      if (!picked.length) return null;

      const at = new Date().toISOString();
      const st = s.staff.find((x) => x.id === currentStaffId) ?? s.staff[0] ?? null;
      const amount = round2(picked.reduce((a, x) => a + x.total, 0));
      const id = uid("sal");
      const ref = `RET-${String(s.sales.filter((x) => x.status === "return").length + 1).padStart(4, "0")}`;

      const sale = {
        ...orig,
        id, ref, status: "return", note: `${orig.ref} · ${reason}`,
        subtotal: -amount, discount: 0, tax: 0, total: -amount,
        paidCash: refund === "cash" ? -amount : 0,
        paidCard: 0,
        paidCredit: refund === "credit" ? -amount : 0,
        staffId: st?.id ?? null, staffName: st?.name ?? null,
        device, createdAt: at, updatedAt: at,
      };
      const newItems = picked.map((x) => ({
        ...x.oi, id: uid("sit"), saleId: id,
        qty: -x.baseQty, displayQty: -x.displayQty, total: -x.total, discount: 0, updatedAt: at,
      }));

      const products = s.products.map((p) => {
        const back = picked.filter((x) => x.oi.productId === p.id).reduce((a, x) => a + x.baseQty, 0);
        return back ? { ...p, stock: round3(p.stock + back), updatedAt: at } : p;
      });
      const customers =
        refund === "credit" && orig.customerId
          ? s.customers.map((c) => (c.id === orig.customerId ? { ...c, balance: round2(Math.max(0, c.balance - amount)), updatedAt: at } : c))
          : s.customers;

      persistSnap({ ...s, products, customers, sales: [sale, ...s.sales], saleItems: [...newItems, ...s.saleItems] });
      queue({ id, entity: "sales", action: "upsert", data: sale as unknown as Record<string, unknown>, at, device });
      for (const it of newItems) queue({ id: it.id, entity: "saleItems", action: "upsert", data: it as unknown as Record<string, unknown>, at, device });
      for (const p of products) queue({ id: p.id, entity: "products", action: "upsert", data: p as unknown as Record<string, unknown>, at, device });
      for (const c of customers) queue({ id: c.id, entity: "customers", action: "upsert", data: c as unknown as Record<string, unknown>, at, device });
      auditRow("return", "sales", id, `مرتجع ${amount} من فاتورة ${orig.ref} (${reason}) — ${refund === "cash" ? "نقداً" : "خصم من الدين"}`);
      return { saleId: id, ref, total: amount };
    },
    [currentStaffId, device, persistSnap, queue, auditRow],
  );

  /* ── POS multi-window tabs ── */
  const persistTabs = useCallback((next: SaleTab[], active?: string) => {
    setTabs(next);
    writeLS(LS.tabs, next);
    if (active) {
      setActiveTabId(active);
    }
  }, []);

  const newTab = useCallback(
    (name?: string) => {
      const id = uid("tab");
      const label = name ?? `فاتورة ${tabs.length + 1}`;
      const tab = blankTab(label, id, currentStaffId);
      persistTabs([...tabs, tab], id);
      return id;
    },
    [tabs, persistTabs, currentStaffId],
  );

  const closeTab = useCallback(
    (id: string) => {
      let next = tabs.filter((t) => t.id !== id);
      if (!next.length) next = [blankTab("فاتورة 1")];
      persistTabs(next, next[0].id === id ? next[0].id : activeTabId === id ? next[0].id : undefined);
      if (activeTabId === id || !next.some((t) => t.id === activeTabId)) setActiveTabId(next[0].id);
    },
    [tabs, persistTabs, activeTabId],
  );

  const renameTab = useCallback(
    (id: string, label: string) => persistTabs(tabs.map((t) => (t.id === id ? { ...t, label } : t))),
    [tabs, persistTabs],
  );

  const updateTab = useCallback(
    (id: string, patch: Partial<SaleTab>) => {
      persistTabs(tabs.map((t) => (t.id === id ? { ...t, ...patch } : t)));
    },
    [tabs, persistTabs],
  );

  const addLine = useCallback(
    (tabId: string, line: CartLine) => {
      persistTabs(
        tabs.map((t) => {
          if (t.id !== tabId) return t;
          const existing = line.noMerge
            ? undefined
            : t.lines.find((l) => l.productId === line.productId && l.unit === line.unit && (l.variant ?? null) === (line.variant ?? null));
          if (existing)
            return { ...t, lines: t.lines.map((l) => (l.id === existing.id ? { ...l, displayQty: round3(l.displayQty + line.displayQty) } : l)) };
          return { ...t, lines: [...t.lines, line] };
        }),
      );
    },
    [tabs, persistTabs],
  );

  const updateLine = useCallback(
    (tabId: string, lineId: string, patch: Partial<CartLine>) =>
      persistTabs(tabs.map((t) => (t.id === tabId ? { ...t, lines: t.lines.map((l) => (l.id === lineId ? { ...l, ...patch } : l)) } : t))),
    [tabs, persistTabs],
  );

  const removeLine = useCallback(
    (tabId: string, lineId: string) =>
      persistTabs(tabs.map((t) => (t.id === tabId ? { ...t, lines: t.lines.filter((l) => l.id !== lineId) } : t))),
    [tabs, persistTabs],
  );

  const clearTab = useCallback(
    (tabId: string) => persistTabs(tabs.map((t) => (t.id === tabId ? { ...t, lines: [], discount: 0, customerId: null, customerName: null, note: "" } : t))),
    [tabs, persistTabs],
  );

  const setDevice = useCallback((d: string) => {
    setDeviceState(d);
    writeLS(LS.device, d);
  }, []);

  const setCurrentStaff = useCallback((id: string | null) => {
    setCurrentStaffId(id);
    writeLS(LS.staff, id);
  }, []);

  /* ── cloud: sync, resets, restore, first set-up, sign-out ── */
  const syncNow = useCallback(async () => {
    await engine.push();
  }, [engine]);

  const needOnline = useCallback(() => {
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      notify("هذه العملية تحتاج إلى اتصال بالإنترنت · Internet required", "warn");
      return false;
    }
    return true;
  }, [notify]);

  const resetDemo = useCallback(async () => {
    if (!needOnline()) return;
    const { buildSeedSnapshot } = await import("@/lib/seed");
    engine.replaceAll(buildSeedSnapshot());
    notify("تمت إعادة تعيين البيانات التجريبية");
  }, [engine, needOnline, notify]);

  const resetEmpty = useCallback(async () => {
    if (!needOnline()) return;
    const { buildEmptySnapshot } = await import("@/lib/seed");
    const cur = snapRef.current?.shop;
    const fresh = buildEmptySnapshot();
    // a real shop keeps its name, phone, receipt texts…; the demo shop starts from scratch
    if (cur && cur.id && cur.id !== "shop-tahiro-demo") {
      fresh.shop = { ...cur, openingCash: 0, bankCash: 0, updatedAt: new Date().toISOString() };
      fresh.staff = fresh.staff.map((s) => ({ ...s, shopId: cur.id }));
      fresh.audit = fresh.audit.map((a) => ({ ...a, shopId: cur.id, entityId: cur.id }));
    }
    engine.replaceAll(fresh);
    notify("تم مسح البيانات · متجر فارغ");
  }, [engine, needOnline, notify]);

  const replaceSnapshot = useCallback((s: Snapshot) => engine.replaceAll(s), [engine]);

  const startStore = useCallback<StoreApi["startStore"]>(
    async (mode, opts) => {
      const seed = await import("@/lib/seed");
      await engine.setupStore(mode, mode === "demo" ? seed.buildSeedSnapshot() : seed.buildEmptySnapshot(opts));
    },
    [engine],
  );

  const signOut = useCallback(async () => {
    engine.clearLocal();
    await idbDel(IDB_STATE);
    try {
      localStorage.removeItem(LS.journal);
      localStorage.removeItem(LS.legacyOutbox);
    } catch { /* ignore */ }
    await auth.signOut();
    return true;
  }, [engine, auth]);

  /* ── after the first full download: give every product/customer/supplier a recall code
        (the server used to do this; rows created offline on any device get one here) ── */
  const ensureCodes = useCallback(() => {
    const s = snapRef.current;
    if (!s) return;
    const at = new Date().toISOString();
    const order = <T extends { id: string }>(rows: T[]) =>
      [...rows].sort((a, b) => {
        const ka = String((a as Record<string, unknown>).createdAt ?? a.id);
        const kb = String((b as Record<string, unknown>).createdAt ?? b.id);
        return ka < kb ? -1 : ka > kb ? 1 : 0;
      });
    const changed: { entity: Entity; row: Record<string, unknown> }[] = [];
    const fill = <T extends { id: string; code: string | null }>(rows: T[], series: "product" | "customer" | "supplier", entity: Entity): T[] => {
      if (!rows.some((r) => !r.code)) return rows;
      const taken: (string | null)[] = rows.map((r) => r.code);
      const codes = new Map<string, string>();
      for (const r of order(rows)) {
        if (r.code) continue;
        const code = nextCode(taken, series);
        taken.push(code);
        codes.set(r.id, code);
      }
      return rows.map((r) => {
        const code = codes.get(r.id);
        if (!code) return r;
        const row = { ...r, code, updatedAt: at };
        changed.push({ entity, row: row as unknown as Record<string, unknown> });
        return row;
      });
    };
    const next: Snapshot = {
      ...s,
      products: fill(s.products, "product", "products"),
      customers: fill(s.customers, "customer", "customers"),
      suppliers: fill(s.suppliers, "supplier", "suppliers"),
    };
    if (!changed.length) return;
    persistSnap(next);
    for (const c of changed) queue({ id: String(c.row.id), entity: c.entity, action: "upsert", data: c.row, at, device: deviceRef.current });
  }, [persistSnap, queue]);
  useEffect(() => { readyHook.current = ensureCodes; }, [ensureCodes]);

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
  const account = useMemo(() => (auth.user ? { email: auth.user.email } : null), [auth.user]);

  const value = useMemo<StoreApi>(
    () => ({
      snap, status, pending, lastSync, device, setDevice, tabs, activeTabId, setActiveTab: setActiveTabId,
      newTab, closeTab, renameTab, updateTab, addLine, updateLine, removeLine, clearTab,
      currentStaffId, setCurrentStaff, upsert, remove, recordSale, recordPurchase, recordPayment,
      recordExpense, openProduct, openShift, closeShift, voidSale, recordReturn, syncNow, resetDemo, resetEmpty,
      replaceSnapshot, toast, notify, access, setup, startStore, signOut, account,
    }),
    [snap, status, pending, lastSync, device, setDevice, tabs, activeTabId, newTab, closeTab, renameTab,
      updateTab, addLine, updateLine, removeLine, clearTab, currentStaffId, setCurrentStaff, upsert, remove,
      recordSale, recordPurchase, recordPayment, recordExpense, openProduct, openShift, closeShift, voidSale,
      recordReturn, syncNow, resetDemo, resetEmpty, replaceSnapshot, toast, notify, access, setup, startStore,
      signOut, account],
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

export { ENTITIES };
