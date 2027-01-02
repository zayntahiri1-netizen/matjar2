"use client";

import { decimalInput } from "@/lib/money";
import React, { useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { useStore, uid } from "@/lib/store";
import { PageBody, PageHead, SectionCard } from "@/components/Page";
import { StoreCodeCard } from "@/components/AuthGate";
import { Badge, Button, Card, EmptyState, Field, Icon, Input, Modal, Progress, Segmented, Select, TD, TH, TableWrap, Toggle, cx } from "@/components/ui";
import { RatioBar } from "@/components/charts";
import { rangeFor, shiftExpectation, staffStats } from "@/lib/metrics";
import { normalizeUsername, usernameProblem } from "@/lib/workers";
import { unitSymbol } from "@/lib/units";
import type { Perms } from "@/db/schema";
import type { Shift, Staff } from "@/lib/types";
import { ZReport } from "@/components/ZReport";
import { CASHIER_PERMS, MANAGER_PERMS, OWNER_PERMS } from "@/lib/seed-perms";
import { staffLabel } from "@/lib/seller";

const PERM_KEYS: { key: keyof Perms; label: string }[] = [
  { key: "seeCost", label: "staff.seeCost" },
  { key: "seeProfit", label: "staff.seeProfit" },
  { key: "canDiscount", label: "staff.canDiscount" },
  { key: "canDelete", label: "staff.canDelete" },
  { key: "canRefund", label: "staff.canRefund" },
  { key: "canManageStock", label: "staff.canManageStock" },
  { key: "canManageDebt", label: "staff.canManageDebt" },
  { key: "canPurchase", label: "staff.canPurchase" },
  { key: "canDeletePurchases", label: "staff.canDeletePurchases" },
  { key: "canExpense", label: "staff.canExpense" },
];

export default function StaffPage() {
  const { t, money, num, pct, date } = useI18n();
  const { snap, upsert, remove, openShift, closeShift, notify, currentStaffId } = useStore();
  const [period, setPeriod] = useState<"today" | "week" | "month">("month");
  const [detail, setDetail] = useState<string | null>(null);
  const [edit, setEdit] = useState<Staff | "new" | null>(null);
  const [account, setAccount] = useState<Staff | "new" | null>(null);
  const [shiftModal, setShiftModal] = useState<{ staffId: string; shift: Shift | null } | null>(null);
  const [zOpen, setZOpen] = useState(false);

  const r = rangeFor(period);
  const stats = useMemo(() => (snap ? staffStats(snap, r) : []), [snap, r.from, r.to]);
  if (!snap) return <div className="grid h-full place-items-center text-sm font-bold text-ink-400">{t("common.loading")}</div>;

  const openShifts = snap.shifts.filter((s) => !s.closedAt);
  const closed = [...snap.shifts.filter((s) => s.closedAt)].sort((a, b) => (a.closedAt! < b.closedAt! ? 1 : -1));
  const totalSold = stats.reduce((a, s) => a + s.soldCash + s.soldCard + s.soldCredit, 0);

  return (
    <div className="flex h-full flex-col">
      <PageHead icon="users" title={t("staff.title")} sub={t("staff.ownerNote")}
        actions={
          <>
            <Segmented size="sm" value={period} onChange={(v) => setPeriod(v)}
              options={[{ value: "today", label: t("rep.today") }, { value: "week", label: t("rep.week") }, { value: "month", label: t("rep.month") }]} />
            <Button size="sm" variant="outline" icon="printer" onClick={() => setZOpen(true)}>{t("z.title")}</Button>
            <Button size="sm" icon="key" onClick={() => setAccount("new")}>{t("wk.add")}</Button>
          </>
        } />
      <PageBody>
        <div className="mb-3"><StoreCodeCard /></div>
        <WorkerAccounts onEdit={(w) => setAccount(w)} onAdd={() => setAccount("new")} />
        <div className="mb-3 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          <Kpi icon="cash" tone="mint" label={t("staff.soldCash")} value={money(stats.reduce((a, s) => a + s.soldCash, 0))} hint={`${t("pos.card")} ${money(stats.reduce((a, s) => a + s.soldCard, 0))}`} />
          <Kpi icon="book" tone="gold" label={t("staff.soldCredit")} value={money(stats.reduce((a, s) => a + s.soldCredit, 0))} hint={`${t("rep.creditSales")} ${pct(totalSold ? stats.reduce((a, s) => a + s.soldCredit, 0) / totalSold : 0)}`} />
          <Kpi icon="receipt" tone="teal" label={t("kpi.invoices")} value={num(stats.reduce((a, s) => a + s.invoices, 0), 0)} hint={`${t("kpi.avgBasket")} ${money(totalSold / Math.max(1, stats.reduce((a, s) => a + s.invoices, 0)))}`} />
          <Kpi icon="truck" tone="indigo" label={t("staff.purchased")} value={money(stats.reduce((a, s) => a + s.purchasedAmount, 0))} hint={`${stats.reduce((a, s) => a + s.purchaseInvoices, 0)} ${t("pur.history")}`} />
        </div>

        <div className="grid gap-3 xl:grid-cols-2">
          {stats.map((s) => {
            const member = snap.staff.find((m) => m.id === s.id)!;
            const open = openShifts.find((o) => o.staffId === s.id);
            const exp = open ? shiftExpectation(snap, s.id, open.openedAt, open.openingCash) : null;
            const sold = s.soldCash + s.soldCard + s.soldCredit;
            const expanded = detail === s.id;
            return (
              <Card key={s.id} className={cx("overflow-hidden transition hover:shadow-pop", member.id === currentStaffId && "ring-2 ring-brand-400/40")}>
                <div className="flex items-start gap-3 p-3.5">
                  <span className="grid size-12 shrink-0 place-items-center rounded-2xl text-2xl" style={{ background: `${member.color}22` }}>{member.emoji ?? "👤"}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="truncate text-[14px] font-extrabold text-ink-900 dark:text-white">{staffLabel(s.name, t("wk.owner"))}</p>
                      <Badge tone={member.role === "owner" ? "ink" : member.role === "manager" ? "indigo" : "teal"}>{t(`staff.${member.role}`)}</Badge>
                      {member.id === currentStaffId ? <Badge tone="mint" icon="check">{t("staff.active")}</Badge> : null}
                      {!member.perms.seeCost ? <Badge tone="slate" icon="eyeOff">{t("staff.seeCost").replace("See ", "")}</Badge> : null}
                      {member.uid ? <Badge tone={member.active === false ? "rose" : "indigo"} icon="key">@{member.username}</Badge> : null}
                    </div>
                    <p className="tnum mt-0.5 text-[11px] font-bold text-ink-400">
                      {member.uid ? t("wk.accountLogin") : member.role === "owner" ? t("wk.ownerLogin") : t("wk.noAccount")} · {t("staff.commission")} {num(member.commissionPct, 1)}% = {money(s.commission)}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    {member.uid || member.role === "owner" ? (
                      <Button size="xs" variant="outline" icon="edit" onClick={() => (member.uid ? setAccount(member) : setEdit(member))}>{t("staff.perms")}</Button>
                    ) : (
                      <Button size="xs" variant="outline" icon="key" onClick={() => setAccount(member)}>{t("wk.giveAccount")}</Button>
                    )}
                    <Button size="xs" variant={open ? "gold" : "mint"} icon="clock" onClick={() => setShiftModal({ staffId: s.id, shift: open ?? null })}>
                      {open ? t("staff.closeShift") : t("staff.openShift")}
                    </Button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 px-3.5 sm:grid-cols-4">
                  <Cell label={t("staff.soldCash")} value={money(s.soldCash)} tone="mint" />
                  <Cell label={t("staff.soldCredit")} value={money(s.soldCredit)} tone="amber" />
                  <Cell label={t("kpi.invoices")} value={num(s.invoices, 0)} />
                  <Cell label={t("staff.purchased")} value={money(s.purchasedAmount)} tone="indigo" />
                </div>

                <div className="px-3.5 pt-2.5">
                  <p className="mb-1 text-[10.5px] font-extrabold text-ink-500 dark:text-ink-300">{t("rep.cashCreditRatio")}</p>
                  <RatioBar height={10} showLegend format={(v) => money(v)}
                    segments={[
                      { label: t("pos.cash"), value: s.soldCash, color: "#14b8a6" },
                      { label: t("pos.card"), value: s.soldCard, color: "#0ea5e9" },
                      { label: t("pos.credit"), value: s.soldCredit, color: "#f59e0b" },
                    ]} />
                  <div className="mt-2 flex items-center gap-2">
                    <span className="text-[10.5px] font-extrabold text-ink-500 dark:text-ink-300">{t("staff.sellThrough")}</span>
                    <Progress className="flex-1" value={Math.min(100, s.sellThrough * 100)} tone={s.sellThrough >= 0.6 ? "mint" : "gold"} height={6} />
                    <span className="tnum text-[11px] font-extrabold">{pct(s.sellThrough)}</span>
                  </div>
                </div>

                {exp && open ? (
                  <div className="m-3.5 rounded-2xl border border-amber-200 bg-amber-50/70 p-2.5 dark:border-amber-500/25 dark:bg-amber-500/[0.07]">
                    <p className="flex items-center gap-1.5 text-[11px] font-extrabold text-amber-800 dark:text-amber-200">
                      <Icon name="clock" size={13} /> {t("staff.shift")} · {date(open.openedAt, "time")} → …
                    </p>
                    <div className="mt-1.5 grid grid-cols-4 gap-1.5 text-center">
                      <Mini label={t("staff.openingCash")} value={money(open.openingCash)} />
                      <Mini label={t("staff.soldCash")} value={money(exp.cashIn)} />
                      <Mini label={t("staff.expected")} value={money(exp.expected)} tone="mint" />
                      <Mini label={t("kpi.invoices")} value={num(exp.invoices, 0)} />
                    </div>
                  </div>
                ) : null}

                <div className="border-t border-ink-100 px-3.5 py-2 dark:border-white/[0.07]">
                  <button onClick={() => setDetail(expanded ? null : s.id)} className="flex w-full items-center gap-1.5 text-[11.5px] font-extrabold text-brand-700 dark:text-brand-300">
                    <Icon name={expanded ? "chevronDown" : "chevronLeft"} size={13} className={cx(!expanded && "rtl:rotate-0 ltr:-rotate-90")} />
                    {t("staff.productsSold")} ({s.productsSold.length}) · {t("staff.productsBought")} ({s.productsBought.length})
                  </button>
                  {expanded ? (
                    <div className="mt-2 grid gap-2 lg:grid-cols-2">
                      <div>
                        <p className="mb-1 text-[10.5px] font-extrabold text-ink-400">{t("staff.productsSold")}</p>
                        <div className="thin-scroll max-h-48 space-y-1 overflow-y-auto pe-1">
                          {s.productsSold.slice(0, 40).map((p, i) => (
                            <div key={i} className="flex items-center gap-2 rounded-lg bg-ink-50 px-2 py-1 text-[11px] dark:bg-white/[0.04]">
                              <span className="min-w-0 flex-1 truncate font-extrabold">{p.name}</span>
                              <span className="tnum font-bold text-ink-500">{num(p.qty, 2)} {unitSymbol(p.unit)}</span>
                              <span className="tnum w-16 text-end font-extrabold">{money(p.total)}</span>
                              {member.perms.seeProfit ? <span className="tnum w-14 text-end font-extrabold text-emerald-600">{money(p.profit)}</span> : null}
                            </div>
                          ))}
                          {s.productsSold.length === 0 ? <p className="py-3 text-center text-[11px] font-bold text-ink-400">{t("dash.noData")}</p> : null}
                        </div>
                      </div>
                      <div>
                        <p className="mb-1 text-[10.5px] font-extrabold text-ink-400">{t("staff.productsBought")}</p>
                        <div className="thin-scroll max-h-48 space-y-1 overflow-y-auto pe-1">
                          {s.productsBought.slice(0, 40).map((p, i) => (
                            <div key={i} className="flex items-center gap-2 rounded-lg bg-indigo-50/60 px-2 py-1 text-[11px] dark:bg-indigo-500/10">
                              <span className="min-w-0 flex-1 truncate font-extrabold">{p.name}</span>
                              <span className="tnum font-bold text-ink-500">{num(p.qty, 2)} {unitSymbol(p.unit)}</span>
                              <span className="tnum w-16 text-end font-extrabold">{money(p.total)}</span>
                            </div>
                          ))}
                          {s.productsBought.length === 0 ? <p className="py-3 text-center text-[11px] font-bold text-ink-400">{t("dash.noData")}</p> : null}
                        </div>
                      </div>
                    </div>
                  ) : null}
                </div>

                <div className="flex items-center gap-1.5 border-t border-ink-100 px-3.5 py-2 dark:border-white/[0.07]">
                  <span className="text-[10.5px] font-extrabold text-ink-400">{t("rep.grossProfit")}</span>
                  <span className="tnum text-[12px] font-extrabold text-emerald-600">{member.perms.seeProfit || snap.staff.find((m) => m.id === currentStaffId)?.perms.seeProfit ? money(s.profitGenerated) : "🔒"}</span>
                  {/* an account is stopped from its editor (its history stays); a PIN cashier can be removed */}
                  {!member.uid && member.role !== "owner" ? (
                    <button className="ms-auto text-[10.5px] font-extrabold text-rose-500 hover:underline"
                      onClick={() => { if (confirm(`${t("common.confirmDelete")}\n${s.name}`)) { remove("staff", s.id, `حذف عامل: ${s.name}`); notify(t("common.delete"), "warn"); } }}>
                      {t("common.delete")}
                    </button>
                  ) : null}
                </div>
              </Card>
            );
          })}
        </div>

        <SectionCard className="mt-3" icon="clock" title={t("staff.shifts")} sub={`${closed.length} · ${t("staff.variance")}`}>
          {closed.length === 0 ? <EmptyState icon="clock" title={t("common.noResults")} hint={t("staff.openShift")} /> : (
            <TableWrap>
              <thead>
                <tr><TH>{t("common.staff")}</TH><TH>{t("common.date")}</TH><TH align="end">{t("staff.openingCash")}</TH><TH align="end">{t("staff.expected")}</TH><TH align="end">{t("staff.actual")}</TH><TH align="end">{t("staff.variance")}</TH><TH align="end">{t("kpi.invoices")}</TH><TH align="center">{t("common.status")}</TH></tr>
              </thead>
              <tbody>
                {closed.slice(0, 25).map((s) => (
                  <tr key={s.id}>
                    <TD className="text-[12px] font-extrabold">{staffLabel(s.staffName, t("wk.owner"))}</TD>
                    <TD className="tnum text-[11px] font-bold text-ink-500">{date(s.openedAt, "datetime")} → {s.closedAt ? date(s.closedAt, "time") : "…"}</TD>
                    <TD align="end" className="tnum text-[11.5px]">{money(s.openingCash)}</TD>
                    <TD align="end" className="tnum text-[11.5px]">{money(s.expectedCash)}</TD>
                    <TD align="end" className="tnum text-[11.5px] font-extrabold">{money(s.actualCash ?? 0)}</TD>
                    <TD align="end" className={cx("tnum text-[12px] font-extrabold", (s.variance ?? 0) < 0 ? "text-rose-600" : (s.variance ?? 0) > 0 ? "text-emerald-600" : "text-ink-400")}>
                      {money(s.variance ?? 0)}
                    </TD>
                    <TD align="end" className="tnum text-[11.5px]">{num(s.invoices, 0)}</TD>
                    <TD align="center">
                      <Badge tone={(s.variance ?? 0) < -1 ? "rose" : (s.variance ?? 0) > 1 ? "mint" : "slate"}>
                        {(s.variance ?? 0) < -1 ? t("staff.shortage") : (s.variance ?? 0) > 1 ? t("staff.overage") : "OK"}
                      </Badge>
                    </TD>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          )}
        </SectionCard>
      </PageBody>

      <ZReport open={zOpen} onClose={() => setZOpen(false)} />

      {account ? <WorkerEditor worker={account === "new" ? null : account} onClose={() => setAccount(null)} /> : null}

      {edit ? (
        <StaffEditor staff={edit === "new" ? null : edit} onClose={() => setEdit(null)}
          onSave={(data) => {
            const id = edit === "new" ? uid("stf") : edit.id;
            upsert("staff", {
              id, shopId: edit === "new" ? snap.shop.id : edit.shopId, name: data.name, pin: data.pin, role: data.role, color: data.color,
              emoji: data.emoji || null, active: true, commissionPct: Number(data.commissionPct || 0), perms: data.perms,
            } as unknown as Record<string, unknown>, `${edit === "new" ? "إضافة" : "تعديل"} عامل: ${data.name}`);
            notify(t("set.saved"));
            setEdit(null);
          }} />
      ) : null}

      {shiftModal ? (
        <ShiftModal staffId={shiftModal.staffId} shift={shiftModal.shift} onClose={() => setShiftModal(null)}
          onOpen={(cash) => { openShift({ staffId: shiftModal.staffId, openingCash: cash }); notify(t("staff.openShift")); setShiftModal(null); }}
          onClose2={(actual, note) => {
            if (!shiftModal.shift) return;
            // the store counts the expected drawer itself at the moment the shift closes
            closeShift({ shiftId: shiftModal.shift.id, actualCash: actual, note });
            notify(t("staff.closeShift"));
            setShiftModal(null);
          }} />
      ) : null}
    </div>
  );
}

function Kpi({ icon, label, value, hint, tone }: { icon: "cash" | "book" | "receipt" | "truck"; label: string; value: string; hint: string; tone: "mint" | "gold" | "teal" | "indigo" }) {
  const tones: Record<string, string> = {
    mint: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300",
    gold: "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300",
    teal: "bg-brand-50 text-brand-700 dark:bg-brand-500/10 dark:text-brand-300",
    indigo: "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300",
  };
  return (
    <Card className="flex items-center gap-2.5 p-3">
      <span className={cx("grid size-10 shrink-0 place-items-center rounded-xl", tones[tone])}><Icon name={icon} size={18} /></span>
      <div className="min-w-0">
        <p className="truncate text-[10.5px] font-extrabold text-ink-500 dark:text-ink-300">{label}</p>
        <p className="tnum amount text-base font-extrabold leading-tight sm:text-lg">{value}</p>
        <p className="truncate text-[10px] font-bold text-ink-400">{hint}</p>
      </div>
    </Card>
  );
}

function Cell({ label, value, tone }: { label: string; value: string; tone?: "mint" | "amber" | "indigo" }) {
  return (
    <div className="rounded-xl bg-ink-50 p-2 dark:bg-white/[0.04]">
      <p className="truncate text-[9.5px] font-extrabold text-ink-400">{label}</p>
      <p className={cx("tnum amount text-[13px] font-extrabold leading-tight", tone === "mint" ? "text-emerald-600 dark:text-emerald-400" : tone === "amber" ? "text-amber-600 dark:text-amber-400" : tone === "indigo" ? "text-indigo-600 dark:text-indigo-400" : "")}>{value}</p>
    </div>
  );
}

const Mini = Cell;

const EMOJI_STAFF = ["👑", "🧑‍💼", "🧕", "🧑", "👩‍💼", "👨‍🔧", "🧑‍🚀", "👤"];
const COLORS = ["#0ea5a4", "#6366f1", "#ec4899", "#f59e0b", "#14b8a6", "#ef4444", "#8b5cf6", "#0ea5e9"];

function StaffEditor({ staff, onClose, onSave }: {
  staff: Staff | null; onClose: () => void;
  onSave: (d: { name: string; pin: string; role: string; color: string; emoji: string; commissionPct: string; perms: Perms }) => void;
}) {
  const { t } = useI18n();
  const [d, setD] = useState({
    name: staff?.name ?? "", pin: staff?.pin ?? "1234", role: staff?.role ?? "cashier",
    color: staff?.color ?? COLORS[0], emoji: staff?.emoji ?? "🧑", commissionPct: String(staff?.commissionPct ?? 0),
    perms: { ...CASHIER_PERMS, ...(staff?.perms ?? {}) } as Perms,
  });
  return (
    <Modal open onClose={onClose} size="md" icon="users" title={staff ? t("common.edit") : t("staff.add")} sub={t("staff.ownerNote")}
      footer={<Button block icon="check" disabled={!d.name.trim()} onClick={() => onSave(d)}>{t("common.save")}</Button>}>
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("staff.name")} required><Input value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} autoFocus /></Field>
          <Field label={t("staff.role")}>
            <Select value={d.role} onChange={(e) => {
              const role = e.target.value;
              const perms = role === "owner" ? OWNER_PERMS : role === "manager" ? MANAGER_PERMS : CASHIER_PERMS;
              setD({ ...d, role, perms });
            }}>
              <option value="owner">{t("staff.owner")}</option>
              <option value="manager">{t("staff.manager")}</option>
              <option value="cashier">{t("staff.cashier")}</option>
            </Select>
          </Field>
          <Field label={t("staff.commission")} hint="%"><Input value={d.commissionPct} inputMode="decimal" onChange={(e) => setD({ ...d, commissionPct: decimalInput(e.target.value) })} className="tnum font-extrabold" /></Field>
        </div>
        <div className="rounded-2xl border border-ink-100 p-3 dark:border-white/10">
          <p className="mb-2 text-xs font-extrabold">{t("staff.perms")}</p>
          <div className="grid gap-1 sm:grid-cols-2">
            {PERM_KEYS.map((p) => (
              <Toggle key={p.key} checked={Boolean(d.perms[p.key])} onChange={(v) => setD({ ...d, perms: { ...d.perms, [p.key]: v } })} label={t(p.label)} />
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {EMOJI_STAFF.map((e) => (
            <button key={e} onClick={() => setD({ ...d, emoji: e })} className={cx("grid size-10 place-items-center rounded-xl border text-xl transition", d.emoji === e ? "border-brand-500 bg-brand-50 dark:bg-brand-500/15" : "border-ink-200 dark:border-white/10")}>{e}</button>
          ))}
          <span className="mx-1 h-8 w-px bg-ink-200 dark:bg-white/10" />
          {COLORS.map((c) => (
            <button key={c} onClick={() => setD({ ...d, color: c })} className={cx("size-8 rounded-xl border-2 transition", d.color === c ? "border-ink-900 scale-110 dark:border-white" : "border-transparent")} style={{ background: c }} />
          ))}
        </div>
      </div>
    </Modal>
  );
}

function ShiftModal({ staffId, shift, onClose, onOpen, onClose2 }: {
  staffId: string; shift: Shift | null; onClose: () => void;
  onOpen: (openingCash: number) => void; onClose2: (actual: number, note: string) => void;
}) {
  const { t, money, num } = useI18n();
  const { snap } = useStore();
  const [opening, setOpening] = useState("500");
  const [actual, setActual] = useState("");
  const [note, setNote] = useState("");
  if (!snap) return null;
  const staff = snap.staff.find((s) => s.id === staffId)!;
  const exp = shift ? shiftExpectation(snap, staffId, shift.openedAt, shift.openingCash) : null;
  const actualNum = Number(actual || 0);
  const variance = exp ? actualNum - exp.expected : 0;

  return (
    <Modal open onClose={onClose} size="sm" icon="clock" title={shift ? t("staff.closeShift") : t("staff.openShift")} sub={staffLabel(staff.name, t("wk.owner"))}
      footer={
        shift ? (
          <Button block size="lg" variant={variance < 0 ? "danger" : "mint"} icon="check" disabled={actual === ""} onClick={() => onClose2(actualNum, note)}>
            {t("staff.closeShift")} · {variance === 0 ? "OK" : variance > 0 ? `${t("staff.overage")} ${money(variance)}` : `${t("staff.shortage")} ${money(Math.abs(variance))}`}
          </Button>
        ) : (
          <Button block size="lg" icon="check" onClick={() => onOpen(Number(opening || 0))}>{t("staff.openShift")} · {money(Number(opening || 0))}</Button>
        )
      }>
      {shift && exp ? (
        <div className="space-y-3">
          <div className="rounded-2xl bg-ink-950 p-3.5 text-white dark:bg-white dark:text-ink-950">
            <p className="text-[11px] font-extrabold uppercase opacity-70">{t("staff.expected")}</p>
            <p className="tnum text-3xl font-extrabold">{money(exp.expected)}</p>
            <p className="mt-1 text-[11px] font-bold opacity-70">
              {t("staff.openingCash")} {money(shift.openingCash)} + {t("staff.soldCash")} {money(exp.cashIn)} + {t("led.collect")} {money(exp.payIn)} − {t("exp.total")} {money(exp.cashOut)}
            </p>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <Cell label={t("kpi.invoices")} value={num(exp.invoices, 0)} />
            <Cell label={t("pos.card")} value={money(exp.cardGiven)} tone="indigo" />
            <Cell label={t("pos.credit")} value={money(exp.creditGiven)} tone="amber" />
          </div>
          <Field label={t("staff.actual")} required>
            <Input value={actual} inputMode="decimal" onChange={(e) => setActual(decimalInput(e.target.value))} className="tnum text-lg font-extrabold" autoFocus />
          </Field>
          <div className="flex flex-wrap gap-1.5">
            {[exp.expected, Math.round(exp.expected), Math.floor(exp.expected / 50) * 50].map((v, i) => (
              <button key={i} onClick={() => setActual(v.toFixed(2))} className="tnum rounded-lg border border-ink-200 px-2.5 py-1 text-[11px] font-extrabold hover:border-brand-400 dark:border-white/10">{money(v)}</button>
            ))}
          </div>
          <Field label={`${t("pos.note")} (${t("common.optional")})`}><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          {variance !== 0 ? (
            <p className={cx("rounded-xl p-2.5 text-[11.5px] font-extrabold", variance < 0 ? "bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300" : "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300")}>
              {variance < 0 ? `${t("staff.shortage")}: ${money(Math.abs(variance))}` : `${t("staff.overage")}: ${money(variance)}`} · {t("audit.title")}
            </p>
          ) : null}
        </div>
      ) : (
        <div className="space-y-3">
          <Field label={t("staff.openingCash")} required>
            <Input value={opening} inputMode="decimal" onChange={(e) => setOpening(decimalInput(e.target.value))} className="tnum text-lg font-extrabold" autoFocus />
          </Field>
          <div className="flex flex-wrap gap-1.5">
            {[200, 500, 1000, 2000].map((v) => (
              <button key={v} onClick={() => setOpening(String(v))} className="tnum rounded-lg border border-ink-200 px-2.5 py-1 text-[11px] font-extrabold hover:border-brand-400 dark:border-white/10">{money(v)}</button>
            ))}
          </div>
          <p className="rounded-xl bg-brand-50 p-2.5 text-[11px] font-bold text-brand-800 dark:bg-brand-500/10 dark:text-brand-200">
            {t("staff.ownerNote")}
          </p>
        </div>
      )}
    </Modal>
  );
}



/* ─────────────────────────── worker accounts (user name + password) ─────────────────────────── */

/** The sellers' accounts of every shop: who can sign in, in which shop, and whether the account is on. */
function WorkerAccounts({ onEdit, onAdd }: { onEdit: (w: Staff) => void; onAdd: () => void }) {
  const { t, lang } = useI18n();
  const { snap, lists, shops } = useStore();
  if (!snap) return null;
  const many = shops.length > 1;
  const shopName = (id: string) => shops.find((x) => x.id === id)?.name ?? "—";
  // this shop's sellers first, then the other shops'
  const workers = (lists?.staff ?? snap.staff).filter((s) => s.uid).sort((a, b) =>
    Number(b.shopId === snap.shop.id) - Number(a.shopId === snap.shop.id) || shopName(a.shopId).localeCompare(shopName(b.shopId), lang) || a.name.localeCompare(b.name, lang));
  return (
    <SectionCard icon="key" title={t("wk.accounts")} sub={many ? t("wk.accountsAll", { n: shops.length }) : t("wk.accountsSub", { shop: snap.shop.name })} className="mb-3"
      action={<Button size="xs" icon="plus" onClick={onAdd}>{t("wk.add")}</Button>}>
      {workers.length === 0 ? (
        <EmptyState icon="users" title={t("wk.none")} hint={t("wk.noneHint")} />
      ) : (
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {workers.map((w) => (
            <button key={w.id} onClick={() => onEdit(w)}
              className="flex items-center gap-3 rounded-2xl border border-ink-200 p-3 text-start transition hover:border-brand-400 dark:border-white/10">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl text-xl" style={{ background: `${w.color}22` }}>{w.emoji ?? "🧑‍💼"}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-extrabold text-ink-900 dark:text-white">{w.name}</span>
                <span dir="ltr" className="block truncate text-start text-[11px] font-bold text-ink-400">@{w.username}</span>
                <span className="mt-0.5 flex items-center gap-1 truncate text-[11px] font-extrabold text-brand-700 dark:text-brand-300"><Icon name="store" size={12} />{shopName(w.shopId)}</span>
              </span>
              {w.active === false ? <Badge tone="rose">{t("wk.stopped")}</Badge> : <Badge tone="mint">{t(`staff.${w.role}`)}</Badge>}
            </button>
          ))}
        </div>
      )}
    </SectionCard>
  );
}

function WorkerEditor({ worker, onClose }: { worker: Staff | null; onClose: () => void }) {
  const { t } = useI18n();
  const { snap, shops, saveWorker, notify } = useStore();
  const [d, setD] = useState({
    name: worker?.name ?? "", username: worker?.username ?? "", password: "", currentPassword: "",
    shopId: worker?.shopId ?? snap?.shop.id ?? "", role: (worker?.role === "manager" ? "manager" : "cashier") as "manager" | "cashier",
    perms: { ...CASHIER_PERMS, ...(worker?.perms ?? {}) } as Perms, commissionPct: String(worker?.commissionPct ?? 0),
    color: worker?.color ?? COLORS[2], emoji: worker?.emoji ?? "🧑", active: worker?.active !== false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [changePw, setChangePw] = useState(false);
  // a new seller, or one from an earlier version who has no sign-in yet
  const isNew = !worker?.uid;
  const userProblem = isNew && d.username ? usernameProblem(d.username) : "";
  const shopNow = shops.find((x) => x.id === d.shopId);
  const save = async () => {
    setError(null);
    setBusy(true);
    const r = await saveWorker({
      staffId: worker?.id, name: d.name, username: d.username, shopId: d.shopId, role: d.role, perms: d.perms,
      commissionPct: Number(d.commissionPct || 0), color: d.color, emoji: d.emoji, active: d.active,
      password: isNew || changePw ? d.password : undefined, currentPassword: changePw ? d.currentPassword : undefined,
    });
    setBusy(false);
    if (r.ok) { notify(t(isNew ? "wk.created" : "set.saved")); onClose(); }
    else setError(t(r.error));
  };
  return (
    <Modal open onClose={onClose} size="md" icon="key" title={!worker ? t("wk.add") : isNew ? `${t("wk.giveAccount")} · ${worker.name}` : `${t("common.edit")} · ${worker.name}`} sub={t("wk.editorSub")}
      footer={<Button block icon="check" loading={busy}
        disabled={!d.name.trim() || !d.username.trim() || Boolean(userProblem) || ((isNew || changePw) && d.password.length < 6) || (changePw && !d.currentPassword)}
        onClick={() => void save()}>{isNew ? t("wk.create") : t("common.save")}</Button>}>
      <div className="space-y-3">
        <div className="rounded-2xl border-2 border-brand-200 bg-brand-50/60 p-3 dark:border-brand-500/30 dark:bg-brand-500/[0.07]">
          <Field label={<span className="flex items-center gap-1.5"><Icon name="store" size={14} />{t("wk.shopOf")}</span>} required hint={t("wk.shopOfHint", { shop: shopNow?.name ?? "—" })}>
            <Select value={d.shopId} onChange={(e) => setD({ ...d, shopId: e.target.value })}>
              {shops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("staff.name")} required><Input value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} autoFocus /></Field>
          <Field label={t("wk.username")} required hint={isNew ? (userProblem ? t(userProblem) : t("wk.usernameHint")) : t("wk.usernameFixed")}>
            <Input dir="ltr" value={d.username} readOnly={!isNew} autoCapitalize="off" spellCheck={false}
              onChange={(e) => setD({ ...d, username: normalizeUsername(e.target.value) })} placeholder="ali" />
          </Field>
          {isNew ? (
            <Field label={t("auth.password")} required hint={t("auth.pwHint")}>
              <Input dir="ltr" type="text" autoComplete="new-password" value={d.password} onChange={(e) => setD({ ...d, password: e.target.value })} />
            </Field>
          ) : (
            <div className="sm:col-span-2">
              {changePw ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label={t("wk.currentPw")} hint={t("wk.currentPwHint")}><Input dir="ltr" type="password" value={d.currentPassword} onChange={(e) => setD({ ...d, currentPassword: e.target.value })} /></Field>
                  <Field label={t("wk.newPw")} hint={t("auth.pwHint")}><Input dir="ltr" type="text" autoComplete="new-password" value={d.password} onChange={(e) => setD({ ...d, password: e.target.value })} /></Field>
                </div>
              ) : <Button size="sm" variant="outline" icon="key" onClick={() => setChangePw(true)}>{t("wk.changePw")}</Button>}
            </div>
          )}
          <Field label={t("staff.role")}>
            <Select value={d.role} onChange={(e) => {
              const role = e.target.value === "manager" ? "manager" : "cashier";
              setD({ ...d, role, perms: role === "manager" ? MANAGER_PERMS : CASHIER_PERMS });
            }}>
              <option value="manager">{t("staff.manager")}</option>
              <option value="cashier">{t("staff.cashier")}</option>
            </Select>
          </Field>
          <Field label={t("staff.commission")} hint="%"><Input value={d.commissionPct} inputMode="decimal" onChange={(e) => setD({ ...d, commissionPct: decimalInput(e.target.value) })} className="tnum font-extrabold" /></Field>
        </div>
        <div className="rounded-2xl border border-ink-100 p-3 dark:border-white/10">
          <p className="mb-2 text-xs font-extrabold">{t("staff.perms")}</p>
          <div className="grid gap-1 sm:grid-cols-2">
            {PERM_KEYS.map((p) => (
              <Toggle key={p.key} checked={Boolean(d.perms[p.key])} onChange={(v) => setD({ ...d, perms: { ...d.perms, [p.key]: v } })} label={t(p.label)} />
            ))}
          </div>
          <p className="mt-2 text-[11px] font-bold text-ink-400">{t("wk.seesOwn")}</p>
        </div>
        {worker?.uid ? (
          <Toggle checked={d.active} onChange={(v) => setD({ ...d, active: v })} label={t("wk.activeLabel")} hint={t("wk.activeHint")} />
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          {EMOJI_STAFF.map((e) => (
            <button key={e} onClick={() => setD({ ...d, emoji: e })} className={cx("grid size-10 place-items-center rounded-xl border text-xl transition", d.emoji === e ? "border-brand-500 bg-brand-50 dark:bg-brand-500/15" : "border-ink-200 dark:border-white/10")}>{e}</button>
          ))}
          <span className="mx-1 h-8 w-px bg-ink-200 dark:bg-white/10" />
          {COLORS.map((c) => (
            <button key={c} onClick={() => setD({ ...d, color: c })} className={cx("size-8 rounded-xl border-2 transition", d.color === c ? "border-ink-900 scale-110 dark:border-white" : "border-transparent")} style={{ background: c }} />
          ))}
        </div>
        {error ? <p role="alert" className="rounded-xl bg-rose-50 p-2.5 text-[12px] font-extrabold text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">{error}</p> : null}
        <p className="flex items-start gap-1.5 rounded-xl bg-brand-50 p-2.5 text-[11.5px] font-bold text-brand-800 dark:bg-brand-500/10 dark:text-brand-200">
          <Icon name="phone" size={14} className="mt-0.5 shrink-0" />{t("wk.howToLogin")}
        </p>
      </div>
    </Modal>
  );
}
