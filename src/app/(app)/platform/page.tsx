"use client";

/**
 * The platform owner's panel (only his accounts see it): every subscriber account, its
 * subscription, payments recorded by hand (cash, bank transfer), free accounts, stopped
 * accounts, and the prices and support contact shown everywhere.
 *
 * It reads and writes tenants/* and platform/config only — never a subscriber's shop data.
 */
import React, { useEffect, useMemo, useState } from "react";
import {
  Timestamp, collection, doc, increment, limit, onSnapshot, orderBy, query, runTransaction, serverTimestamp, setDoc, updateDoc,
} from "firebase/firestore";
import { useI18n } from "@/lib/i18n";
import { useAuth } from "@/lib/auth";
import { fb } from "@/lib/firebase";
import { useTenant } from "@/lib/tenant";
import { useStore } from "@/lib/store";
import { DAY, billingOf, cleanConfig, extendFrom, tenantFromData, type PlatformConfig, type TenantDoc } from "@/lib/billing";
import { billingConfig, type BillingServerConfig } from "@/lib/billing-api";
import { ltr, useCount, useMad } from "@/components/Billing";
import { PageBody, PageHead, SectionCard } from "@/components/Page";
import { Badge, Button, Field, Icon, Input, Modal, Select, Toggle, cx } from "@/components/ui";

type Row = TenantDoc & { id: string; paidMadTotal: number };
type Filter = "all" | "active" | "preview" | "expired" | "free" | "blocked";

