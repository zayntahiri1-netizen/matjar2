"use client";

import { decimalInput, round2 } from "@/lib/money";
import React, { useState } from "react";
import { useI18n } from "@/lib/i18n";
import { useStore, uid } from "@/lib/store";
import { Badge, Button, Field, Icon, IconButton, Input, Modal, Sheet, TD, TH, TableWrap, Textarea, cx } from "./ui";
import { ageingFor, partyTotals, statementFor, toCSV } from "@/lib/metrics";
import { download, shareText } from "@/lib/download";
import type { Customer, Supplier } from "@/lib/types";
import { printNow } from "@/lib/print";

export type PartyType = "customer" | "supplier";

/** Collect from a customer / pay a supplier — cash, bank or outside the shop. */
export function PaymentModal({ type, id, name, balance, onClose, onSave }: {
  type: PartyType; id: string; name: string; balance: number; onClose: () => void;
  onSave: (amount: number, method: "cash" | "bank" | "outside", note: string) => void;
}) {
  const { t, money, num } = useI18n();
  const owed = Math.max(0, balance);
  const [amount, setAmount] = useState(owed.toFixed(2));
  const [method, setMethod] = useState<"cash" | "bank" | "outside">("cash");
  const [note, setNote] = useState("");
  const v = Number(amount || 0);
  // what the account shows afterwards; below zero = an advance (kept, never lost)
  const after = round2(balance - v);
  return (
    <Modal open onClose={onClose} size="sm" icon={type === "customer" ? "cash" : "wallet"}
      title={type === "customer" ? t("led.collect") : t("led.pay")} sub={`${name} · ${balance < 0 ? t("led.advance") : t("led.balance")} ${money(Math.abs(balance))}`}
      footer={
        <Button block size="lg" icon="check" disabled={v <= 0} onClick={() => onSave(v, method, note)}>
          {t("common.save")} · {money(v)}
        </Button>
      }>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <button onClick={() => setAmount(owed.toFixed(2))} className="rounded-2xl border border-mint-500 bg-mint-500/10 p-3 text-start transition hover:bg-mint-500/20">
            <p className="text-[11px] font-extrabold text-ink-500 dark:text-ink-300">{t("led.full")}</p>
            <p className="tnum text-lg font-extrabold text-emerald-700 dark:text-emerald-400">{money(owed)}</p>
          </button>
          <div className="rounded-2xl border border-ink-200 p-3 dark:border-white/10">
            <p className="text-[11px] font-extrabold text-ink-500 dark:text-ink-300">{t("led.partial")}</p>
            <Input value={amount} inputMode="decimal" onChange={(e) => setAmount(decimalInput(e.target.value))} className="tnum mt-1 h-9 font-extrabold" />
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {[0.25, 0.5, 0.75].map((p) => (
            <button key={p} onClick={() => setAmount(round2(owed * p).toFixed(2))} className="tnum rounded-lg border border-ink-200 px-2.5 py-1 text-[11px] font-extrabold hover:border-brand-400 dark:border-white/10">
              {num(p * 100, 0)}%
            </button>
          ))}
        </div>
        <p className={cx("tnum rounded-xl px-2.5 py-2 text-[11.5px] font-extrabold", after < 0 ? "bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-200" : "bg-ink-50 text-ink-600 dark:bg-white/5 dark:text-ink-200")}>
          {t("led.after")}: {money(after)}{after < 0 ? ` · ${t(type === "customer" ? "led.advanceCustomer" : "led.advanceSupplier", { x: money(-after) })}` : ""}
        </p>
        <Field label={t("led.source")}>
          <div className="grid grid-cols-3 gap-1.5">
            {([["cash", "led.drawer", "cash"], ["bank", "led.bank", "bank"], ["outside", "led.outside", "wallet"]] as const).map(([m, label, icon]) => (
              <button key={m} onClick={() => setMethod(m)}
                className={cx("flex flex-col items-center gap-1 rounded-xl border p-2.5 text-[10.5px] font-extrabold transition", method === m ? "border-brand-500 bg-brand-50 text-brand-800 dark:bg-brand-500/10 dark:text-brand-200" : "border-ink-200 text-ink-500 dark:border-white/10")}>
                <Icon name={icon} size={16} />
                {t(label)}
              </button>
            ))}
          </div>
        </Field>
        {method === "outside" ? (
          <p className="rounded-xl bg-amber-50 p-2.5 text-[11px] font-extrabold text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">⚠ {t("led.outside")}</p>
        ) : null}
        <Field label={`${t("pos.note")} (${t("common.optional")})`}>
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder={type === "customer" ? "دفعة نقدية" : "تسديد عبر البنك"} />
        </Field>
        <p className="text-[11px] font-bold text-ink-400">
          {t("led.remaining")}: <span className="tnum text-ink-800 dark:text-ink-100">{money(Math.max(0, balance - Math.min(v, balance)))}</span>
        </p>
      </div>
    </Modal>
  );
}

