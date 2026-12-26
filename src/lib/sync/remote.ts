/**
 * Firestore side of the sync engine. Layout:
 *
 *   stores/main                      → store marker (created once, when the shop is first set up)
 *   stores/main/{entity}/{id}        → one document per row (products, sales, customers…)
 *                                      + _ts (server time of the last write) + _deleted (tombstone)
 *   stores/main/_batches/{batchId}   → "this batch was applied" receipts (rules forbid overwriting)
 *   storefront/main                  → public catalogue read by the public store site
 *
 * Only the owner account(s) listed in firebase/firestore.rules can touch stores/…;
 * storefront/main is readable by anyone.
 */
import {
  Timestamp, collection, deleteField, doc, getDocFromServer, increment, onSnapshot, query, runTransaction,
  serverTimestamp, setDoc, where, writeBatch, type Firestore, type FieldValue,
} from "firebase/firestore";
import type { Entity } from "@/lib/types";
import { STORE_ID } from "@/lib/firebase";
import { COUNTERS, type InflightBatch, type RemoteDoc, type Row, type Storefront, type StorefrontPatch } from "./core";

export interface Remote {
  listen(entity: Entity, sinceMs: number, onDocs: (docs: RemoteDoc[], fromCache: boolean) => void, onError: (code: string) => void): () => void;
  listenStorefront(onData: (sf: Storefront) => void, onError: (code: string) => void): () => void;
  commit(batch: InflightBatch, device: string): Promise<void>;
  batchApplied(batchId: string): Promise<boolean>;
  storeState(): Promise<"exists" | "empty">;
  claimStore(info: Row): Promise<boolean>;
  writeStorefront(patch: StorefrontPatch): Promise<void>;
}

export const errorCode = (e: unknown): string =>
  typeof e === "object" && e && "code" in e ? String((e as { code: unknown }).code) : "unknown";

/** A resubscribed listener re-reads this many ms before its cursor, so nothing between two sessions is missed. */
export const CURSOR_OVERLAP_MS = 2000;

function clean(data: Row): Row {
  const out: Row = {};
  for (const [k, v] of Object.entries(data ?? {})) if (v !== undefined && !k.startsWith("_")) out[k] = v;
  return out;
}

export function firestoreRemote(db: Firestore): Remote {
  const col = (entity: string) => collection(db, "stores", STORE_ID, entity);
  const root = doc(db, "stores", STORE_ID);
  const marker = (id: string) => doc(db, "stores", STORE_ID, "_batches", id);
  const storefront = doc(db, "storefront", STORE_ID);

  return {
    listen(entity, sinceMs, onDocs, onError) {
      const since = Timestamp.fromMillis(Math.max(0, sinceMs - CURSOR_OVERLAP_MS));
      const q = query(col(entity), where("_ts", ">", since));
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

    listenStorefront(onData, onError) {
      return onSnapshot(
        storefront,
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
          wb.set(ref, { id, _deleted: true, _ts: serverTimestamp(), updatedAt: op.at });
          continue;
        }
        const data = clean(op.data);
        if (op.inc && !op.force) {
          // relative write: counters become increments, every other field is replaced
          const payload: Record<string, unknown | FieldValue> = { ...data, id, _deleted: false, _ts: serverTimestamp() };
          for (const f of COUNTERS[op.entity] ?? []) {
            const d = op.inc[f];
            if (d === undefined) continue;
            if (d === 0) delete payload[f]; // unchanged counter: never overwrite another device's change
            else payload[f] = increment(d);
          }
          wb.set(ref, payload, { mergeFields: Object.keys(payload) });
        } else {
          wb.set(ref, { ...data, id, _deleted: false, _ts: serverTimestamp() });
        }
      }
      // receipt: firestore.rules allow creating it once, so a replay of this batch is rejected as a whole
      wb.set(marker(batch.batchId), { at: serverTimestamp(), n: batch.ops.length, device });
      await wb.commit();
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

    async writeStorefront(patch) {
      const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
      if (patch.shop) payload.shop = patch.shop;
      const map = (m: Record<string, unknown | null>) =>
        Object.fromEntries(Object.entries(m).map(([k, v]) => [k, v === null ? deleteField() : v]));
      if (Object.keys(patch.items).length) payload.items = map(patch.items);
      if (Object.keys(patch.categories).length) payload.categories = map(patch.categories);
      await setDoc(storefront, payload, { merge: true });
    },
  };
}