export default function PlatformPage() {
  const { t, date, num } = useI18n();
  const tenant = useTenant();
  const { notify } = useStore();
  const mad = useMad();
  const count = useCount();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [pay, setPay] = useState<Row | null>(null);
  const [server, setServer] = useState<BillingServerConfig | null | "down">(null);
  const now = tenant.now || 0;

  useEffect(() => {
    if (tenant.role !== "platform") return;
    const off = onSnapshot(
      query(collection(fb().db, "tenants"), orderBy("createdAt", "desc"), limit(1000)),
      (s) => setRows(s.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return { ...(tenantFromData(d.id, data) as TenantDoc), id: d.id, paidMadTotal: typeof data.paidMadTotal === "number" ? data.paidMadTotal : 0 };
      })),
      (e) => setFailed(String((e as { code?: string }).code ?? e)),
    );
    return () => off();
  }, [tenant.role]);

  useEffect(() => {
    let alive = true;
    billingConfig().then((c) => { if (alive) setServer(c); }).catch(() => { if (alive) setServer("down"); });
    return () => { alive = false; };
  }, []);

  const stateOf = (r: Row) => billingOf(r.id, r, now).kind;
  const stats = useMemo(() => {
    const list = rows ?? [];
    const by = (k: string) => list.filter((r) => stateOf(r) === k).length;
    const active = by("active");
    return {
      total: list.length, active, preview: by("preview"), expired: by("expired"), free: by("free"), blocked: by("blocked"),
      usd: list.reduce((a, r) => a + (r.paidTotal || 0), 0), madManual: list.reduce((a, r) => a + (r.paidMadTotal || 0), 0),
      soon: list.filter((r) => { const b = billingOf(r.id, r, now); return b.kind === "active" && b.daysLeft <= tenant.config.remindDays; }).length,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, now, tenant.config.remindDays]);

  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (rows ?? []).filter((r) => (filter === "all" || stateOf(r) === filter)
      && (!term || [r.email, r.name, r.phone, r.city, r.code].some((v) => String(v ?? "").toLowerCase().includes(term))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, filter, q, now]);

  if (tenant.role !== "platform") {
    return <PageBody><p className="p-6 text-center text-sm font-bold text-ink-500">{t("plat.only")}</p></PageBody>;
  }

  const change = async (r: Row, patch: Record<string, unknown>, msg: string) => {
    try {
      await updateDoc(doc(fb().db, "tenants", r.id), { ...patch, updatedAt: serverTimestamp() });
      notify(msg);
    } catch (e) {
      notify(`${t("plat.failed")} · ${String((e as { code?: string }).code ?? "")}`, "err");
    }
  };
  const giftDays = (r: Row, days: number) => {
    const until = Math.max(r.paidUntil ?? 0, now || Date.now()) + days * DAY; // eslint-disable-line react-hooks/purity -- runs on a tap, not while drawing
    void change(r, { paidUntil: Timestamp.fromMillis(until) }, t("plat.giftDone", { days: count("days", days) }));
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHead icon="crown" title={t("plat.title")} sub={t("plat.sub")} />
      <PageBody>
        <div className="mb-3 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          <Stat label={t("plat.kpi.accounts")} value={num(stats.total, 0)} hint={t("plat.kpi.preview", { n: stats.preview })} tone="ink" />
          <Stat label={t("plat.kpi.active")} value={num(stats.active, 0)} hint={t("plat.kpi.soon", { n: stats.soon })} tone="mint" />
          <Stat label={t("plat.kpi.expired")} value={num(stats.expired, 0)} hint={`${t("bill.state.free")} ${stats.free} · ${t("bill.state.blocked")} ${stats.blocked}`} tone="rose" />
          <Stat label={t("plat.kpi.revenue")} value={ltr(`${num(stats.usd, 2)} ${tenant.config.currency}`)} hint={`${t("plat.kpi.manual")} ${mad(stats.madManual)} · ${t("plat.kpi.mrr")} ${mad(stats.active * tenant.config.monthlyMad)}`} tone="gold" />
        </div>

        <SectionCard icon="card" title={t("plat.paypal")} sub={t("plat.paypalSub")}>
          {server === null ? <p className="text-[12px] font-bold text-ink-400">{t("common.loading")}</p>
            : server === "down" ? (
              <p className="rounded-xl bg-amber-50 p-3 text-[12px] font-bold text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">{t("plat.server.down")}</p>
            ) : server.ready ? (
              <p className="flex flex-wrap items-center gap-2 text-[12.5px] font-bold text-ink-700 dark:text-ink-200">
                <Badge tone="mint" icon="check">{t("plat.server.ready")}</Badge>
                <Badge tone={server.env === "live" ? "indigo" : "amber"}>{server.env === "live" ? "PayPal live" : "PayPal sandbox (test)"}</Badge>
              </p>
            ) : (
              <p className="rounded-xl bg-amber-50 p-3 text-[12px] font-bold text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">{t("plat.server.noKeys")}</p>
            )}
        </SectionCard>

        <PricesCard />

        <SectionCard className="mt-3" icon="users" title={t("plat.accounts")} sub={t("plat.accountsSub")}>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("plat.search")} className="max-w-xs" />
            <div className="flex flex-wrap gap-1">
              {(["all", "active", "preview", "expired", "free", "blocked"] as Filter[]).map((f) => (
                <button key={f} type="button" onClick={() => setFilter(f)}
                  className={cx("rounded-lg border px-2.5 py-1 text-[11px] font-extrabold transition",
                    filter === f ? "border-brand-500 bg-brand-600 text-white" : "border-ink-200 text-ink-600 hover:border-brand-400 dark:border-white/10 dark:text-ink-300")}>
                  {f === "all" ? t("plat.f.all") : t(`bill.state.${f}`)}
                </button>
              ))}
            </div>
          </div>
          {failed ? <p className="rounded-xl bg-rose-50 p-3 text-[12px] font-bold text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">{t("plat.failed")} · {failed}</p> : null}
          {!rows && !failed ? <p className="text-[12px] font-bold text-ink-400">{t("common.loading")}</p> : null}
          {rows && !shown.length ? <p className="p-4 text-center text-[12px] font-bold text-ink-400">{t("plat.none")}</p> : null}
          <ul className="space-y-2">
            {shown.map((r) => {
              const b = billingOf(r.id, r, now);
              return (
                <li key={r.id} className="rounded-2xl border border-ink-100 bg-white p-3 dark:border-white/[0.07] dark:bg-ink-900/60">
                  <div className="flex flex-wrap items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <p dir="ltr" className="truncate text-start text-[13px] font-extrabold text-ink-900 dark:text-white">{r.email ?? r.id}</p>
                      <p className="text-[11px] font-bold text-ink-400">
                        {[r.name, r.phone, r.city].filter(Boolean).join(" · ") || "—"} · {t("plat.code")} <span dir="ltr" className="tnum">{r.code}</span>
                        {r.createdAt ? ` · ${t("plat.since", { date: date(new Date(r.createdAt).toISOString(), "short") })}` : ""}
                      </p>
                    </div>
                    <Badge tone={b.kind === "active" ? "mint" : b.kind === "preview" ? "amber" : b.kind === "free" ? "indigo" : "rose"}>
                      {t(`bill.state.${b.kind}`)}{b.kind === "active" ? ` · ${t("plat.left", { days: count("days", b.daysLeft) })}` : ""}
                    </Badge>
                  </div>
                  <p className="mt-1.5 text-[11.5px] font-bold text-ink-500 dark:text-ink-300">
                    {r.paidUntil ? t("plat.until", { date: date(new Date(r.paidUntil).toISOString(), "short") }) : t("plat.neverPaid")}
                    {" · "}{t("plat.payments", { payments: count("payments", r.paidCount) })}
                    {r.paidTotal ? ` · ${ltr(`${num(r.paidTotal, 2)} ${tenant.config.currency}`)}` : ""}
                    {r.paidMadTotal ? ` · ${mad(r.paidMadTotal)}` : ""}
                  </p>
                  {r.note ? <p className="mt-1 rounded-lg bg-ink-50 px-2 py-1 text-[11px] font-bold text-ink-600 dark:bg-white/[0.04] dark:text-ink-300">{r.note}</p> : null}
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <Button size="xs" icon="cash" onClick={() => setPay(r)}>{t("plat.addPayment")}</Button>
                    <Button size="xs" variant="outline" icon="plus" onClick={() => giftDays(r, 7)}>{t("plat.gift7")}</Button>
                    <Button size="xs" variant="outline" icon="crown" onClick={() => void change(r, { free: !r.free }, r.free ? t("plat.freeOff") : t("plat.freeOn"))}>
                      {r.free ? t("plat.unfree") : t("plat.makeFree")}
                    </Button>
                    <Button size="xs" variant={r.blocked ? "outline" : "danger"} icon="lock" onClick={() => void change(r, { blocked: !r.blocked }, r.blocked ? t("plat.unblocked") : t("plat.blockedDone"))}>
                      {r.blocked ? t("plat.unblock") : t("plat.block")}
                    </Button>
                    <Button size="xs" variant="ghost" icon="edit" onClick={() => {
                      const note = prompt(t("plat.note"), r.note ?? "");
                      if (note !== null) void change(r, { note: note.trim() || null }, t("set.saved"));
                    }}>{t("plat.note")}</Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </SectionCard>
      </PageBody>
      {pay ? <ManualPaymentModal row={pay} onClose={() => setPay(null)} /> : null}
    </div>
  );
}

function Stat({ label, value, hint, tone }: { label: string; value: string; hint: string; tone: "ink" | "mint" | "rose" | "gold" }) {
  return (
    <div className={cx("rounded-2xl border p-3", {
      ink: "border-ink-100 bg-white dark:border-white/[0.07] dark:bg-ink-900/60",
      mint: "border-emerald-100 bg-emerald-50/70 dark:border-emerald-500/20 dark:bg-emerald-500/10",
      rose: "border-rose-100 bg-rose-50/70 dark:border-rose-500/20 dark:bg-rose-500/10",
      gold: "border-amber-100 bg-amber-50/70 dark:border-amber-500/20 dark:bg-amber-500/10",
    }[tone])}>
      <p className="text-[11px] font-extrabold text-ink-500 dark:text-ink-300">{label}</p>
      <p className="tnum amount mt-1 text-xl font-black text-ink-900 dark:text-white">{value}</p>
      <p className="mt-0.5 text-[10.5px] font-bold text-ink-400">{hint}</p>
    </div>
  );
}

/** A payment made outside PayPal (cash, bank transfer…): adds the months and keeps a line in the account's payments. */
function ManualPaymentModal({ row, onClose }: { row: Row; onClose: () => void }) {
  const { t, date } = useI18n();
  const auth = useAuth();
  const tenant = useTenant();
  const { notify } = useStore();
  const mad = useMad();
  const [months, setMonths] = useState(1);
  const [amount, setAmount] = useState(String(row.paidCount ? tenant.config.monthlyMad : tenant.config.firstMad));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  // until the app's checked clock is ready, the time the window opened
  const [openedAt] = useState(() => Date.now());
  const now = tenant.now || openedAt;
  const until = extendFrom(row.paidUntil, now, months);
  const save = async () => {
    const value = Math.round(Number(amount || 0) * 100) / 100;
    if (!(value >= 0)) return;
    setBusy(true);
    try {
      const { db } = fb();
      const ref = doc(db, "tenants", row.id);
      await runTransaction(db, async (tx) => {
        const s = await tx.get(ref);
        const cur = tenantFromData(row.id, s.data() as Record<string, unknown>);
        const at = Date.now();
        const newUntil = extendFrom(cur?.paidUntil ?? null, Math.max(at, now), months);
        tx.update(ref, {
          paidUntil: Timestamp.fromMillis(newUntil),
          lastPaidAt: Timestamp.fromMillis(at),
          ...(cur?.firstPaidAt ? {} : { firstPaidAt: Timestamp.fromMillis(at) }),
          paidCount: increment(1),
          paidMadTotal: increment(value),
          updatedAt: serverTimestamp(),
        });
        tx.set(doc(collection(ref, "charges")), {
          at: Timestamp.fromMillis(at), amount: value, currency: "MAD", months, kind: cur?.paidCount ? "renewal" : "first",
          method: "manual", status: "completed", by: auth.user?.uid ?? null, note: note.trim() || null, paidUntil: Timestamp.fromMillis(newUntil),
        });
      });
      notify(t("plat.paymentDone"));
      onClose();
    } catch (e) {
      notify(`${t("plat.failed")} · ${String((e as { code?: string }).code ?? "")}`, "err");
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} size="sm" icon="cash" title={t("plat.addPayment")} sub={row.email ?? row.id}
      footer={<Button block size="lg" icon="check" loading={busy} onClick={() => void save()}>{t("plat.savePayment")}</Button>}>
      <div className="space-y-3">
        <Field label={t("plat.months")}>
          <Select value={String(months)} onChange={(e) => { const m = Number(e.target.value); setMonths(m); setAmount(String(m * tenant.config.monthlyMad)); }}>
            {[1, 2, 3, 6, 12].map((m) => <option key={m} value={m}>{m}</option>)}
          </Select>
        </Field>
        <Field label={t("plat.amountMad")} hint={mad(Number(amount || 0))}>
          <Input value={amount} inputMode="decimal" onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))} className="tnum font-extrabold" />
        </Field>
        <Field label={t("plat.noteOptional")}>
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("plat.notePh")} />
        </Field>
        <p className="flex items-center gap-2 rounded-xl bg-mint-50 p-2.5 text-[12px] font-bold text-emerald-800 dark:bg-mint-500/10 dark:text-mint-200">
          <Icon name="calendar" size={14} /> {t("plat.newUntil", { date: date(new Date(until).toISOString(), "full") })}
        </p>
      </div>
    </Modal>
  );
}

