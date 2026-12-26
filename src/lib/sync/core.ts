/**
 * Sync rules shared by every client — the website, the Android app and the
 * desktop program all run this exact code, so they always agree.
 *
 * Nothing in this file talks to the network: it is pure logic, covered by
 * tests/sync-core.test.ts.
 *
 *  • Journal  — every local change becomes ONE pending op per document
 *    (later edits of the same row merge into it). It is saved synchronously in
 *    localStorage, so a sale is never lost even if the app is killed.
 *  • Counters — stock, purchased quantity and customer/supplier balances travel
 *    as relative increments. Two devices selling the same item at the same
 *    moment therefore both count; nothing is overwritten.
 *  • Batches  — ops leave the journal in batches. A batch carries an id that
 *    the server accepts only once, so a retry after a crash can never apply
 *    the same increment twice.
 *  • Rebase   — when the server sends a newer copy of a row that still has
 *    unsent local changes, the screen shows: server row + those local changes.
 */
import type { Entity, Snapshot, SyncOp } from "@/lib/types";
import { OPEN_CATEGORY_ID } from "@/lib/metrics";

export type Row = Record<string, unknown>;

/** Numeric fields that are merged as increments instead of being overwritten. */
export const COUNTERS: Partial<Record<Entity, readonly string[]>> = {
  products: ["stock", "purchasedQty"],
  customers: ["balance"],
  suppliers: ["balance"],
};

export type PendingOp = SyncOp & {
  /** local sequence number — tells the boot replay which ops the saved snapshot already contains */
  seq: number;
  /** relative change of the counter fields; absent → the row is written as an absolute value */
  inc?: Record<string, number>;
  /** write the row exactly as given (backup restore / reset) */
  force?: boolean;
};

export type InflightBatch = { batchId: string; ops: PendingOp[]; at: string };

export type SyncJournal = { v: 2; seq: number; outbox: PendingOp[]; inflight: InflightBatch[] };

export const emptyJournal = (): SyncJournal => ({ v: 2, seq: 0, outbox: [], inflight: [] });

export const MAX_BATCH_OPS = 200;

export const keyOf = (op: { entity: string; id: string; data?: Row }) => `${op.entity}:${String(op.data?.id ?? op.id)}`;

const r6 = (v: number) => Math.round(v * 1e6) / 1e6;

/* ───────────────────────── row helpers ───────────────────────── */

function stable(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  const o = v as Row;
  return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stable(o[k])}`).join(",")}}`;
}

/** Same content apart from the bookkeeping timestamp → nothing worth sending. */
export function sameRow(a: Row | null | undefined, b: Row | null | undefined): boolean {
  if (!a || !b) return false;
  const strip = (r: Row) => {
    const { updatedAt: _u, ...rest } = r;
    return rest;
  };
  return stable(strip(a)) === stable(strip(b));
}

export function listKey(entity: Entity): keyof Snapshot | null {
  return entity === "shops" ? null : (entity as keyof Snapshot);
}

export function findRow(snap: Snapshot | null, entity: Entity, id: string): Row | null {
  if (!snap) return null;
  if (entity === "shops") return snap.shop && snap.shop.id === id ? (snap.shop as unknown as Row) : null;
  const list = snap[entity as keyof Snapshot] as unknown as Row[] | undefined;
  return list?.find((r) => r.id === id) ?? null;
}

/* ───────────────────────── journal ───────────────────────── */

const isAbsolute = (o: PendingOp) => o.action === "delete" || !o.inc;

/**
 * Adds a mutation to the journal.
 * @param prevRow the row as it was on this device just before the mutation (null for a new row)
 */
export function mergeOp(journal: SyncJournal, op: SyncOp, prevRow: Row | null | undefined, opts: { force?: boolean } = {}): SyncJournal {
  const key = keyOf(op);
  const existing = journal.outbox.find((o) => keyOf(o) === key);
  const rest = journal.outbox.filter((o) => keyOf(o) !== key);
  const seq = journal.seq + 1;

  if (op.action === "delete") {
    return { ...journal, seq, outbox: [...rest, { ...op, seq }] };
  }
  // a row that did not really change (e.g. every product re-queued after a void) costs nothing
  if (!opts.force && !existing && prevRow && sameRow(prevRow, op.data)) return journal;

  const fields = COUNTERS[op.entity];
  const force = Boolean(opts.force || existing?.force);
  const inflightAbsolute = journal.inflight.some((b) => b.ops.some((o) => keyOf(o) === key && isAbsolute(o)));
  const relative =
    Boolean(fields) && !force && Boolean(prevRow) && !inflightAbsolute && (!existing || !isAbsolute(existing));

  let inc: Record<string, number> | undefined;
  if (relative && fields && prevRow) {
    inc = { ...(existing?.inc ?? {}) };
    for (const f of fields) inc[f] = r6((inc[f] ?? 0) + (Number(op.data[f] ?? 0) - Number(prevRow[f] ?? 0)));
  }
  const next: PendingOp = { ...op, seq, ...(inc ? { inc } : {}), ...(force ? { force: true } : {}) };
  return { ...journal, seq, outbox: [...rest, next] };
}

