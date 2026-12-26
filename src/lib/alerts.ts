import type { Snapshot } from "@/lib/types";
import { DAY, capital, deadStock, expirySoon, kpis, lowStock, productStats, rangeFor, ratios } from "@/lib/metrics";

export type AlertSeverity = "critical" | "warn" | "info" | "ok";

export type Alert = {
  id: string;
  severity: AlertSeverity;
  icon: "alert" | "box" | "calendar" | "book" | "clock" | "cloud" | "flame" | "shield" | "percent" | "truck" | "trend";
  titleKey: string;
  title?: string;
  detail?: string;
  href: string;
  value?: number;
  /** how urgent: lower = show first */
  rank: number;
};

/**
 * The shop's autonomous advisor: everything that needs the owner's attention
 * right now, computed from the live snapshot (works offline too).
 */
export function buildAlerts(snap: Snapshot, pendingOps = 0, openShifts = 0): Alert[] {
  const out: Alert[] = [];
  const cap = capital(snap);
  const r30 = rangeFor("month");
  const k = kpis(snap, r30);
  const rt = ratios(snap, r30);
  const stats = productStats(snap, r30);

  // 1. liquidity danger: drawer cannot cover supplier debts
  if (cap.drawer < cap.payables * 0.25 && cap.payables > 0) {
    out.push({
      id: "liquidity", severity: "critical", icon: "alert", titleKey: "notif.lowLiquidity",
      href: "/settings", value: cap.drawer, rank: 0,
    });
  }

  // 2. credit sales above the safety line
  if (rt.safetyBreached) {
    out.push({ id: "safety", severity: "critical", icon: "percent", titleKey: "notif.safety", href: "/reports", value: rt.creditPct, rank: 1 });
  }

  // 3. debts older than 60 days
  const oldDebts = snap.customers.filter((c) => c.balance > 0).map((c) => {
    const oldest = snap.sales.filter((s) => s.customerId === c.id && s.paidCredit > 0).map((s) => new Date(s.createdAt).getTime()).sort((a, b) => a - b)[0];
    return { c, age: oldest ? Math.floor((Date.now() - oldest) / DAY) : 0 };
  }).filter((x) => x.age > 60 && x.c.balance > 0);
  if (oldDebts.length) {
    out.push({
      id: "overdue", severity: "warn", icon: "book", titleKey: "notif.overdue",       href: "/ledger", value: oldDebts.reduce((a, x) => a + x.c.balance, 0), rank: 2,
    });
  }

  // 4. customers over their credit limit
  const overLimit = snap.customers.filter((c) => c.creditLimit > 0 && c.balance > c.creditLimit);
  if (overLimit.length) {
    out.push({ id: "overlimit", severity: "warn", icon: "shield", titleKey: "notif.overLimit", href: "/ledger", value: overLimit.length, rank: 3 });
  }

  // 5. low / out of stock
  const low = lowStock(snap);
  const outOfStock = low.filter((p) => p.stock <= 0);
  if (low.length) {
    out.push({
      id: "lowstock", severity: outOfStock.length ? "critical" : "warn", icon: "box", titleKey: "notif.lowStock",
      href: "/inventory", value: low.length, rank: 4,
    });
  }

  // 6. expiry
  const exp = expirySoon(snap, 21);
  if (exp.length) {
    out.push({
      id: "expiry", severity: exp.some((e) => e.daysLeft < 0) ? "critical" : "warn", icon: "calendar",
      titleKey: "notif.expiry", href: "/inventory", value: exp.length, rank: 5,
    });
  }

  // 7. dead stock freezing liquidity
  const dead = deadStock(snap, 30);
  const deadValue = dead.reduce((a, d) => a + d.stockValue, 0);
  if (deadValue > Math.max(1, cap.stockValue) * 0.12) {
    out.push({ id: "dead", severity: "info", icon: "flame", titleKey: "notif.dead", href: "/reports", value: deadValue, rank: 6 });
  }

  // 8. supplier debts due
  const suppliersOwed = snap.suppliers.filter((s) => s.balance > 0);
  if (suppliersOwed.length) {
    out.push({
      id: "suppliers", severity: "info", icon: "truck", titleKey: "notif.suppliers",       href: "/purchases", value: suppliersOwed.reduce((a, s) => a + s.balance, 0), rank: 7,
    });
  }

  // 9. open shift not closed
  if (openShifts > 0) {
    out.push({ id: "shift", severity: "warn", icon: "clock", titleKey: "notif.openShift", href: "/staff", value: openShifts, rank: 8 });
  }

  // 10. offline queue
  if (pendingOps > 0) {
    out.push({ id: "sync", severity: "info", icon: "cloud", titleKey: "notif.pendingSync", href: "/settings", value: pendingOps, rank: 9 });
  }

  // 11. best opportunity: fast movers running out
  const fast = stats.filter((s) => s.sellThrough > 0.6 && s.product.stock <= s.product.minStock * 1.5 && s.soldQty > 0);
  if (fast.length) {
    out.push({ id: "reorder", severity: "info", icon: "trend", titleKey: "notif.reorder", href: "/inventory", value: fast.length, rank: 10 });
  }

  // 12. healthy profit
  if (k.netProfit > 0 && out.filter((a) => a.severity === "critical").length === 0) {
    out.push({ id: "profit", severity: "ok", icon: "shield", titleKey: "notif.profitOk", href: "/reports", value: k.netProfit, rank: 99 });
  }

  return out.sort((a, b) => a.rank - b.rank);
}

export const SEVERITY_TONE: Record<AlertSeverity, "rose" | "amber" | "teal" | "mint"> = {
  critical: "rose", warn: "amber", info: "teal", ok: "mint",
};
