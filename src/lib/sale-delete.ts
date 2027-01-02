/**
 * Deleting a sale for good — what it undoes, computed once for the confirmation window and the store.
 *
 * An invoice goes with its returns (a return can also go alone). What each invoice still counts in
 * the books is undone; a voided invoice already gave everything back, so only its record goes:
 *  • stock: each line's base quantity comes back (a return's goes out again): 1 carton of 5 kg = +5 kg;
 *  • money: the drawer and the card no longer count what was paid (a return's refund comes back in);
 *  • the customer's debt: the part left on credit comes off (a return put on the debt comes back on);
 *  • the part paid above the invoice toward an old debt (its "فائض دفع" payment) is undone too;
 *  • coupons: the one the invoice earned goes, unless another invoice already used it; the one it
 *    used can be used again.
 */
import type { Coupon, Payment, Sale, SaleItem, Snapshot } from "@/lib/types";
import { isAdHoc } from "@/lib/cart";
import { round2, round3, sum2 } from "@/lib/money";

export type SaleErase = {
  sale: Sale;
  /** the invoice and its returns (or the return alone) */
  group: Sale[];
  /** the ones not voided: what they still count is undone */
  live: Sale[];
  items: SaleItem[];
  /** per product: base quantity that comes back into stock (negative: goes out), and the lines it is in */
  stock: { productId: string; name: string; back: number; lines: { qty: number; unit: string }[] }[];
  /** what the drawer, the card and the customer's debt lose (negative: gain) */
  cash: number;
  card: number;
  credit: number;
  /** the payment made above the invoice toward the customer's old debt, undone with it */
  excess: Payment[];
  excessTotal: number;
  /** coupons: earned and unused (deleted), used by these invoices (freed), earned but spent elsewhere (kept) */
  couponsGone: Coupon[];
  couponsFreed: Coupon[];
  couponsKept: Coupon[];
  /** the invoice had returns: they go with it */
  withReturns: boolean;
};

/** The returns of an invoice (linked by id, or by the old "REF · reason" note). */
export function returnsOf(v: Pick<Snapshot, "sales">, sale: Sale): Sale[] {
  return v.sales.filter((x) => x.status === "return" && x.id !== sale.id
    && (x.returnOf === sale.id || (!x.returnOf && (x.note ?? "").startsWith(`${sale.ref} ·`))));
}

export function planSaleErase(v: Pick<Snapshot, "sales" | "saleItems" | "payments" | "coupons">, saleId: string): SaleErase | null {
  const sale = v.sales.find((x) => x.id === saleId);
  if (!sale) return null;
  const returns = sale.status === "return" ? [] : returnsOf(v, sale);
  const group = [sale, ...returns];
  const live = group.filter((x) => x.status !== "void");
  const ids = new Set(group.map((x) => x.id));
  const liveIds = new Set(live.map((x) => x.id));
  const items = v.saleItems.filter((i) => ids.has(i.saleId));

  const stockMap = new Map<string, SaleErase["stock"][number]>();
  for (const i of items) {
    if (!liveIds.has(i.saleId) || isAdHoc(i.productId)) continue;
    const s = stockMap.get(i.productId) ?? { productId: i.productId, name: i.name, back: 0, lines: [] };
    s.back = round3(s.back + i.qty);
    s.lines.push({ qty: round3(i.displayQty), unit: i.unit });
    stockMap.set(i.productId, s);
  }
  const stock = [...stockMap.values()].filter((s) => Math.abs(s.back) > 0.0005);

  // only a live invoice's "paid above it" payment is undone: a voided one kept it on purpose
  const excess = sale.status === "return" || sale.status === "void" || !sale.customerId ? [] : v.payments.filter((p) =>
    p.partyType === "customer" && p.partyId === sale.customerId && p.direction === "in"
    && (p as { ref?: string | null }).ref === sale.ref && (p.note ?? "").startsWith("فائض دفع"));
  const excessTotal = round2(sum2(excess.map((p) => p.amount)));

  const earned = v.coupons.filter((c) => c.saleId && ids.has(c.saleId));
  const couponsGone = earned.filter((c) => !c.usedBy);
  const couponsKept = earned.filter((c) => Boolean(c.usedBy) && !ids.has(c.usedBy!));
  const couponsFreed = v.coupons.filter((c) => c.usedBy && liveIds.has(c.usedBy) && !ids.has(c.saleId ?? ""));

  return {
    sale, group, live, items, stock,
    cash: round2(sum2(live.map((x) => x.paidCash))),
    card: round2(sum2(live.map((x) => x.paidCard))),
    credit: round2(sum2(live.map((x) => x.paidCredit))),
    excess, excessTotal, couponsGone, couponsFreed, couponsKept,
    withReturns: returns.length > 0,
  };
}
