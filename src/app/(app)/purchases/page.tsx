"use client";

import { decimalInput, round2, round3, round6, sum2 } from "@/lib/money";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { uid, useStore } from "@/lib/store";
import { PageBody, PageHead, SectionCard } from "@/components/Page";
import { Badge, Button, Card, EmptyState, Field, Icon, IconButton, Input, Keypad, Modal, Progress, SearchInput, Select, TD, TH, TableWrap, cx } from "@/components/ui";
import { PartyEditor, PaymentModal, StatementSheet, newPartyId } from "@/components/LedgerModals";
import { MARGIN_PRESETS, cartTotals, costFor, factorFor, isAdHoc, isMeasured, isMoney, lineBaseQty, lineFrom, lineTotal, qtyForAmount, sellFromMargin, unitOptions } from "@/lib/cart";
import { InvoiceScan, type ScanApplied } from "@/components/InvoiceScan";
import { rangeFor, kpis, ratios } from "@/lib/metrics";
import { FAMILIES, UNITS, unitSymbol } from "@/lib/units";
import { DepartmentSelect, useDepartmentName } from "@/components/Departments";
import { invoiceDepartment, isRealDepartment, startDepartment } from "@/lib/departments";
import { MIXED_DEPARTMENTS, type CartLine, type Product, type Purchase, type Supplier } from "@/lib/types";
import { staffLabel } from "@/lib/seller";
import { SmartLineBox } from "@/components/SmartLine";
import { newProductFrom, productChanges, type SmartPlan } from "@/lib/ai/smartline";