/** Prices (what PayPal charges, and what the pages show in dirhams), reminder days, support contact. */
function PricesCard() {
  const { t } = useI18n();
  const tenant = useTenant();
  const { notify } = useStore();
  const [draft, setDraft] = useState<PlatformConfig | null>(null);
  const cfg = draft ?? tenant.config;
  const set = (patch: Partial<PlatformConfig>) => setDraft({ ...cfg, ...patch });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const clean = cleanConfig(cfg as unknown as Record<string, unknown>);
      await setDoc(doc(fb().db, "platform", "config"), { ...clean, updatedAt: serverTimestamp() });
      setDraft(null);
      notify(t("set.saved"));
    } catch (e) {
      notify(`${t("plat.failed")} · ${String((e as { code?: string }).code ?? "")}`, "err");
    } finally {
      setBusy(false);
    }
  };
  const numField = (key: keyof PlatformConfig, label: string, hint?: string) => (
    <Field label={label} hint={hint}>
      <Input inputMode="decimal" value={String(cfg[key] ?? "")} className="tnum"
        onChange={(e) => set({ [key]: Number(e.target.value.replace(/[^\d.]/g, "")) || 0 } as Partial<PlatformConfig>)} />
    </Field>
  );
  return (
    <SectionCard className="mt-3" icon="tag" title={t("plat.prices")} sub={t("plat.pricesSub")}>
      <div className="grid gap-3 sm:grid-cols-3">
        {numField("firstMad", t("plat.firstMad"))}
        {numField("monthlyMad", t("plat.monthlyMad"))}
        {numField("yearlyMad", t("plat.yearlyMad"))}
        {numField("first", t("plat.firstUsd", { c: cfg.currency }), t("plat.usdHint"))}
        {numField("monthly", t("plat.monthlyUsd", { c: cfg.currency }))}
        {numField("yearly", t("plat.yearlyUsd", { c: cfg.currency }))}
        {numField("remindDays", t("plat.remindDays"))}
        <Field label={t("plat.whatsapp")} hint={t("plat.whatsappHint")}>
          <Input dir="ltr" inputMode="tel" value={cfg.whatsapp} onChange={(e) => set({ whatsapp: e.target.value.replace(/[^\d]/g, "") })} placeholder="2126XXXXXXXX" />
        </Field>
        <Field label={t("plat.supportEmail")}>
          <Input dir="ltr" type="email" value={cfg.supportEmail} onChange={(e) => set({ supportEmail: e.target.value.trim() })} />
        </Field>
      </div>
      <div className="mt-2"><Toggle checked={cfg.yearlyEnabled} onChange={(v) => set({ yearlyEnabled: v })} label={t("plat.yearly")} hint={t("plat.yearlyHint")} /></div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button icon="check" loading={busy} disabled={!draft} onClick={() => void save()}>{t("common.save")}</Button>
        {draft ? <Button variant="ghost" onClick={() => setDraft(null)}>{t("common.cancel")}</Button> : null}
      </div>
    </SectionCard>
  );
}