/** Moves the oldest ops into a new in-flight batch (one atomic localStorage write by the caller). */
export function takeBatch(journal: SyncJournal, batchId: string, max = MAX_BATCH_OPS): { journal: SyncJournal; batch: InflightBatch | null } {
  if (!journal.outbox.length) return { journal, batch: null };
  const ops = journal.outbox.slice(0, max);
  const batch: InflightBatch = { batchId, ops, at: new Date().toISOString() };
  return { journal: { ...journal, outbox: journal.outbox.slice(ops.length), inflight: [...journal.inflight, batch] }, batch };
}

export function dropBatch(journal: SyncJournal, batchId: string): SyncJournal {
  return { ...journal, inflight: journal.inflight.filter((b) => b.batchId !== batchId) };
}

/**
 * Puts a batch the server refused (nothing of it was applied) back in front of
 * the outbox, merged with anything queued for the same rows since.
 */
export function returnBatch(journal: SyncJournal, batchId: string): SyncJournal {
  const b = journal.inflight.find((x) => x.batchId === batchId);
  if (!b) return journal;
  const out: PendingOp[] = [...b.ops];
  for (const newer of journal.outbox) {
    const i = out.findIndex((x) => keyOf(x) === keyOf(newer));
    if (i < 0) { out.push(newer); continue; }
    const older = out[i];
    if (older.inc && newer.inc && !isAbsolute(older) && !isAbsolute(newer)) {
      // both relative: every local change still has to be counted once
      const inc: Record<string, number> = { ...older.inc };
      for (const [f, d] of Object.entries(newer.inc)) inc[f] = r6((inc[f] ?? 0) + d);
      out[i] = { ...newer, inc };
    } else {
      out[i] = newer; // the newest absolute row (or delete) is the truth
    }
  }
  return { ...journal, outbox: out, inflight: journal.inflight.filter((x) => x.batchId !== batchId) };
}

/** Every op not yet confirmed by the server, oldest first. */
export function pendingOps(journal: SyncJournal): PendingOp[] {
  return [...journal.inflight.flatMap((b) => b.ops), ...journal.outbox];
}

/* ───────────────────────── local view (rebase) ───────────────────────── */

/**
 * The row the screen should show: confirmed server row + changes this device
 * has not finished sending (in order).
 */
export function localView(serverRow: Row | null, pending: PendingOp[]): Row | null {
  let row: Row | null = serverRow ? { ...serverRow } : null;
  for (const op of pending) {
    if (op.action === "delete") { row = null; continue; }
    if (!op.inc || !row) { row = { ...op.data }; continue; }
    const base: Row = row;
    const next: Row = { ...base, ...op.data };
    for (const [f, d] of Object.entries(op.inc)) next[f] = r6(Number(base[f] ?? 0) + d);
    row = next;
  }
  return row;
}

/** Applies a pending op to a snapshot the way the original mutation did (boot replay). */
export function replayOp(snap: Snapshot, op: PendingOp): Snapshot {
  const id = String(op.data?.id ?? op.id);
  if (op.entity === "shops") {
    if (op.action === "delete") return snap;
    return { ...snap, shop: { ...snap.shop, ...(op.data as Partial<Snapshot["shop"]>) } as Snapshot["shop"] };
  }
  const k = listKey(op.entity)!;
  const list = (snap[k] ?? []) as unknown as Row[];
  if (op.action === "delete") return { ...snap, [k]: list.filter((r) => r.id !== id) } as Snapshot;
  const idx = list.findIndex((r) => r.id === id);
  const copy = [...list];
  if (idx >= 0) copy[idx] = { ...copy[idx], ...op.data };
  else copy.unshift({ ...op.data });
  return { ...snap, [k]: copy } as Snapshot;
}

/* ───────────────────────── remote → snapshot ───────────────────────── */

export type RemoteDoc = { entity: Entity; id: string; row: Row | null; ts: number };

const orderKey = (r: Row) => String(r.createdAt ?? r.at ?? r.openedAt ?? r.updatedAt ?? "");

/** Newest first, the order every list in the app is built in. */
export function newestFirst<T>(rows: T[]): T[] {
  return [...rows].sort((a, b) => (orderKey(b as Row) > orderKey(a as Row) ? 1 : orderKey(b as Row) < orderKey(a as Row) ? -1 : 0));
}

export function normalizeOrder(snap: Snapshot): Snapshot {
  const out = { ...snap } as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(snap)) if (Array.isArray(v)) out[k] = newestFirst(v as unknown[]);
  return out as unknown as Snapshot;
}

/**
 * Merges server documents into the local snapshot.
 * @param pendingFor ops still waiting for this document (already filtered of acknowledged ones)
 */
