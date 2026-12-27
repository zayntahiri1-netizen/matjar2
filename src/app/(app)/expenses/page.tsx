"use client";

import { decimalInput } from "@/lib/money";
import React, { useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { useStore, uid } from "@/lib/store";
import { PageBody, PageHead, SectionCard } from "@/components/Page";
import { Badge, Button, Card, EmptyState, Field, Icon, Input, Modal, Progress, Select, TD, TH, TableWrap, cx } from "@/components/ui";
import { Donut } from "@/components/charts";
import { rangeFor } from "@/lib/metrics";
import { staffLabel } from "@/lib/seller";

const CATS = [
  { id: "rent", emoji: "🏠", key: "exp.rent", color: "#6366f1" },
  { id: "salary", emoji: "👥", key: "exp.salary", color: "#0ea5a4" },
  { id: "electricity", emoji: "💡", key: "exp.electricity", color: "#f59e0b" },
  { id: "transport", emoji: "🚚", key: "exp.transport", color: "#8b5cf6" },
  { id: "maintenance", emoji: "🔧", key: "exp.other", color: "#64748b" },
  { id: "other", emoji: "📦", key: "exp.other", color: "#94a3b8" },
];

export default function ExpensesPage() {
  const { t, money, num, date } = useI18n();
  const { snap, upsert, remove, notify, currentStaffId, can } = useStore();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ category: "rent", amount: "", method: "cash" as "cash" | "bank", note: "" });
  const [period, setPeriod] = useState<"today" | "month" | "all">("month");

  const r = rangeFor(period);
  const list = useMemo(() => {
    if (!snap) return [];
    return snap.expenses
      .filter((e) => {
        const ts = new Date(e.createdAt).getTime();
        return ts >= r.from && ts < r.to;
      })
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }, [snap, r.from, r.to]);

  if (!snap) return <div className="grid h-full place-items-center text-sm font-bold text-ink-400">{t("common.loading")}</div>;

  const total = list.reduce((a, e) => a + e.amount, 0);
  const byCat = CATS.map((c) => ({ ...c, value: list.filter((e) => e.category === c.id).reduce((a, e) => a + e.amount, 0) })).filter((c) => c.value > 0);
  const cashOut = list.filter((e) => e.method === "cash").reduce((a, e) => a + e.amount, 0);
  const bankOut = list.filter((e) => e.method === "bank").reduce((a, e) => a + e.amount, 0);

  const save = () => {
    const amount = Number(form.amount || 0);
    if (amount <= 0) { notify(t("common.amount"), "err"); return; }
    const staff = snap.staff.find((s) => s.id === currentStaffId) ?? null;
    const at = new Date().toISOString();
    upsert("expenses", {
      id: uid("exp"), shopId: snap.shop.id, category: form.category, amount, method: form.method,
      staffId: staff?.id ?? null, note: form.note || null, createdAt: at, updatedAt: at,
    } as unknown as Record<string, unknown>, `مصروف ${form.category}: ${amount}`);
    notify(t("set.saved"));
    setOpen(false);
    setForm({ category: "rent", amount: "", method: "cash", note: "" });
  };

  return (
    <div className="flex h-full flex-col">
      <PageHead icon="wallet" title={t("exp.title")} sub={`${t("exp.total")}: ${money(total)} · ${t("kpi.drawer")} ${money(cashOut)} · ${t("led.bank")} ${money(bankOut)}`}
        actions={
          <>
            <Select className="h-9 w-auto text-[11px]" value={period} onChange={(e) => setPeriod(e.target.value as typeof period)}>
              <option value="today">{t("rep.today")}</option>
              <option value="month">{t("rep.month")}</option>
              <option value="all">{t("common.all")}</option>
            </Select>
            <Button size="sm" icon="plus" onClick={() => setOpen(true)}>{t("exp.add")}</Button>
          </>
        } />
      <PageBody>
        <div className="grid gap-3 lg:grid-cols-3">
          <SectionCard className="lg:col-span-2" icon="list" title={t("exp.title")} sub={`${list.length} · ${money(total)}`}>
            {list.length === 0 ? <EmptyState icon="wallet" title={t("common.noResults")} action={<Button icon="plus" onClick={() => setOpen(true)}>{t("exp.add")}</Button>} /> : (
              <TableWrap>
                <thead>
                  <tr><TH>{t("common.date")}</TH><TH>{t("exp.category")}</TH><TH>{t("pos.method")}</TH><TH>{t("pos.note")}</TH><TH>{t("common.staff")}</TH><TH align="end">{t("common.amount")}</TH><TH align="center">{t("common.actions")}</TH></tr>
                </thead>
                <tbody>
                  {list.map((e) => {
                    const c = CATS.find((x) => x.id === e.category) ?? CATS[5];
                    return (
                      <tr key={e.id} className="transition hover:bg-brand-50/40 dark:hover:bg-white/[0.03]">
                        <TD className="tnum whitespace-nowrap text-[11.5px] font-bold text-ink-500">{date(e.createdAt, "datetime")}</TD>
                        <TD><span className="flex items-center gap-1.5 text-[12px] font-extrabold">{c.emoji} {t(c.key)}</span></TD>
                        <TD><Badge tone={e.method === "cash" ? "mint" : "indigo"}>{e.method === "cash" ? t("kpi.drawer") : t("led.bank")}</Badge></TD>
                        <TD className="max-w-52 truncate text-[11.5px] font-bold text-ink-500">{e.note ?? "—"}</TD>
                        <TD className="text-[11.5px] font-bold text-ink-500">{staffLabel(snap.staff.find((s) => s.id === e.staffId)?.name, t("wk.owner")) || "—"}</TD>
                        <TD align="end" className="tnum text-[12.5px] font-extrabold text-rose-600">{money(e.amount)}</TD>
                        <TD align="center">
                          {can("canDelete") ? <Button size="xs" variant="ghost" icon="trash" onClick={() => { if (confirm(t("common.confirmDelete"))) { remove("expenses", e.id, `حذف مصروف ${e.amount}`); notify(t("common.delete"), "warn"); } }} /> : null}
                        </TD>
                      </tr>
                    );
                  })}
                </tbody>
              </TableWrap>
            )}
          </SectionCard>

          <div className="space-y-3">
            <SectionCard icon="chart" title={t("rep.byCategory")} sub={money(total)}>
              {byCat.length === 0 ? <EmptyState icon="wallet" title={t("common.noResults")} /> : (
                <Donut size={150} center={<div><p className="tnum text-sm font-extrabold">{money(total)}</p><p className="text-[10px] font-bold text-ink-400">{t("exp.total")}</p></div>}
                  segments={byCat.map((c) => ({ label: t(c.key), value: c.value, color: c.color }))} />
              )}
              <div className="mt-3 space-y-1.5">
                {byCat.map((c) => (
                  <div key={c.id}>
                    <div className="mb-1 flex items-center justify-between text-[11px] font-bold">
                      <span className="text-ink-500 dark:text-ink-300">{c.emoji} {t(c.key)}</span>
                      <span className="tnum">{money(c.value)}</span>
                    </div>
                    <Progress value={total ? (c.value / total) * 100 : 0} height={6} tone={c.id === "rent" ? "indigo" : c.id === "salary" ? "teal" : "gold"} />
                  </div>
                ))}
              </div>
            </SectionCard>

            <Card className="p-3">
              <p className="text-[11px] font-extrabold text-ink-500 dark:text-ink-300">{t("pos.method")}</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <div className="rounded-xl bg-emerald-50 p-2.5 dark:bg-emerald-500/10">
                  <p className="text-[10px] font-extrabold text-emerald-700 dark:text-emerald-300">{t("kpi.drawer")}</p>
                  <p className="tnum text-base font-extrabold text-emerald-800 dark:text-emerald-200">{money(cashOut)}</p>
                </div>
                <div className="rounded-xl bg-indigo-50 p-2.5 dark:bg-indigo-500/10">
                  <p className="text-[10px] font-extrabold text-indigo-700 dark:text-indigo-300">{t("led.bank")}</p>
                  <p className="tnum text-base font-extrabold text-indigo-800 dark:text-indigo-200">{money(bankOut)}</p>
                </div>
              </div>
              <p className="mt-2 flex items-start gap-1.5 text-[10.5px] font-bold text-ink-400">
                <Icon name="alert" size={12} className="mt-0.5 shrink-0" />
                {t("dash.equationHint")}
              </p>
            </Card>
          </div>
        </div>
      </PageBody>

      <Modal open={open} onClose={() => setOpen(false)} size="sm" icon="wallet" title={t("exp.add")}
        footer={<Button block icon="check" onClick={save}>{t("common.save")}</Button>}>
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-1.5">
            {CATS.map((c) => (
              <button key={c.id} onClick={() => setForm({ ...form, category: c.id })}
                className={cx("flex flex-col items-center gap-1 rounded-xl border p-2.5 text-[10.5px] font-extrabold transition", form.category === c.id ? "border-brand-500 bg-brand-50 text-brand-800 dark:bg-brand-500/10 dark:text-brand-200" : "border-ink-200 text-ink-500 dark:border-white/10")}>
                <span className="text-lg">{c.emoji}</span>{t(c.key)}
              </button>
            ))}
          </div>
          <Field label={t("common.amount")} required><Input value={form.amount} inputMode="decimal" onChange={(e) => setForm({ ...form, amount: decimalInput(e.target.value) })} className="tnum text-lg font-extrabold" autoFocus /></Field>
          <Field label={t("pos.method")}>
            <div className="grid grid-cols-2 gap-1.5">
              {(["cash", "bank"] as const).map((m) => (
                <button key={m} onClick={() => setForm({ ...form, method: m })}
                  className={cx("flex items-center justify-center gap-1.5 rounded-xl border py-2.5 text-[11.5px] font-extrabold transition", form.method === m ? "border-brand-500 bg-brand-50 text-brand-800 dark:bg-brand-500/10 dark:text-brand-200" : "border-ink-200 text-ink-500 dark:border-white/10")}>
                  <Icon name={m === "cash" ? "cash" : "bank"} size={14} />{m === "cash" ? t("kpi.drawer") : t("led.bank")}
                </button>
              ))}
            </div>
          </Field>
          <Field label={`${t("pos.note")} (${t("common.optional")})`}><Input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></Field>
          <p className="text-[11px] font-bold text-ink-400">{num(total, 2)} → {money(total + Number(form.amount || 0))} {t("exp.total")}</p>
        </div>
      </Modal>
    </div>
  );
}
