"use client";

import React, { useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { useStore } from "@/lib/store";
import { PageBody, PageHead } from "@/components/Page";
import { Badge, Button, Card, EmptyState, Icon, Progress, SearchInput, Segmented, cx } from "@/components/ui";
import { ageingFor, partyTotals, toCSV } from "@/lib/metrics";
import { download } from "@/lib/download";
import { PartyEditor, PaymentModal, StatementSheet, newPartyId, type PartyType } from "@/components/LedgerModals";
import type { Customer } from "@/lib/types";

export default function LedgerPage() {
  const { t, money, num, date } = useI18n();
  const { snap, upsert, remove, recordPayment, notify } = useStore();
  const [tab, setTab] = useState<PartyType>("customer");
  const [q, setQ] = useState("");
  const [onlyDebt, setOnlyDebt] = useState(false);
  const [payFor, setPayFor] = useState<{ type: PartyType; id: string; name: string } | null>(null);
  const [stmtFor, setStmtFor] = useState<{ type: PartyType; id: string; name: string } | null>(null);
  const [editFor, setEditFor] = useState<{ type: PartyType; row?: Customer } | null>(null);

  const rows = useMemo(() => {
    if (!snap) return [];
    const list = (tab === "customer" ? snap.customers : snap.suppliers) as Customer[];
    const qq = q.trim().toLowerCase();
    return list
      .filter((r) => !onlyDebt || r.balance > 0.009)
      .filter((r) => !qq || r.name.toLowerCase().includes(qq) || (r.phone ?? "").includes(qq) || (r.code ?? "").includes(qq))
      .sort((a, b) => b.balance - a.balance);
  }, [snap, tab, q, onlyDebt]);

  if (!snap) return <div className="grid h-full place-items-center text-sm font-bold text-ink-400">{t("common.loading")}</div>;

  const totalCust = snap.customers.reduce((a, c) => a + Math.max(0, c.balance), 0);
  const totalSup = snap.suppliers.reduce((a, s) => a + Math.max(0, s.balance), 0);
  const ageingAll = rows.reduce(
    (acc, r) => {
      const a = ageingFor(snap, tab, r.id);
      acc.current += a.current; acc.d30 += a.d30; acc.d60 += a.d60; acc.over60 += a.over60;
      return acc;
    },
    { current: 0, d30: 0, d60: 0, over60: 0 },
  );

  return (
    <div className="flex h-full flex-col">
      <PageHead
        icon="book"
        title={t("led.title")}
        sub={`${t("led.totalOwed")} ${money(totalCust)} · ${t("led.totalWeOwe")} ${money(totalSup)} · ${t("kpi.netDebt")} ${money(totalCust - totalSup)}`}
        actions={
          <>
            <Button variant="outline" size="sm" icon="download"
              onClick={() => {
                const list = tab === "customer" ? snap.customers : snap.suppliers;
                download(`${tab}s.csv`, toCSV([
                  ["code", "name", "phone", "balance", "creditLimit", "invoices", "paid", "credit"],
                  ...list.map((r) => { const p = partyTotals(snap, tab, r.id); return [r.code ?? "", r.name, r.phone ?? "", r.balance, (r as Customer).creditLimit ?? "", p.invoices, p.paidCash, p.credit]; }),
                ]));
                notify(t("rep.export"));
              }}>{t("rep.export")}</Button>
            <Button size="sm" icon="plus" onClick={() => setEditFor({ type: tab })}>{tab === "customer" ? t("led.addCustomer") : t("led.addSupplier")}</Button>
          </>
        }
      />
      <PageBody>
        <div className="mb-3 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          <Kpi tone="gold" icon="users" label={t("led.totalOwed")} value={money(totalCust)} hint={`${snap.customers.filter((c) => c.balance > 0).length} / ${snap.customers.length} ${t("led.customers")}`} onClick={() => setTab("customer")} />
          <Kpi tone="rose" icon="truck" label={t("led.totalWeOwe")} value={money(totalSup)} hint={`${snap.suppliers.filter((s) => s.balance > 0).length} / ${snap.suppliers.length} ${t("led.suppliers")}`} onClick={() => setTab("supplier")} />
          <Kpi tone="teal" icon="percent" label={t("kpi.netDebt")} value={money(totalCust - totalSup)} hint={t("dash.equationHint")} />
          <Kpi tone="ink" icon="calendar" label={t("led.aging")} value={money(ageingAll.over60)} hint={`${t("led.over60")} · ${t("led.days60")} ${money(ageingAll.d60)}`} />
        </div>

        <Card className="mb-3 p-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <Segmented value={tab} onChange={(v) => { setTab(v); setOnlyDebt(false); }}
              options={[{ value: "customer", label: t("led.customers"), icon: "users" }, { value: "supplier", label: t("led.suppliers"), icon: "truck" }]} />
            <SearchInput value={q} onChange={setQ} placeholder={`${t("common.search")} · ${t("led.phone")}`} className="min-w-48 flex-1" />
            <button onClick={() => setOnlyDebt(!onlyDebt)}
              className={cx("inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-[11.5px] font-extrabold transition", onlyDebt ? "border-rose-400 bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300" : "border-ink-200 text-ink-500 dark:border-white/10")}>
              <Icon name="filter" size={13} /> {t("led.debt")}
            </button>
          </div>
          <div className="mt-2.5 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {([["led.current", ageingAll.current, "bg-emerald-500"], ["led.days30", ageingAll.d30, "bg-brand-500"], ["led.days60", ageingAll.d60, "bg-amber-500"], ["led.over60", ageingAll.over60, "bg-rose-500"]] as const).map(([label, val, color]) => (
              <div key={label} className="rounded-xl bg-ink-50 p-2 dark:bg-white/[0.04]">
                <p className="flex items-center gap-1 text-[10px] font-extrabold text-ink-500 dark:text-ink-300">
                  <span className={cx("size-2 rounded-full", color)} /> {t(label)}
                </p>
                <p className="tnum truncate text-[12.5px] font-extrabold">{money(val)}</p>
              </div>
            ))}
          </div>
        </Card>

        {rows.length === 0 ? (
          <Card><EmptyState icon="book" title={t("led.noDebt")} hint={t("common.noResults")} action={<Button icon="plus" onClick={() => setEditFor({ type: tab })}>{tab === "customer" ? t("led.addCustomer") : t("led.addSupplier")}</Button>} /></Card>
        ) : (
          <div className="grid gap-2.5 md:grid-cols-2 xl:grid-cols-3">
            {rows.map((r) => {
              const totals = partyTotals(snap, tab, r.id);
              const limit = tab === "customer" ? r.creditLimit : 0;
              const used = limit > 0 ? (r.balance / limit) * 100 : 0;
              const over = limit > 0 && r.balance > limit;
              const ageing = ageingFor(snap, tab, r.id);
              return (
                <Card key={r.id} className={cx("p-3 transition hover:shadow-pop", over && "ring-2 ring-rose-400/50")}>
                  <div className="flex items-start gap-2.5">
                    <span className={cx("grid size-11 shrink-0 place-items-center rounded-2xl text-xl", tab === "customer" ? "bg-brand-50 dark:bg-brand-500/15" : "bg-indigo-50 dark:bg-indigo-500/15")}>
                      {tab === "customer" ? "👤" : "🚚"}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5">
                        <span className="tnum shrink-0 rounded-md bg-ink-950 px-1.5 py-0.5 text-[10px] font-extrabold text-white dark:bg-white dark:text-ink-950">{r.code ?? "—"}</span>
                        <span className="truncate text-[13.5px] font-extrabold text-ink-900 dark:text-white">{r.name}</span>
                      </p>
                      <p className="tnum truncate text-[11px] font-bold text-ink-400">{r.phone ?? "—"} · {t("led.lastActivity")}: {totals.last ? date(totals.last) : "—"}</p>
                    </div>
                    <Badge tone={r.balance > 0 ? (over ? "rose" : "amber") : r.balance < 0 ? "indigo" : "mint"}>
                      {r.balance > 0 ? money(r.balance) : r.balance < 0 ? `${t("led.advance")} ${money(-r.balance)}` : t("led.noDebt")}
                    </Badge>
                  </div>

                  {limit > 0 ? (
                    <div className="mt-2.5">
                      <div className="mb-1 flex items-center justify-between text-[10.5px] font-extrabold text-ink-500 dark:text-ink-300">
                        <span>{t("led.limit")} {money(limit)}</span>
                        <span className={over ? "text-rose-600" : ""}>{t("led.used")} {num(used, 0)}%</span>
                      </div>
                      <Progress value={Math.min(100, used)} tone={over ? "rose" : used > 75 ? "gold" : "mint"} />
                    </div>
                  ) : null}

                  <div className="mt-2.5 grid grid-cols-3 gap-1.5 text-center">
                    <Mini label={t("led.totalBought")} value={money(totals.total)} />
                    <Mini label={t("led.paidCash")} value={money(totals.paidCash + totals.collected)} tone="mint" />
                    <Mini label={t("led.remaining")} value={money(Math.max(0, r.balance))} tone="amber" />
                  </div>

                  {ageing.over60 + ageing.d60 + ageing.d30 > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {ageing.over60 > 0 ? <Badge tone="rose">{t("led.over60")} {money(ageing.over60)}</Badge> : null}
                      {ageing.d60 > 0 ? <Badge tone="amber">{t("led.days60")} {money(ageing.d60)}</Badge> : null}
                      {ageing.d30 > 0 ? <Badge tone="teal">{t("led.days30")} {money(ageing.d30)}</Badge> : null}
                    </div>
                  ) : null}

                  <div className="mt-2.5 flex gap-1.5">
                    <Button size="sm" variant={r.balance > 0 ? "mint" : "outline"} icon={tab === "customer" ? "cash" : "wallet"} className="flex-1"
                      onClick={() => setPayFor({ type: tab, id: r.id, name: r.name })}>
                      {tab === "customer" ? t("led.collect") : t("led.pay")}
                    </Button>
                    <Button size="sm" variant="outline" icon="receipt" onClick={() => setStmtFor({ type: tab, id: r.id, name: r.name })}>{t("led.statement")}</Button>
                    <button onClick={() => setEditFor({ type: tab, row: r })} className="grid size-9 shrink-0 place-items-center rounded-xl border border-ink-200 text-ink-500 transition hover:border-brand-400 dark:border-white/10"><Icon name="edit" size={15} /></button>
                    <button onClick={() => { if (confirm(`${t("common.confirmDelete")}\n${r.name}`)) { remove(tab === "customer" ? "customers" : "suppliers", r.id, `حذف ${r.name}`); notify(t("common.delete"), "warn"); } }}
                      className="grid size-9 shrink-0 place-items-center rounded-xl border border-ink-200 text-ink-400 transition hover:border-rose-400 hover:text-rose-600 dark:border-white/10"><Icon name="trash" size={15} /></button>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </PageBody>

      {payFor ? (
        <PaymentModal type={payFor.type} id={payFor.id} name={payFor.name}
          balance={((payFor.type === "customer" ? snap.customers : snap.suppliers).find((r) => r.id === payFor.id)?.balance ?? 0)}
          onClose={() => setPayFor(null)}
          onSave={(amount, method, note) => { recordPayment({ partyType: payFor.type, partyId: payFor.id, amount, method, note }); notify(t("led.recorded")); setPayFor(null); }} />
      ) : null}

      {stmtFor ? <StatementSheet type={stmtFor.type} id={stmtFor.id} name={stmtFor.name} onClose={() => setStmtFor(null)} /> : null}

      {editFor ? (
        <PartyEditor type={editFor.type} row={editFor.row} onClose={() => setEditFor(null)}
          onSave={(data) => {
            const entity = editFor.type === "customer" ? "customers" : "suppliers";
            const id = editFor.row?.id ?? newPartyId(editFor.type);
            upsert(entity, {
              id, shopId: snap.shop.id, name: data.name, code: data.code || null, phone: data.phone || null,
              creditLimit: editFor.type === "customer" ? Number(data.creditLimit || 0) : 0,
              balance: editFor.row?.balance ?? Number(data.opening || 0),
              note: data.note || null,
              createdAt: editFor.row?.createdAt ?? new Date().toISOString(),
            } as unknown as Record<string, unknown>, `${editFor.row ? "تعديل" : "إضافة"} ${data.name}`);
            notify(t("set.saved"));
            setEditFor(null);
          }} />
      ) : null}
    </div>
  );
}

function Kpi({ icon, label, value, hint, tone, onClick }: { icon: "users" | "truck" | "percent" | "calendar"; label: string; value: string; hint: string; tone: "gold" | "rose" | "teal" | "ink"; onClick?: () => void }) {
  const tones: Record<string, string> = {
    gold: "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300",
    rose: "bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300",
    teal: "bg-brand-50 text-brand-700 dark:bg-brand-500/10 dark:text-brand-300",
    ink: "bg-ink-100 text-ink-700 dark:bg-white/10 dark:text-ink-100",
  };
  return (
    <button onClick={onClick} className="flex items-center gap-2.5 rounded-2xl border border-ink-100 bg-white p-3 text-start shadow-card transition hover:-translate-y-0.5 dark:border-white/[0.07] dark:bg-ink-900/70">
      <span className={cx("grid size-10 shrink-0 place-items-center rounded-xl", tones[tone])}><Icon name={icon} size={18} /></span>
      <span className="min-w-0">
        <span className="block truncate text-[10.5px] font-extrabold text-ink-500 dark:text-ink-300">{label}</span>
        <span className="tnum block truncate text-lg font-extrabold">{value}</span>
        <span className="block truncate text-[10px] font-bold text-ink-400">{hint}</span>
      </span>
    </button>
  );
}

function Mini({ label, value, tone }: { label: string; value: string; tone?: "mint" | "amber" }) {
  return (
    <div className="rounded-xl bg-ink-50 p-1.5 dark:bg-white/[0.04]">
      <p className="truncate text-[9.5px] font-extrabold text-ink-400">{label}</p>
      <p className={cx("tnum truncate text-[12px] font-extrabold", tone === "mint" ? "text-emerald-600 dark:text-emerald-400" : tone === "amber" ? "text-amber-600 dark:text-amber-400" : "")}>{value}</p>
    </div>
  );
}
