/**
 * The sync engine: keeps this device's copy of the shop, its journal of unsent
 * changes and the live Firestore listeners in step. React-free, so the same
 * engine is exercised by tests/sync-engine.test.ts against an in-memory server.
 */
import type { Entity, Snapshot, SyncOp } from "@/lib/types";
import { ENTITIES } from "@/lib/types";
import {
  applyRemote, dropBatch, emptyJournal, findRow, keyOf, mergeOp, normalizeOrder, pendingOps, replayOp,
  returnBatch, storefrontDiff, takeBatch, type PendingOp, type RemoteDoc, type Row, type Storefront,
  type StorefrontPatch, type SyncJournal,
} from "./core";
import { errorCode, type Remote } from "./remote";

export type Access = "unknown" | "granted" | "denied";
export type Setup = "unknown" | "choose" | "ready";

export type SavedState = {
  v: 2;
  uid: string;
  snap: Snapshot;
  cursors: Partial<Record<Entity, number>>;
  /** every journal op with seq ≤ appliedSeq is already contained in snap */
  appliedSeq: number;
  savedAt: string;
};

export type EngineStatus = {
  connected: boolean;
  pushing: boolean;
  ready: boolean;
  lastSync: string | null;
  access: Access;
  setup: Setup;
  error: string | null;
};

export type EngineHooks = {
  onSnapshot(s: Snapshot | null): void;
  onJournal(j: SyncJournal): void;
  onStatus(s: EngineStatus): void;
  /** must be synchronous (localStorage) — the journal is the safety net for every sale */
  saveJournal(j: SyncJournal): void;
  saveState(s: SavedState): unknown;
  /** first complete download from the server finished */
  onReady?(): void;
};

export type EngineOptions = {
  device: () => string;
  newBatchId: () => string;
  online?: () => boolean;
  /** ms; tests use 0 */
  saveDelay?: number;
  reconcileDelay?: number;
  retryDelay?: number;
};

const now = () => new Date().toISOString();

export class SyncEngine {
  snap: Snapshot | null = null;
  journal: SyncJournal = emptyJournal();
  status: EngineStatus = { connected: true, pushing: false, ready: false, lastSync: null, access: "unknown", setup: "unknown", error: null };

  private prev: Snapshot | null = null;
  private cursors: Partial<Record<Entity, number>> = {};
  private uid: string | null = null;
  private remote: Remote | null = null;
  private listeners = new Map<string, () => void>();
  private loaded = new Set<Entity>();
  private sent = new Set<string>();
  private cleared = new Map<string, Set<string>>();
  private storefront: Storefront | null = null;
  private pushing = false;
  private again = false;
  private kickQueued = false;
  private index: Map<string, { op: PendingOp; batch: string | null }[]> | null = null;
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private reconcileTimer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private generation = 0;

  constructor(private hooks: EngineHooks, private opts: EngineOptions) {}

  /* ───────────── local state ───────────── */

  /** Restores the saved copy and replays journal ops the copy does not contain yet. */
  loadLocal(uid: string, saved: SavedState | null | undefined, journal: SyncJournal | null | undefined) {
    this.uid = uid;
    this.journal = journal ?? emptyJournal();
    this.index = null;
    const mine = saved && saved.v === 2 && saved.uid === uid ? saved : null;
    let snap = mine?.snap ?? null;
    this.cursors = mine?.cursors ?? {};
    if (snap) {
      const missing = pendingOps(this.journal).filter((o) => o.seq > (mine?.appliedSeq ?? 0)).sort((a, b) => a.seq - b.seq);
      for (const op of missing) snap = replayOp(snap, op);
    }
    this.snap = snap;
    this.prev = snap;
    this.hooks.onSnapshot(snap);
    this.hooks.onJournal(this.journal);
  }

  /** Called by every local mutation before it queues its ops. */
  setLocal(next: Snapshot) {
    this.prev = this.snap;
    this.snap = next;
    this.hooks.onSnapshot(next);
    this.scheduleSave();
    this.scheduleReconcile();
  }

  queue(op: SyncOp, opts: { force?: boolean } = {}) {
    const prevRow = findRow(this.prev, op.entity, String(op.data?.id ?? op.id));
    const next = mergeOp(this.journal, op, prevRow, opts);
    if (next === this.journal) return;
    this.setJournal(next);
    this.kick();
  }

