/**
 * In-memory stand-in for Firestore that follows the semantics the engine relies on:
 *  • a batch is atomic and gets ONE commit time (= serverTimestamp of every doc in it)
 *  • a batch whose receipt already exists is rejected as a whole (permission-denied),
 *    exactly what firebase/firestore.rules enforce with `allow update: if false`
 *  • relative writes add increments, absolute writes replace the row, partial (merge) writes
 *    change only their fields, deletes leave tombstones (which keep shopId / by)
 *  • listeners deliver server-confirmed docs with _ts > cursor, first snapshot = fromCache:false;
 *    a scoped listener (worker device) only gets docs whose field matches
 *  • `refuse` plays the security rules: an op it refuses makes the whole batch fail
 * Devices share one FakeServer; each device gets its own `remote()` view of it.
 */
import type { Entity } from "../src/lib/types";
import { COUNTERS, type InflightBatch, type PendingOp, type RemoteDoc, type Row, type Storefront, type StorefrontPatch } from "../src/lib/sync/core";
import type { Remote, Scope } from "../src/lib/sync/remote";
import { CURSOR_OVERLAP_MS } from "../src/lib/sync/remote";

type Stored = { row: Row | null; ts: number; keep?: Row };
type Listener = { entity: Entity; since: number; scope: Scope | null; cb: (docs: RemoteDoc[], fromCache: boolean) => void };

const r6 = (v: number) => Math.round(v * 1e6) / 1e6;

export class FakeServer {
  docs = new Map<string, Stored>(); // `${entity}/${id}`
  receipts = new Set<string>();
  storefronts = new Map<string, Storefront>();
  root: Row | null = null;
  clock = 1_000_000;
  reads = 0;
  writes = 0;
  private listeners = new Set<Listener>();
  private sfListeners = new Set<{ id: string; f: (sf: Storefront) => void }>();
  online = true;
  private waiting: (() => void)[] = [];
  /**
   * when set, the next commit (of this device only, when a device name is given) is applied on the
   * server but its acknowledgement never reaches the device: it "dies" (the page is closed)
   */
  dropNextAck: boolean | string = false;
  /**
   * when set, the next commit is applied on the server but the device gets a network error instead
   * of the acknowledgement (a weak mobile connection), and the change reaches its listeners only
   * afterwards (they were reconnecting)
   */
  failNextAck: boolean | string = false;
  /** listeners get their first documents this many ms late (a slow query on a phone); 0 = at once */
  listenDelay = 0;
  /** security rules stand-in: true = this op is not allowed for this device */
  refuse: ((op: PendingOp, who: string) => boolean) | null = null;

  /** the first shop's public storefront */
  get storefront(): Storefront {
    return this.sf("main");
  }
  sf(id: string): Storefront {
    let s = this.storefronts.get(id);
    if (!s) { s = { categories: {}, items: {} }; this.storefronts.set(id, s); }
    return s;
  }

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

  visible(l: Pick<Listener, "scope">, k: string): boolean {
    if (!l.scope) return true;
    const d = this.docs.get(k);
    const row = d?.row ?? d?.keep ?? null;
    return Boolean(row && row[l.scope.field] === l.scope.value);
  }

