/**
 * Firestore side of the sync engine. Layout:
 *
 *   stores/{storeId}                 → store marker (created once, when the business is first set up)
 *                                      storeId = "main" (platform owner) or the subscriber's uid
 *   stores/{storeId}/{entity}/{id}   → one document per row (shops, products, sales, customers…)
 *                                      + _ts (server time of the last write) + _deleted (tombstone)
 *                                      every row carries shopId; rows created by an account carry `by`
 *   stores/{storeId}/members/{uid}   → worker accounts (written by the owner only, read by rules)
 *   stores/{storeId}/_batches/{id}   → "this batch was applied" receipts (rules forbid overwriting)
 *   storefront/{publicId}            → public catalogue of one shop (+ storeId of its owner's store)
 *
 * The owner's devices read everything. A worker's device asks only for what the rules let it
 * see — its shop's catalogue and the rows it created itself — through `scope`.
 */
import {
  Timestamp, collection, deleteField, doc, getDocFromServer, increment, onSnapshot, query, runTransaction,
  serverTimestamp, setDoc, where, writeBatch, type Firestore, type FieldValue, type QueryConstraint,
} from "firebase/firestore";
import type { Entity } from "@/lib/types";
import { currentStoreId } from "@/lib/tenancy";
import { COUNTERS, type InflightBatch, type RemoteDoc, type Row, type Storefront, type StorefrontPatch } from "./core";

export interface Remote {
  listen(entity: Entity, sinceMs: number, onDocs: (docs: RemoteDoc[], fromCache: boolean) => void, onError: (code: string) => void): () => void;
  listenStorefront(publicId: string, onData: (sf: Storefront) => void, onError: (code: string) => void): () => void;
  commit(batch: InflightBatch, device: string): Promise<void>;
  batchApplied(batchId: string): Promise<boolean>;
  /** the server's current copy of some documents (missing or unreadable ones are left out) */
  fetchDocs(entity: Entity, ids: string[]): Promise<RemoteDoc[]>;
  storeState(): Promise<"exists" | "empty">;
  claimStore(info: Row): Promise<boolean>;
  writeStorefront(publicId: string, patch: StorefrontPatch): Promise<void>;
}

/** A listener restricted to the documents whose `field` equals `value` (worker devices). */
export type Scope = { field: string; value: string };

export const errorCode = (e: unknown): string =>
  typeof e === "object" && e && "code" in e ? String((e as { code: unknown }).code) : "unknown";

/** A resubscribed listener re-reads this many ms before its cursor, so nothing between two sessions is missed. */
export const CURSOR_OVERLAP_MS = 2000;

function clean(data: Row): Row {
  const out: Row = {};
  for (const [k, v] of Object.entries(data ?? {})) if (v !== undefined && !k.startsWith("_")) out[k] = v;
  return out;
}