  /** Makes the cloud equal to `next` (backup restore, demo reset, empty start). */
  replaceAll(next: Snapshot) {
    const before = this.snap;
    const target = normalizeOrder(next);
    this.setLocal(target);
    const at = now();
    const device = this.opts.device();
    const ops: SyncOp[] = [];
    if (before?.shop?.id && before.shop.id !== target.shop.id) {
      // only one live shop record may exist, otherwise devices could flip between two
      ops.push({ id: before.shop.id, entity: "shops", action: "delete", data: { id: before.shop.id }, at, device });
    }
    if (before) {
      for (const entity of ENTITIES) {
        if (entity === "shops") continue;
        const keep = new Set(((target[entity as keyof Snapshot] ?? []) as unknown as Row[]).map((r) => String(r.id)));
        for (const r of (before[entity as keyof Snapshot] ?? []) as unknown as Row[]) {
          if (!keep.has(String(r.id))) ops.push({ id: String(r.id), entity, action: "delete", data: { id: r.id }, at, device });
        }
      }
    }
    ops.push({ id: target.shop.id, entity: "shops", action: "upsert", data: target.shop as unknown as Row, at, device });
    for (const entity of ENTITIES) {
      if (entity === "shops") continue;
      for (const r of (target[entity as keyof Snapshot] ?? []) as unknown as Row[]) {
        ops.push({ id: String(r.id), entity, action: "upsert", data: r, at, device });
      }
    }
    // bulk merge (one map pass instead of one search per op)
    const byKey = new Map(this.journal.outbox.map((o) => [keyOf(o), o]));
    let seq = this.journal.seq;
    for (const op of ops) {
      seq += 1;
      byKey.delete(keyOf(op));
      byKey.set(keyOf(op), op.action === "delete" ? { ...op, seq } : { ...op, seq, force: true });
    }
    this.setJournal({ ...this.journal, seq, outbox: [...byKey.values()] });
    this.kick();
  }

  /** Forgets everything local (sign-out). */
  clearLocal() {
    this.detach();
    this.snap = null;
    this.prev = null;
    this.cursors = {};
    this.setJournal(emptyJournal());
    this.hooks.onSnapshot(null);
  }

  /* ───────────── cloud ───────────── */

  async attach(remote: Remote) {
    this.detach();
    const gen = ++this.generation;
    this.remote = remote;
    this.setStatus({ access: "unknown", setup: "unknown", ready: false, error: null });
    try {
      const state = await remote.storeState();
      if (gen !== this.generation) return;
      if (state === "empty" && !this.snap && !pendingOps(this.journal).length) {
        this.setStatus({ access: "granted", setup: "choose" });
        return;
      }
      this.setStatus({ access: "granted", setup: "ready", connected: true });
    } catch (e) {
      if (gen !== this.generation) return;
      const code = errorCode(e);
      if (code === "permission-denied") {
        this.setStatus({ access: "denied" });
        return;
      }
      // offline: keep working on the local copy; the listeners connect by themselves later
      this.setStatus({ access: "granted", setup: "ready", connected: false, error: code });
    }
    this.startListeners();
    void this.push();
  }

  /** First set-up of an empty store: `seed` is the demo shop or an empty shop. */
  async setupStore(mode: "demo" | "empty", seed: Snapshot) {
    const remote = this.remote;
    if (!remote) return;
    const claimed = await remote.claimStore({ mode, by: this.opts.device(), uid: this.uid });
    if (claimed) this.replaceAll(seed);
    this.setStatus({ setup: "ready" });
    this.startListeners();
    void this.push();
  }

  detach() {
    this.generation++;
    for (const off of this.listeners.values()) off();
    this.listeners.clear();
    this.loaded.clear();
    this.sent.clear();
    this.cleared.clear();
    this.storefront = null;
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    this.saveTimer = this.reconcileTimer = this.retryTimer = null;
    this.remote = null;
    this.setStatus({ ready: false, pushing: false });
  }

  setOnline(online: boolean) {
    this.setStatus({ connected: online });
    if (online) this.kick();
  }

  private startListeners() {
    const remote = this.remote;
    if (!remote) return;
    for (const entity of ENTITIES) this.listenEntity(entity);
    if (!this.listeners.has("storefront")) {
      this.listeners.set("storefront", remote.listenStorefront(
        (sf) => { this.storefront = sf; this.scheduleReconcile(); },
        (code) => this.onListenError("storefront", code),
      ));
    }
  }

