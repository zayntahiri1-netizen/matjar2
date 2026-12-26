/**
 * In-memory stand-in for Firestore that follows the semantics the engine relies on:
 *  • a batch is atomic and gets ONE commit time (= serverTimestamp of every doc in it)
 *  • a batch whose receipt already exists is rejected as a whole (permission-denied),
 *    exactly what firebase/firestore.rules enforce with `allow update: if false`
 *  • relative writes add increments, absolute writes replace the row, deletes leave tombstones
 *  • listeners deliver server-confirmed docs with _ts > cursor, first snapshot = fromCache:false
 * Devices share one FakeServer; each device gets its own `remote()` view of it.
 */
import type { Entity } from "../src/lib/types";
import { COUNTERS, type InflightBatch, type RemoteDoc, type Row, type Storefront, type StorefrontPatch } from "../src/lib/sync/core";
import type { Remote } from "../src/lib/sync/remote";
import { CURSOR_OVERLAP_MS } from "../src/lib/sync/remote";

type Stored = { row: Row | null; ts: number };
type Listener = { entity: Entity; since: number; cb: (docs: RemoteDoc[], fromCache: boolean) => void };

export class FakeServer {
  docs = new Map<string, Stored>(); // `${entity}/${id}`
  receipts = new Set<string>();
  storefront: Storefront = { categories: {}, items: {} };
  root: Row | null = null;
  clock = 1_000_000;
  reads = 0;
  writes = 0;
  private listeners = new Set<Listener>();
  private sfListeners = new Set<(sf: Storefront) => void>();
  online = true;
  private waiting: (() => void)[] = [];
  /** when set, the next commit is applied on the server but its acknowledgement never reaches the device */
  dropNextAck = false;

  /** lets time pass on the server clock (ms), e.g. between two app sessions */
  tick(ms: number) {
    this.clock += ms;
  }

  setOnline(v: boolean) {
    this.online = v;
    if (v) { const w = this.waiting; this.waiting = []; w.forEach((f) => f()); }
  }

  private whenOnline() {
    return this.online ? Promise.resolve() : new Promise<void>((r) => this.waiting.push(r));
  }

  row(entity: Entity, id: string): Row | null {
    return this.docs.get(`${entity}/${id}`)?.row ?? null;
  }

  remote(): Remote {
    const server = this;
    return {
      listen(entity, sinceMs, cb) {
        const l: Listener = { entity, since: Math.max(0, sinceMs - CURSOR_OVERLAP_MS), cb };
        server.listeners.add(l);
        void server.whenOnline().then(() => {
          if (!server.listeners.has(l)) return;
          const docs: RemoteDoc[] = [];
          for (const [k, v] of server.docs) {
            const [e, id] = k.split("/");
            if (e === entity && v.ts > l.since) docs.push({ entity, id, row: v.row ? { ...v.row } : null, ts: v.ts });
          }
          server.reads += Math.max(1, docs.length);
          cb(docs, false);
        });
        return () => { server.listeners.delete(l); };
      },
      listenStorefront(cb) {
        const f = (sf: Storefront) => cb(JSON.parse(JSON.stringify(sf)));
        server.sfListeners.add(f);
        void server.whenOnline().then(() => f(server.storefront));
        return () => server.sfListeners.delete(f);
      },
      async commit(batch: InflightBatch) {
        await server.whenOnline();
        if (server.receipts.has(batch.batchId)) throw Object.assign(new Error("receipt exists"), { code: "permission-denied" });
        const ts = ++server.clock;
        const changed: RemoteDoc[] = [];
        for (const op of batch.ops) {
          const id = String(op.data?.id ?? op.id);
          const k = `${op.entity}/${id}`;
          let row: Row | null;
          if (op.action === "delete") row = null;
          else if (op.inc && !op.force) {
            const cur = server.docs.get(k)?.row ?? {};
            row = { ...cur, ...op.data, id };
            for (const f of COUNTERS[op.entity] ?? []) {
              const d = op.inc[f];
              if (d === undefined) continue;
              row[f] = d === 0 ? (cur[f] ?? 0) : Math.round((Number(cur[f] ?? 0) + d) * 1e6) / 1e6;
            }
          } else row = { ...op.data, id };
          server.docs.set(k, { row, ts });
          server.writes++;
          changed.push({ entity: op.entity, id, row: row ? { ...row } : null, ts });
        }
        server.receipts.add(batch.batchId);
        server.writes++;
        server.broadcast(changed);
        if (server.dropNextAck) {
          server.dropNextAck = false;
          await new Promise(() => undefined); // the device "dies" before it hears back
        }
      },
      async batchApplied(batchId) {
        await server.whenOnline();
        return server.receipts.has(batchId);
      },
      async storeState() {
        if (!server.online) throw Object.assign(new Error("offline"), { code: "unavailable" });
        return server.root ? "exists" : "empty";
      },
      async claimStore(info) {
        await server.whenOnline();
        if (server.root) return false;
        server.root = { ...info };
        return true;
      },
      async writeStorefront(patch: StorefrontPatch) {
        await server.whenOnline();
        const sf = server.storefront;
        if (patch.shop) sf.shop = patch.shop;
        for (const [k, v] of Object.entries(patch.items)) { if (v) sf.items[k] = v; else delete sf.items[k]; }
        for (const [k, v] of Object.entries(patch.categories)) { if (v) sf.categories[k] = v; else delete sf.categories[k]; }
        server.writes++;
        for (const f of server.sfListeners) f(sf);
      },
    };
  }

  private broadcast(changed: RemoteDoc[]) {
    for (const l of this.listeners) {
      const docs = changed.filter((d) => d.entity === l.entity);
      if (!docs.length) continue;
      this.reads += docs.length;
      queueMicrotask(() => { if (this.listeners.has(l)) l.cb(docs.map((d) => ({ ...d, row: d.row ? { ...d.row } : null })), false); });
    }
  }

  /** Removes every listener (a device whose app was killed). */
  dropListeners() {
    this.listeners.clear();
    this.sfListeners.clear();
  }
}
