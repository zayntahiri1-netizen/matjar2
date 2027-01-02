/**
 * The dashboard's comparisons: the period shown against the one before it and against the same
 * period a month (or, for 30 days, a year) earlier.
 *
 *  • today, up to now      ↔ yesterday up to the same hour · the same day last month up to the same hour
 *  • the last 7 days       ↔ the 7 days before             · the same 7 days last month
 *  • the last 30 days      ↔ the 30 days before            · the same 30 days last year
 *
 * Sales, purchases and profit are what happened inside each window (a morning is compared with the
 * same morning, never with a whole day). Liquidity and capital are what the shop held at the end of
 * each window: the money is counted again from the records up to that moment; the capital moves by
 * what the shop earned in between (sales − cost of the goods − expenses), as the capital of the
 * dashboard is the money + the stock at its cost + what is owed to the shop − what it owes.
 */
import type { Snapshot } from "@/lib/types";
import { capital, kpis, startOfDay, ts, type Range } from "@/lib/metrics";
import { round2 } from "@/lib/money";

export type ComparePeriod = "today" | "week" | "month";
export type CompareKey = "sales" | "purchases" | "profit" | "liquidity" | "capital";
export type CompareRow = {
  key: CompareKey;
  now: number;
  /** the period before, and the same period a month (30 days: a year) earlier */
  prev: number;
  prevB: number;
  /** change in %, null when there is nothing to compare with */
  pct: number | null;
  pctB: number | null;
  /** a value held at a moment (liquidity, capital), not a total over the period */
  point: boolean;
};
export type Comparison = { period: ComparePeriod; now: number; cur: Range; prev: Range; prevB: Range; rows: CompareRow[] };

/** The same moment so many calendar days away (a day is not always 24 h when the clock changes). */
export function shiftDays(t: number, days: number): number {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds()).getTime();
}

/** The same moment so many calendar months away; the 31st of a shorter month is its last day. */
export function shiftMonths(t: number, months: number): number {
  const d = new Date(t);
  const first = new Date(d.getFullYear(), d.getMonth() + months, 1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return new Date(first.getFullYear(), first.getMonth(), Math.min(d.getDate(), last), d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds()).getTime();
}

/**
 * The three windows of a period. The current one is the period the dashboard shows (today, the last
 * 7 or 30 days, to the end of today: the same figures as its tiles); the earlier ones end at the same
 * hour as now.
 */
export function compareWindows(period: ComparePeriod, now = Date.now()): { cur: Range; prev: Range; prevB: Range } {
  const today = startOfDay(new Date(now));
  const days = period === "today" ? 1 : period === "week" ? 7 : 30;
  const from = shiftDays(today, -(days - 1));
  const back = period === "month" ? 12 : 1;
  return {
    cur: { from, to: shiftDays(today, 1), label: "cur" },
    prev: { from: shiftDays(from, -days), to: shiftDays(now, -days), label: "prev" },
    prevB: { from: shiftMonths(from, -back), to: shiftMonths(now, -back), label: "prevB" },
  };
}

export const changePct = (now: number, before: number): number | null => {
  if (Math.abs(before) < 0.005) return Math.abs(now) < 0.005 ? 0 : null;
  return Math.round(((now - before) / Math.abs(before)) * 1000) / 10;
};

/** What the shop held in money (drawer + bank) at a moment: the records up to it, counted again. */
export function liquidityAt(snap: Snapshot, t: number): number {
  const before = <T extends { createdAt: string }>(rows: T[]) => rows.filter((x) => ts(x.createdAt) < t);
  return capital({ ...snap, sales: before(snap.sales), purchases: before(snap.purchases), expenses: before(snap.expenses), payments: before(snap.payments) }).liquidity;
}

/** The capital at a moment: today's capital less what the shop earned since (sales − cost − expenses). */
export function capitalAt(snap: Snapshot, t: number, now = Date.now(), capNow = capital(snap).capital): number {
  if (t >= now) return capNow;
  // everything recorded after the moment, as today's capital counts every record
  const k = kpis(snap, { from: t, to: Number.MAX_SAFE_INTEGER, label: "" });
  return round2(capNow - (k.netProfit + k.tax));
}

/**
 * The comparison rows. `flows` = what is counted (the shops and seller picked); `shops` = the shops
 * picked with every seller (money and capital belong to the shop). Without `shops` (a seller picked),
 * only sales, purchases and profit are compared.
 */
export function comparisons(flows: Snapshot, shops: Snapshot | null, period: ComparePeriod, now = Date.now()): Comparison {
  const w = compareWindows(period, now);
  const k = (snap: Snapshot, r: Range) => kpis(snap, r);
  const a = k(flows, w.cur), p = k(flows, w.prev), b = k(flows, w.prevB);
  const row = (key: CompareKey, nowV: number, prevV: number, prevBV: number, point = false): CompareRow => ({
    key, now: round2(nowV), prev: round2(prevV), prevB: round2(prevBV),
    pct: changePct(nowV, prevV), pctB: changePct(nowV, prevBV), point,
  });
  const rows: CompareRow[] = [
    row("sales", a.revenue, p.revenue, b.revenue),
    row("purchases", a.purchases, p.purchases, b.purchases),
    row("profit", a.netProfit, p.netProfit, b.netProfit),
  ];
  if (shops) {
    const cap = capital(shops);
    rows.push(row("liquidity", cap.liquidity, liquidityAt(shops, w.prev.to), liquidityAt(shops, w.prevB.to), true));
    rows.push(row("capital", cap.capital, capitalAt(shops, w.prev.to, now, cap.capital), capitalAt(shops, w.prevB.to, now, cap.capital), true));
  }
  return { period, now, ...w, rows };
}