  private listenEntity(entity: Entity) {
    const remote = this.remote;
    if (!remote || this.listeners.has(entity)) return;
    this.listeners.set(entity, remote.listen(
      entity,
      this.cursors[entity] ?? 0,
      (docs, fromCache) => this.onDocs(entity, docs, fromCache),
      (code) => this.onListenError(entity, code),
    ));
  }

  private onListenError(name: string, code: string) {
    this.listeners.get(name)?.();
    this.listeners.delete(name);
    if (code === "permission-denied") {
      this.setStatus({ access: "denied" });
      this.detach();
      return;
    }
    this.setStatus({ connected: false, error: code });
    const gen = this.generation;
    this.later(() => {
      if (gen !== this.generation) return;
      if (name === "storefront") this.startListeners();
      else this.listenEntity(name as Entity);
    }, this.opts.retryDelay ?? 10_000);
  }

  /** Server-confirmed documents arrive here (first full download, then live changes). */
  onDocs(entity: Entity, docs: RemoteDoc[], fromCache: boolean) {
    if (docs.length) {
      for (const d of docs) {
        const key = `${d.entity}:${d.id}`;
        for (const b of this.journal.inflight) {
          // a confirmed copy of a row this session already sent contains that change
          if (this.sent.has(b.batchId) && b.ops.some((o) => keyOf(o) === key)) this.clearedSet(b.batchId).add(key);
        }
      }
      const next = applyRemote(this.snap, docs, (key) => this.pendingFor(key));
      this.snap = next;
      this.prev = next;
      let max = this.cursors[entity] ?? 0;
      for (const d of docs) if (d.ts > max) max = d.ts;
      this.cursors[entity] = max;
      this.hooks.onSnapshot(next);
      this.scheduleSave();
      if (entity === "products" || entity === "categories" || entity === "shops") this.scheduleReconcile();
    }
    if (!fromCache) {
      const wasReady = this.status.ready;
      this.loaded.add(entity);
      const ready = this.loaded.size >= ENTITIES.length;
      this.setStatus({ connected: true, lastSync: now(), ready, error: null });
      if (ready && !wasReady) {
        this.hooks.onReady?.();
        this.scheduleReconcile();
        if (!this.snap?.shop?.id) void this.recheckEmpty();
      }
    }
  }

  private async recheckEmpty() {
    try {
      if ((await this.remote?.storeState()) === "empty" && !this.snap?.shop?.id) this.setStatus({ setup: "choose" });
    } catch { /* stay as is */ }
  }

  /** Ops still waiting for one document, oldest first; in-flight ops already seen confirmed are left out. */
  private pendingFor(key: string): PendingOp[] {
    if (!this.index) {
      const index = new Map<string, { op: PendingOp; batch: string | null }[]>();
      const add = (op: PendingOp, batch: string | null) => {
        const k = keyOf(op);
        const list = index.get(k);
        if (list) list.push({ op, batch });
        else index.set(k, [{ op, batch }]);
      };
      for (const b of this.journal.inflight) for (const o of b.ops) add(o, b.batchId);
      for (const o of this.journal.outbox) add(o, null);
      this.index = index;
    }
    const list = this.index.get(key);
    if (!list) return [];
    return list.filter((e) => !e.batch || !this.cleared.get(e.batch)?.has(key)).map((e) => e.op);
  }

  private clearedSet(batchId: string) {
    let s = this.cleared.get(batchId);
    if (!s) { s = new Set(); this.cleared.set(batchId, s); }
    return s;
  }

  /* ───────────── push ───────────── */

  private kick() {
    if (this.kickQueued) return;
    this.kickQueued = true;
    Promise.resolve().then(() => {
      this.kickQueued = false;
      void this.push();
    });
  }

