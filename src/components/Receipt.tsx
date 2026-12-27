"use client";

/**
 * The printed invoice (receipt paper). One component for the receipt after a sale and the live
 * preview in Settings → Invoice, so what the owner sees while editing is what gets printed:
 * shop name, the invoice title, address and phone, the header lines, the items and totals,
 * the offers box, the next-visit coupon (kept invoice = discount next time) and the thank-you line.
 */
import React from "react";
import { useI18n } from "@/lib/i18n";
import { useStore } from "@/lib/store";
import { sellerLine } from "@/lib/seller";
import { unitSymbol } from "@/lib/units";
import { Barcode } from "@/components/Barcode";
import { cx } from "@/components/ui";
import type { Coupon, ReceiptSize, ReceiptWeight, Sale, SaleItem, Shop } from "@/lib/types";

export type ReceiptSale = Pick<Sale,
  "id" | "ref" | "createdAt" | "customerName" | "staffId" | "staffName" | "subtotal" | "discount" | "total" | "tax"
  | "tendered" | "paidCash" | "paidCard" | "paidCredit" | "device"> & { couponCode?: string | null };
export type ReceiptItem = Pick<SaleItem, "id" | "name" | "displayQty" | "unit" | "price" | "discount" | "total"> & { variant?: string | null };

/** The invoice text's weight and size (Settings → Invoice): bold and medium unless the owner chose otherwise. */
export const receiptWeight = (shop: Pick<Shop, "receiptWeight">): ReceiptWeight =>
  shop.receiptWeight === "normal" || shop.receiptWeight === "heavy" ? shop.receiptWeight : "bold";
export const receiptSize = (shop: Pick<Shop, "receiptSize">): ReceiptSize =>
  shop.receiptSize === "s" || shop.receiptSize === "l" ? shop.receiptSize : "m";

/** "Keep this invoice: 10% off your next purchase…" — the lines of a coupon, for paper and for sharing. */
export function useCouponLines() {
  const { t, money, date, num } = useI18n();
  return (c: Pick<Coupon, "kind" | "value" | "maxDiscount" | "minNext" | "expiresOn" | "code">) => {
    const what = c.kind === "amount" ? t("rcp.nextAmount", { v: money(c.value) }) : t("rcp.nextPct", { v: num(c.value, 2) });
    const terms = [
      c.kind !== "amount" && c.maxDiscount ? t("rcp.upTo", { x: money(c.maxDiscount) }) : "",
      c.minNext > 0 ? t("rcp.cMinNext", { x: money(c.minNext) }) : "",
    ].filter(Boolean).join(" · ");
    const until = t("rcp.until", { d: date(`${c.expiresOn}T12:00:00`, "short") });
    return { what, terms, until, code: c.code };
  };
}

