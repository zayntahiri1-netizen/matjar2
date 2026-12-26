/**
 * The sync engine: keeps this device's copy of the shop, its journal of unsent
 * changes and the live Firestore listeners in step. React-free, so the same
 * engine is exercised by tests/sync-engine.test.ts against an in-memory server.
 */
import type { Entity, Lists, SyncOp } from "@/lib/types";
import { ENTITIES } from "@/lib/types";
import { homeShopId } from "@/lib/shops";
import {
  applyRemote, dropBatch, emptyJournal, findRow, keyOf, listKey, mergeOp, normalizeOrder, pendingOps, replayOp,
  returnBatch, storefrontDiff, storefrontShops, takeBatch, type InflightBatch, type PendingOp, type RemoteDoc, type Row, type Storefront,
  type StorefrontPatch, type SyncJournal,
} from "./core";
import { errorCode, type Remote } from "./remote";

export type Access = "unknown" | "granted" | "denied";
export type Setup = "unknown" | "choose" | "ready";

export type SavedState = {
  /**
   * 3 since a lost answer can no longer leave a counter counted twice on the device. A copy saved
   * by version 2 is still shown at once, but everything is downloaded again from the server, so
   * a balance or a stock that was counted twice there is put right.
   */
  v: 2 | 3;
  uid: string;
  /** what this copy holds: "owner" (every shop) or the shop of a worker account */
  scope?: string;
  snap: Lists;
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
  onSnapshot(s: Lists | null): void;
  onJournal(j: SyncJournal): void;
  onStatus(s: EngineStatus): void;
  /** must be synchronous (localStorage) — the journal is the safety net for every sale */
  saveJournal(j: SyncJournal): void;
  saveState(s: SavedState): unknown;
  /** first complete download from the server finished */
  onReady?(): void;
  /** changes the server refused one by one (no permission): they were dropped */
  onRefused?(ops: PendingOp[]): void;
};

export type EngineOptions = {
  device: () => string;
  newBatchId: () => string;
  online?: () => boolean;
  /** ms; tests use 0 */
  saveDelay?: number;
  reconcileDelay?: number;
  retryDelay?: number;
  /** keep the public storefront documents in step (owner devices only; workers may not write them) */
  storefront?: boolean;
  /**
   * A refused batch is retried op by op, and only the ops refused on their own are dropped
   * (worker devices: one change outside the worker's permissions must not hold back his sales).
   * When every op is refused the account has no access at all: nothing is dropped.
   */
  isolate?: boolean;
};

const now = () => new Date().toISOString();

export class SyncEngine {
  snap: Lists | null = null;
  journal: SyncJournal = emptyJournal();
  status: EngineStatus = { connected: true, pushing: false, ready: false, lastSync: null, access: "unknown", setup: "unknown", error: null };