/** Full running-balance statement with ageing + share/print/CSV. */
export function StatementSheet({ type, id, name, onClose }: { type: PartyType; id: string; name: string; onClose: () => void }) {
  const { t, money, date } = useI18n();
  const { snap, notify, isOwner } = useStore();
  if (!snap) return null;
  // a worker only has his own invoices and payments: the first line then also holds everyone else's
  const rows = statementFor(snap, type, id, t(isOwner ? "led.opening" : "led.openingMine"));
  const totals = partyTotals(snap, type, id);
  const ageing = ageingFor(snap, type, id);
  const party = (type === "customer" ? snap.customers : snap.suppliers).find((r) => r.id === id);
  const balance = party?.balance ?? 0;
  const balanceLabel = balance < 0 ? t("led.advance") : isOwner ? t("led.remaining") : t("led.balanceAll");

  const send = async () => {
    const text = [
      `${snap.shop.name} — ${t("led.statement")}`,
      `${name} · ${party?.phone ?? ""}`,
      date(new Date().toISOString(), "full"),
      "—".repeat(16),
      ...rows.filter((r) => r.date).map((r) => `${date(r.date)} ${r.ref} ${r.label} | ${r.debit ? "+" + money(r.debit) : ""}${r.credit ? " −" + money(r.credit) : ""} = ${money(r.balance)}`),
      "—".repeat(16),
      `${isOwner ? t("led.totalBought") : t("led.myInvoices")}: ${money(totals.total)}`,
      `${isOwner ? t("led.paidAll") : t("led.myPaid")}: ${money(totals.paidCash + totals.collected)}`,
      `${balanceLabel}: ${money(Math.abs(balance))}`,
    ].join("\n");
    const res = await shareText(text);
    notify(res === "failed" ? t("led.send") : res === "copied" ? "✔ copied" : t("led.send"), res === "failed" ? "warn" : "ok");
  };

  return (
    <Sheet open onClose={onClose} wide title={`${t("led.statement")} · ${name}`} sub={`${party?.phone ?? ""} · ${balanceLabel} ${money(Math.abs(balance))}`}
      footer={
        <>
          <Button variant="outline" icon="download" onClick={() => {
            download(`${name}-statement.csv`, toCSV([["date", "ref", "label", "debit", "credit", "balance"], ...rows.filter((r) => r.date).map((r) => [r.date, r.ref, r.label, r.debit, r.credit, r.balance])]));
            notify(t("rep.export"));
          }}>{t("led.export")}</Button>
          <Button variant="outline" icon="printer" onClick={() => printNow()}>{t("pos.print")}</Button>
          <Button icon="send" onClick={send}>{t("led.send")}</Button>
        </>
      }>
      <div className="print-area space-y-3">
        <div className="grid grid-cols-3 gap-2">
          <Box label={isOwner ? t("led.totalBought") : t("led.myInvoices")} value={money(totals.total)} />
          <Box label={isOwner ? t("led.paidAll") : t("led.myPaid")} value={money(totals.paidCash + totals.collected)} tone="mint" />
          <Box label={balanceLabel} value={money(Math.abs(balance))} tone="amber" />
        </div>
        <div className="grid grid-cols-4 gap-1.5">
          {([["led.current", ageing.current], ["led.days30", ageing.d30], ["led.days60", ageing.d60], ["led.over60", ageing.over60]] as const).map(([l, v]) => (
            <div key={l} className="rounded-xl bg-ink-50 p-2 text-center dark:bg-white/[0.04]">
              <p className="text-[9.5px] font-extrabold text-ink-400">{t(l)}</p>
              <p className="tnum amount text-[12px] font-extrabold leading-tight">{money(v)}</p>
            </div>
          ))}
        </div>
        <div className="overflow-hidden rounded-2xl border border-ink-100 dark:border-white/10">
          <TableWrap className="max-h-[52vh]">
            <thead>
              <tr><TH>{t("common.date")}</TH><TH>{t("common.ref")}</TH><TH>{t("audit.summary")}</TH><TH align="end">{t("led.debt")}</TH><TH align="end">{t("led.paidAll")}</TH><TH align="end">{t("common.balance")}</TH></tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  <TD className="tnum whitespace-nowrap text-[11px] font-bold text-ink-500">{r.date ? date(r.date) : "—"}</TD>
                  <TD className="tnum text-[11px] font-bold">{r.ref}</TD>
                  <TD className="max-w-52 truncate text-[11.5px] font-bold">{r.label}</TD>
                  <TD align="end" className="tnum text-[11.5px] font-extrabold text-rose-600">{r.debit ? money(r.debit) : "—"}</TD>
                  <TD align="end" className="tnum text-[11.5px] font-extrabold text-emerald-600">{r.credit ? money(r.credit) : "—"}</TD>
                  <TD align="end" className="tnum text-[12px] font-extrabold">{money(r.balance)}</TD>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        </div>
      </div>
    </Sheet>
  );
}

