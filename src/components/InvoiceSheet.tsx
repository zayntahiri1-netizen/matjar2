"use client";

import { allocate, round2 } from "@/lib/money";
import React, { useState } from "react";
import { useI18n } from "@/lib/i18n";
import { useStore, DEVICE_ICON } from "@/lib/store";
import { Badge, Button, Field, Icon, Input, Segmented, Sheet, TD, TH, TableWrap, cx } from "./ui";
import { unitSymbol } from "@/lib/units";
import { isAdHoc } from "@/lib/cart";
import { localDay } from "@/lib/coupons";
import { Receipt, useCouponLines } from "./Receipt";
import { nativePrint, nativeShare } from "@/lib/native";
import { staffLabel } from "@/lib/seller";
import { SaleDeleteModal } from "./SaleDelete";

/**
 * Invoice drill-down: items, tender breakdown, reprint, share,
 * full sales-return flow (restock + cash/credit refund) and permission-gated void.
 */
export function InvoiceSheet({ saleId, onClose }: { saleId: string | null; onClose: () => void }) {
  const { t, money, num, date } = useI18n();
  const { snap, recordReturn, returnable, notify, currentStaffId, session, can, isOwner } = useStore();
  const [returnMode, setReturnMode] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [qtys, setQtys] = useState<Record<string, string>>({});
  const [refund, setRefund] = useState<"cash" | "credit">("cash");
  const [reason, setReason] = useState("");
  const couponLines = useCouponLines();

  if (!snap || !saleId) return null;
  const sale = snap.sales.find((s) => s.id === saleId);
  if (!sale) return null;
  const items = snap.saleItems.filter((i) => i.saleId === sale.id);
  // the next-visit coupon this invoice earned
  const earned = snap.coupons.find((c) => c.saleId === sale.id) ?? null;
  // a reprint carries the coupon only while it can still be used
  const openCoupon = earned && !earned.voided && !earned.usedBy && earned.expiresOn >= localDay() ? earned : null;
  const cp = openCoupon ? couponLines(openCoupon) : null;
  // the paper invoice (the one set in Invoice settings) for a normal sale; a void or a return keeps the plain text
  const paper = sale.status !== "return" && sale.status !== "void";
  const change = Math.max(0, sale.change ?? 0);
  const toDebt = sale.tendered ? Math.max(0, round2(sale.tendered - sale.paidCash - change)) : 0;
  const me = snap.staff.find((s) => s.id === currentStaffId) ?? null;
  const worker = session?.kind === "worker";
  const canVoid = worker ? can("canDelete") : me ? me.perms.canDelete || me.role === "owner" : true;
  // deleting for good: the owner himself (not a seller working on his device with a PIN)
  const canErase = isOwner && (!me || me.role === "owner");
  const canRefund = worker ? can("canRefund") : me ? me.perms.canRefund || me.role === "owner" : true;
  const seeProfit = worker ? can("seeProfit") : me ? me.perms.seeProfit || me.role === "owner" : true;
  const cost = items.reduce((a, i) => a + i.qty * i.cost, 0);
  const isNegative = sale.status === "return";

  // what the customer paid for each line (after the invoice discount) — the refund follows it
  const paid = new Map(items.map((i, k) => [i.id, items.every((x) => typeof x.net === "number") ? (i.net as number) : allocate(sale.total, items.map((x) => x.total))[k]]));
  const left = (id: string) => (isNegative ? 0 : returnable(id));
  const q = (id: string) => Math.min(Number(qtys[id] ?? 0), left(id));
  const returnAmount = round2(items.reduce((a, i) => {
    const back = q(i.id);
    return a + (back > 0 ? ((paid.get(i.id) ?? i.total) * back) / Math.abs(i.displayQty) : 0);
  }, 0));

  const text = [
    `${snap.shop.name} — ${sale.ref}${isNegative ? ` (${t("ret.items")})` : ""}`,
    paper && snap.shop.receiptTitle?.trim() ? snap.shop.receiptTitle.trim() : "",
    `${date(sale.createdAt, "datetime")} · ${staffLabel(sale.staffName, t("wk.owner"))}`,
    `${t("pos.customer")}: ${sale.customerName ?? t("pos.walkIn")}`,
    "—".repeat(14),
    ...items.map((i) => `${i.name} × ${num(Math.abs(i.displayQty), 2)} ${unitSymbol(i.unit)} = ${money(Math.abs(i.total))}`),
    "—".repeat(14),
    `${t("pos.total")}: ${money(Math.abs(sale.total))}`,
    `${t("pos.cash")}: ${money(Math.abs(sale.paidCash))} · ${t("pos.card")}: ${money(Math.abs(sale.paidCard))} · ${t("pos.credit")}: ${money(Math.abs(sale.paidCredit))}`,
    sale.note ? `${t("pos.note")}: ${sale.note}` : "",
    paper && snap.shop.receiptOffers?.trim() ? `${t("rcp.offers")}: ${snap.shop.receiptOffers.trim()}` : "",
    ...(cp ? [`★ ${t("rcp.keep")} ★`, cp.what, cp.terms, cp.until, `${t("cpn.code")}: ${cp.code}`] : []),
    snap.shop.receiptFooter?.trim() || t("pos.thanks"),
  ].filter(Boolean).join("\n");

  const doReturn = () => {
    const payload = items
      .map((i) => ({ itemId: i.id, displayQty: q(i.id) }))
      .filter((x) => x.displayQty > 0);
    if (!payload.length) { notify(t("ret.select"), "warn"); return; }
    const res = recordReturn(sale.id, payload, reason || t("ret.back"), sale.customerId ? refund : "cash");
    if (res) { notify(`${t("ret.done")} · ${res.ref}`); onClose(); }
    else notify(t("ret.notAllowed"), "err");
  };

  return (
    <Sheet open onClose={onClose} wide title={`${sale.ref} · ${money(sale.total)}`}
      sub={`${date(sale.createdAt, "datetime")} · ${sale.customerName ?? t("pos.walkIn")} · ${staffLabel(sale.staffName, t("wk.owner"))}`}
      footer={
        returnMode ? (
          <>
            <Button variant="ghost" onClick={() => setReturnMode(false)}>{t("common.cancel")}</Button>
            <Button variant="danger" icon="refresh" disabled={returnAmount <= 0} onClick={doReturn}>
              {t("ret.back")} · {money(returnAmount)}
            </Button>
          </>
        ) : (
          <>
            {canRefund && sale.status !== "void" && !isNegative ? (
              <Button variant="outline" icon="refresh" onClick={() => { setReturnMode(true); setQtys(Object.fromEntries(items.map((i) => [i.id, String(left(i.id))]))); }}>
                {t("ret.title")}
              </Button>
            ) : null}
            {/* the owner deletes any invoice (cancels it, or deletes it for good); a seller allowed to, cancels his own */}
            {canErase || (sale.status !== "void" && !isNegative && canVoid) ? (
              <Button variant="danger" icon="trash" onClick={() => setDeleting(true)}>{t("common.delete")}</Button>
            ) : null}
            <Button variant="outline" icon="share" onClick={async () => {
              try {
                if (navigator.share) await navigator.share({ text });
                else { await navigator.clipboard.writeText(text); notify("✔ copied"); }
              } catch { notify(t("led.send"), "warn"); }
            }}>{t("pos.share")}</Button>
            <Button icon="printer" onClick={() => nativePrint()}>{t("pos.print")}</Button>
          </>
        )
      }>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone={sale.status === "void" ? "rose" : isNegative ? "indigo" : sale.status === "paid" ? "mint" : "amber"}>{sale.status}</Badge>
          <Badge tone="slate" icon={sale.device === "phone" ? "phone" : sale.device === "tablet" ? "tablet" : "desktop"}>{sale.device ?? "—"}</Badge>
          <Badge tone="teal">{sale.currency}</Badge>
          {sale.paidCredit > 0 ? <Badge tone="rose" icon="book">{t("pos.due")} {money(sale.paidCredit)}</Badge> : null}
          {sale.couponCode ? <Badge tone="mint" icon="tag">{t("rcp.usedCoupon", { code: sale.couponCode })} −{money(sale.discount)}</Badge> : null}
          {earned ? <Badge tone={earned.voided ? "rose" : earned.usedBy ? "indigo" : "teal"} icon="tag">{t("cpn.earned", { code: earned.code })} · {t(`rcp.state.${earned.voided ? "voided" : earned.usedBy ? "used" : earned.expiresOn < localDay() ? "expired" : "open"}`)}</Badge> : null}
          {me ? <Badge tone="neutral" icon="user">{me.emoji} {me.name}</Badge> : null}
        </div>

        {returnMode ? (
          <div className="space-y-2 rounded-2xl border border-rose-200 bg-rose-50/60 p-3 dark:border-rose-500/25 dark:bg-rose-500/[0.07]">
            <p className="flex items-center gap-1.5 text-[12px] font-extrabold text-rose-800 dark:text-rose-200">
              <Icon name="refresh" size={14} /> {t("ret.select")}
            </p>
            <div className="space-y-1.5">
              {items.map((i) => (
                <div key={i.id} className="flex items-center gap-2 rounded-xl bg-white p-2 dark:bg-ink-900">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12px] font-extrabold">{i.name}</span>
                    <span className="tnum block text-[10px] font-bold text-ink-400">{money(i.price)} / {unitSymbol(i.unit)} · {t("ret.left")} {num(left(i.id), 3)} · {t("inv.stock")} +{num(q(i.id) * i.factor, 3)}</span>
                  </span>
                  <div className="flex items-center gap-1 rounded-xl border border-ink-200 p-0.5 dark:border-white/10">
                    <button onClick={() => setQtys({ ...qtys, [i.id]: String(Math.max(0, q(i.id) - 1)) })} className="grid size-7 place-items-center rounded-lg hover:bg-rose-50 dark:hover:bg-white/10"><Icon name="minus" size={13} /></button>
                    <span className="tnum w-10 text-center text-[12px] font-extrabold">{num(q(i.id), 3)}</span>
                    <button onClick={() => setQtys({ ...qtys, [i.id]: String(Math.min(left(i.id), q(i.id) + 1)) })} className="grid size-7 place-items-center rounded-lg hover:bg-mint-500/15"><Icon name="plus" size={13} /></button>
                  </div>
                </div>
              ))}
            </div>
            {sale.customerId ? (
              <Segmented value={refund} onChange={(v) => setRefund(v)} className="w-full"
                options={[{ value: "cash", label: t("ret.toCash"), icon: "cash" }, { value: "credit", label: t("ret.toCredit"), icon: "book" }]} />
            ) : null}
            <Field label={t("ret.reason")}>
              <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="عيب في المنتج / خطأ في الكمية" />
            </Field>
            <p className="tnum text-[12px] font-extrabold text-rose-700 dark:text-rose-300">
              {t("ret.title")}: {money(returnAmount)} · {refund === "cash" ? t("kpi.drawer") : t("led.debt")} −{money(returnAmount)}
            </p>
          </div>
        ) : null}

        <div className="overflow-hidden rounded-2xl border border-ink-100 dark:border-white/10">
          <TableWrap>
            <thead>
              <tr><TH>{t("common.product")}</TH><TH align="end">{t("common.qty")}</TH><TH align="end">{t("pos.price")}</TH><TH align="end">{t("pos.discount")}</TH><TH align="end">{t("common.total")}</TH></tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.id}>
                  <TD>
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-[12px] font-extrabold">{i.name}</span>
                      {isAdHoc(i.productId) ? <Badge tone="amber">{t("free.badge")}</Badge> : null}
                    </span>
                    {i.variant ? <span className="block text-[10px] font-bold text-ink-400">{t("pos.variant")}: {i.variant}</span> : null}
                    <span className="tnum block text-[10px] font-bold text-ink-400">{num(Math.abs(i.qty), 3)} {unitSymbol(i.unit)} base{i.serial ? ` · ${i.serial}` : ""}</span>
                  </TD>
                  <TD align="end" className="tnum text-[12px] font-bold">{num(Math.abs(i.displayQty), 2)} {unitSymbol(i.unit)}</TD>
                  <TD align="end" className="tnum text-[12px]">{money(i.price)}</TD>
                  <TD align="end" className="tnum text-[12px] text-rose-600">{i.discount ? money(i.discount) : "—"}</TD>
                  <TD align="end" className={cx("tnum text-[12.5px] font-extrabold", isNegative && "text-indigo-600")}>{money(Math.abs(i.total))}</TD>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          <div className="space-y-1.5 rounded-2xl bg-ink-50 p-3 dark:bg-white/[0.04]">
            <Line label={t("pos.subtotal")} value={money(Math.abs(sale.subtotal))} />
            <Line label={t("pos.discount")} value={money(Math.abs(sale.discount))} />
            {sale.tax > 0 ? <Line label={t("pos.tax")} value={money(sale.tax)} /> : null}
            <Line label={t("pos.total")} value={money(Math.abs(sale.total))} bold />
          </div>
          <div className="space-y-1.5 rounded-2xl bg-ink-50 p-3 dark:bg-white/[0.04]">
            <Line label={t("pos.cash")} value={money(Math.abs(sale.paidCash))} />
            <Line label={t("pos.card")} value={money(Math.abs(sale.paidCard))} />
            <Line label={t("pos.credit")} value={money(Math.abs(sale.paidCredit))} tone={sale.paidCredit > 0 ? "amber" : undefined} />
            {seeProfit ? (
              <Line label={t("rep.grossProfit")} value={money(Math.abs(sale.total - sale.tax) - Math.abs(cost))} tone="mint" bold />
            ) : null}
          </div>
        </div>

        {sale.note ? (
          <p className="rounded-xl bg-amber-50 p-2.5 text-[11.5px] font-bold text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
            <Icon name="edit" size={12} className="me-1 inline" />{sale.note}
          </p>
        ) : null}

        {paper ? (
          <Receipt shop={snap.shop} sale={sale} items={items} change={change} toDebt={toDebt} coupon={openCoupon} width={snap.shop.printWidth ?? "80"} />
        ) : (
          <div className={snap.shop.printWidth === "58" ? "receipt-58" : "receipt-80"}>
            <div className="print-area rounded-2xl border border-dashed border-ink-300 bg-white p-3 font-mono text-[11px] font-bold text-ink-900 dark:border-white/20">
              <pre className="whitespace-pre-wrap break-words">{text}</pre>
            </div>
          </div>
        )}
        <p className="text-center text-[10px] font-bold text-ink-400">{DEVICE_ICON[sale.device ?? ""] ?? "🖥️"} {sale.device} · {sale.id}</p>
      </div>
      {deleting ? (
        <SaleDeleteModal sale={sale} canCancel={canErase || canVoid} canErase={canErase} onClose={() => setDeleting(false)}
          onDone={() => { setDeleting(false); onClose(); }} />
      ) : null}
    </Sheet>
  );
}

function Line({ label, value, bold, tone }: { label: string; value: string; bold?: boolean; tone?: "mint" | "amber" }) {
  return (
    <div className="flex items-center justify-between gap-2 text-[12px]">
      <span className={cx("font-bold text-ink-500 dark:text-ink-300", bold && "text-ink-800 dark:text-ink-100")}>{label}</span>
      <span className={cx("tnum font-extrabold", bold ? "text-[14px]" : "text-[12.5px]", tone === "mint" ? "text-emerald-600 dark:text-emerald-400" : tone === "amber" ? "text-amber-600 dark:text-amber-400" : "")}>{value}</span>
    </div>
  );
}
