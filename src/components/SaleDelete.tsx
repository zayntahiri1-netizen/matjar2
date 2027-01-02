"use client";

import React, { useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { useStore } from "@/lib/store";
import { Button, Field, Icon, Input, Modal, cx } from "./ui";
import { unitSymbol } from "@/lib/units";
import { planSaleErase, returnsOf } from "@/lib/sale-delete";
import type { Sale } from "@/lib/types";

/**
 * Deleting a sale, with everything it changes shown first:
 *  • cancel (the owner, or a seller allowed to delete invoices): the invoice stays in the list struck
 *    out, with who cancelled it and why — the invoice numbers stay in sequence and nothing disappears
 *    behind the owner's back;
 *  • delete for good (the owner only): the invoice, its returns and the payment made with it leave
 *    every list; a line stays in the activity log.
 * Either way its goods come back into stock in the unit they were sold in, and the money and the debt
 * it recorded no longer count.
 */
export function SaleDeleteModal({ sale, canCancel, canErase, onClose, onDone }: {
  sale: Sale; canCancel: boolean; canErase: boolean; onClose: () => void; onDone: () => void;
}) {
  const { t, money, num } = useI18n();
  const { snap, voidSale, deleteSale, notify } = useStore();
  const plan = useMemo(() => (snap ? planSaleErase(snap, sale.id) : null), [snap, sale.id]);
  const hasReturns = useMemo(() => (snap && sale.status !== "return" ? returnsOf(snap, sale).length > 0 : false), [snap, sale]);
  // a cancel needs a live invoice without returns (its returns already moved goods and money)
  const cancelOk = canCancel && sale.status !== "void" && sale.status !== "return" && !hasReturns;
  const [mode, setMode] = useState<"void" | "erase">(cancelOk || !canErase ? "void" : "erase");
  // a seller's invoice with returns cannot be cancelled (its returns already moved goods and money)
  const blocked = !cancelOk && !canErase;
  const [reason, setReason] = useState("");
  if (!snap || !plan) return null;
  const erase = mode === "erase";
  const customer = sale.customerName ?? "—";
  const after = (productId: string, back: number) => {
    const p = snap.products.find((x) => x.id === productId);
    return p ? { qty: Math.round((p.stock + back) * 1000) / 1000, unit: p.baseUnit } : null;
  };
  const negative = plan.stock.some((s) => (after(s.productId, s.back)?.qty ?? 0) < 0);

  const go = () => {
    if (!erase) {
      if (!reason.trim()) { notify(t("sd.reasonNeeded"), "warn"); return; }
      if (!voidSale(sale.id, reason.trim())) { notify(t("ret.voidHasReturns"), "err"); return; }
      notify(t("sd.voided", { ref: sale.ref }), "warn");
    } else {
      const r = deleteSale(sale.id, reason);
      if (!r) { notify(t("sd.denied"), "err"); return; }
      notify(t("sd.erased", { ref: r.ref }), r.negative.length ? "warn" : "ok");
    }
    onDone();
  };

  const alreadyVoid = sale.status === "void";
  return (
    <Modal open onClose={onClose} size="md" icon="trash" title={t("sd.title", { ref: sale.ref })}
      sub={`${customer} · ${money(sale.total)}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{t("common.cancel")}</Button>
          <Button variant="danger" icon="trash" disabled={blocked} onClick={go}>{erase ? t("sd.eraseNow") : t("sd.voidNow")}</Button>
        </>
      }>
      <div className="space-y-3 text-[12.5px] font-bold">
        {/* how: cancel (kept struck out) or delete for good */}
        {canErase && cancelOk ? (
          <div className="grid gap-2 sm:grid-cols-2">
            {(["void", "erase"] as const).map((m) => (
              <button key={m} onClick={() => setMode(m)}
                className={cx("rounded-2xl border p-2.5 text-start transition",
                  mode === m ? "border-brand-500 bg-brand-50 dark:bg-brand-500/10" : "border-ink-200 hover:border-brand-400 dark:border-white/10")}>
                <span className="flex items-center gap-1.5 text-[13px] font-extrabold text-ink-900 dark:text-white">
                  <Icon name={m === "void" ? "receipt" : "trash"} size={15} /> {t(m === "void" ? "sd.mode.void" : "sd.mode.erase")}
                </span>
                <span className="mt-0.5 block text-[11px] font-bold text-ink-500 dark:text-ink-300">{t(m === "void" ? "sd.mode.voidHint" : "sd.mode.eraseHint")}</span>
              </button>
            ))}
          </div>
        ) : (
          <p className="rounded-xl bg-ink-50 p-2.5 text-[11.5px] text-ink-600 dark:bg-white/[0.04] dark:text-ink-200">
            {erase ? t(alreadyVoid ? "sd.eraseVoided" : "sd.mode.eraseHint") : t("sd.mode.voidHint")}
          </p>
        )}
        {!canErase && hasReturns ? <p className="rounded-xl bg-amber-50 p-2.5 text-[11.5px] font-extrabold text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">{t("ret.voidHasReturns")}</p> : null}

        {/* the goods: back into stock, in the unit they were sold in and in the base unit */}
        {plan.stock.length ? (
          <div className="rounded-2xl border border-ink-100 p-2.5 dark:border-white/[0.07]">
            <p className="mb-1.5 text-[11px] font-extrabold text-ink-400">{t("sd.stock")}</p>
            <div className="space-y-1">
              {plan.stock.map((s) => {
                const a = after(s.productId, s.back);
                const shown = s.lines.map((l) => `${l.qty > 0 ? "" : "−"}${num(Math.abs(l.qty), 3)} ${unitSymbol(l.unit)}`).join(" + ");
                return (
                  <div key={s.productId} className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="min-w-0 flex-1 truncate">{s.name}</span>
                    <span className={cx("tnum", s.back > 0 ? "text-emerald-600" : "text-rose-600")}>
                      {s.back > 0 ? "+" : "−"}{num(Math.abs(s.back), 3)} {a ? unitSymbol(a.unit) : ""}
                      {s.lines.length > 1 || (a && s.lines[0]?.unit !== a.unit) ? <span className="text-[10.5px] text-ink-400"> ({shown})</span> : null}
                    </span>
                    {a ? <span className={cx("tnum w-28 text-end text-[11px]", a.qty < 0 ? "font-extrabold text-amber-600" : "text-ink-400")}>{t("sd.becomes", { x: `${num(a.qty, 3)} ${unitSymbol(a.unit)}` })}</span> : null}
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        <ul className="space-y-1 rounded-2xl bg-ink-50 p-2.5 dark:bg-white/[0.03]">
          {alreadyVoid ? <li>• {t("sd.eraseVoided")}</li> : null}
          {plan.cash > 0 ? <li>• {t("sd.cashOut", { x: money(plan.cash) })}</li> : null}
          {plan.cash < 0 ? <li>• {t("sd.cashIn", { x: money(-plan.cash) })}</li> : null}
          {plan.card > 0 ? <li>• {t("sd.cardOut", { x: money(plan.card) })}</li> : null}
          {plan.card < 0 ? <li>• {t("sd.cardIn", { x: money(-plan.card) })}</li> : null}
          {plan.credit > 0 ? <li>• {t("sd.debtDown", { x: money(plan.credit), name: customer })}</li> : null}
          {plan.credit < 0 ? <li>• {t("sd.debtUp", { x: money(-plan.credit), name: customer })}</li> : null}
          {erase && plan.excessTotal > 0 ? <li>• {t("sd.excess", { x: money(plan.excessTotal), name: customer })}</li> : null}
          {!erase && plan.excessTotal > 0 ? <li>• {t("sd.excessKept", { x: money(plan.excessTotal) })}</li> : null}
          {erase && plan.withReturns ? <li>• {t("sd.withReturns", { refs: plan.group.slice(1).map((x) => x.ref).join("، ") })}</li> : null}
          {plan.couponsGone.length ? <li>• {t("sd.couponGone", { code: plan.couponsGone.map((x) => x.code).join("، ") })}</li> : null}
          {plan.couponsFreed.length ? <li>• {t("sd.couponFreed", { code: plan.couponsFreed.map((x) => x.code).join("، ") })}</li> : null}
          {plan.couponsKept.length ? <li>• {t("sd.couponKept", { code: plan.couponsKept.map((x) => x.code).join("، ") })}</li> : null}
          <li>• {t(erase ? "sd.logErase" : "sd.logVoid")}</li>
        </ul>
        {negative ? <p className="rounded-xl bg-amber-50 p-2.5 text-[11.5px] font-extrabold text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">{t("sd.negative")}</p> : null}
        <Field label={erase ? `${t("sd.reason")} (${t("common.optional")})` : t("sd.reason")}>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t("sd.reasonPh")} autoFocus />
        </Field>
      </div>
    </Modal>
  );
}