export function Receipt({ shop, sale, items, change = 0, toDebt = 0, coupon, width, sample = false }: {
  shop: Shop; sale: ReceiptSale; items: ReceiptItem[]; change?: number; toDebt?: number;
  /** the next-visit coupon this invoice earned */
  coupon: Pick<Coupon, "kind" | "value" | "maxDiscount" | "minNext" | "expiresOn" | "code"> | null;
  width: string;
  /** the Settings preview: a sample, not a real invoice */
  sample?: boolean;
}) {
  const { t, money, date, num } = useI18n();
  const { lists, snap } = useStore();
  const couponLines = useCouponLines();
  // the seller's name as it is now (a renamed seller shows his new name on reprints too)
  const sellerRow = sale.staffId ? (lists?.staff ?? snap?.staff ?? []).find((x) => x.id === sale.staffId) : undefined;
  const seller = shop.receiptSeller === false ? null : sellerLine(sellerRow?.name ?? sale.staffName);
  /** a unit price below one dirham keeps its decimals (0.045 / g) */
  const unitPrice = (v: number) => (Math.abs(v * 100 - Math.round(v * 100)) > 1e-9 ? `${num(v, 4)}` : money(v));
  const cp = coupon ? couponLines(coupon) : null;
  const offers = (shop.receiptOffers ?? "").trim();

  return (
    <div className={cx("mx-auto max-w-full", width === "58" ? "receipt-58" : "receipt-80")}>
      <div className={cx("print-area receipt-text mx-auto rounded-xl border border-dashed border-ink-300 bg-white p-3 leading-relaxed text-ink-900 dark:border-white/20 dark:bg-white dark:text-ink-900",
        `rcp-w-${receiptWeight(shop)}`, `rcp-s-${receiptSize(shop)}`)}
        style={{ maxWidth: width === "58" ? "58mm" : width === "80" ? "80mm" : "100%" }}>
        <p className="rcp-strong text-center text-[1.2em]">{shop.name}</p>
        {shop.receiptTitle?.trim() ? <p className="rcp-strong text-center text-[1.08em]">{shop.receiptTitle.trim()}</p> : null}
        {shop.address?.trim() ? <p className="text-center">{shop.address.trim()}</p> : null}
        {shop.phone?.trim() ? <p className="text-center">{shop.phone.trim()}</p> : null}
        {shop.receiptHeader?.trim() ? <p className="whitespace-pre-wrap text-center">{shop.receiptHeader.trim()}</p> : null}
        <div className="rcp-line my-1.5" />
        <p>{t("common.ref")}: {sale.ref}</p>
        <p>{date(sale.createdAt, "datetime")}</p>
        <p>{t("pos.customer")}: {sale.customerName ?? t("pos.walkIn")}</p>
        {seller ? <p>{t("pos.seller")}: {seller}</p> : null}
        <div className="rcp-line my-1.5" />
        {items.map((l) => (
          <div key={l.id} className="mb-1">
            <p>{l.name}{l.variant ? ` · ${l.variant}` : ""}</p>
            <p className="flex justify-between gap-2">
              <span className="min-w-0">{num(l.displayQty, 3)} {unitSymbol(l.unit)} × {unitPrice(l.price)}{l.discount > 0 ? ` −${money(l.discount)}` : ""}</span>
              <span className="shrink-0 whitespace-nowrap">{money(l.total)}</span>
            </p>
          </div>
        ))}
        <div className="rcp-line my-1.5" />
        {sale.discount > 0 ? (
          <>
            <p className="flex justify-between gap-2"><span className="min-w-0">{t("pos.subtotal")}</span><span className="shrink-0 whitespace-nowrap">{money(sale.subtotal)}</span></p>
            <p className="flex justify-between gap-2">
              <span className="min-w-0">{sale.couponCode ? t("rcp.usedCoupon", { code: sale.couponCode }) : t("pos.discount")}</span><span className="shrink-0 whitespace-nowrap">−{money(sale.discount)}</span>
            </p>
          </>
        ) : null}
        <p className="rcp-strong flex justify-between gap-2 text-[1.12em]"><span className="min-w-0">{t("pos.total")}</span><span className="shrink-0 whitespace-nowrap">{money(sale.total)}</span></p>
        {sale.tax > 0 ? <p className="flex justify-between gap-2"><span className="min-w-0">{t("pos.tax")} ({t("set.taxIncluded")})</span><span className="shrink-0 whitespace-nowrap">{money(sale.tax)}</span></p> : null}
        {sale.tendered && sale.tendered > sale.paidCash ? <p className="flex justify-between gap-2"><span className="min-w-0">{t("pos.received")}</span><span className="shrink-0 whitespace-nowrap">{money(sale.tendered)}</span></p> : null}
        <p className="flex justify-between gap-2"><span className="min-w-0">{t("pos.paid")} ({t("pos.cash")})</span><span className="shrink-0 whitespace-nowrap">{money(sale.paidCash)}</span></p>
        {sale.paidCard > 0 ? <p className="flex justify-between gap-2"><span className="min-w-0">{t("pos.paid")} ({t("pos.card")})</span><span className="shrink-0 whitespace-nowrap">{money(sale.paidCard)}</span></p> : null}
        {sale.paidCredit > 0 ? <p className="flex justify-between gap-2"><span className="min-w-0">{t("pos.due")} ({t("pos.credit")})</span><span className="shrink-0 whitespace-nowrap">{money(sale.paidCredit)}</span></p> : null}
        {change > 0 ? <p className="rcp-strong flex justify-between gap-2"><span className="min-w-0">{t("pos.change")}</span><span className="shrink-0 whitespace-nowrap">{money(change)}</span></p> : null}
        {toDebt > 0 ? <p className="flex justify-between gap-2"><span className="min-w-0">{t("pay.toDebtLine")}</span><span className="shrink-0 whitespace-nowrap">{money(toDebt)}</span></p> : null}

        {offers ? (
          <div className="my-2 rounded-md border border-dashed border-ink-400 p-1.5 text-center">
            <p className="rcp-strong">{t("rcp.offers")}</p>
            <p className="whitespace-pre-wrap">{offers}</p>
          </div>
        ) : null}

        {cp ? (
          <div className="my-2 rounded-md border-2 border-ink-900 p-1.5 text-center">
            <p className="rcp-strong">★ {t("rcp.keep")} ★</p>
            <p className="rcp-strong text-[1.08em]">{cp.what}</p>
            {cp.terms ? <p>{cp.terms}</p> : null}
            <p>{cp.until}</p>
            <div className="mt-1"><Barcode value={cp.code} height={30} width={1.2} fontSize={11} /></div>
            <p className="text-[0.88em]">{t("rcp.show")}</p>
          </div>
        ) : null}

        <div className="rcp-line my-1.5" />
        <p className="whitespace-pre-wrap text-center">{shop.receiptFooter?.trim() || t("pos.thanks")}</p>
        <p className="mt-1 text-center text-[0.78em]">Tahiro POS · {sample ? t("rcp.sample") : `${sale.device ?? ""} · ${sale.id.slice(-8)}`}</p>
      </div>
    </div>
  );
}
