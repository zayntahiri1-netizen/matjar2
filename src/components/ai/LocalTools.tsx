"use client";
/**
 * The AI center's tools that think on this device (no internet): stock, buying, prices, sales,
 * customers and watching. Each one reads the shown shop and says what to do.
 */
import React, { useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { useStore } from "@/lib/store";
import { Badge, Button, Input, cx } from "@/components/ui";
import type { Snapshot } from "@/lib/types";
import { unitSymbol } from "@/lib/units";
import * as I from "@/lib/ai/insights";
import { Bar, Choice, CopyButton, Empty, Figure, Row, WaButton, daysLabel } from "./kit";

type P = { v: Snapshot };
const pct = (x: number) => `${Math.round(x * 100)}%`;
const dayIso = (t: number) => new Date(t).toISOString();

/* 1 ─ when does it run out */
export function StockoutTool({ v }: P) {
  const { t, qtyNum, date , lang } = useI18n();
  const rows = useMemo(() => I.stockouts(v), [v]);
  if (!rows.length) return <Empty text={t("ai.stockout.none")} />;
  return (
    <div className="space-y-1.5">
      {rows.map((r) => (
        <Row key={r.product.id} tone={r.daysLeft <= 0 ? "rose" : r.daysLeft <= 3 ? "rose" : r.daysLeft <= 7 ? "amber" : "indigo"}
          title={r.product.name}
          sub={`${qtyNum(Math.max(0, r.product.stock))} ${unitSymbol(r.product.baseUnit)} · ${t("ai.stockout.perDay", { x: `${qtyNum(r.perDay)} ${unitSymbol(r.product.baseUnit)}` })}`}
          end={<span className={r.daysLeft <= 3 ? "text-rose-600" : r.daysLeft <= 7 ? "text-amber-600" : ""}>
            {r.daysLeft <= 0 ? t("ai.stockout.out") : t("ai.stockout.left", { n: daysLabel(r.daysLeft, lang) })}
            <span className="block text-[10px] font-bold text-ink-400">{r.daysLeft > 0 ? date(dayIso(r.runsOutAt), "short") : ""}</span>
          </span>} />
      ))}
    </div>
  );
}

/* 2 ─ the buying plan */
export function ReorderTool({ v }: P) {
  const { t, money, qtyNum, unitName , lang } = useI18n();
  const [days, setDays] = useState(14);
  const groups = useMemo(() => I.reorderPlan(v, days), [v, days]);
  const text = (g: I.ReorderGroup) => [
    t("ai.reorder.msg", { shop: v.shop.name }),
    ...g.lines.map((l) => `- ${qtyNum(l.qty)} ${unitName(l.unit)} ${l.product.name}`),
    t("ai.reorder.thanks"),
  ].join("\n");
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11.5px] font-extrabold text-ink-500">{t("ai.forDays")}</span>
        <Choice value={days} onChange={setDays} options={[7, 14, 30].map((d) => ({ value: d, label: daysLabel(d, lang) }))} />
      </div>
      {!groups.length ? <Empty text={t("ai.reorder.none")} /> : groups.map((g) => (
        <div key={g.supplierId ?? "-"} className="rounded-2xl border border-ink-100 p-2.5 dark:border-white/[0.07]">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <span className="text-[13px] font-extrabold">🚚 {g.supplierName || t("ai.reorder.noSupplier")}</span>
            <span className="tnum text-[12px] font-extrabold text-indigo-700 dark:text-indigo-300">{money(g.total)}</span>
            <span className="ms-auto flex gap-1.5">
              <CopyButton text={text(g)} />
              <WaButton phone={g.phone} text={text(g)} />
            </span>
          </div>
          <div className="space-y-1">
            {g.lines.map((l) => (
              <div key={l.product.id} className="flex items-center gap-2 text-[12px] font-bold">
                <span className="min-w-0 flex-1 truncate">{l.product.name}</span>
                <span className="tnum text-ink-400">{l.daysLeft > 0 ? daysLabel(l.daysLeft, lang) : t("ai.stockout.out")}</span>
                <span className="tnum w-28 text-end font-extrabold">{qtyNum(l.qty)} {unitName(l.unit)}</span>
                <span className="tnum w-28 whitespace-nowrap text-end text-ink-500">{money(l.cost)}</span>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/* 3 ─ sleeping stock */
export function DeadTool({ v }: P) {
  const { t, money, qtyNum , lang } = useI18n();
  const [days, setDays] = useState(60);
  const d = useMemo(() => I.deadStockRows(v, days), [v, days]);
  return (
    <div className="space-y-3">
      <Choice value={days} onChange={setDays} options={[30, 60, 90].map((x) => ({ value: x, label: daysLabel(x, lang) }))} />
      {!d.rows.length ? <Empty text={t("ai.dead.none")} /> : (
        <>
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-[12.5px] font-extrabold text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
            {t("ai.dead.total", { x: money(d.value), p: Math.round(d.share * 100) })}
          </p>
          <div className="space-y-1.5">
            {d.rows.map((r) => (
              <Row key={r.product.id} tone="amber" title={r.product.name}
                sub={`${t("ai.dead.idle", { n: daysLabel(r.idleDays, lang) })} · ${qtyNum(r.product.stock)} ${unitSymbol(r.product.baseUnit)}`}
                end={<>{money(r.value)}<span className="block text-[10.5px] font-extrabold text-mint-700 dark:text-mint-300">{r.discountPct ? t("ai.dead.discount", { p: r.discountPct }) : ""}</span></>}>
                {!r.discountPct ? <p className="mt-1 text-[10.5px] font-bold text-ink-400">{t("ai.dead.noDiscount")}</p> : null}
              </Row>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/* 4 ─ ABC */
export function AbcTool({ v }: P) {
  const { t, money } = useI18n();
  const a = useMemo(() => I.abc(v), [v]);
  const share = (c: "A" | "B" | "C") => (a.total > 0 ? Math.round((a.revenue[c] / a.total) * 100) : 0);
  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-3">
        <Figure label="A" value={t("ai.abc.A", { n: a.counts.A, p: share("A") })} tone="mint" />
        <Figure label="B" value={t("ai.abc.B", { n: a.counts.B, p: share("B") })} tone="indigo" />
        <Figure label="C" value={t("ai.abc.C", { n: a.counts.C, p: share("C") })} />
      </div>
      {a.unsold ? <p className="text-[11.5px] font-bold text-ink-500">{t("ai.abc.unsold", { n: a.unsold })}</p> : null}
      <div className="space-y-1.5">
        {a.rows.filter((r) => r.cls === "A").map((r) => (
          <Row key={r.product.id} tone="mint" title={r.product.name}
            sub={<span className="flex items-center gap-2"><span className="w-24"><Bar value={r.share / Math.max(0.0001, a.rows[0]?.share ?? 1)} tone="mint" /></span>{pct(r.share)}</span>}
            end={<>{money(r.revenue)}<span className="block text-[10.5px] text-ink-400">{money(r.profit)}</span></>} />
        ))}
      </div>
    </div>
  );
}

/* 5 ─ prices */
export function PricesTool({ v }: P) {
  const { t, money, unitName } = useI18n();
  const { upsert, notify, isOwner, can } = useStore();
  const [target, setTarget] = useState(String(v.shop.defaultMargin || 15));
  const [done, setDone] = useState<Record<string, boolean>>({});
  const rows = useMemo(() => I.priceReview(v, Number(target) || 15), [v, target]);
  const mayEdit = isOwner || can("canManageStock");
  const apply = (r: I.PriceRow) => {
    const key = `${r.product.id}-${r.unit ?? ""}`;
    if (r.unit) upsert("products", { id: r.product.id, conversions: r.product.conversions.map((c) => (c.unit === r.unit ? { ...c, price: r.suggested } : c)) }, `سعر ${r.unit} لـ ${r.product.name}: ${r.suggested} (مراجعة الأسعار)`);
    else upsert("products", { id: r.product.id, sellPrice: r.suggested }, `سعر ${r.product.name}: ${r.sell} → ${r.suggested} (مراجعة الأسعار)`);
    setDone((d) => ({ ...d, [key]: true }));
    notify(t("ai.applied"));
  };
  return (
    <div className="space-y-3">
      <label className="flex items-center gap-2 text-[11.5px] font-extrabold text-ink-500">
        {t("ai.prices.target")}
        <span className="w-20"><Input value={target} onChange={(e) => setTarget(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" className="tnum h-9 text-center" /></span> %
      </label>
      {!rows.length ? <Empty text={t("ai.prices.none")} /> : (
        <div className="space-y-1.5">
          {rows.map((r) => {
            const key = `${r.product.id}-${r.unit ?? ""}`;
            return (
              <Row key={key} tone={r.kind === "thin" ? "amber" : "rose"} title={r.product.name}
                sub={<>
                  <Badge tone={r.kind === "thin" ? "amber" : "rose"}>{r.kind === "pack" ? t("ai.prices.pack", { u: unitName(r.unit!) }) : t(`ai.prices.${r.kind}`)}</Badge>
                  <span className="ms-2">{t("ai.prices.cost", { x: money(r.cost) })} · {money(r.sell)} · {pct(r.margin)}</span>
                </>}
                end={done[key] ? <span className="text-mint-600">✓ {money(r.suggested)}</span> : mayEdit ? (
                  <Button size="xs" variant="mint" onClick={() => apply(r)}>{t("ai.apply")} {money(r.suggested)}</Button>
                ) : money(r.suggested)} />
            );
          })}
        </div>
      )}
    </div>
  );
}

/* 6 ─ duplicates */
export function DupsTool({ v }: P) {
  const { t, qtyNum } = useI18n();
  const { upsert, notify, isOwner, can } = useStore();
  const [stopped, setStopped] = useState<Record<string, boolean>>({});
  const rows = useMemo(() => I.duplicates(v), [v]);
  const mayEdit = isOwner || can("canManageStock");
  if (!rows.length) return <Empty text={t("ai.dups.none")} />;
  return (
    <div className="space-y-2">
      <p className="text-[11.5px] font-bold text-ink-500">{t("ai.dups.hint")}</p>
      {rows.map((r) => (
        <div key={`${r.a.id}-${r.b.id}`} className="rounded-2xl border border-ink-100 p-2 dark:border-white/[0.07]">
          <Badge tone={r.why === "barcode" ? "rose" : "amber"}>{t(r.why === "barcode" ? "ai.dups.barcode" : "ai.dups.name")} · {pct(r.score)}</Badge>
          {[r.a, r.b].map((p) => (
            <div key={p.id} className="mt-1.5 flex items-center gap-2 text-[12px] font-bold">
              <span className={cx("min-w-0 flex-1 truncate", stopped[p.id] && "line-through opacity-50")}>{p.name}</span>
              <span className="tnum text-ink-400">{qtyNum(p.stock)} {unitSymbol(p.baseUnit)}</span>
              {mayEdit && !stopped[p.id] ? (
                <Button size="xs" variant="outline" onClick={() => {
                  if (!confirm(`${t("ai.dups.stop")}: ${p.name}?`)) return;
                  upsert("products", { id: p.id, active: false }, `إيقاف منتج مكرر: ${p.name}`);
                  setStopped((s) => ({ ...s, [p.id]: true }));
                  notify(t("ai.dups.stopped", { name: p.name }));
                }}>{t("ai.dups.stop")}</Button>
              ) : null}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/* 7 ─ forecast */
export function ForecastTool({ v }: P) {
  const { t, money, lang } = useI18n();
  const f = useMemo(() => I.forecast(v), [v]);
  const max = Math.max(1, ...f.days.map((d) => d.revenue));
  const wd = new Intl.DateTimeFormat(lang, { weekday: "long", day: "numeric", month: "short" });
  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-3">
        <Figure label={t("ai.t.forecast")} value={money(f.total)} tone="indigo" sub={t(`ai.forecast.${f.confidence}`)} />
        <Figure label={t("ai.forecast.profitL")} value={money(f.profit)} tone="mint" />
        <Figure label={t("ai.forecast.vsL")} value={`${f.change >= 0 ? "+" : ""}${Math.round(f.change * 100)}%`} tone={f.change >= 0 ? "mint" : "rose"} sub={money(f.lastWeek)} />
      </div>
      <div className="space-y-1.5">
        {f.days.map((d) => (
          <div key={d.day} className="flex items-center gap-2 text-[12px] font-bold">
            <span className="w-32 shrink-0 truncate text-ink-500">{wd.format(new Date(d.day))}</span>
            <div className="flex-1"><Bar value={d.revenue / max} /></div>
            <span className="tnum w-24 text-end font-extrabold">{money(d.revenue)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* 8 ─ busy hours */
export function PeakTool({ v }: P) {
  const { t, money, lang } = useI18n();
  const m = useMemo(() => I.peakMap(v), [v]);
  const hours = m.hours.filter((h) => h.invoices > 0).map((h) => h.hour);
  const wd = (d: number) => new Intl.DateTimeFormat(lang, { weekday: "short" }).format(new Date(2024, 0, 7 + d));
  const hh = (h: number) => `${String(h).padStart(2, "0")}:00`;
  if (!hours.length) return <Empty text={t("ai.empty")} />;
  return (
    <div className="space-y-3">
      <div className="overflow-x-auto">
        <table className="tnum border-separate border-spacing-0.5 text-[9.5px] font-extrabold">
          <thead><tr><th />{hours.map((h) => <th key={h} className="px-0.5 text-ink-400">{h}</th>)}</tr></thead>
          <tbody>
            {[1, 2, 3, 4, 5, 6, 0].map((d) => (
              <tr key={d}>
                <td className="pe-1 text-ink-500">{wd(d)}</td>
                {hours.map((h) => {
                  const c = m.grid.find((x) => x.day === d && x.hour === h)!;
                  const a = c.revenue / m.max;
                  return <td key={h} title={`${wd(d)} ${hh(h)} · ${money(c.revenue)} · ${c.invoices}`}
                    className="size-6 rounded" style={{ background: a > 0 ? `rgba(79,70,229,${0.12 + a * 0.88})` : "rgba(148,163,184,0.12)" }} />;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="space-y-1 text-[12.5px] font-extrabold">
        {m.top.map((c) => <p key={`${c.day}-${c.hour}`}>🔥 {t("ai.peak.top", { d: wd(c.day), h: hh(c.hour) })} · <span className="tnum text-indigo-700 dark:text-indigo-300">{money(c.revenue)}</span></p>)}
        {m.quiet.map((h) => <p key={h.hour} className="text-ink-500">🌙 {t("ai.peak.quiet", { h: hh(h.hour) })}</p>)}
      </div>
      <p className="text-[11.5px] font-bold text-ink-500">{t("ai.peak.tip")}</p>
    </div>
  );
}

/* 9 ─ sold together */
export function BasketTool({ v }: P) {
  const { t } = useI18n();
  const b = useMemo(() => I.basketPairs(v), [v]);
  if (!b.pairs.length) return <Empty text={t("ai.basket.none")} />;
  return (
    <div className="space-y-1.5">
      {b.pairs.map((p) => (
        <Row key={`${p.a.id}-${p.b.id}`} tone="indigo" title={`${p.a.name}  +  ${p.b.name}`}
          sub={t("ai.basket.row", { n: p.together, p: Math.round(p.confidence * 100) })} end={`×${p.lift}`} />
      ))}
    </div>
  );
}

/* 10 ─ customer groups */
export function SegmentsTool({ v }: P) {
  const { t, money , lang } = useI18n();
  const s = useMemo(() => I.segments(v), [v]);
  const present = s.order.filter((k) => s.rows.some((r) => r.segment === k));
  const [seg, setSeg] = useState<I.Segment>(present.includes("atRisk") ? "atRisk" : present[0] ?? "champions");
  if (!s.rows.length) return <Empty text={t("ai.empty")} />;
  const list = s.rows.filter((r) => r.segment === seg);
  return (
    <div className="space-y-3">
      <Choice value={seg} onChange={setSeg} options={present.map((k) => ({ value: k, label: `${t(`ai.seg.${k}`)} (${s.rows.filter((r) => r.segment === k).length})` }))} />
      <div className="space-y-1.5">
        {list.map((r) => {
          const msg = t("ai.seg.msg", { name: r.customer.name, shop: v.shop.name });
          return (
            <Row key={r.customer.id} title={r.customer.name}
              sub={t("ai.seg.row", { d: daysLabel(r.recency, lang), f: r.frequency, m: money(r.monetary) })}
              end={seg === "atRisk" || seg === "sleeping" ? <WaButton phone={r.customer.phone} text={msg} needPhone /> : null} />
          );
        })}
      </div>
    </div>
  );
}

/* 11 ─ debts at risk */
export function RiskTool({ v }: P) {
  const { t, money , lang } = useI18n();
  const rows = useMemo(() => I.creditRisk(v), [v]);
  if (!rows.length) return <Empty text={t("ai.debt.none")} />;
  return (
    <div className="space-y-1.5">
      {rows.map((r) => {
        const msg = I.debtText({ name: r.customer.name, amount: money(r.balance), shop: v.shop.name, tone: "formal" });
        return (
          <Row key={r.customer.id} tone={r.level === "high" ? "rose" : r.level === "mid" ? "amber" : "mint"} title={r.customer.name}
            sub={[
              r.overdue > 0 ? t("ai.risk.overdue", { x: money(r.overdue) }) : null,
              r.daysSincePay !== null && r.daysSincePay > 20 ? t("ai.risk.noPay", { n: daysLabel(r.daysSincePay, lang) }) : null,
              r.overLimit ? t("ai.risk.over") : null,
              r.growing ? t("ai.risk.growing") : null,
            ].filter(Boolean).join(" · ") || t(`ai.risk.adv.${r.level}`)}
            end={<>{money(r.balance)}<span className="block"><Badge tone={r.level === "high" ? "rose" : r.level === "mid" ? "amber" : "mint"}>{t(`ai.risk.${r.level}`)} · {r.score}</Badge></span></>}>
            <div className="mt-1.5 flex items-center gap-2">
              <span className="min-w-0 flex-1 text-[10.5px] font-bold text-ink-400">{t(`ai.risk.adv.${r.level}`)}</span>
              {r.level !== "low" ? <WaButton phone={r.customer.phone} text={msg} needPhone /> : null}
            </div>
          </Row>
        );
      })}
    </div>
  );
}

/* 12 ─ what looks wrong */
export function AnomaliesTool({ v }: P) {
  const { t, money, qtyNum, date } = useI18n();
  const rows = useMemo(() => I.anomalies(v), [v]);
  if (!rows.length) return <Empty text={t("ai.an.none")} />;
  const icon: Record<I.Finding["kind"], string> = { belowCost: "📉", bigDiscount: "🏷️", priceTypo: "⌨️", dupPurchase: "🧾", costJump: "📦", negativeStock: "➖", bigExpense: "💸" };
  return (
    <div className="space-y-1.5">
      {rows.map((f, k) => (
        <Row key={k} tone={f.level === "high" ? "rose" : "amber"}
          title={<>{icon[f.kind]} {t(`ai.an.${f.kind}`, { ref: f.ref, x: f.kind === "negativeStock" ? qtyNum(f.amount) : money(f.amount), extra: f.extra ?? "" })}</>}
          sub={date(dayIso(f.at), "datetime")} />
      ))}
    </div>
  );
}

/* 13 ─ the sellers */
export function SellersTool({ v }: P) {
  const { t, money } = useI18n();
  const rows = useMemo(() => I.sellerWatch(v), [v]);
  if (!rows.length) return <Empty text={t("ai.empty")} />;
  return (
    <div className="space-y-1.5">
      {rows.map((r) => (
        <Row key={r.staffId} tone={r.flags.length ? "amber" : "mint"} title={r.name}
          sub={`${t("ai.sel.invoices")} ${r.invoices} · ${t("ai.sel.basket")} ${money(r.avgBasket)} · ${t("ai.sel.discountCol")} ${pct(r.discountRate)} · ${t("ai.sel.voidsCol")} ${r.voids} · ${t("ai.sel.returnsCol")} ${r.returns} · ${t("ai.sel.credit")} ${pct(r.creditRate)}`}
          end={money(r.revenue)}>
          <div className="mt-1 flex flex-wrap gap-1">
            {r.flags.length ? r.flags.map((f) => <Badge key={f} tone="amber">{t(`ai.sel.${f}`)}</Badge>) : <Badge tone="mint">{t("ai.sel.ok")}</Badge>}
          </div>
        </Row>
      ))}
    </div>
  );
}

/* 14 ─ the shop's health */
export function HealthTool({ v }: P) {
  const { t } = useI18n();
  const h = useMemo(() => I.health(v), [v]);
  const word = h.score >= 75 ? "good" : h.score >= 50 ? "ok" : "bad";
  const tone = h.score >= 75 ? "mint" : h.score >= 50 ? "amber" : "rose";
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-4 rounded-2xl border border-ink-100 p-3 dark:border-white/[0.07]">
        <div className="relative grid size-24 shrink-0 place-items-center rounded-full"
          style={{ background: `conic-gradient(${tone === "mint" ? "#10b981" : tone === "amber" ? "#f59e0b" : "#e11d48"} ${h.score * 3.6}deg, rgba(148,163,184,.18) 0)` }}>
          <div className="grid size-[76px] place-items-center rounded-full bg-white dark:bg-ink-900">
            <span className="tnum text-2xl font-extrabold">{h.score}</span>
          </div>
        </div>
        <div>
          <p className="text-lg font-extrabold">{t(`ai.health.${word}`)}</p>
          <p className="text-[11.5px] font-bold text-ink-500">{t("ai.s.health")}</p>
        </div>
      </div>
      <div className="space-y-2">
        {h.parts.map((p) => (
          <div key={p.key}>
            <div className="mb-1 flex items-center justify-between text-[12px] font-extrabold">
              <span>{t(`ai.health.${p.key}`)}</span>
              <span className="tnum">{p.score}</span>
            </div>
            <Bar value={p.score / 100} tone={p.score >= 75 ? "mint" : p.score >= 50 ? "amber" : "rose"} />
            {p.score < 60 ? <p className="mt-1 text-[11px] font-bold text-ink-500">→ {t(`ai.health.adv.${p.key}`)}</p> : null}
          </div>
        ))}
      </div>
    </div>
  );
}