  async push(): Promise<void> {
    const remote = this.remote;
    if (!remote || this.status.access !== "granted" || this.status.setup !== "ready") return;
    if (this.opts.online && !this.opts.online()) { this.setStatus({ connected: false }); return; }
    if (this.pushing) { this.again = true; return; }
    this.pushing = true;
    this.setStatus({ pushing: true });
    const gen = this.generation;
    try {
      for (;;) {
        if (gen !== this.generation) break;
        // batches left over from an interrupted session go first, with their original id
        let batch = this.journal.inflight.find((b) => !this.sent.has(b.batchId)) ?? null;
        if (!batch) {
          if (this.journal.inflight.length) break;
          const t = takeBatch(this.journal, this.opts.newBatchId());
          if (!t.batch) break;
          this.setJournal(t.journal);
          batch = t.batch;
        }
        this.sent.add(batch.batchId);
        try {
          await remote.commit(batch, this.opts.device());
          this.finishBatch(batch.batchId);
          this.setStatus({ lastSync: now(), error: null, connected: true });
        } catch (e) {
          const code = errorCode(e);
          this.sent.delete(batch.batchId);
          if (code === "permission-denied") {
            // either this exact batch already landed (its receipt exists) or the account has no access
            let applied = false;
            try { applied = await remote.batchApplied(batch.batchId); } catch { /* unknown */ }
            if (applied) { this.finishBatch(batch.batchId); continue; }
            this.setJournal(returnBatch(this.journal, batch.batchId));
            this.setStatus({ access: "denied", error: code });
            break;
          }
          if (code === "invalid-argument") {
            // the server will never accept this batch: put it back so nothing is lost and stop retrying it blindly
            this.setJournal(returnBatch(this.journal, batch.batchId));
            this.setStatus({ error: code });
            break;
          }
          this.setStatus({ error: code, connected: false });
          this.scheduleRetry();
          break;
        }
      }
    } finally {
      this.pushing = false;
      this.setStatus({ pushing: false });
      if (this.again) { this.again = false; this.kick(); }
    }
  }

  private finishBatch(batchId: string) {
    this.setJournal(dropBatch(this.journal, batchId));
    this.cleared.delete(batchId);
    this.sent.delete(batchId);
  }

  private scheduleRetry() {
    if (this.retryTimer) return;
    this.retryTimer = this.later(() => { this.retryTimer = null; void this.push(); }, this.opts.retryDelay ?? 15_000);
  }

  /* ───────────── public storefront ───────────── */

  private scheduleReconcile() {
    if (this.reconcileTimer || !this.remote) return;
    this.reconcileTimer = this.later(() => { this.reconcileTimer = null; void this.reconcile(); }, this.opts.reconcileDelay ?? 2500);
  }

  /** Publishes customer-safe product data whenever it differs from what the storefront shows. */
  async reconcile() {
    const remote = this.remote;
    if (!remote || !this.status.ready || this.status.access !== "granted" || !this.storefront || !this.snap?.shop?.id) return;
    if (this.opts.online && !this.opts.online()) return;
    const patch: StorefrontPatch | null = storefrontDiff(this.snap, this.storefront);
    if (!patch) return;
    try {
      await remote.writeStorefront(patch);
      const sf = this.storefront;
      if (sf) {
        const items = { ...sf.items };
        for (const [k, v] of Object.entries(patch.items)) { if (v) items[k] = v; else delete items[k]; }
        const categories = { ...sf.categories };
        for (const [k, v] of Object.entries(patch.categories)) { if (v) categories[k] = v; else delete categories[k]; }
        this.storefront = { shop: patch.shop ?? sf.shop, items, categories };
      }
    } catch {
      this.later(() => this.scheduleReconcile(), this.opts.retryDelay ?? 15_000);
    }
  }

  /* ───────────── persistence & status ───────────── */

  private setJournal(j: SyncJournal) {
    this.journal = j;
    this.index = null;
    this.hooks.saveJournal(j);
    this.hooks.onJournal(j);
  }

  private scheduleSave() {
    if (this.saveTimer) return;
    this.saveTimer = this.later(() => { this.saveTimer = null; this.saveNow(); }, this.opts.saveDelay ?? 400);
  }

  saveNow() {
    if (!this.uid || !this.snap) return;
    this.hooks.saveState({ v: 2, uid: this.uid, snap: this.snap, cursors: { ...this.cursors }, appliedSeq: this.journal.seq, savedAt: now() });
  }

  private setStatus(patch: Partial<EngineStatus>) {
    const next = { ...this.status, ...patch };
    if (JSON.stringify(next) === JSON.stringify(this.status)) return;
    this.status = next;
    this.hooks.onStatus(next);
  }

  private later(fn: () => void, ms: number) {
    const t = setTimeout(() => { this.timers.delete(t); fn(); }, ms);
    this.timers.add(t);
    return t;
  }
}