export default function PurchasesPage() {
  const { t, money, num, pct, date } = useI18n();
  const { snap, upsert, remove, recordPurchase, recordPayment, notify, isOwner, can } = useStore();
  const deptName = useDepartmentName();
  // the owner deletes any purchase; a seller allowed to, the ones he recorded (the only ones he sees)
  const mayDelete = isOwner || (can("canDeletePurchases") && can("canPurchase"));
  /** the new-purchase window: "" closed, "new", or "scan" (opened on the invoice photo) */
  const [open, setOpen] = useState<"" | "new" | "scan">("");
  const [payFor, setPayFor] = useState<Supplier | null>(null);
  const [stmtFor, setStmtFor] = useState<Supplier | null>(null);
  const [editSup, setEditSup] = useState<Supplier | "new" | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const [freeOpen, setFreeOpen] = useState(false);
  const [delFor, setDelFor] = useState<Purchase | null>(null);

  const k = useMemo(() => (snap ? { ...kpis(snap, rangeFor("month")), ...ratios(snap, rangeFor("month")) } : null), [snap]);

  /* deep link: /purchases?scan=1 opens a new purchase on the invoice photo (dashboard, palette) */
  const ready = Boolean(snap);
  useEffect(() => {
    if (!ready || typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("scan") !== "1") return;
    const frame = requestAnimationFrame(() => {
      setOpen("scan");
      // opened once: a reload of the page does not open it again
      params.delete("scan");
      const rest = params.toString();
      window.history.replaceState(window.history.state, "", `${window.location.pathname}${rest ? `?${rest}` : ""}`);
    });
    return () => cancelAnimationFrame(frame);
  }, [ready]);
  if (!snap || !k) return <div className="grid h-full place-items-center text-sm font-bold text-ink-400">{t("common.loading")}</div>;

  const purchases = [...snap.purchases].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  const supTotal = snap.suppliers.reduce((a, s) => a + Math.max(0, s.balance), 0);

  return (
    <div className="flex h-full flex-col">
      <PageHead
        icon="truck"
        title={t("pur.title")}
        sub={`${t("rep.month")}: ${money(k.purchases)} · ${t("pur.paidOnInvoices")} ${money(k.purchaseCash + k.purchaseBank)} · ${t("led.totalWeOwe")} ${money(supTotal)}`}
        actions={
          <>
            <Button variant="outline" size="sm" icon="cash" onClick={() => setFreeOpen(true)}>{t("free.purchase")}</Button>
            <Button variant="outline" size="sm" icon="camera" onClick={() => setOpen("scan")}>{t("scan.short")}</Button>
            <Button size="sm" icon="plus" onClick={() => (snap.suppliers.length ? setOpen("new") : setEditSup("new"))}>{t("pur.new")}</Button>
          </>
        }
      />
      <PageBody>
        <div className="mb-3 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          <Stat icon="truck" tone="indigo" label={t("rep.monthly")} value={money(k.purchases)} hint={`${purchases.length} ${t("kpi.invoices")}`} />
          <Stat icon="cash" tone="mint" label={t("pur.paidOnInvoices")} value={money(k.purchaseCash + k.purchaseBank)} hint={`${num(k.purchaseCashPct, 0)}% ${t("pos.cash")}`} />
          <Stat icon="book" tone="rose" label={t("led.totalWeOwe")} value={money(supTotal)} hint={`${snap.suppliers.filter((s) => s.balance > 0).length} ${t("led.suppliers")}`} />
          <Stat icon="percent" tone="teal" label={t("rep.sellThroughRatio")} value={pct(k.sellThrough)} hint={t("staff.sellThrough")} />
        </div>

        <div className="grid gap-3 lg:grid-cols-3">
          <SectionCard className="lg:col-span-2" icon="receipt" title={t("pur.history")} sub={`${purchases.length} · ${t("rep.range")} ${t("rep.month")}`}>
            {purchases.length === 0 ? <EmptyState icon="truck" title={t("common.noResults")} hint={t("pur.new")} /> : (
              <div className="space-y-2">
                {purchases.slice(0, 40).map((p) => {
                  const items = snap.purchaseItems.filter((i) => i.purchaseId === p.id);
                  const expanded = detail === p.id;
                  return (
                    <div key={p.id} className="overflow-hidden rounded-2xl border border-ink-100 dark:border-white/[0.07]">
                      <button onClick={() => setDetail(expanded ? null : p.id)} className="flex w-full items-center gap-2.5 p-2.5 text-start transition hover:bg-brand-50/50 dark:hover:bg-white/[0.03]">
                        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300"><Icon name="truck" size={16} /></span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5">
                            <span className="tnum text-[12px] font-extrabold text-ink-900 dark:text-white">{p.ref}</span>
                            <span className="truncate text-[12px] font-bold text-ink-500 dark:text-ink-300">{p.supplierName ?? "—"}</span>
                            <Badge tone={p.status === "paid" ? "mint" : p.status === "partial" ? "amber" : "rose"}>{p.status === "paid" ? t("pos.payCash") : p.status === "partial" ? t("pos.paySplit") : t("pos.credit")}</Badge>
                            {p.categoryId ? <Badge tone={p.categoryId === MIXED_DEPARTMENTS ? "indigo" : "slate"}>{deptName(p.categoryId)}</Badge> : null}
                          </span>
                          <span className="tnum block text-[10.5px] font-bold text-ink-400">
                            {date(p.createdAt, "datetime")} · {items.length} {t("pur.items")} · {staffLabel(p.staffName, t("wk.owner"))} · {p.device ?? ""}
                          </span>
                        </span>
                        <span className="shrink-0 text-end">
                          <span className="tnum block text-[13px] font-extrabold">{money(p.total)}</span>
                          {p.paidCredit > 0 ? <span className="tnum block text-[10px] font-extrabold text-rose-600">{t("led.remaining")} {money(p.paidCredit)}</span> : null}
                        </span>
                        <Icon name={expanded ? "chevronDown" : "chevronLeft"} size={15} className={cx("shrink-0 text-ink-300", !expanded && "rtl:rotate-0 ltr:-rotate-90")} />
                      </button>
                      {expanded ? (
                        <div className="border-t border-ink-100 bg-ink-50/60 p-2.5 dark:border-white/[0.07] dark:bg-white/[0.02]">
                          <div className="space-y-1">
                            {items.map((i) => (
                              <div key={i.id} className="flex items-center gap-2 rounded-lg bg-white px-2 py-1.5 dark:bg-ink-900">
                                <span className="min-w-0 flex-1 truncate text-[11.5px] font-extrabold">
                                  {i.name}
                                  {isAdHoc(i.productId) ? <span className="ms-1 rounded-md bg-amber-100 px-1.5 py-0.5 text-[9px] font-extrabold text-amber-700 dark:bg-amber-500/20 dark:text-amber-300">{t("free.badge")}</span> : null}
                                </span>
                                {p.categoryId === MIXED_DEPARTMENTS && i.categoryId ? <span className="shrink-0 truncate text-[10px] font-extrabold text-ink-400">{deptName(i.categoryId)}</span> : null}
                                <span className="tnum text-[11px] font-bold text-ink-500">{num(i.displayQty, 2)} {unitSymbol(i.unit)} × {money(i.price)}</span>
                                <span className="tnum w-20 text-end text-[11.5px] font-extrabold">{money(i.total)}</span>
                              </div>
                            ))}
                          </div>
                          <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] font-bold">
                            <span className="text-ink-500">{t("pos.cash")}: <span className="tnum text-ink-900 dark:text-white">{money(p.paidCash)}</span></span>
                            <span className="text-ink-500">{t("led.bank")}: <span className="tnum text-ink-900 dark:text-white">{money(p.paidBank)}</span></span>
                            <span className="text-ink-500">{t("pos.credit")}: <span className="tnum text-rose-600">{money(p.paidCredit)}</span></span>
                            {p.paidCredit > 0 ? (
                              <Button size="xs" variant="mint" icon="wallet" className="ms-auto"
                                onClick={() => setPayFor(snap.suppliers.find((s) => s.id === p.supplierId) ?? null)}>
                                {t("led.pay")}
                              </Button>
                            ) : null}
                            {mayDelete ? (
                              <Button size="xs" variant="outline" icon="trash" className={cx("hover:border-rose-400 hover:text-rose-600", p.paidCredit > 0 ? "" : "ms-auto")}
                                onClick={() => setDelFor(p)}>
                                {t("pur.del.button")}
                              </Button>
                            ) : null}
                          </div>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </SectionCard>

          <SectionCard icon="users" title={t("led.suppliers")} sub={`${snap.suppliers.length} · ${money(supTotal)}`}
            action={<Button size="xs" variant="outline" icon="plus" onClick={() => setEditSup("new")}>{t("common.add")}</Button>}>
            <div className="space-y-2">
              {snap.suppliers.map((s) => (
                <div key={s.id} className="rounded-2xl border border-ink-100 p-2.5 dark:border-white/[0.07]">
                  <div className="flex items-center gap-2">
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-indigo-50 text-lg dark:bg-indigo-500/15">🚚</span>
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5">
                        <span className="tnum shrink-0 rounded-md bg-ink-950 px-1.5 py-0.5 text-[10px] font-extrabold text-white dark:bg-white dark:text-ink-950">{s.code ?? "—"}</span>
                        <span className="truncate text-[12.5px] font-extrabold">{s.name}</span>
                      </p>
                      <p className="tnum truncate text-[10.5px] font-bold text-ink-400">{s.phone ?? "—"}{s.note ? ` · ${s.note}` : ""}</p>
                    </div>
                    <Badge tone={s.balance > 0 ? "rose" : s.balance < 0 ? "indigo" : "mint"}>{s.balance > 0 ? money(s.balance) : s.balance < 0 ? `${t("led.advance")} ${money(-s.balance)}` : t("led.noDebt")}</Badge>
                  </div>
                  {s.balance > 0 ? <Progress className="mt-2" value={Math.min(100, (s.balance / Math.max(1, supTotal)) * 100)} tone="rose" height={5} /> : null}
                  <div className="mt-2 flex gap-1.5">
                    <Button size="xs" variant="outline" icon="wallet" className="flex-1" onClick={() => setPayFor(s)}>{t("led.pay")}</Button>
                    <Button size="xs" variant="outline" icon="receipt" onClick={() => setStmtFor(s)}>{t("led.statement")}</Button>
                    <IconButton icon="edit" label={t("common.edit")} variant="outline" size={28} onClick={() => setEditSup(s)} />
                    {isOwner ? (
                      <IconButton icon="trash" label={t("common.delete")} variant="outline" size={28} className="hover:border-rose-400 hover:text-rose-600"
                        onClick={() => { if (confirm(`${t("common.confirmDelete")}\n${s.name}`)) { remove("suppliers", s.id, `حذف مورد: ${s.name}`); notify(t("common.delete"), "warn"); } }} />
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          </SectionCard>
        </div>
      </PageBody>

      {open ? <PurchaseBuilder startScan={open === "scan"} onClose={() => setOpen("")} /> : null}
      {delFor ? <DeletePurchaseModal purchase={delFor} onClose={() => setDelFor(null)} /> : null}
      {freeOpen ? <FreePurchaseModal onClose={() => setFreeOpen(false)} /> : null}

      {payFor ? (
        <PaymentModal type="supplier" id={payFor.id} name={payFor.name} balance={payFor.balance} onClose={() => setPayFor(null)}
          onSave={(amount, method, note) => { recordPayment({ partyType: "supplier", partyId: payFor.id, amount, method, note }); notify(t("led.recorded")); setPayFor(null); }} />
      ) : null}

      {stmtFor ? <StatementSheet type="supplier" id={stmtFor.id} name={stmtFor.name} onClose={() => setStmtFor(null)} /> : null}

      {editSup ? (
        <PartyEditor type="supplier" row={editSup === "new" ? undefined : editSup} onClose={() => setEditSup(null)}
          onSave={(d) => {
            upsert("suppliers", {
              id: editSup === "new" ? newPartyId("supplier") : editSup.id,
              shopId: snap.shop.id, name: d.name, code: d.code || null, phone: d.phone || null,
              // an edit keeps the balance as it is now (a payment may have arrived while the window was open)
              balance: editSup === "new" ? Number(d.opening || 0) : snap.suppliers.find((x) => x.id === editSup.id)?.balance ?? editSup.balance,
              note: d.note || null, createdAt: editSup === "new" ? new Date().toISOString() : editSup.createdAt,
            } as unknown as Record<string, unknown>, `${editSup === "new" ? "إضافة" : "تعديل"} مورد: ${d.name}`);
            notify(t("set.saved"));
            const wasNew = editSup === "new";
            setEditSup(null);
            if (wasNew) setOpen("new");
          }} />
      ) : null}
    </div>
  );
}

/** What deleting a purchase does, said before it is done (the owner only). */
function DeletePurchaseModal({ purchase: p, onClose }: { purchase: Purchase; onClose: () => void }) {
  const { t, money, num, date } = useI18n();
  const { snap, deletePurchase, notify } = useStore();
  const [reason, setReason] = useState("");
  if (!snap) return null;
  const items = snap.purchaseItems.filter((i) => i.purchaseId === p.id);
  const excess = sum2(snap.payments.filter((x) => x.partyType === "supplier" && x.partyId === p.supplierId
    && (x as { ref?: string | null }).ref === p.ref && (x.note ?? "").startsWith("فائض دفع")).map((x) => x.amount));
  const stockAfter = (productId: string, qty: number) => {
    const pr = snap.products.find((x) => x.id === productId);
    return pr ? Math.round((pr.stock - qty) * 1000) / 1000 : null;
  };
  const go = () => {
    const r = deletePurchase(p.id, reason);
    if (!r) { notify(t("pur.del.denied"), "err"); return; }
    notify(t("pur.del.done", { ref: r.ref }), r.negative.length ? "warn" : "ok");
    onClose();
  };
  return (
    <Modal open onClose={onClose} size="md" icon="trash" title={t("pur.del.title", { ref: p.ref })}
      sub={`${p.supplierName ?? "—"} · ${date(p.createdAt, "datetime")} · ${money(p.total)}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{t("common.cancel")}</Button>
          <Button variant="danger" icon="trash" onClick={go}>{t("pur.del.confirm")}</Button>
        </>
      }>
      <div className="space-y-3 text-[12.5px] font-bold">
        <p className="text-ink-600 dark:text-ink-200">{t("pur.del.intro")}</p>
        <div className="rounded-2xl border border-ink-100 p-2.5 dark:border-white/[0.07]">
          <p className="mb-1.5 text-[11px] font-extrabold text-ink-400">{t("pur.del.stock")}</p>
          <div className="space-y-1">
            {items.map((i) => {
              const after = isAdHoc(i.productId) ? null : stockAfter(i.productId, i.qty);
              const base = snap.products.find((x) => x.id === i.productId)?.baseUnit ?? i.unit;
              return (
                <div key={i.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="min-w-0 flex-1 truncate">{i.name}</span>
                  <span className="tnum text-rose-600">
                    −{num(i.displayQty, 3)} {unitSymbol(i.unit)}
                    {i.unit !== base ? <span className="text-[10.5px] text-ink-400"> (= {num(i.qty, 3)} {unitSymbol(base)})</span> : null}
                  </span>
                  {after !== null ? <span className={cx("tnum w-28 text-end text-[11px]", after < 0 ? "font-extrabold text-amber-600" : "text-ink-400")}>{t("pur.del.left", { x: `${num(after, 3)} ${unitSymbol(base)}` })}</span> : null}
                </div>
              );
            })}
          </div>
        </div>
        <ul className="space-y-1 rounded-2xl bg-ink-50 p-2.5 dark:bg-white/[0.03]">
          {p.paidCash > 0 ? <li>• {t("pur.del.cash", { x: money(p.paidCash) })}</li> : null}
          {p.paidBank > 0 ? <li>• {t("pur.del.bank", { x: money(p.paidBank) })}</li> : null}
          {p.paidCredit > 0 ? <li>• {t("pur.del.debt", { x: money(p.paidCredit), name: p.supplierName ?? "—" })}</li> : null}
          {excess > 0 ? <li>• {t("pur.del.excess", { x: money(excess) })}</li> : null}
          <li>• {t("pur.del.log")}</li>
        </ul>
        {items.some((i) => !isAdHoc(i.productId) && (stockAfter(i.productId, i.qty) ?? 0) < 0) ? (
          <p className="rounded-xl bg-amber-50 p-2.5 text-[11.5px] font-extrabold text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">{t("pur.del.negative")}</p>
        ) : null}
        <Field label={`${t("pur.del.reason")} (${t("common.optional")})`}>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t("pur.del.reasonPh")} />
        </Field>
      </div>
    </Modal>
  );
}

function Stat({ icon, label, value, hint, tone }: { icon: "truck" | "cash" | "book" | "percent"; label: string; value: string; hint: string; tone: "indigo" | "mint" | "rose" | "teal" }) {
  const tones: Record<string, string> = {
    indigo: "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300",
    mint: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300",
    rose: "bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300",
    teal: "bg-brand-50 text-brand-700 dark:bg-brand-500/10 dark:text-brand-300",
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

/**
 * What happens to the supplier's account: the part not paid becomes debt; what is paid ABOVE
 * the invoice is a payment on his old debt (before this, the extra was ignored).
 */
function PurchasePayBox({ total, supplier, cash, bank }: { total: number; supplier: Supplier | null; cash: string; bank: string }) {
  const { t, money } = useI18n();
  const paid = round2(Number(cash || 0) + Number(bank || 0));
  const credit = round2(Math.max(0, total - paid));
  const excess = round2(Math.max(0, paid - total));
  const before = supplier?.balance ?? 0;
  const after = round2(before + credit - excess);
  const needSupplier = !supplier && (credit > 0 || excess > 0);
  const tone = needSupplier ? "bg-amber-50 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200"
    : credit > 0 ? "bg-rose-50 text-rose-800 dark:bg-rose-500/10 dark:text-rose-200"
      : "bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200";
  return (
    <div className={cx("space-y-1 rounded-2xl p-3 text-[12px] font-extrabold", tone)}>
      {needSupplier ? <p>{t(excess > 0 ? "pur.needSupplierExcess" : "pur.needSupplierCredit")}</p>
        : credit > 0 ? <p>{t("led.remaining")} {t("led.debt")}: {money(credit)} → {supplier?.name ?? ""}</p>
          : excess > 0 ? <p>{t("pur.excessToDebt", { x: money(excess) })}</p>
            : <p>{t("pos.paid")} {money(paid)} · {t("led.noDebt")}</p>}
      {supplier && (credit > 0 || excess > 0) ? (
        <p className="tnum text-[11px] font-bold opacity-80">{t("pur.balanceMove", { from: money(before), to: money(after) })}{after < 0 ? ` · ${t("led.advance")}` : ""}</p>
      ) : null}
    </div>
  );
}

const purchaseBlocked = (total: number, supplier: Supplier | null, cash: string, bank: string) => {
  const paid = round2(Number(cash || 0) + Number(bank || 0));
  return !supplier && paid !== round2(total);
};

/** The "by amount" choice of a purchase line's unit list (not a unit id). */
const BY_AMOUNT = "@amount";
/** A number as typed back into a box: no trailing zeros, at most 6 decimals (0.045 per gram). */
const typed = (v: number, digits = 6) => (Number.isFinite(v) ? String(Number(v.toFixed(digits))) : "");

/**
 * One line of a purchase, in any unit the product is counted in, or by amount:
 *  • a unit: how many, the price of one, the line total — a typed total gives the price of one
 *    (1000 of top-up credit for 950 = 0.95 each), so the invoice's own figures can be copied;
 *  • by amount (weights, volumes, lengths): the money paid and the price of one base unit give the
 *    quantity (100 for dates at 32 the kg = 3.125 kg into stock).
 * What is typed stays as typed while the box is in use, so "2.5" and "0.95" can be written.
 */
function PurchaseLineRow({ line: l, product: p, onChange }: { line: CartLine; product?: Product; onChange: (next: CartLine) => void }) {
  const { t, num, money, dir } = useI18n();
  const arrow = dir === "rtl" ? "←" : "→";
  const [edit, setEdit] = useState<{ field: string; text: string } | null>(null);
  const amountMode = Boolean(l.byAmount);
  const canAmount = Boolean(p) && isMeasured(p!) && !isMoney(p!);
  const total = lineTotal(l);
  const baseQty = lineBaseQty(l);
  const show = (field: string, v: number, digits = 6) => (edit?.field === field ? edit.text : typed(v, digits));
  const box = (field: string, v: number, label: string, apply: (n: number) => CartLine, digits = 6) => (
    <label className="block min-w-0">
      <span className="block truncate text-[9.5px] font-extrabold text-ink-400">{label}</span>
      <Input className="tnum h-8 px-2 text-[11px] font-extrabold" value={show(field, v, digits)} inputMode="decimal" aria-label={label}
        onFocus={() => setEdit({ field, text: typed(v, digits) })}
        onBlur={() => setEdit(null)}
        onChange={(e) => {
          const text = decimalInput(e.target.value);
          setEdit({ field, text });
          onChange(apply(Number(text || 0)));
        }} />
    </label>
  );
  // another unit says the same goods for the same money: 2 cartons of 5 kg at 160 = 10 kg at 32
  const pickUnit = (u: string) => {
    if (!p) return;
    const perBase = (l.factor > 0 ? l.price / l.factor : l.price) || costFor(p, p.baseUnit);
    if (u === BY_AMOUNT) {
      const amount = round2(total);
      onChange({ ...l, unit: p.baseUnit, factor: 1, price: round6(perBase), byAmount: true, amount: amount > 0 ? amount : null, displayQty: qtyForAmount(amount, perBase) });
      return;
    }
    const f = factorFor(p, u);
    const q = baseQty > 0 ? baseQty / f : 0;
    // less than one carton of a counted product on the line: one carton (the quantity is typed next)
    const displayQty = q > 0 && (q >= 1 || isMeasured(p)) ? round3(q) : 1;
    const same = Math.abs(displayQty * f - baseQty) < 1e-9;
    onChange({
      ...l, unit: u, factor: f, price: round6(perBase * f), byAmount: false, displayQty,
      amount: same && l.amount != null && l.amount > 0 ? l.amount : null,
    });
  };
  return (
    <>
      <div className="mt-1.5 grid grid-cols-4 gap-1.5">
        <label className="block min-w-0">
          <span className="block truncate text-[9.5px] font-extrabold text-ink-400">{t("pur.line.unit")}</span>
          <Select className="h-8 px-1.5 text-[11px]" value={amountMode ? BY_AMOUNT : l.unit} disabled={!p} onChange={(e) => pickUnit(e.target.value)}>
            {(p ? unitOptions(p) : [l.unit]).map((u) => <option key={u} value={u}>{unitSymbol(u)}</option>)}
            {canAmount ? <option value={BY_AMOUNT}>{t("pur.line.byAmount")}</option> : null}
          </Select>
        </label>
        {amountMode ? (
          <>
            {box("amount", l.amount ?? 0, t("pur.line.paid"), (n) => ({ ...l, amount: n > 0 ? round2(n) : null, displayQty: qtyForAmount(n, l.price) }), 2)}
            {box("price", l.price, t("pur.line.priceOf", { u: unitSymbol(l.unit) }), (n) => ({ ...l, price: round6(n), displayQty: qtyForAmount(l.amount ?? 0, n) }))}
            <div className="min-w-0">
              <span className="block truncate text-[9.5px] font-extrabold text-ink-400">{t("pur.line.qtyGot")}</span>
              <p className="tnum flex h-8 items-center truncate rounded-lg bg-ink-50 px-2 text-[11px] font-extrabold dark:bg-white/5">{num(l.displayQty, 3)} {unitSymbol(l.unit)}</p>
            </div>
          </>
        ) : (
          <>
            {box("qty", l.displayQty, t("pos.qty"), (n) => ({ ...l, displayQty: round3(n), amount: null }), 3)}
            {box("price", l.price, t("pur.line.priceOf", { u: unitSymbol(l.unit) }), (n) => ({ ...l, price: round6(n), amount: null }))}
            {box("total", total, t("pur.line.total"), (n) => {
              const qty = l.displayQty > 0 ? l.displayQty : 1;
              return { ...l, displayQty: qty, amount: n > 0 ? round2(n) : null, price: n > 0 ? round6(n / qty) : 0 };
            }, 2)}
          </>
        )}
      </div>
      {p ? (
        <p className="tnum mt-1 text-[10px] font-bold text-ink-400">
          {l.unit !== p.baseUnit ? `= ${num(baseQty, 3)} ${unitSymbol(p.baseUnit)} · ` : ""}
          {t("inv.stock")} {num(p.stock, 3)} {arrow} {num(round3(p.stock + baseQty), 3)} {unitSymbol(p.baseUnit)}
          {baseQty > 0 && total > 0 && l.unit !== p.baseUnit ? ` · ${money(round6(total / baseQty))} / ${unitSymbol(p.baseUnit)}` : ""}
        </p>
      ) : null}
    </>
  );
}

function PurchaseBuilder({ onClose, startScan }: { onClose: () => void; startScan?: boolean }) {
  const { t, money, num, lang } = useI18n();
  const { snap, recordPurchase, openProduct, notify, upsert, isOwner, can } = useStore();
  const [freeLineOpen, setFreeLineOpen] = useState(false);
  const [supplierId, setSupplierId] = useState(snap?.suppliers[0]?.id ?? "");
  const [lines, setLines] = useState<CartLine[]>([]);
  const [q, setQ] = useState("");
  const [discount, setDiscount] = useState("0");
  const [paidCash, setPaidCash] = useState("");
  const [paidBank, setPaidBank] = useState("");
  const [note, setNote] = useState("");
  const [supplierRef, setSupplierRef] = useState("");
  const [invoiceDate, setInvoiceDate] = useState("");
  const [scanOpen, setScanOpen] = useState(Boolean(startScan));
  /** the invoice's department: "" not chosen yet, MIXED_DEPARTMENTS, or a department id */
  const [dept, setDept] = useState("");
  const deptName = useDepartmentName();
  const freeRef = useRef<HTMLInputElement>(null);
  const [freeAmount, setFreeAmount] = useState("");
  const [freeMargin, setFreeMargin] = useState<number>(snap?.shop.defaultMargin ?? 15);

  /** Open amount inside a draft purchase — creates/reuses a REAL item, own line each time. */
  const addFreeLine = useCallback((amount: number, unit = "piece", qty = 1, name?: string, marginPct?: number) => {
    const m = marginPct ?? freeMargin;
    const p = openProduct({
      name: name?.trim() || t("free.purchaseDefault"), unit,
      costPrice: amount, sellPrice: sellFromMargin(amount, m), kind: "purchase",
    });
    if (!p) return;
    setLines((ls) => [...ls, { ...lineFrom(p, { unit, qty, price: amount }), noMerge: true, free: true, categoryId: startDepartment(p, dept) }]);
    notify(`${money(amount * qty)} · ${t("free.sellComputed")} ${money(sellFromMargin(amount, m))}`);
  }, [openProduct, t, money, notify, freeMargin, dept]);

  /** Enter = add the amount as a new purchase line, clear, stay on the next line. */
  const submitFreeLine = useCallback(() => {
    const raw = freeAmount.trim();
    if (!raw) return;
    const m = raw.match(/^(\d+(?:[.,]\d+)?)\s*[*xX×]\s*(\d+(?:[.,]\d+)?)$/);
    const qty = m ? Number(m[1].replace(",", ".")) : 1;
    const price = Number((m ? m[2] : raw).replace(",", "."));
    if (!(price > 0) || !(qty > 0)) { notify(t("free.price"), "warn"); return; }
    addFreeLine(price, "piece", qty);
    setFreeAmount("");
    requestAnimationFrame(() => freeRef.current?.focus());
  }, [freeAmount, addFreeLine, notify, t]);

  if (!snap) return null;
  const supplier = snap.suppliers.find((s) => s.id === supplierId) ?? null;
  const totals = cartTotals(lines, Number(discount || 0), false, false, 0);
  const blocked = purchaseBlocked(totals.total, supplier, paidCash, paidBank);

  const results = snap.products.filter((p) => {
    const qq = q.trim().toLowerCase();
    return !qq || p.name.toLowerCase().includes(qq) || (p.barcode ?? "").includes(qq) || (p.code ?? "").toLowerCase().includes(qq);
  }).slice(0, 8);

  const freeLines = lines.filter((l) => l.free);
  /** the department a line goes to: chosen on the line or by the invoice, else its product's own */
  const lineDept = (l: CartLine) => (l.categoryId !== undefined ? l.categoryId : snap.products.find((x) => x.id === l.productId)?.categoryId ?? null);
  const derived = invoiceDepartment(lines.map(lineDept));
  // the department is asked when the app cannot know it: open amounts, new items, products without one
  const needDept = Boolean(snap.categories.some((c) => isRealDepartment(c.id))) && lines.some((l) => !isRealDepartment(lineDept(l)));
  const deptMissing = needDept && !dept;
  const pickDept = (d: string) => {
    setDept(d);
    // lines whose product has no department of its own follow the invoice
    setLines((ls) => ls.map((l) => {
      const p = snap.products.find((x) => x.id === l.productId);
      if (isRealDepartment(p?.categoryId)) return l;
      return { ...l, categoryId: isRealDepartment(d) ? d : d === MIXED_DEPARTMENTS ? l.categoryId : undefined };
    }));
  };

  const addProduct = (p: Product) => {
    const unit = p.conversions[0]?.unit ?? p.baseUnit;
    setLines((l) => [...l, { ...lineFrom(p, { unit, qty: 1, price: costFor(p, unit) }), categoryId: startDepartment(p, dept) }]);
    setQ("");
  };

  /**
   * Smart lines: a new product goes into the catalogue at once (with its pack and prices), a known one
   * gets the pack and selling prices the line says; then each becomes a purchase line at its cost.
   */
  const addSmart = (plans: SmartPlan[]) => {
    const made: CartLine[] = [];
    const at = new Date().toISOString();
    let created = 0;
    // a seller who may not edit the catalogue adds new goods as open items (no packs), like the invoice photo does
    const mayEdit = isOwner || can("canManageStock");
    for (const plan of plans) {
      let p = plan.product;
      if (!p && !mayEdit) {
        const o = openProduct({ name: plan.name, unit: plan.baseUnit, costPrice: plan.costPrice ?? 0, sellPrice: plan.sellPrice ?? sellFromMargin(plan.costPrice ?? 0, freeMargin), kind: "purchase" });
        if (!o) continue;
        made.push({
          ...lineFrom(o, { unit: o.baseUnit, qty: Math.round(plan.qty * plan.factor * 1000) / 1000, price: plan.costPrice ?? 0 }),
          ...(plan.total !== null && plan.total > 0 ? { amount: plan.total, byAmount: plan.paidBy } : {}),
          noMerge: true, free: true, categoryId: startDepartment(o, dept),
        });
        created++;
        continue;
      }
      if (!p) {
        p = newProductFrom(plan, { id: uid("prd"), shopId: snap.shop.id, at, categoryId: isRealDepartment(dept) ? dept : null, marginPct: freeMargin });
        upsert("products", p as unknown as Record<string, unknown>, `منتج جديد بالسطر الذكي: ${p.name}`);
        created++;
      } else {
        const ch = mayEdit ? productChanges(plan) : null;
        if (ch) {
          upsert("products", { id: p.id, ...ch } as Record<string, unknown>, `تحديث ${p.name} بالسطر الذكي`);
          p = { ...p, ...ch } as Product;
        }
      }
      const price = plan.linePrice ?? costFor(p, plan.lineUnit);
      // the money the line said ("بقيمة 100", "المجموع 320") is what the line is worth, to the cent
      const money = plan.total !== null && plan.total > 0 ? { amount: plan.total, byAmount: plan.paidBy } : {};
      // a pack the product does not have (not added): the line is counted in its base unit
      if (Math.abs(factorFor(p, plan.lineUnit) - plan.factor) > 1e-9) {
        made.push({ ...lineFrom(p, { unit: p.baseUnit, qty: Math.round(plan.qty * plan.factor * 1000) / 1000, price: plan.factor > 0 ? price / plan.factor : price }), ...money, categoryId: startDepartment(p, dept) });
        continue;
      }
      made.push({ ...lineFrom(p, { unit: plan.lineUnit, qty: plan.qty, price }), ...money, categoryId: startDepartment(p, dept) });
    }
    setLines((ls) => [...ls, ...made]);
    notify(created ? t("sl.addedNew", { n: made.length, c: created }) : t("sl.added", { n: made.length }));
  };

  /** Lines read from the supplier's invoice photo (after the review screen). */
  const applyScan = (r: ScanApplied) => {
    if (r.supplierId) setSupplierId(r.supplierId);
    if (r.supplierRef) setSupplierRef(r.supplierRef);
    if (r.invoiceDate) setInvoiceDate(r.invoiceDate);
    if (r.discount > 0) setDiscount(String(r.discount));
    const made: CartLine[] = [];
    for (const l of r.lines) {
      if (l.productId) {
        const p = snap.products.find((x) => x.id === l.productId);
        if (!p) continue;
        made.push({ ...lineFrom(p, { unit: l.unit && unitOptions(p).includes(l.unit) ? l.unit : p.baseUnit, qty: l.qty, price: l.unitPrice }), categoryId: startDepartment(p, dept) });
      } else {
        const p = openProduct({ name: l.name, unit: "piece", costPrice: l.unitPrice, sellPrice: sellFromMargin(l.unitPrice, freeMargin), kind: "purchase" });
        if (p) made.push({ ...lineFrom(p, { unit: "piece", qty: l.qty, price: l.unitPrice }), noMerge: true, free: true, categoryId: startDepartment(p, dept) });
      }
    }
    setLines((ls) => [...ls, ...made]);
    notify(t("scan.filled", { n: made.length }));
  };

  const save = () => {
    if (!lines.length) { notify(t("pur.items"), "warn"); return; }
    if (deptMissing) { notify(t("dept.pickFirst"), "warn"); return; }
    if (blocked) { notify(t("pur.needSupplierCredit"), "warn"); return; }
    const res = recordPurchase({
      lines, discount: Number(discount || 0), supplierId: supplier?.id ?? null, supplierName: supplier?.name ?? null,
      note, paidCash: Number(paidCash || 0), paidBank: Number(paidBank || 0), supplierRef, invoiceDate: invoiceDate || null,
    });
    if (res) {
      notify(`${t("pur.stockUpdated")} · ${res.ref}${res.excess > 0 ? ` · ${t("pur.excessShort", { x: money(res.excess) })}` : ""}`);
      onClose();
    } else notify(t("pur.needSupplierCredit"), "warn");
  };

  return (
    <Modal open onClose={onClose} size="xl" icon="truck" title={t("pur.new")} sub={`${t("pur.supplier")}: ${supplier?.name ?? "—"} · ${t("pur.stockUpdated")}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{t("common.cancel")}</Button>
          <Button icon="check" size="lg" onClick={save} disabled={!lines.length || blocked || deptMissing}>
            {t("pur.receive")} · {money(totals.total)}
          </Button>
        </>
      }>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-3">
          <SmartLineBox context="purchase" products={snap.products} onAdd={addSmart} multi />
          <Button variant="outline" block icon="camera" onClick={() => setScanOpen(true)}>{t("scan.button")}</Button>
          {scanOpen ? <InvoiceScan onClose={() => setScanOpen(false)} onApply={(r) => { applyScan(r); setScanOpen(false); }} /> : null}
          <Field label={t("pur.supplier")}>
            <Select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
              <option value="">{t("common.none")}</option>
              {snap.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name} — {s.balance < 0 ? `${t("led.advance")} ${money(-s.balance)}` : `${t("led.debt")} ${money(s.balance)}`}</option>)}
            </Select>
          </Field>
          <Field label={t("dept.ofInvoice")}
            hint={deptMissing ? <span className="text-amber-700 dark:text-amber-300">{t("dept.pickFirst")}</span>
              : dept === MIXED_DEPARTMENTS ? t("dept.mixedHint")
                : isRealDepartment(dept) ? t("dept.oneHint", { name: deptName(dept) })
                  : lines.length && derived ? t("dept.derived", { name: deptName(derived) }) : t("dept.pickHint")}>
            <DepartmentSelect value={dept} onChange={pickDept} mixed placeholder={`— ${t("dept.choose")} —`}
              className={cx(deptMissing && "border-amber-400 ring-4 ring-amber-400/20")} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label={`${t("scan.invoiceNo")} (${t("common.optional")})`}>
              <Input value={supplierRef} onChange={(e) => setSupplierRef(e.target.value)} placeholder="F-4512" />
            </Field>
            <Field label={`${t("scan.invoiceDate")} (${t("common.optional")})`}>
              <Input type="date" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} />
            </Field>
          </div>
          <Field label={t("common.product")}>
            <SearchInput value={q} onChange={setQ} placeholder={t("pos.search")} onEnter={() => results[0] && addProduct(results[0])} />
          </Field>

          {/* ── open amount: price only · Enter = next line ── */}
          <div className="rounded-2xl border border-dashed border-gold-500/70 bg-gold-400/[0.09] px-2 py-2">
            <div className="flex items-center gap-1.5">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-gold-500 to-amber-300 text-ink-900 shadow-sm">
                <Icon name="cash" size={18} />
              </span>
              <input
                ref={freeRef}
                value={freeAmount}
                onChange={(e) => setFreeAmount(e.target.value.replace(/[^\d.,*xX× ]/g, ""))}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); submitFreeLine(); } }}
                inputMode="decimal"
                placeholder={t("free.quickHint")}
                className="tnum h-11 min-w-0 flex-1 rounded-xl border border-gold-500/50 bg-white px-3 text-lg font-extrabold outline-none transition focus:border-gold-500 focus:ring-4 focus:ring-gold-500/15 dark:bg-ink-900 dark:text-white"
              />
              <Button size="md" variant="gold" icon="plus" onClick={submitFreeLine}>{t("common.add")}</Button>
              <IconButton icon="more" label={t("free.details")} variant="outline" size={40} onClick={() => setFreeLineOpen(true)} />
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <span className="flex items-center gap-1 text-[10px] font-extrabold text-ink-500 dark:text-ink-300">
                <Icon name="percent" size={11} /> {t("free.margin")}:
              </span>
              {MARGIN_PRESETS.map((m) => (
                <button key={m} onClick={() => setFreeMargin(m)}
                  className={cx("tnum rounded-lg border px-2 py-1 text-[10.5px] font-extrabold transition",
                    freeMargin === m ? "border-mint-500 bg-mint-500 text-white shadow-sm" : "border-ink-200 bg-white text-ink-600 hover:border-mint-400 dark:border-white/10 dark:bg-ink-900 dark:text-ink-200")}>
                  {num(m, 1)}%
                </button>
              ))}
              {Number(decimalInput(freeAmount)) > 0 ? (
                <span className="tnum ms-auto text-[10.5px] font-extrabold text-brand-700 dark:text-brand-300">
                  {t("free.sellComputed")}: {money(sellFromMargin(Number(decimalInput(freeAmount)) || 0, freeMargin))}
                </span>
              ) : null}
            </div>

            {freeLines.length ? (
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] font-extrabold text-ink-400">{t("free.lines")}:</span>
                {freeLines.map((l) => (
                  <span key={l.id} className="tnum inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-[11px] font-extrabold shadow-sm dark:bg-ink-900">
                    {num(l.displayQty, 2)} × {money(l.price)} = {money(lineTotal(l))}
                    <button onClick={() => setLines((ls) => ls.filter((x) => x.id !== l.id))} className="text-ink-300 transition hover:text-rose-600"><Icon name="x" size={11} /></button>
                  </span>
                ))}
                <span className="tnum ms-auto text-[11.5px] font-extrabold text-gold-500">
                  {money(sum2(freeLines.map(lineTotal)))}
                </span>
              </div>
            ) : (
              <p className="mt-1 px-1 text-[10px] font-bold text-ink-400">{t("free.enterNext")} · {t("free.qtyTimes")}</p>
            )}
          </div>
          {freeLineOpen ? (
            <FreePurchaseModal onClose={() => setFreeLineOpen(false)} onAddLine={(l) => {
              setLines((ls) => [...ls, { ...l, noMerge: true, free: true, categoryId: startDepartment(snap.products.find((x) => x.id === l.productId), dept) }]);
              setFreeLineOpen(false);
            }} />
          ) : null}

          {q ? (
            <Card className="divide-y divide-ink-100 dark:divide-white/[0.06]">
              {results.length === 0 ? <EmptyState icon="search" title={t("pos.noResults")} /> : null}
              {results.map((p) => (
                <button key={p.id} onClick={() => addProduct(p)} className="flex w-full items-center gap-2 px-3 py-2 text-start transition hover:bg-brand-50/60 dark:hover:bg-white/[0.04]">
                  <span className="text-lg">{p.emoji}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12.5px] font-extrabold">{p.name}</span>
                    <span className="tnum block text-[10.5px] font-bold text-ink-400">{t("inv.stock")} {num(p.stock, 2)} {unitSymbol(p.baseUnit)} · {t("inv.cost")} {money(p.costPrice)}</span>
                  </span>
                  <Icon name="plus" size={15} className="text-brand-600" />
                </button>
              ))}
            </Card>
          ) : (
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {snap.products.slice(0, 12).map((p) => (
                <button key={p.id} onClick={() => addProduct(p)} className="flex items-center gap-1.5 rounded-xl border border-ink-200 p-2 text-start transition hover:border-brand-400 dark:border-white/10">
                  <span className="text-base">{p.emoji}</span>
                  <span className="min-w-0 truncate text-[11px] font-extrabold">{p.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-3">
          <Card className="max-h-72 overflow-y-auto">
            {lines.length === 0 ? <EmptyState icon="truck" title={t("pos.empty")} hint={t("pur.items")} /> : (
              <ul className="divide-y divide-ink-100 dark:divide-white/[0.06]">
                {lines.map((l) => {
                  const p = snap.products.find((x) => x.id === l.productId);
                  return (
                    <li key={l.id} className="p-2">
                      <div className="flex items-center gap-2">
                        <span className="text-lg">{l.emoji}</span>
                        <span className="min-w-0 flex-1 truncate text-[12px] font-extrabold">{l.name}</span>
                        <span className="tnum text-[12px] font-extrabold">{money(lineTotal(l))}</span>
                        <IconButton icon="x" label={t("common.delete")} variant="ghost" size={26} onClick={() => setLines((ls) => ls.filter((x) => x.id !== l.id))} />
                      </div>
                      <PurchaseLineRow line={l} product={p}
                        onChange={(next) => setLines((ls) => ls.map((x) => (x.id === l.id ? next : x)))} />
                      {dept === MIXED_DEPARTMENTS ? (
                        <div className="mt-1.5 flex items-center gap-1.5">
                          <span className="shrink-0 text-[10px] font-extrabold text-ink-500 dark:text-ink-300">{t("inv.category")}</span>
                          <DepartmentSelect size="sm" className="min-w-0 flex-1" value={lineDept(l) ?? ""} none
                            onChange={(id) => setLines((ls) => ls.map((x) => (x.id === l.id ? { ...x, categoryId: id || null } : x)))} />
                        </div>
                      ) : (
                        <span className={cx("mt-1 inline-flex rounded-md px-1.5 py-0.5 text-[10px] font-extrabold",
                          isRealDepartment(dept) && lineDept(l) !== dept ? "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200" : "bg-ink-100 text-ink-600 dark:bg-white/10 dark:text-ink-200")}>
                          {deptName(lineDept(l))}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <div className="grid grid-cols-2 gap-2">
            <Field label={t("pos.discount")}><Input value={discount} inputMode="decimal" onChange={(e) => setDiscount(decimalInput(e.target.value))} className="tnum font-extrabold" /></Field>
            <Field label={t("pur.total")}><Input value={money(totals.total)} readOnly className="tnum bg-ink-50 font-extrabold dark:bg-white/5" /></Field>
            <Field label={t("pos.cash")}><Input value={paidCash} inputMode="decimal" onChange={(e) => setPaidCash(decimalInput(e.target.value))} className="tnum font-extrabold" /></Field>
            <Field label={t("led.bank")}><Input value={paidBank} inputMode="decimal" onChange={(e) => setPaidBank(decimalInput(e.target.value))} className="tnum font-extrabold" /></Field>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Button size="xs" variant="outline" onClick={() => { setPaidCash(totals.total.toFixed(2)); setPaidBank("0"); }}>{t("pos.payCash")} 100%</Button>
            <Button size="xs" variant="outline" onClick={() => { setPaidCash("0"); setPaidBank("0"); }}>{t("pur.onCredit")} 100%</Button>
            <Button size="xs" variant="outline" onClick={() => { setPaidCash(round2(totals.total / 2).toFixed(2)); setPaidBank("0"); }}>50 / 50</Button>
            {supplier && supplier.balance > 0 ? (
              <Button size="xs" variant="outline" onClick={() => { setPaidCash(round2(totals.total + supplier.balance).toFixed(2)); setPaidBank("0"); }}>{t("pur.payAll")}</Button>
            ) : null}
          </div>
          <PurchasePayBox total={totals.total} supplier={supplier} cash={paidCash} bank={paidBank} />
          <Field label={`${t("pos.note")} (${t("common.optional")})`}>
            <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder={lang === "ar" ? "ملاحظة" : "Note"} />
          </Field>
        </div>
      </div>
    </Modal>
  );
}

/**
 * Open amount for purchases. With `onAddLine` it feeds a draft purchase invoice;
 * without it, it records a complete purchase on the spot (supplier + cash/bank/credit).
 * Either way it creates/reuses a REAL catalogue item so stock, cost, capital, supplier
 * debt, staff purchase stats and every report are affected exactly like a normal product.
 */
function FreePurchaseModal({ onClose, onAddLine }: { onClose: () => void; onAddLine?: (l: CartLine) => void }) {
  const { t, money, num, unitName } = useI18n();
  const { snap, recordPurchase, openProduct, notify } = useStore();
  const [margin, setMargin] = useState<number>(snap?.shop.defaultMargin ?? 15);
  const [supplierId, setSupplierId] = useState(snap?.suppliers[0]?.id ?? "");
  const [desc, setDesc] = useState("");
  const [price, setPrice] = useState("");
  const [qty, setQty] = useState("1");
  const [family, setFamily] = useState("count");
  const [unit, setUnit] = useState("unit_service");
  const [paidCash, setPaidCash] = useState("");
  const [paidBank, setPaidBank] = useState("");
  const [dept, setDept] = useState("");
  if (!snap) return null;

  const q = Number(qty || 0);
  const p = Number(price || 0);
  const total = round2(q * p);
  const paid = round2(Number(paidCash || 0) + Number(paidBank || 0));
  const credit = round2(Math.max(0, total - paid));
  const supplier = snap.suppliers.find((s) => s.id === supplierId) ?? null;
  const blocked = !onAddLine && purchaseBlocked(total, supplier, paidCash, paidBank);

  const build = () => {
    const prod = openProduct({
      name: desc.trim() || t("free.purchaseDefault"), unit,
      costPrice: p, sellPrice: sellFromMargin(p, margin), kind: "purchase",
    });
    if (!prod) return null;
    return { ...lineFrom(prod, { unit, qty: q, price: p }), categoryId: startDepartment(prod, dept) };
  };

  const submit = () => {
    if (total <= 0) { notify(t("free.price"), "warn"); return; }
    if (blocked) { notify(t("pur.needSupplierCredit"), "warn"); return; }
    const line = build();
    if (!line) return;
    if (onAddLine) { onAddLine(line); onClose(); return; }
    const res = recordPurchase({
      lines: [line], discount: 0, supplierId: supplier?.id ?? null, supplierName: supplier?.name ?? null,
      note: desc || t("free.purchase"), paidCash: Number(paidCash || 0), paidBank: Number(paidBank || 0),
    });
    if (res) { notify(`${t("free.created")} · ${res.ref} · ${money(res.total)}`); onClose(); }
  };

  return (
    <Modal open onClose={onClose} size="md" icon="cash" title={t("free.purchase")} sub={t("free.sub")}
      footer={<Button block size="lg" icon="check" disabled={total <= 0 || blocked} onClick={submit}>{onAddLine ? t("common.add") : t("pur.receive")} · {money(total)}</Button>}>
      <div className="space-y-3">
        <div className="rounded-2xl bg-ink-950 p-3 text-white dark:bg-white dark:text-ink-950">
          <div className="flex items-end justify-between gap-3">
            <div>
              <p className="text-[10.5px] font-extrabold uppercase opacity-70">{t("free.total")}</p>
              <p className="tnum text-3xl font-extrabold">{money(total)}</p>
            </div>
            {!onAddLine ? (
              <div className="text-end">
                <p className="text-[10.5px] font-extrabold uppercase opacity-70">{t("led.remaining")}</p>
                <p className="tnum text-lg font-extrabold">{money(credit)}</p>
              </div>
            ) : null}
          </div>
          <p className="tnum mt-1 text-[10.5px] font-bold opacity-75">{num(q, 3)} {unitSymbol(unit)} × {money(p)} · {t("inv.stock")} +{num(q, 3)}</p>
        </div>

        <div className="rounded-2xl border border-ink-100 p-3 dark:border-white/10">
          <p className="mb-2 flex items-center gap-1.5 text-xs font-extrabold text-ink-700 dark:text-ink-100">
            <Icon name="scale" size={14} /> {t("free.chooseUnit")}
            <span className="ms-auto text-[10px] font-bold text-ink-400">{t("free.allUnits")}</span>
          </p>
          <div className="mb-2 flex flex-wrap gap-1.5">
            {FAMILIES.map((f) => (
              <button key={f.id} onClick={() => { setFamily(f.id); const first = UNITS.find((u) => u.family === f.id); if (first) setUnit(first.id); }}
                className={cx("rounded-lg border px-2.5 py-1.5 text-[11px] font-extrabold transition", family === f.id ? "border-brand-500 bg-brand-500 text-white" : "border-ink-200 text-ink-600 hover:border-brand-400 dark:border-white/10 dark:text-ink-200")}>
                {f.n[typeof document !== "undefined" ? document.documentElement.lang.slice(0, 2) : "en"] ?? f.n.en}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {UNITS.filter((u) => u.family === family).map((u) => (
              <button key={u.id} onClick={() => setUnit(u.id)}
                className={cx("flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-extrabold transition", unit === u.id ? "border-gold-500 bg-gold-400/25 text-ink-900 dark:text-white" : "border-ink-200 text-ink-600 hover:border-gold-400 dark:border-white/10 dark:text-ink-200")}>
                <span className="tnum">{u.symbol}</span><span className="hidden sm:inline">{unitName(u.id)}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          <Field label={`${t("free.unitPrice")} / ${unitSymbol(unit)}`} required>
            <Input value={price} inputMode="decimal" onChange={(e) => setPrice(decimalInput(e.target.value))} className="tnum text-center text-xl font-extrabold" autoFocus />
          </Field>
          <Field label={`${t("free.qty")} (${unitSymbol(unit)})`}>
            <Input value={qty} inputMode="decimal" onChange={(e) => setQty(decimalInput(e.target.value))} className="tnum text-center text-xl font-extrabold" />
          </Field>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-ink-100 p-2 dark:border-white/10">
          <span className="flex items-center gap-1 text-[10.5px] font-extrabold text-ink-500 dark:text-ink-300"><Icon name="percent" size={11} /> {t("free.margin")}:</span>
          {MARGIN_PRESETS.map((m) => (
            <button key={m} onClick={() => setMargin(m)}
              className={cx("tnum rounded-lg border px-2 py-1 text-[10.5px] font-extrabold transition", margin === m ? "border-mint-500 bg-mint-500 text-white" : "border-ink-200 text-ink-600 hover:border-mint-400 dark:border-white/10 dark:text-ink-200")}>
              {num(m, 1)}%
            </button>
          ))}
          <span className="tnum ms-auto text-[10.5px] font-extrabold text-brand-700 dark:text-brand-300">
            {t("free.sellComputed")}: {money(sellFromMargin(p, margin))}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10.5px] font-extrabold text-ink-400">{t("free.presets")}:</span>
          {[10, 50, 100, 200, 500, 1000, 2000].map((v) => (
            <button key={v} onClick={() => setPrice(String(v))} className="tnum rounded-lg border border-ink-200 px-2.5 py-1 text-[11px] font-extrabold transition hover:border-brand-500 hover:bg-brand-50 dark:border-white/10">{money(v)}</button>
          ))}
        </div>

        <Field label={`${t("free.desc")} (${t("common.optional")})`}>
          <Input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder={t("free.purchaseDefault")} />
        </Field>

        {!onAddLine ? (
          <div className="space-y-2 rounded-2xl border border-ink-100 p-3 dark:border-white/10">
            <Field label={t("dept.ofInvoice")} hint={t("dept.freeHint")}>
              <DepartmentSelect value={dept} onChange={setDept} placeholder={t("dept.open")} />
            </Field>
            <Field label={`${t("pur.supplier")} (${t("common.optional")})`}>
              <Select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                <option value="">{t("common.none")}</option>
                {snap.suppliers.map((sp) => <option key={sp.id} value={sp.id}>{sp.code ?? ""} — {sp.name} · {sp.balance < 0 ? `${t("led.advance")} ${money(-sp.balance)}` : `${t("led.debt")} ${money(sp.balance)}`}</option>)}
              </Select>
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label={t("pos.cash")}><Input value={paidCash} inputMode="decimal" placeholder="0" onChange={(e) => setPaidCash(decimalInput(e.target.value))} className="tnum font-extrabold" /></Field>
              <Field label={t("led.bank")}><Input value={paidBank} inputMode="decimal" placeholder="0" onChange={(e) => setPaidBank(decimalInput(e.target.value))} className="tnum font-extrabold" /></Field>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <Button size="xs" variant="outline" onClick={() => { setPaidCash(total.toFixed(2)); setPaidBank("0"); }}>{t("pos.payCash")} 100%</Button>
              <Button size="xs" variant="outline" onClick={() => { setPaidCash("0"); setPaidBank("0"); }}>{t("pur.onCredit")} 100%</Button>
              <Button size="xs" variant="outline" onClick={() => { setPaidCash("0"); setPaidBank(total.toFixed(2)); }}>{t("led.bank")} 100%</Button>
            </div>
            <PurchasePayBox total={total} supplier={supplier} cash={paidCash} bank={paidBank} />
          </div>
        ) : null}

        <Keypad onKey={(k) => setPrice((v) => (k === "." && v.includes(".") ? v : (v + k).slice(0, 10)))} onBack={() => setPrice((v) => v.slice(0, -1))} />

        <p className="flex items-start gap-2 rounded-xl bg-emerald-50 p-2.5 text-[11px] font-extrabold text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200">
          <Icon name="box" size={14} className="mt-0.5 shrink-0" />
          <span>{t("free.affects")} — {t("free.category")}</span>
        </p>
      </div>
    </Modal>
  );
}
