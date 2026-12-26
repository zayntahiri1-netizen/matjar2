"use client";

import { useRouter } from "next/navigation";
import React, { useEffect, useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { useStore } from "@/lib/store";
import { PageBody, PageHead, SectionCard } from "@/components/Page";
import { Badge, Button, Card, EmptyState, Field, Icon, Input, Keypad, Modal, Progress, cx } from "@/components/ui";
import { PaymentModal, StatementSheet, type PartyType } from "@/components/LedgerModals";
import { ageingFor, partyTotals, productStats, rangeFor } from "@/lib/metrics";
import { guessSeries, recall, type RecallMatch } from "@/lib/recall";
import { lineFrom, stockIn } from "@/lib/cart";
import { unitSymbol } from "@/lib/units";
import type { Customer, Product, Supplier } from "@/lib/types";

const LS_RECENT = "tahiro.recall.recent";

export default function RecallPage() {
  const { t, money, num, pct, date, lang } = useI18n();
  const { snap, addLine, updateTab, tabs, activeTabId, newTab, upsert, notify } = useStore();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [showPad, setShowPad] = useState(true);
  const [chosen, setChosen] = useState<RecallMatch | null>(null);
  const [recent, setRecent] = useState<string[]>([]);
  const [payFor, setPayFor] = useState<{ type: PartyType; id: string; name: string; balance: number } | null>(null);
  const [stmtFor, setStmtFor] = useState<{ type: PartyType; id: string; name: string } | null>(null);
  const [codeFor, setCodeFor] = useState<{ kind: "product" | "customer" | "supplier"; id: string; code: string } | null>(null);

  useEffect(() => {
    try { setRecent(JSON.parse(localStorage.getItem(LS_RECENT) ?? "[]") as string[]); } catch { /* ignore */ }
    // deep links: /recall?c=201 (customer) · ?s=301 (supplier) · ?p=101 (product)
    const params = new URLSearchParams(window.location.search);
    const seed = params.get("c") ?? params.get("s") ?? params.get("p") ?? params.get("q");
    if (seed) setQ(seed);
  }, []);

  const pushRecent = (code: string) => {
    setRecent((r) => {
      const next = [code, ...r.filter((x) => x !== code)].slice(0, 10);
      try { localStorage.setItem(LS_RECENT, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  };

  const matches = useMemo(() => (snap ? recall(snap, q) : []), [snap, q]);
  const series = guessSeries(q);

  if (!snap) return <div className="grid h-full place-items-center text-sm font-bold text-ink-400">{t("common.loading")}</div>;

  const stats30 = productStats(snap, rangeFor("month"));

  const openMatch = (m: RecallMatch) => {
    setChosen(m);
    pushRecent(m.kind === "product" ? (m.product.code ?? m.product.sku ?? "") : m.kind === "customer" ? (m.customer.code ?? "") : (m.supplier.code ?? ""));
  };

  const addToInvoice = (p: Product) => {
    const tabId = activeTabId || tabs[0]?.id || newTab();
    addLine(tabId, lineFrom(p));
    notify(`${p.emoji} ${p.name} → ${t("pos.cart")}`);
    router.push("/pos");
  };

  const attachCustomer = (c: Customer) => {
    const tabId = activeTabId || tabs[0]?.id || newTab();
    updateTab(tabId, { customerId: c.id, customerName: c.name });
    notify(`${t("pos.customer")}: ${c.name}`);
    router.push("/pos");
  };

  const counts = {
    product: snap.products.length,
    customer: snap.customers.length,
    supplier: snap.suppliers.length,
  };

  return (
    <div className="flex h-full flex-col">
      <PageHead icon="tag" title={t("rc.title")} sub={t("rc.sub")}
        actions={
          <>
            <Button variant="outline" size="sm" icon={showPad ? "list" : "grid"} onClick={() => setShowPad(!showPad)}>{t("rc.keypad")}</Button>
            <Button variant="outline" size="sm" icon="x" onClick={() => { setQ(""); setChosen(null); }}>{t("rc.clear")}</Button>
          </>
        } />
      <PageBody>
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="space-y-3">
            {/* the one box that resolves everything */}
            <Card className="overflow-hidden">
              <div className="brand-gradient px-4 py-4 text-white">
                <div className="flex items-center gap-3">
                  <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-white/15 text-white"><Icon name="tag" size={24} /></span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-extrabold tracking-wide uppercase opacity-80">{t("rc.enter")}</p>
                    <input
                      value={q}
                      onChange={(e) => { setQ(e.target.value); setChosen(null); }}
                      onKeyDown={(e) => { if (e.key === "Enter" && matches[0]) openMatch(matches[0]); }}
                      placeholder={t("rc.placeholder")}
                      autoFocus
                      className="tnum mt-0.5 w-full bg-transparent text-3xl font-extrabold tracking-wider text-white outline-none placeholder:text-white/45 sm:text-4xl"
                    />
                  </div>
                  {q ? (
                    <button onClick={() => setQ("")} className="grid size-9 shrink-0 place-items-center rounded-xl bg-white/15 transition hover:bg-white/25"><Icon name="x" size={16} /></button>
                  ) : null}
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {([["product", "1xx"], ["customer", "2xx"], ["supplier", "3xx"]] as const).map(([k, pref]) => (
                    <span key={k} className={cx("inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[10.5px] font-extrabold transition",
                      series === k ? "bg-white text-ink-900" : "bg-white/12 text-white/85")}>
                      <Icon name={k === "product" ? "box" : k === "customer" ? "user" : "truck"} size={12} />
                      {pref} {t(`rc.${k}`)} · {num(counts[k], 0)}
                    </span>
                  ))}
                </div>
              </div>

              {/* results */}
              <div className="thin-scroll max-h-[46vh] divide-y divide-ink-100 overflow-y-auto dark:divide-white/[0.06]">
                {!q ? (
                  <div className="p-4">
                    <p className="mb-2 text-[11px] font-extrabold text-ink-500 dark:text-ink-300">{t("rc.recent")}</p>
                    {recent.length ? (
                      <div className="flex flex-wrap gap-1.5">
                        {recent.map((c) => (
                          <button key={c} onClick={() => setQ(c)} className="tnum rounded-xl border border-ink-200 px-3 py-1.5 text-[12px] font-extrabold transition hover:border-brand-500 hover:bg-brand-50 dark:border-white/10 dark:hover:bg-white/5">{c}</button>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11.5px] font-bold text-ink-400">{t("rc.seriesHint")}</p>
                    )}
                    <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {snap.products.slice(0, 2).map((p) => (
                        <QuickChip key={p.id} code={p.code ?? ""} label={p.name} emoji={p.emoji} onClick={() => { setQ(p.code ?? ""); openMatch({ kind: "product", score: 0, product: p, why: "code" }); }} />
                      ))}
                      {snap.customers.filter((c) => c.balance > 0).slice(0, 1).map((c) => (
                        <QuickChip key={c.id} code={c.code ?? ""} label={c.name} emoji="👤" tone="amber" onClick={() => { setQ(c.code ?? ""); openMatch({ kind: "customer", score: 0, customer: c, why: "code" }); }} />
                      ))}
                      {snap.suppliers.filter((s) => s.balance > 0).slice(0, 1).map((s) => (
                        <QuickChip key={s.id} code={s.code ?? ""} label={s.name} emoji="🚚" tone="rose" onClick={() => { setQ(s.code ?? ""); openMatch({ kind: "supplier", score: 0, supplier: s, why: "code" }); }} />
                      ))}
                    </div>
                  </div>
                ) : matches.length === 0 ? (
                  <EmptyState icon="search" title={t("rc.notFound")} hint={`${q} · ${t("rc.seriesHint")}`} />
                ) : (
                  matches.map((m, i) => <MatchRow key={`${m.kind}-${i}`} m={m} money={money} num={num} t={t} onOpen={() => openMatch(m)} />)
                )}
              </div>
            </Card>

            {/* detailed result */}
            {chosen ? (
              chosen.kind === "product" ? <ProductResult p={chosen.product} why={chosen.why} />
                : chosen.kind === "customer" ? <CustomerResult c={chosen.customer} why={chosen.why} />
                : <SupplierResult s={chosen.supplier} why={chosen.why} />
            ) : null}
          </div>

          {/* keypad */}
          <div className="space-y-3">
            {showPad ? (
              <SectionCard icon="grid" title={t("rc.keypad")} sub={t("rc.seriesHint")}>
                <Keypad
                  onKey={(k) => { setQ((v) => (k === "." ? v : (v + k).slice(0, 14))); setChosen(null); }}
                  onBack={() => setQ((v) => v.slice(0, -1))}
                  enterLabel={t("common.view")}
                  onEnter={() => { if (matches[0]) openMatch(matches[0]); }}
                />
                <div className="mt-2 grid grid-cols-3 gap-1.5">
                  {(["1", "2", "3"] as const).map((p) => (
                    <button key={p} onClick={() => { setQ(p); setChosen(null); }}
                      className="rounded-xl border border-ink-200 py-2 text-[11px] font-extrabold text-ink-500 transition hover:border-brand-400 dark:border-white/10">
                      {p}xx {t(`rc.${p === "1" ? "product" : p === "2" ? "customer" : "supplier"}`)}
                    </button>
                  ))}
                </div>
              </SectionCard>
            ) : null}

            <SectionCard icon="scan" title={t("rc.byBarcode")} sub={t("pos.scan")}>
              <Button block variant="outline" icon="scan" onClick={() => router.push("/pos")}>{t("pos.scan")}</Button>
              <p className="mt-2 text-[10.5px] font-bold leading-relaxed text-ink-400">
                {lang === "ar"
                  ? "امسح الباركود من شاشة البيع فيُستدعى المنتج فوراً، أو اكتب الرمز القصير هنا من لوحة الأرقام."
                  : "Scan from the POS screen to recall instantly, or type the short code here with the keypad."}
              </p>
            </SectionCard>

            <SectionCard icon="book" title={t("led.title")} sub={`${t("led.totalOwed")} ${money(snap.customers.reduce((a, c) => a + Math.max(0, c.balance), 0))}`}>
              <div className="space-y-1.5">
                {snap.customers.filter((c) => c.balance > 0).sort((a, b) => b.balance - a.balance).slice(0, 5).map((c) => (
                  <button key={c.id} onClick={() => { setQ(c.code ?? ""); openMatch({ kind: "customer", score: 0, customer: c, why: "code" }); }}
                    className="flex w-full items-center gap-2 rounded-xl bg-ink-50 p-2 text-start transition hover:bg-amber-50 dark:bg-white/[0.04] dark:hover:bg-amber-500/10">
                    <span className="tnum grid size-8 shrink-0 place-items-center rounded-lg bg-white text-[11px] font-extrabold text-amber-700 dark:bg-ink-900 dark:text-amber-300">{c.code ?? "—"}</span>
                    <span className="min-w-0 flex-1 truncate text-[12px] font-extrabold">{c.name}</span>
                    <span className="tnum shrink-0 text-[12px] font-extrabold text-amber-700 dark:text-amber-300">{money(c.balance)}</span>
                  </button>
                ))}
                {snap.suppliers.filter((s) => s.balance > 0).sort((a, b) => b.balance - a.balance).slice(0, 3).map((s) => (
                  <button key={s.id} onClick={() => { setQ(s.code ?? ""); openMatch({ kind: "supplier", score: 0, supplier: s, why: "code" }); }}
                    className="flex w-full items-center gap-2 rounded-xl bg-rose-50/70 p-2 text-start transition hover:bg-rose-50 dark:bg-rose-500/[0.07]">
                    <span className="tnum grid size-8 shrink-0 place-items-center rounded-lg bg-white text-[11px] font-extrabold text-rose-700 dark:bg-ink-900 dark:text-rose-300">{s.code ?? "—"}</span>
                    <span className="min-w-0 flex-1 truncate text-[12px] font-extrabold">{s.name}</span>
                    <span className="tnum shrink-0 text-[12px] font-extrabold text-rose-700 dark:text-rose-300">{money(s.balance)}</span>
                  </button>
                ))}
              </div>
            </SectionCard>
          </div>
        </div>
      </PageBody>

    </div>
  );
}

function QuickChip({ code, label, emoji, tone, onClick }: { code: string; label: string; emoji: string; tone?: "amber" | "rose"; onClick: () => void }) {
  return (
    <button onClick={onClick} className={cx("flex items-center gap-2 rounded-xl border p-2 text-start transition hover:-translate-y-0.5",
      tone === "amber" ? "border-amber-200 bg-amber-50/60 dark:border-amber-500/25 dark:bg-amber-500/[0.07]"
        : tone === "rose" ? "border-rose-200 bg-rose-50/60 dark:border-rose-500/25 dark:bg-rose-500/[0.07]"
        : "border-ink-100 bg-white dark:border-white/[0.07] dark:bg-white/[0.03]")}>
      <span className="text-lg">{emoji}</span>
      <span className="min-w-0">
        <span className="tnum block text-[11px] font-extrabold text-brand-700 dark:text-brand-300">{code || "—"}</span>
        <span className="block max-w-[8rem] truncate text-[10.5px] font-bold text-ink-500 dark:text-ink-300">{label}</span>
      </span>
    </button>
  );
}

function MatchRow({ m, money, num, t, onOpen }: {
  m: RecallMatch; money: (v: number) => string; num: (v: number, d?: number) => string;
  t: (k: string, v?: Record<string, string | number>) => string; onOpen: () => void;
}) {
  const tone = m.kind === "product" ? "teal" : m.kind === "customer" ? "amber" : "rose";
  const icon = m.kind === "product" ? "box" : m.kind === "customer" ? "user" : "truck";
  const code = m.kind === "product" ? m.product.code : m.kind === "customer" ? m.customer.code : m.supplier.code;
  const name = m.kind === "product" ? m.product.name : m.kind === "customer" ? m.customer.name : m.supplier.name;
  const emoji = m.kind === "product" ? m.product.emoji : m.kind === "customer" ? "👤" : "🚚";
  const right =
    m.kind === "product" ? `${money(m.product.sellPrice)} · ${num(m.product.stock, 2)}${unitSymbol(m.product.baseUnit)}`
    : m.kind === "customer" ? (m.customer.balance > 0 ? `${t("rc.debtNow")}: ${money(m.customer.balance)}` : t("rc.noDebt"))
    : (m.supplier.balance > 0 ? `${t("rc.owedNow")}: ${money(m.supplier.balance)}` : t("rc.noDebt"));
  return (
    <button onClick={onOpen} className="flex w-full items-center gap-2.5 px-3 py-2.5 text-start transition hover:bg-brand-50/60 dark:hover:bg-white/[0.04]">
      <span className="tnum grid size-10 shrink-0 place-items-center rounded-xl bg-ink-950 text-[12px] font-extrabold text-white dark:bg-white dark:text-ink-950">{code ?? "—"}</span>
      <span className="text-lg">{emoji}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-extrabold text-ink-900 dark:text-white">{name}</span>
        <span className="tnum block truncate text-[10.5px] font-bold text-ink-400">
          {t(`rc.${m.kind}`)} · {m.why === "code" ? t("rc.code") : m.why === "barcode" ? t("rc.byBarcode") : m.why === "phone" ? t("rc.byPhone") : t("rc.byName")}
          {m.kind === "product" ? ` · ${m.product.barcode ?? m.product.sku ?? ""}` : ` · ${(m.kind === "customer" ? m.customer.phone : m.supplier.phone) ?? ""}`}
        </span>
      </span>
      <span className="tnum shrink-0 text-[12px] font-extrabold">{right}</span>
      <Badge tone={tone as "teal" | "amber" | "rose"}>{t(`rc.${m.kind}`)}</Badge>
      <Icon name={icon as "box"} size={15} className="shrink-0 text-ink-300" />
    </button>
  );
}

function ProductResult({ p, why }: { p: Product; why: string }) {
  const { t, money, num, pct, date } = useI18n();
  const { snap } = useStore();
  const st = snap ? productStats(snap, rangeFor("month")).find((s) => s.product.id === p.id) : null;
  const margin = p.sellPrice > 0 ? (p.sellPrice - p.costPrice) / p.sellPrice : 0;
  const daysLeft = p.expiryDate ? Math.ceil((new Date(p.expiryDate).getTime() - Date.now()) / 86400000) : null;
  return (
    <Card className="anim-fade-up overflow-hidden">
      <div className="flex flex-wrap items-start gap-3 border-b border-ink-100 p-3.5 dark:border-white/[0.07]">
        <span className="grid size-14 shrink-0 place-items-center rounded-2xl text-3xl" style={{ background: `linear-gradient(135deg, ${p.color}25, ${p.color}08)` }}>{p.emoji}</span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="tnum rounded-lg bg-ink-950 px-2 py-0.5 text-[12px] font-extrabold text-white dark:bg-white dark:text-ink-950">{p.code ?? "—"}</span>
            <h3 className="truncate text-[15px] font-extrabold">{p.name}</h3>
            <Badge tone="teal">{t("rc.product")}</Badge>
            {p.stock <= p.minStock ? <Badge tone="amber" icon="alert">{t("inv.lowStock")}</Badge> : null}
            {daysLeft !== null && daysLeft <= 30 ? <Badge tone={daysLeft < 0 ? "rose" : "amber"} icon="calendar">{daysLeft < 0 ? t("inv.expired") : `${num(daysLeft, 0)} ${t("common.days")}`}</Badge> : null}
          </div>
          <p className="tnum mt-1 text-[11px] font-bold text-ink-400">
            {t("inv.barcode")}: {p.barcode ?? "—"} · {t("inv.sku")}: {p.sku ?? "—"} · {t("inv.category")}: {snap?.categories.find((c) => c.id === p.categoryId)?.name ?? "—"} · {why}
          </p>
        </div>
        <div className="text-end">
          <p className="tnum text-xl font-extrabold text-brand-700 dark:text-brand-300">{money(p.sellPrice)}</p>
          <p className="text-[10px] font-bold text-ink-400">/ {unitSymbol(p.baseUnit)}</p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 p-3.5 sm:grid-cols-4">
        <Box label={t("inv.stock")} value={`${num(p.stock, 2)} ${unitSymbol(p.baseUnit)}`} tone={p.stock <= p.minStock ? "amber" : undefined} />
        <Box label={t("inv.cost")} value={money(p.costPrice)} />
        <Box label={t("inv.margin")} value={pct(margin)} tone="mint" />
        <Box label={t("inv.value")} value={money(p.stock * p.costPrice)} />
      </div>
      {p.conversions.length ? (
        <div className="flex flex-wrap gap-1.5 px-3.5 pb-2">
          {p.conversions.map((c) => (
            <span key={c.unit} className="tnum rounded-lg bg-ink-50 px-2 py-1 text-[11px] font-extrabold text-ink-600 dark:bg-white/[0.05] dark:text-ink-200">
              1 {unitSymbol(c.unit)} = {num(c.factor, 3)} {unitSymbol(p.baseUnit)} → {money(p.sellPrice * (c.factor || 1))} · {t("inv.stock")} {num(stockIn(p, c.unit), 2)}
            </span>
          ))}
        </div>
      ) : null}
      {st ? (
        <div className="grid grid-cols-3 gap-2 px-3.5 pb-3">
          <Box label={`${t("inv.sold")} (30d)`} value={`${num(st.soldQty, 2)} ${unitSymbol(p.baseUnit)}`} tone="mint" />
          <Box label={`${t("inv.purchased")} (30d)`} value={`${num(st.purchasedQty, 2)} ${unitSymbol(p.baseUnit)}`} tone="indigo" />
          <Box label={t("kpi.sellThrough")} value={pct(st.sellThrough)} />
        </div>
      ) : null}
      <div className="border-t border-ink-100 p-3.5 dark:border-white/[0.07]">
        <p className="mb-2 text-[10.5px] font-extrabold text-ink-400">{t("common.actions")}</p>
        <ProductActions p={p} />
      </div>
    </Card>
  );
}

function ProductActions({ p }: { p: Product }) {
  const { t, notify } = useI18nNotify();
  const { addLine, tabs, activeTabId, newTab } = useStore();
  const router = useRouter();
  return (
    <div className="flex flex-wrap gap-1.5">
      <Button size="sm" icon="cart" onClick={() => {
        const tabId = activeTabId || tabs[0]?.id || newTab();
        addLine(tabId, lineFrom(p));
        notify(`${p.emoji} ${p.name} → ${t("pos.cart")}`);
        router.push("/pos");
      }}>{t("rc.quickAdd")}</Button>
      <Button size="sm" variant="outline" icon="box" onClick={() => router.push("/inventory")}>{t("rc.openIn")} {t("nav.inventory")}</Button>
      <CodeButton kind="product" id={p.id} code={p.code ?? ""} />
    </div>
  );
}

function CustomerResult({ c, why }: { c: Customer; why: string }) {
  const { t, money, num, pct, date } = useI18n();
  const { snap } = useStore();
  if (!snap) return null;
  const totals = partyTotals(snap, "customer", c.id);
  const ageing = ageingFor(snap, "customer", c.id);
  const used = c.creditLimit > 0 ? (c.balance / c.creditLimit) * 100 : 0;
  const over = c.creditLimit > 0 && c.balance > c.creditLimit;
  return (
    <Card className={cx("anim-fade-up overflow-hidden", over && "ring-2 ring-rose-400/50")}>
      <div className="flex flex-wrap items-start gap-3 border-b border-ink-100 p-3.5 dark:border-white/[0.07]">
        <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-amber-50 text-3xl dark:bg-amber-500/15">👤</span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="tnum rounded-lg bg-ink-950 px-2 py-0.5 text-[12px] font-extrabold text-white dark:bg-white dark:text-ink-950">{c.code ?? "—"}</span>
            <h3 className="truncate text-[15px] font-extrabold">{c.name}</h3>
            <Badge tone="amber">{t("rc.customer")}</Badge>
            {over ? <Badge tone="rose" icon="alert">{t("pos.overLimit")}</Badge> : null}
          </div>
          <p className="tnum mt-1 text-[11px] font-bold text-ink-400">
            {c.phone ?? "—"} · {t("led.lastActivity")}: {totals.last ? date(totals.last) : "—"} · {why}
          </p>
        </div>
        <div className="text-end">
          <p className="text-[10px] font-extrabold tracking-wide text-ink-400 uppercase">{t("rc.debtNow")}</p>
          <p className={cx("tnum text-2xl font-extrabold", c.balance > 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-600")}>{money(c.balance)}</p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 p-3.5 sm:grid-cols-4">
        <Box label={t("led.totalBought")} value={money(totals.total)} />
        <Box label={t("led.paidCash")} value={money(totals.paidCash + totals.collected)} tone="mint" />
        <Box label={t("led.remaining")} value={money(Math.max(0, totals.credit - totals.collected))} tone="amber" />
        <Box label={t("led.limit")} value={c.creditLimit ? money(c.creditLimit) : "∞"} />
      </div>
      {c.creditLimit > 0 ? (
        <div className="px-3.5 pb-2">
          <div className="mb-1 flex items-center justify-between text-[10.5px] font-extrabold text-ink-500 dark:text-ink-300">
            <span>{t("led.used")} {num(used, 0)}%</span>
            <span>{t("led.available")} {money(Math.max(0, c.creditLimit - c.balance))}</span>
          </div>
          <Progress value={Math.min(100, used)} tone={over ? "rose" : used > 75 ? "gold" : "mint"} />
        </div>
      ) : null}
      <div className="grid grid-cols-4 gap-1.5 px-3.5 pb-3">
        {([["led.current", ageing.current, "bg-emerald-500"], ["led.days30", ageing.d30, "bg-brand-500"], ["led.days60", ageing.d60, "bg-amber-500"], ["led.over60", ageing.over60, "bg-rose-500"]] as const).map(([l, v, color]) => (
          <div key={l} className="rounded-xl bg-ink-50 p-2 text-center dark:bg-white/[0.04]">
            <p className="flex items-center justify-center gap-1 text-[9.5px] font-extrabold text-ink-400"><span className={cx("size-2 rounded-full", color)} />{t(l)}</p>
            <p className="tnum amount text-[12px] font-extrabold leading-tight">{money(v)}</p>
          </div>
        ))}
      </div>
      <div className="border-t border-ink-100 p-3.5 dark:border-white/[0.07]">
        <CustomerActions c={c} />
      </div>
    </Card>
  );
}

function CustomerActions({ c }: { c: Customer }) {
  const { t } = useI18n();
  const { recordPayment, updateTab, tabs, activeTabId, newTab, notify } = useStore();
  const router = useRouter();
  const [pay, setPay] = useState(false);
  const [stmt, setStmt] = useState(false);
  return (
    <>
      <div className="flex flex-wrap gap-1.5">
        <Button size="sm" variant="mint" icon="cash" onClick={() => setPay(true)}>{t("rc.collectNow")}</Button>
        <Button size="sm" icon="cart" onClick={() => {
          const tabId = activeTabId || tabs[0]?.id || newTab();
          updateTab(tabId, { customerId: c.id, customerName: c.name });
          notify(`${t("pos.customer")}: ${c.name}`);
          router.push("/pos");
        }}>{t("rc.newCreditSale")}</Button>
        <Button size="sm" variant="outline" icon="receipt" onClick={() => setStmt(true)}>{t("rc.statement")}</Button>
        <Button size="sm" variant="ghost" icon="book" onClick={() => router.push("/ledger")}>{t("rc.openIn")} {t("nav.ledger")}</Button>
        <CodeButton kind="customer" id={c.id} code={c.code ?? ""} />
      </div>
      {pay ? <PaymentModal type="customer" id={c.id} name={c.name} balance={c.balance} onClose={() => setPay(false)}
        onSave={(amount, method, note) => { recordPayment({ partyType: "customer", partyId: c.id, amount, method, note }); notify(t("led.recorded")); setPay(false); }} /> : null}
      {stmt ? <StatementSheet type="customer" id={c.id} name={c.name} onClose={() => setStmt(false)} /> : null}
    </>
  );
}

function SupplierResult({ s, why }: { s: Supplier; why: string }) {
  const { t, money, num, date } = useI18n();
  const { snap } = useStore();
  if (!snap) return null;
  const totals = partyTotals(snap, "supplier", s.id);
  const ageing = ageingFor(snap, "supplier", s.id);
  return (
    <Card className="anim-fade-up overflow-hidden">
      <div className="flex flex-wrap items-start gap-3 border-b border-ink-100 p-3.5 dark:border-white/[0.07]">
        <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-rose-50 text-3xl dark:bg-rose-500/15">🚚</span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="tnum rounded-lg bg-ink-950 px-2 py-0.5 text-[12px] font-extrabold text-white dark:bg-white dark:text-ink-950">{s.code ?? "—"}</span>
            <h3 className="truncate text-[15px] font-extrabold">{s.name}</h3>
            <Badge tone="rose">{t("rc.supplier")}</Badge>
          </div>
          <p className="tnum mt-1 text-[11px] font-bold text-ink-400">{s.phone ?? "—"} · {s.note ?? ""} · {t("led.lastActivity")}: {totals.last ? date(totals.last) : "—"} · {why}</p>
        </div>
        <div className="text-end">
          <p className="text-[10px] font-extrabold tracking-wide text-ink-400 uppercase">{t("rc.owedNow")}</p>
          <p className={cx("tnum text-2xl font-extrabold", s.balance > 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-600")}>{money(s.balance)}</p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 p-3.5 sm:grid-cols-4">
        <Box label={t("led.totalBought")} value={money(totals.total)} />
        <Box label={t("led.paidCash")} value={money(totals.paidCash)} tone="mint" />
        <Box label={t("pos.credit")} value={money(totals.credit)} tone="amber" />
        <Box label={t("led.remaining")} value={money(Math.max(0, s.balance))} tone="rose" />
      </div>
      <div className="grid grid-cols-4 gap-1.5 px-3.5 pb-3">
        {([["led.current", ageing.current, "bg-emerald-500"], ["led.days30", ageing.d30, "bg-brand-500"], ["led.days60", ageing.d60, "bg-amber-500"], ["led.over60", ageing.over60, "bg-rose-500"]] as const).map(([l, v, color]) => (
          <div key={l} className="rounded-xl bg-ink-50 p-2 text-center dark:bg-white/[0.04]">
            <p className="flex items-center justify-center gap-1 text-[9.5px] font-extrabold text-ink-400"><span className={cx("size-2 rounded-full", color)} />{t(l)}</p>
            <p className="tnum amount text-[12px] font-extrabold leading-tight">{money(v)}</p>
          </div>
        ))}
      </div>
      <div className="border-t border-ink-100 p-3.5 dark:border-white/[0.07]">
        <SupplierActions s={s} />
      </div>
    </Card>
  );
}

function SupplierActions({ s }: { s: Supplier }) {
  const { t } = useI18n();
  const { recordPayment, notify } = useStore();
  const router = useRouter();
  const [pay, setPay] = useState(false);
  const [stmt, setStmt] = useState(false);
  return (
    <>
      <div className="flex flex-wrap gap-1.5">
        <Button size="sm" variant="mint" icon="wallet" onClick={() => setPay(true)}>{t("rc.payNow")}</Button>
        <Button size="sm" icon="truck" onClick={() => router.push("/purchases")}>{t("rc.newPurchaseFrom")}</Button>
        <Button size="sm" variant="outline" icon="receipt" onClick={() => setStmt(true)}>{t("rc.statement")}</Button>
        <CodeButton kind="supplier" id={s.id} code={s.code ?? ""} />
      </div>
      {pay ? <PaymentModal type="supplier" id={s.id} name={s.name} balance={s.balance} onClose={() => setPay(false)}
        onSave={(amount, method, note) => { recordPayment({ partyType: "supplier", partyId: s.id, amount, method, note }); notify(t("led.recorded")); setPay(false); }} /> : null}
      {stmt ? <StatementSheet type="supplier" id={s.id} name={s.name} onClose={() => setStmt(false)} /> : null}
    </>
  );
}

function CodeButton({ kind, id, code }: { kind: "product" | "customer" | "supplier"; id: string; code: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="ghost" icon="tag" onClick={() => setOpen(true)}>{t("rc.editCode")} · {code || "—"}</Button>
      {open ? <CodeEditor kind={kind} id={id} code={code} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function CodeEditor({ kind, id, code, onClose, onSave }: { kind: "product" | "customer" | "supplier"; id: string; code: string; onClose: () => void; onSave?: (code: string) => void }) {
  const { t, num } = useI18n();
  const { snap, upsert, notify } = useStore();
  const [v, setV] = useState(code);
  if (!snap) return null;
  const row = kind === "product" ? snap.products.find((x) => x.id === id) : kind === "customer" ? snap.customers.find((x) => x.id === id) : snap.suppliers.find((x) => x.id === id);
  const entity = kind === "product" ? "products" : kind === "customer" ? "customers" : "suppliers";
  const series = kind === "product" ? "1xx" : kind === "customer" ? "2xx" : "3xx";
  const save = () => {
    if (!row) return;
    if (onSave) { onSave(v.trim()); return; }
    upsert(entity, { ...(row as object), code: v.trim() || null } as unknown as Record<string, unknown>, `تعديل رمز ${kind}: ${v}`);
    notify(t("set.saved"));
    onClose();
  };
  return (
    <Modal open onClose={onClose} size="sm" icon="tag" title={t("rc.editCode")} sub={`${t(`rc.${kind}`)} · ${series}`}
      footer={<Button block icon="check" onClick={save}>{t("common.save")}</Button>}>
      <div className="space-y-3">
        <Field label={t("rc.code")} hint={t("rc.seriesHint")}>
          <Input value={v} onChange={(e) => setV(e.target.value)} className="tnum text-center text-2xl font-extrabold tracking-[0.3em]" autoFocus />
        </Field>
        <Keypad onKey={(k) => setV((s) => (s + k).slice(0, 12))} onBack={() => setV((s) => s.slice(0, -1))} />
        <p className="rounded-xl bg-ink-50 p-2.5 text-[11px] font-bold text-ink-500 dark:bg-white/[0.04] dark:text-ink-300">
          {row ? ("name" in row ? String(row.name) : "") : ""} · {kind === "product" && "barcode" in (row ?? {}) ? String((row as Product).barcode ?? "") : ""}
        </p>
      </div>
    </Modal>
  );
}

function Box({ label, value, tone }: { label: string; value: string; tone?: "mint" | "amber" | "rose" | "indigo" }) {
  return (
    <div className="rounded-xl bg-ink-50 p-2.5 dark:bg-white/[0.04]">
      <p className="truncate text-[10px] font-extrabold text-ink-400">{label}</p>
      <p className={cx("tnum amount text-[14px] font-extrabold leading-tight",
        tone === "mint" ? "text-emerald-600 dark:text-emerald-400" : tone === "amber" ? "text-amber-600 dark:text-amber-400"
          : tone === "rose" ? "text-rose-600 dark:text-rose-400" : tone === "indigo" ? "text-indigo-600 dark:text-indigo-400" : "")}>{value}</p>
    </div>
  );
}

function useI18nNotify() {
  const i = useI18n();
  const { notify } = useStore();
  return { ...i, notify };
}