export function firestoreRemote(db: Firestore, opts: { scope?: (entity: Entity) => Scope | null; storeId?: string } = {}): Remote {
  const STORE_ID = opts.storeId ?? currentStoreId();
  const col = (entity: string) => collection(db, "stores", STORE_ID, entity);
  const root = doc(db, "stores", STORE_ID);
  const marker = (id: string) => doc(db, "stores", STORE_ID, "_batches", id);
  const storefront = (publicId: string) => doc(db, "storefront", publicId);

  return {
    listen(entity, sinceMs, onDocs, onError) {
      const since = Timestamp.fromMillis(Math.max(0, sinceMs - CURSOR_OVERLAP_MS));
      const scope = opts.scope?.(entity) ?? null;
      const constraints: QueryConstraint[] = scope ? [where(scope.field, "==", scope.value)] : [];
      constraints.push(where("_ts", ">", since));
      const q = query(col(entity), ...constraints);
      return onSnapshot(
        q,
        { includeMetadataChanges: true },
        (qs) => {
          const docs: RemoteDoc[] = [];
          for (const ch of qs.docChanges({ includeMetadataChanges: true })) {
            if (ch.type === "removed") continue; // rows are never hard-deleted; tombstones carry deletions
            const d = ch.doc;
            if (d.metadata.hasPendingWrites) continue; // only server-confirmed versions count
            const data = d.data() as Row;
            const ts = data._ts instanceof Timestamp ? data._ts.toMillis() : 0;
            if (!ts) continue;
            const deleted = data._deleted === true;
            const row = clean(data);
            docs.push({ entity, id: d.id, row: deleted ? null : { ...row, id: row.id ?? d.id }, ts });
          }
          onDocs(docs, qs.metadata.fromCache);
        },
        (e) => onError(errorCode(e)),
      );
    },

    listenStorefront(publicId, onData, onError) {
      return onSnapshot(
        storefront(publicId),
        (s) => {
          const d = (s.exists() ? s.data() : {}) as Partial<Storefront>;
          onData({ shop: d.shop, categories: d.categories ?? {}, items: d.items ?? {} });
        },
        (e) => onError(errorCode(e)),
      );
    },

    async commit(batch, device) {
      const wb = writeBatch(db);
      for (const op of batch.ops) {
        const id = String(op.data?.id ?? op.id);
        const ref = doc(db, "stores", STORE_ID, op.entity, id);
        if (op.action === "delete") {
          // the tombstone keeps shopId/by so the shop's (or the worker's own) devices still receive it
          const keep: Row = {};
          if (typeof op.data?.shopId === "string") keep.shopId = op.data.shopId;
          if (typeof op.data?.by === "string") keep.by = op.data.by;
          wb.set(ref, { ...keep, id, _deleted: true, _ts: serverTimestamp(), updatedAt: op.at });
          continue;
        }
        const data = clean(op.data);
        if (op.inc && !op.force) {
          // relative write: counters become increments, every other field is replaced
          const payload: Record<string, unknown | FieldValue> = { ...data, id, _ts: serverTimestamp() };
          if (!op.merge) payload._deleted = false;
          for (const f of COUNTERS[op.entity] ?? []) {
            const d = op.inc[f];
            if (d === undefined) { if (op.merge) delete payload[f]; continue; }
            if (d === 0) delete payload[f]; // unchanged counter: never overwrite another device's change
            else payload[f] = increment(d);
          }
          wb.set(ref, payload, { mergeFields: Object.keys(payload) });
        } else if (op.merge && !op.force) {
          // partial row without counters: only these fields change
          const payload = { ...data, id, _ts: serverTimestamp() };
          wb.set(ref, payload, { mergeFields: Object.keys(payload) });
        } else {
          wb.set(ref, { ...data, id, _deleted: false, _ts: serverTimestamp() });
        }
      }
      // receipt: firestore.rules allow creating it once, so a replay of this batch is rejected as a whole
      wb.set(marker(batch.batchId), { at: serverTimestamp(), n: batch.ops.length, device });
      await wb.commit();
    },

    async fetchDocs(entity, ids) {
      const out: RemoteDoc[] = [];
      await Promise.all(ids.map(async (id) => {
        try {
          const d = await getDocFromServer(doc(db, "stores", STORE_ID, entity, id));
          if (!d.exists()) return;
          const data = d.data() as Row;
          const ts = data._ts instanceof Timestamp ? data._ts.toMillis() : 0;
          if (!ts) return;
          const row = clean(data);
          out.push({ entity, id, row: data._deleted === true ? null : { ...row, id: row.id ?? id }, ts });
        } catch (e) {
          // a document this account may not read is simply not shown; anything else is retried later
          if (errorCode(e) !== "permission-denied") throw e;
        }
      }));
      return out;
    },

    async batchApplied(batchId) {
      return (await getDocFromServer(marker(batchId))).exists();
    },

    async storeState() {
      return (await getDocFromServer(root)).exists() ? "exists" : "empty";
    },

    async claimStore(info) {
      return runTransaction(db, async (tx) => {
        const s = await tx.get(root);
        if (s.exists()) return false;
        tx.set(root, { ...clean(info), createdAt: serverTimestamp() });
        return true;
      });
    },

    async writeStorefront(publicId, patch) {
      // storeId: whose storefront this is (firebase/firestore.rules let only that store's owner change it)
      const payload: Record<string, unknown> = { updatedAt: serverTimestamp(), storeId: STORE_ID };
      if (patch.shop) payload.shop = patch.shop;
      const map = (m: Record<string, unknown | null>) =>
        Object.fromEntries(Object.entries(m).map(([k, v]) => [k, v === null ? deleteField() : v]));
      if (Object.keys(patch.items).length) payload.items = map(patch.items);
      if (Object.keys(patch.categories).length) payload.categories = map(patch.categories);
      await setDoc(storefront(publicId), payload, { merge: true });
    },
  };
}
