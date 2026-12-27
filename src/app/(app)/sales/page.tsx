"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useI18n } from "@/lib/i18n";
import { useStore, DEVICE_ICON } from "@/lib/store";
import { PageBody, PageHead } from "@/components/Page";
import { Badge, Button, Card, EmptyState, Icon, SearchInput, Segmented, Select, StatTile, TD, TH, TableWrap, cx } from "@/components/ui";
import { InvoiceSheet } from "@/components/InvoiceSheet";
import { inRange, kpis, rangeFor, toCSV } from "@/lib/metrics";
import { download } from "@/lib/download";
import { unitSymbol } from "@/lib/units";
import { staffLabel } from "@/lib/seller";

export default function SalesPage() {
  const { t, money, num, pct, date } = useI18n();
  const { snap, notify } = useStore();
  const [preset, setPreset] = useState<"today" | "week" | "month" | "all">("today");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("all");
  const [staffId, setStaffId] = useState("all");
  const [method, setMethod] = useState("all");
  const [open, setOpen] = useState<string | null>(null);

  const r = rangeFor(preset);
  const rows = useMemo(() => {
    if (!snap) return [];
    const qq = q.trim().toLowerCase();
    return snap.sales
      .filter((s) => inRange(s, r) || (preset === "all" && s.status !== "void"))
      .filter((s) => status === "all" || s.status === status)
      .filter((s) => staffId === "all" || s.staffId === staffId)
      .filter((s) =>
        method === "all" ||
        (method === "cash" && s.paidCash > 0 && s.paidCredit === 0) ||
        (method === "card" && s.paidCard > 0 && s.paidCredit === 0) ||
        (method === "credit" && s.paidCredit > 0 && s.status !== "return") ||
        (method === "split" && s.paidCredit > 0 && s.paidCash + s.paidCard > 0) ||
        (method === "return" && s.status === "return"),
      )
      .filter((s) => !qq || s.ref.toLowerCase().includes(qq) || (s.customerName ?? "").toLowerCase().includes(qq) || (s.staffName ?? "").toLowerCase().includes(qq))
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  }, [snap, r.from, r.to, preset, q, status, staffId, method]);

  if (!snap) return <div className="grid h-full place-items-center text-sm font-bold text-ink-400">{t("common.loading")}</div>;

  const k = kpis(snap, r);
  const voided = rows.filter((s) => s.status === "void").length;
  const itemsCount = snap.saleItems.filter((i) => rows.some((s) => s.id === i.saleId)).length;

  return (
    <div className="flex h-full flex-col">
      <PageHead icon="receipt" title={t("dash.sales")}
        sub={`${rows.length} ${t("kpi.invoices")} · ${money(k.revenue)} · ${t("rep.netProfit")} ${money(k.netProfit)}`}
        actions={
          <>
            <Button variant="outline" size="sm" icon="download"
              onClick={() => {
                download(`tahiro-sales-${preset}.csv`, toCSV([
                  ["ref", "date", "customer", "staff", "items", "subtotal", "discount", "tax", "total", "cash", "card", "credit", "status", "device"],
                  ...rows.map((s) => [s.ref, s.createdAt, s.customerName ?? "", staffLabel(s.staffName, t("wk.owner")), snap.saleItems.filter((i) => i.saleId === s.id).length, s.subtotal, s.discount, s.tax, s.total, s.paidCash, s.paidCard, s.paidCredit, s.status, s.device ?? ""]),
                ]));
                notify(t("rep.export"));
              }}>{t("rep.export")}</Button>
            <Link href="/pos"><Button size="sm" icon="cart">{t("act.newSale")}</Button></Link>
          </>
        } />
      <PageBody>
        <div className="mb-3 grid grid-cols-2 gap-2.5 xl:grid-cols-4">
          <StatTile icon="cash" tone="mint" label={t("rep.revenue")} value={money(k.revenue)} sub={`${t("kpi.avgBasket")} ${money(k.avgBasket)}`} />
          <StatTile icon="receipt" tone="teal" label={t("kpi.invoices")} value={num(rows.length, 0)} sub={`${num(itemsCount, 0)} ${t("pur.items")} · ${voided} void`} />
          <StatTile icon="book" tone="gold" label={t("rep.creditSales")} value={money(k.creditSales)} sub={pct(k.revenue ? k.creditSales / k.revenue : 0)} />
          <StatTile icon="trend" tone="indigo" label={t("rep.netProfit")} value={money(k.netProfit)} sub={`${t("rep.marginPct")} ${pct(k.margin)}`} />
        </div>

        <Card className="mb-3 space-y-2 p-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <Segmented size="sm" value={preset} onChange={(v) => setPreset(v)}
              options={[{ value: "today", label: t("rep.today") }, { value: "week", label: t("rep.week") }, { value: "month", label: t("rep.month") }, { value: "all", label: t("common.all") }]} />
            <SearchInput value={q} onChange={setQ} placeholder={`${t("common.search")} · ${t("common.ref")} · ${t("pos.customer")}`} className="min-w-48 flex-1" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select className="h-9 w-auto text-[11.5px]" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="all">{t("common.status")}: {t("common.all")}</option>
              <option value="paid">{t("pos.payCash")}</option>
              <option value="partial">{t("pos.paySplit")}</option>
              <option value="credit">{t("pos.payCredit")}</option>
              <option value="return">{t("ret.items")}</option>
              <option value="void">void</option>
            </Select>
            <Select className="h-9 w-auto text-[11.5px]" value={staffId} onChange={(e) => setStaffId(e.target.value)}>
              <option value="all">{t("common.staff")}: {t("common.all")}</option>
              {snap.staff.map((s) => <option key={s.id} value={s.id}>{staffLabel(s.name, t("wk.owner"))}</option>)}
            </Select>
            <Select className="h-9 w-auto text-[11.5px]" value={method} onChange={(e) => setMethod(e.target.value)}>
              <option value="all">{t("pos.method")}: {t("common.all")}</option>
              <option value="cash">{t("pos.cash")}</option>
              <option value="card">{t("pos.card")}</option>
              <option value="credit">{t("pos.credit")}</option>
              <option value="split">{t("pos.paySplit")}</option>
            </Select>
            <span className="ms-auto text-[11px] font-bold text-ink-400">
              {date(new Date(r.from).toISOString())} → {preset === "all" ? t("common.all") : date(new Date(Math.min(r.to, Date.now())).toISOString())}
            </span>
          </div>
        </Card>

        {rows.length === 0 ? (
          <Card><EmptyState icon="receipt" title={t("dash.noData")} hint={t("pos.empty")} /></Card>
        ) : (
          <Card>
            <TableWrap className="max-h-[62vh]">
              <thead>
                <tr>
                  <TH>{t("common.ref")}</TH><TH>{t("common.date")}</TH><TH>{t("pos.customer")}</TH><TH>{t("common.staff")}</TH>
                  <TH align="center">{t("pur.items")}</TH><TH align="end">{t("pos.cash")}</TH><TH align="end">{t("pos.card")}</TH>
                  <TH align="end">{t("pos.credit")}</TH><TH align="end">{t("common.total")}</TH><TH align="center">{t("common.status")}</TH><TH align="center">{t("common.actions")}</TH>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 300).map((s) => {
                  const items = snap.saleItems.filter((i) => i.saleId === s.id);
                  return (
                    <tr key={s.id} className={cx("transition hover:bg-brand-50/40 dark:hover:bg-white/[0.03]", s.status === "void" && "opacity-55")}>
                      <TD className="tnum whitespace-nowrap text-[12px] font-extrabold text-brand-700 dark:text-brand-300">{s.ref}</TD>
                      <TD className="tnum whitespace-nowrap text-[11px] font-bold text-ink-500">
                        {date(s.createdAt, "datetime")}
                        <span className="ms-1 text-ink-400">{DEVICE_ICON[s.device ?? ""] ?? ""}</span>
                      </TD>
                      <TD className="max-w-40 truncate text-[11.5px] font-bold">{s.customerName ?? <span className="text-ink-400">{t("pos.walkIn")}</span>}</TD>
                      <TD className="max-w-36 truncate text-[11.5px] font-bold text-ink-500">{staffLabel(s.staffName, t("wk.owner")) || "—"}</TD>
                      <TD align="center">
                        <span className="tnum text-[11.5px] font-extrabold">{items.length}</span>
                        <span className="block max-w-40 truncate text-[9.5px] font-bold text-ink-400">{items.slice(0, 2).map((i) => `${i.name} ${num(i.displayQty, 1)}${unitSymbol(i.unit)}`).join(" · ")}</span>
                      </TD>
                      <TD align="end" className="tnum text-[11.5px] font-bold text-emerald-600 dark:text-emerald-400">{s.paidCash ? money(s.paidCash) : "—"}</TD>
                      <TD align="end" className="tnum text-[11.5px] font-bold text-sky-600 dark:text-sky-400">{s.paidCard ? money(s.paidCard) : "—"}</TD>
                      <TD align="end" className="tnum text-[11.5px] font-bold text-amber-600 dark:text-amber-400">{s.paidCredit ? money(s.paidCredit) : "—"}</TD>
                      <TD align="end" className="tnum text-[12.5px] font-extrabold">{money(s.total)}</TD>
                      <TD align="center">
                        <Badge tone={s.status === "void" ? "rose" : s.status === "return" ? "indigo" : s.status === "paid" ? "mint" : s.status === "partial" ? "teal" : "amber"}>
                          {s.status === "void" ? "void" : s.status === "return" ? t("ret.items") : s.status === "paid" ? t("pos.payCash") : s.status === "partial" ? t("pos.paySplit") : t("pos.credit")}
                        </Badge>
                      </TD>
                      <TD align="center">
                        <button onClick={() => setOpen(s.id)} className="inline-flex items-center gap-1 rounded-lg border border-ink-200 px-2 py-1 text-[10.5px] font-extrabold text-ink-600 transition hover:border-brand-400 hover:text-brand-700 dark:border-white/10 dark:text-ink-200">
                          <Icon name="eye" size={12} /> {t("common.view")}
                        </button>
                      </TD>
                    </tr>
                  );
                })}
              </tbody>
            </TableWrap>
            {rows.length > 300 ? (
              <p className="border-t border-ink-100 p-2.5 text-center text-[11px] font-bold text-ink-400 dark:border-white/[0.07]">
                300 / {num(rows.length, 0)} — {t("rep.export")} CSV
              </p>
            ) : null}
          </Card>
        )}
      </PageBody>
      <InvoiceSheet saleId={open} onClose={() => setOpen(null)} />
    </div>
  );
}