  private prev: Lists | null = null;
  private cursors: Partial<Record<Entity, number>> = {};
  private uid: string | null = null;
  private scope = "";
  private remote: Remote | null = null;
  private listeners = new Map<string, () => void>();
  private loaded = new Set<Entity>();
  private sent = new Set<string>();
  private cleared = new Map<string, Set<string>>();
  /** public storefront documents as last read, by publicId */
  private storefronts = new Map<string, Storefront>();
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
  loadLocal(uid: string, saved: SavedState | null | undefined, journal: SyncJournal | null | undefined, scope = "") {
    this.uid = uid;
    this.scope = scope;
    this.journal = journal ?? emptyJournal();
    this.index = null;
    // a copy made for another account, or for another shop of this worker, is not used
    const mine = saved && (saved.v === 2 || saved.v === 3) && saved.uid === uid && (saved.scope ?? "") === scope && Array.isArray(saved.snap?.shops) ? saved : null;
    let snap = mine?.snap ?? null;
    this.cursors = mine?.v === 3 ? mine.cursors ?? {} : {};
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
  setLocal(next: Lists) {
    this.prev = this.snap;
    this.snap = next;
    this.hooks.onSnapshot(next);
    this.scheduleSave();
    if (this.remote) this.listenStorefronts(); // a shop added on this device gets its storefront
    this.scheduleReconcile();
  }

  queue(op: SyncOp, opts: { force?: boolean } = {}) {
    const prevRow = findRow(this.prev, op.entity, String(op.data?.id ?? op.id));
    const next = mergeOp(this.journal, op, prevRow, opts);
    if (next === this.journal) return;
    this.setJournal(next);
    this.kick();
  }

  /** Makes the cloud equal to `next` (backup restore, demo reset, empty start) — every shop. */
  replaceAll(next: Lists) {
    const before = this.snap;
    const target = normalizeOrder(next);
    this.setLocal(target);
    const at = now();
    const device = this.opts.device();
    const ops: SyncOp[] = [];
    if (before) {
      for (const entity of ENTITIES) {
        const k = listKey(entity);
        const keep = new Set(((target[k] ?? []) as unknown as Row[]).map((r) => String(r.id)));
        for (const r of (before[k] ?? []) as unknown as Row[]) {
          if (!keep.has(String(r.id))) ops.push({ id: String(r.id), entity, action: "delete", data: { id: r.id, shopId: r.shopId, by: r.by }, at, device });
        }
      }
    }
    for (const entity of ENTITIES) {
      for (const r of (target[listKey(entity)] ?? []) as unknown as Row[]) {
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
    this.uid = null;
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
  async setupStore(mode: "demo" | "empty", seed: Lists) {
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
    this.unknown.clear();
    this.resolving = false;
    this.storefronts.clear();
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
    this.listenStorefronts();
  }

  /** One listener per shop storefront (owner devices). New shops get theirs as soon as they appear. */
  private listenStorefronts() {
    const remote = this.remote;
    if (!remote || this.opts.storefront === false || !this.snap) return;
    for (const { publicId } of storefrontShops(this.snap)) {
      const name = `storefront:${publicId}`;
      if (this.listeners.has(name)) continue;
      this.listeners.set(name, remote.listenStorefront(
        publicId,
        (sf) => { this.storefronts.set(publicId, sf); this.scheduleReconcile(); },
        (code) => this.onListenError(name, code),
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
      if (name.startsWith("storefront:")) this.listenStorefronts();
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
      if (!fromCache) {
        if (this.unknown.size) void this.resolveUnknown();
        if (this.toRefetch.length) void this.refetch([]);
      }
      let max = this.cursors[entity] ?? 0;
      for (const d of docs) if (d.ts > max) max = d.ts;
      this.cursors[entity] = max;
      this.hooks.onSnapshot(next);
      this.scheduleSave();
      if (entity === "shops") this.listenStorefronts();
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
        if (!this.snap?.shops?.length) void this.recheckEmpty();
      }
    }
  }

  private async recheckEmpty() {
    try {
      if ((await this.remote?.storeState()) === "empty" && !this.snap?.shops?.length) this.setStatus({ setup: "choose" });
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

  /**
   * A batch that may or may not have reached the server (the connection dropped after sending):
   * until we know, a server copy of one of its rows may already contain its change.
   */
  private unknown = new Set<string>();
  /** rows to read again from the server once it can be reached */
  private toRefetch: PendingOp[] = [];
  private resolving = false;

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
        if (batch.isolate) {
          const r = await this.sendOneByOne(remote, batch);
          if (gen !== this.generation) break;
          if (r === "retry") { this.sent.delete(batch.batchId); this.scheduleRetry(); break; }
          if (r === "denied") {
            this.sent.delete(batch.batchId);
            this.setJournal(returnBatch(this.journal, batch.batchId));
            this.setStatus({ access: "denied", error: "permission-denied" });
            break;
          }
          continue;
        }
        try {
          await remote.commit(batch, this.opts.device());
          this.finishBatch(batch.batchId);
          this.setStatus({ lastSync: now(), error: null, connected: true });
        } catch (e) {
          const code = errorCode(e);
          this.sent.delete(batch.batchId);
          if (code === "permission-denied") {
            // either this exact batch already landed (its receipt exists) or something in it is not allowed
            let applied = false;
            try { applied = await remote.batchApplied(batch.batchId); } catch { /* unknown */ }
            if (applied) {
              // it landed earlier (before a lost answer or a restart): a copy shown with its change
              // added on top may count it twice, so its rows are read again from the server
              this.finishBatch(batch.batchId);
              void this.refetch(batch.ops);
              continue;
            }
            if (this.opts.isolate && batch.ops.length > 1) {
              // remembered in the journal first: after a restart the ops go one by one too, never twice
              this.setJournal({ ...this.journal, inflight: this.journal.inflight.map((b) => (b.batchId === batch!.batchId ? { ...b, isolate: true } : b)) });
              continue;
            }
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
          // the answer was lost: the server may have applied it or not
          this.unknown.add(batch.batchId);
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

  /**
   * Sends the ops of a refused batch one at a time, each with its own receipt (batchId-i), so a
   * repeat after a crash skips the ones already applied. Ops refused on their own are dropped.
   */
  private async sendOneByOne(remote: Remote, batch: InflightBatch): Promise<"done" | "retry" | "denied"> {
    const refused: PendingOp[] = [];
    const landedEarlier: PendingOp[] = [];
    let accepted = 0;
    for (let i = 0; i < batch.ops.length; i++) {
      const sub: InflightBatch = { batchId: `${batch.batchId}-${i}`, ops: [batch.ops[i]], at: batch.at };
      try {
        await remote.commit(sub, this.opts.device());
        accepted++;
      } catch (e) {
        const code = errorCode(e);
        if (code !== "permission-denied") { this.unknown.add(batch.batchId); return "retry"; }
        let applied = false;
        try { applied = await remote.batchApplied(sub.batchId); } catch { this.unknown.add(batch.batchId); return "retry"; }
        if (applied) { accepted++; landedEarlier.push(batch.ops[i]); }
        else refused.push(batch.ops[i]);
      }
    }
    if (!accepted) return "denied";
    this.finishBatch(batch.batchId);
    if (landedEarlier.length) void this.refetch(landedEarlier);
    this.setStatus({ lastSync: now(), error: null, connected: true });
    if (refused.length) {
      this.forgetRefused(refused);
      this.hooks.onRefused?.(refused);
    }
    return "done";
  }

  /**
   * The screen still shows the refused changes: take those rows out and read their lists again
   * from the server, so the device shows what the cloud really holds.
   */
  private forgetRefused(refused: PendingOp[]) {
    if (this.snap) {
      let snap = this.snap;
      for (const op of refused) {
        const k = listKey(op.entity);
        const id = String(op.data?.id ?? op.id);
        if (this.pendingFor(keyOf(op)).length) continue; // a newer local change of the row is still on its way
        snap = { ...snap, [k]: ((snap[k] ?? []) as unknown as Row[]).filter((r) => r.id !== id) } as Lists;
      }
      this.snap = snap;
      this.prev = snap;
      this.hooks.onSnapshot(snap);
      this.scheduleSave();
    }
    for (const entity of new Set(refused.map((o) => o.entity))) {
      this.cursors[entity] = 0;
      this.listeners.get(entity)?.();
      this.listeners.delete(entity);
      this.listenEntity(entity);
    }
  }

  private finishBatch(batchId: string) {
    this.setJournal(dropBatch(this.journal, batchId));
    this.cleared.delete(batchId);
    this.sent.delete(batchId);
    this.unknown.delete(batchId);
  }

  /**
   * Batches whose answer was lost: as soon as the server sends something again, ask whether each
   * one landed. One that did is finished and its rows are read again (they may show its change
   * twice); one that did not stays in the journal and is sent again.
   */
  private async resolveUnknown() {
    const remote = this.remote;
    if (!remote || this.resolving || !this.unknown.size) return;
    this.resolving = true;
    const gen = this.generation;
    try {
      for (const batchId of [...this.unknown]) {
        const batch = this.journal.inflight.find((b) => b.batchId === batchId);
        if (!batch) { this.unknown.delete(batchId); continue; }
        if (this.sent.has(batchId)) continue; // being sent again right now: push() settles it
        let applied = false;
        try { applied = await remote.batchApplied(batchId); } catch { return; /* still unreachable */ }
        if (gen !== this.generation) return;
        if (applied) {
          this.finishBatch(batchId);
          void this.refetch(batch.ops);
        } else {
          this.unknown.delete(batchId);
        }
      }
    } finally {
      this.resolving = false;
    }
  }

  /** Reads the counter rows of these ops again from the server and shows server copy + what is still pending. */
  private async refetch(ops: PendingOp[]) {
    const remote = this.remote;
    const wanted = [...this.toRefetch.splice(0), ...ops].filter((o) => o.inc && o.action !== "delete");
    if (!remote || !wanted.length) return;
    const byEntity = new Map<Entity, Set<string>>();
    for (const o of wanted) {
      const set = byEntity.get(o.entity) ?? new Set<string>();
      set.add(String(o.data?.id ?? o.id));
      byEntity.set(o.entity, set);
    }
    const gen = this.generation;
    const docs: RemoteDoc[] = [];
    try {
      for (const [entity, ids] of byEntity) docs.push(...(await remote.fetchDocs(entity, [...ids])));
    } catch {
      if (gen === this.generation) this.toRefetch.push(...wanted); // offline again: next time the server answers
      return;
    }
    if (gen !== this.generation || !docs.length || !this.snap) return;
    const next = applyRemote(this.snap, docs, (key) => this.pendingFor(key));
    this.snap = next;
    this.prev = next;
    this.hooks.onSnapshot(next);
    this.scheduleSave();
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

  /** Publishes customer-safe product data of every shop whenever it differs from what its storefront shows. */
  async reconcile() {
    const remote = this.remote;
    if (!remote || this.opts.storefront === false || !this.status.ready || this.status.access !== "granted" || !this.snap?.shops?.length) return;
    if (this.opts.online && !this.opts.online()) return;
    const snap = this.snap;
    const home = homeShopId(snap);
    for (const { publicId, shop } of storefrontShops(snap)) {
      const sf = this.storefronts.get(publicId);
      if (!sf) continue; // not read yet: its listener calls back here
      const patch: StorefrontPatch | null = storefrontDiff(snap, shop, sf, home);
      if (!patch) continue;
      try {
        await remote.writeStorefront(publicId, patch);
        const items = { ...sf.items };
        for (const [k, v] of Object.entries(patch.items)) { if (v) items[k] = v; else delete items[k]; }
        const categories = { ...sf.categories };
        for (const [k, v] of Object.entries(patch.categories)) { if (v) categories[k] = v; else delete categories[k]; }
        this.storefronts.set(publicId, { shop: patch.shop ?? sf.shop, items, categories });
      } catch {
        this.later(() => this.scheduleReconcile(), this.opts.retryDelay ?? 15_000);
        return;
      }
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
    this.hooks.saveState({ v: 3, uid: this.uid, scope: this.scope, snap: this.snap, cursors: { ...this.cursors }, appliedSeq: this.journal.seq, savedAt: now() });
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