export function applyRemote(snap: Snapshot | null, docs: RemoteDoc[], pendingFor: (key: string) => PendingOp[]): Snapshot | null {
  if (!docs.length) return snap;
  let next: Snapshot | null = snap ? { ...snap } : null;
  const byEntity = new Map<Entity, RemoteDoc[]>();
  for (const d of docs) byEntity.set(d.entity, [...(byEntity.get(d.entity) ?? []), d]);

  for (const [entity, list] of byEntity) {
    if (entity === "shops") {
      for (const d of list) {
        const row = localView(d.row, pendingFor(`shops:${d.id}`));
        if (!row) continue;
        if (next) next = { ...next, shop: row as unknown as Snapshot["shop"] };
        else next = emptySnapshotWith(row as unknown as Snapshot["shop"]);
      }
      continue;
    }
    if (!next) next = emptySnapshotWith(null);
    const k = listKey(entity)!;
    const current = (next[k] ?? []) as unknown as Row[];
    const position = new Map(current.map((r, i) => [String(r.id), i]));
    const replaced = new Map<number, Row | null>();
    const added = new Map<string, Row | null>();
    for (const d of list) {
      const row = localView(d.row, pendingFor(`${entity}:${d.id}`));
      const at = position.get(d.id);
      if (at !== undefined) replaced.set(at, row);
      else added.set(d.id, row); // a later copy of the same doc in this batch wins
    }
    const kept = current.map((r, i) => (replaced.has(i) ? replaced.get(i)! : r)).filter((r): r is Row => r !== null);
    const fresh = [...added.values()].filter((r): r is Row => r !== null);
    next = { ...next, [k]: fresh.length ? newestFirst([...fresh, ...kept]) : kept } as Snapshot;
  }
  return next;
}

function emptySnapshotWith(shop: Snapshot["shop"] | null): Snapshot {
  return {
    shop: (shop ?? ({ id: "", name: "", updatedAt: "" } as unknown)) as Snapshot["shop"],
    staff: [], categories: [], products: [], customers: [], suppliers: [], sales: [], saleItems: [],
    purchases: [], purchaseItems: [], payments: [], expenses: [], shifts: [], audit: [],
  };
}

/* ───────────────────────── public storefront projection ───────────────────────── */

export type PublicItem = {
  name: string; price: number; emoji: string; color: string; cat: string | null; unit: string;
  inStock: boolean; variants: { size?: string; color?: string }[];
};
export type PublicCategory = { name: string; emoji: string; color: string };
export type PublicShop = { name: string; phone: string | null; address: string | null; currency: string; type: string };
export type Storefront = { shop?: PublicShop; categories: Record<string, PublicCategory>; items: Record<string, PublicItem> };

/** Only what a customer may see: no cost price, supplier, margins or exact stock. */
export function publicItem(p: Snapshot["products"][number]): PublicItem | null {
  if (!p || !p.active || p.categoryId === OPEN_CATEGORY_ID || !(p.sellPrice > 0)) return null;
  return {
    name: p.name,
    price: p.sellPrice,
    emoji: p.emoji || "📦",
    color: p.color || "#0ea5a4",
    cat: p.categoryId ?? null,
    unit: p.baseUnit || "piece",
    inStock: p.stock > 0,
    variants: (p.variants ?? []).map((v) => ({ ...(v.size ? { size: v.size } : {}), ...(v.color ? { color: v.color } : {}) })).filter((v) => v.size || v.color),
  };
}

export function publicCategory(c: Snapshot["categories"][number]): PublicCategory | null {
  if (!c || c.id === OPEN_CATEGORY_ID) return null;
  return { name: c.name, emoji: c.emoji || "📦", color: c.color || "#0ea5a4" };
}

export function publicShop(s: Snapshot["shop"]): PublicShop | null {
  if (!s?.id) return null;
  return { name: s.name, phone: s.phone ?? null, address: s.address ?? null, currency: s.currency || "MAD", type: s.type || "grocery" };
}

export type StorefrontPatch = {
  shop?: PublicShop;
  items: Record<string, PublicItem | null>;
  categories: Record<string, PublicCategory | null>;
};

/** What has to change on the public storefront so it matches the shop (null = remove). */
export function storefrontDiff(snap: Snapshot, actual: Storefront): StorefrontPatch | null {
  const patch: StorefrontPatch = { items: {}, categories: {} };
  let n = 0;
  const want: Record<string, PublicItem> = {};
  for (const p of snap.products) { const v = publicItem(p); if (v) want[p.id] = v; }
  for (const [id, v] of Object.entries(want)) if (stable(actual.items[id]) !== stable(v)) { patch.items[id] = v; n++; }
  for (const id of Object.keys(actual.items)) if (!want[id]) { patch.items[id] = null; n++; }

  const wantCat: Record<string, PublicCategory> = {};
  for (const c of snap.categories) { const v = publicCategory(c); if (v) wantCat[c.id] = v; }
  for (const [id, v] of Object.entries(wantCat)) if (stable(actual.categories[id]) !== stable(v)) { patch.categories[id] = v; n++; }
  for (const id of Object.keys(actual.categories)) if (!wantCat[id]) { patch.categories[id] = null; n++; }

  const shop = publicShop(snap.shop);
  if (shop && stable(actual.shop) !== stable(shop)) { patch.shop = shop; n++; }
  return n ? patch : null;
}