function Box({ label, value, tone }: { label: string; value: string; tone?: "mint" | "amber" }) {
  return (
    <div className="rounded-xl bg-ink-50 p-2 dark:bg-white/[0.04]">
      <p className="truncate text-[9.5px] font-extrabold text-ink-400">{label}</p>
      <p className={cx("tnum amount text-[13px] font-extrabold leading-tight", tone === "mint" ? "text-emerald-600 dark:text-emerald-400" : tone === "amber" ? "text-amber-600 dark:text-amber-400" : "")}>{value}</p>
    </div>
  );
}

/** Create / edit a customer or a supplier. */
export function PartyEditor({ type, row, onClose, onSave }: {
  type: PartyType; row?: Customer | Supplier; onClose: () => void;
  onSave: (d: { name: string; code: string; phone: string; creditLimit: string; opening: string; note: string }) => void;
}) {
  const { t } = useI18n();
  const [d, setD] = useState({
    name: row?.name ?? "", code: row?.code ?? "", phone: row?.phone ?? "", creditLimit: String((row as Customer)?.creditLimit ?? 1000),
    opening: String(row?.balance ?? 0), note: row?.note ?? "",
  });
  return (
    <Modal open onClose={onClose} size="sm" icon={type === "customer" ? "users" : "truck"}
      title={row ? t("common.edit") : type === "customer" ? t("led.addCustomer") : t("led.addSupplier")}
      footer={<Button block icon="check" disabled={!d.name.trim()} onClick={() => onSave(d)}>{t("common.save")}</Button>}>
      <div className="space-y-3">
        <Field label={t("inv.name")} required>
          <Input value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} autoFocus placeholder={type === "customer" ? "محمد العلوي" : "شركة الأطلس للتوزيع"} />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label={t("rc.code")} hint={type === "customer" ? "2xx" : "3xx"}>
            <Input value={d.code} onChange={(e) => setD({ ...d, code: e.target.value.replace(/[^\dA-Za-z-]/g, "") })} className="tnum font-extrabold" placeholder={type === "customer" ? "201" : "301"} />
          </Field>
          <Field label={t("led.phone")}><Input value={d.phone} onChange={(e) => setD({ ...d, phone: e.target.value })} className="tnum" placeholder="+2126…" /></Field>
        </div>
        {type === "customer" ? (
          <Field label={t("led.limit")} hint={t("pos.overLimit")}>
            <Input value={d.creditLimit} inputMode="decimal" onChange={(e) => setD({ ...d, creditLimit: decimalInput(e.target.value) })} className="tnum font-extrabold" />
          </Field>
        ) : null}
        {!row ? (
          <Field label={t("led.opening")}>
            <Input value={d.opening} inputMode="decimal" onChange={(e) => setD({ ...d, opening: decimalInput(e.target.value) })} className="tnum font-extrabold" />
          </Field>
        ) : null}
        <Field label={`${t("pos.note")} (${t("common.optional")})`}><Textarea value={d.note} onChange={(e) => setD({ ...d, note: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

export function PartyBadge({ balance, limit }: { balance: number; limit?: number }) {
  const { t, money } = useI18n();
  const over = Boolean(limit && limit > 0 && balance > limit);
  return <Badge tone={balance > 0 ? (over ? "rose" : "amber") : "mint"}>{balance > 0 ? money(balance) : t("led.noDebt")}</Badge>;
}

export function newPartyId(type: PartyType) {
  return uid(type === "customer" ? "cus" : "sup");
}

export function PartyRowActions({ onEdit, onDelete }: { onEdit: () => void; onDelete: () => void }) {
  const { t } = useI18n();
  return (
    <div className="flex gap-1">
      <IconButton icon="edit" label={t("common.edit")} variant="outline" size={32} onClick={onEdit} />
      <IconButton icon="trash" label={t("common.delete")} variant="outline" size={32} className="hover:border-rose-400 hover:text-rose-600" onClick={onDelete} />
    </div>
  );
}