  remote(scope?: (entity: Entity) => Scope | null, who = "owner"): Remote {
    const server = this;
    return {
      listen(entity, sinceMs, cb) {
        const l: Listener = { entity, since: Math.max(0, sinceMs - CURSOR_OVERLAP_MS), scope: scope?.(entity) ?? null, cb };
        server.listeners.add(l);
        void server.whenOnline().then(() => new Promise((r) => setTimeout(r, server.listenDelay))).then(() => {
          if (!server.listeners.has(l)) return;
          const docs: RemoteDoc[] = [];
          for (const [k, v] of server.docs) {
            const [e, id] = k.split("/");
            if (e === entity && v.ts > l.since && server.visible(l, k)) docs.push({ entity, id, row: v.row ? { ...v.row } : null, ts: v.ts });
          }
          server.reads += Math.max(1, docs.length);
          cb(docs, false);
        });
        return () => { server.listeners.delete(l); };
      },
      listenStorefront(id, cb) {
        const entry = { id, f: (sf: Storefront) => cb(JSON.parse(JSON.stringify(sf))) };
        server.sfListeners.add(entry);
        void server.whenOnline().then(() => entry.f(server.sf(id)));
        return () => server.sfListeners.delete(entry);
      },
      async commit(batch: InflightBatch, device: string) {
        await server.whenOnline();
        if (server.receipts.has(batch.batchId)) throw Object.assign(new Error("receipt exists"), { code: "permission-denied" });
        if (server.refuse && batch.ops.some((op) => server.refuse!(op, who))) throw Object.assign(new Error("rules"), { code: "permission-denied" });
        const ts = ++server.clock;
        const changed: RemoteDoc[] = [];
        for (const op of batch.ops) {
          const id = String(op.data?.id ?? op.id);
          const k = `${op.entity}/${id}`;
          const cur = server.docs.get(k);
          let row: Row | null;
          let keep: Row | undefined;
          if (op.action === "delete") {
            row = null;
            keep = { ...(op.data?.shopId ? { shopId: op.data.shopId } : {}), ...(op.data?.by ? { by: op.data.by } : {}) };
          } else if ((op.inc || op.merge) && !op.force) {
            if (op.merge && !cur?.row && cur) { // a partial write on a tombstone leaves it deleted
              server.docs.set(k, { ...cur, ts });
              changed.push({ entity: op.entity, id, row: null, ts });
              continue;
            }
            const base = cur?.row ?? {};
            row = { ...base, ...op.data, id };
            for (const f of COUNTERS[op.entity] ?? []) {
              const d = op.inc?.[f];
              if (d === undefined) continue;
              row[f] = d === 0 ? (base[f] ?? 0) : r6(Number(base[f] ?? 0) + d);
            }
          } else row = { ...op.data, id };
          server.docs.set(k, { row, ts, keep });
          server.writes++;
          changed.push({ entity: op.entity, id, row: row ? { ...row } : null, ts });
        }
        server.receipts.add(batch.batchId);
        server.writes++;
        if (server.failNextAck === true || server.failNextAck === device) {
          server.failNextAck = false;
          setTimeout(() => server.broadcast(changed), 3);
          throw Object.assign(new Error("connection lost"), { code: "unavailable" });
        }
        server.broadcast(changed);
        if (server.dropNextAck === true || server.dropNextAck === device) {
          server.dropNextAck = false;
          await new Promise(() => undefined); // the device "dies" before it hears back
        }
      },
      async fetchDocs(entity, ids) {
        await server.whenOnline();
        const out: RemoteDoc[] = [];
        for (const id of ids) {
          const k = `${entity}/${id}`;
          const v = server.docs.get(k);
          if (!v || !server.visible({ scope: scope?.(entity) ?? null }, k)) continue;
          server.reads++;
          out.push({ entity, id, row: v.row ? { ...v.row } : null, ts: v.ts });
        }
        return out;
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
      async writeStorefront(id, patch: StorefrontPatch) {
        await server.whenOnline();
        const sf = server.sf(id);
        if (patch.shop) sf.shop = patch.shop;
        for (const [k, v] of Object.entries(patch.items)) { if (v) sf.items[k] = v; else delete sf.items[k]; }
        for (const [k, v] of Object.entries(patch.categories)) { if (v) sf.categories[k] = v; else delete sf.categories[k]; }
        server.writes++;
        for (const l of server.sfListeners) if (l.id === id) l.f(sf);
      },
    };
  }

  private broadcast(changed: RemoteDoc[]) {
    for (const l of this.listeners) {
      const docs = changed.filter((d) => d.entity === l.entity && this.visible(l, `${d.entity}/${d.id}`));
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
