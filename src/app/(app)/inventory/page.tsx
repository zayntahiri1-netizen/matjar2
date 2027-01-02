"use client";

import { decimalInput, round2 } from "@/lib/money";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { useStore, uid } from "@/lib/store";
import { PageBody, PageHead, SectionCard } from "@/components/Page";
import { Badge, Button, Card, EmptyState, Field, Icon, IconButton, Input, Modal, Progress, SearchInput, Segmented, Select, TD, TH, TableWrap, Textarea, Toggle, cx } from "@/components/ui";
import { FAMILIES, SHOP_TYPES, UNITS, convert, unitDef, unitSymbol } from "@/lib/units";
import { deadStock, lowStock, productStats, rangeFor, reorderSuggestions, toCSV, type Reorder } from "@/lib/metrics";
import { cartTotals, costFor, lineFrom } from "@/lib/cart";
import { download } from "@/lib/download";
import { factorFor, stockIn, stockViews, stockWorth, unitOptions } from "@/lib/cart";
import { Barcode } from "@/components/Barcode";
import type { Product } from "@/lib/types";
import type { UnitConversion } from "@/db/schema";
import { printNow } from "@/lib/print";
import { DepartmentSelect, DepartmentsModal } from "@/components/Departments";
import { isOpenCategory } from "@/lib/metrics";
import { SmartLineBox } from "@/components/SmartLine";
import type { SmartPlan } from "@/lib/ai/smartline";
import { sellFromMargin } from "@/lib/cart";

const EMOJIS = ["📦", "🛒", "🌾", "🧂", "🫗", "🍚", "🍵", "🥛", "🥚", "🫒", "🌿", "☕", "💧", "🥤", "🍊", "👕", "👖", "🧵", "🧦", "🧕", "🌸", "🪵", "🧴", "🕯️", "📱", "📲", "🎧", "🔌", "🔗", "🛡️", "🧱", "🪨", "🎨", "💊", "🧸", "📚", "🖊️", "🔧", "⚙️", "🍞"];
const PALETTE = ["#0ea5a4", "#0ea5e9", "#6366f1", "#8b5cf6", "#ec4899", "#f43f5e", "#f59e0b", "#84cc16", "#14b8a6", "#64748b", "#92400e", "#16a34a"];

export default function InventoryPage() {
  const { t, money, num, pct, date, lang } = useI18n();
  const { snap, remove, notify, can } = useStore();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("all");
  const [filter, setFilter] = useState<"all" | "low" | "expiry" | "dead">("all");
  const [view, setView] = useState<"table" | "grid">("table");
  const [edit, setEdit] = useState<Product | "new" | null>(null);
  const [quick, setQuick] = useState<Product | null>(null);
  const [reorderOpen, setReorderOpen] = useState(false);
  const [labelsFor, setLabelsFor] = useState<Product[] | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [deptsOpen, setDeptsOpen] = useState(false);

  const stats = useMemo(() => (snap ? productStats(snap, rangeFor("month")) : []), [snap]);
  const deadIds = useMemo(() => new Set(snap ? deadStock(snap, 30).map((d) => d.product.id) : []), [snap]);
  const lowIds = useMemo(() => new Set(snap ? lowStock(snap).map((p) => p.id) : []), [snap]);

  const list = useMemo(() => {
    if (!snap) return [];
    const qq = q.trim().toLowerCase();
    return snap.products
      .filter((p) => cat === "all" || p.categoryId === cat)
      .filter((p) => (filter === "low" ? lowIds.has(p.id) : filter === "expiry" ? p.trackExpiry && p.expiryDate : filter === "dead" ? deadIds.has(p.id) : true))
      .filter((p) => !qq || p.name.toLowerCase().includes(qq) || (p.barcode ?? "").includes(qq) || (p.sku ?? "").includes(qq) || (p.code ?? "").includes(qq))
      .sort((a, b) => a.name.localeCompare(b.name, lang === "ar" ? "ar" : "en"));
  }, [snap, q, cat, filter, lowIds, deadIds, lang]);

  if (!snap) return <div className="grid h-full place-items-center text-sm font-bold text-ink-400">{t("common.loading")}</div>;

  const stockValue = snap.products.reduce((a, p) => a + Math.max(0, p.stock) * p.costPrice, 0);
  const retailValue = snap.products.reduce((a, p) => a + Math.max(0, p.stock) * p.sellPrice, 0);

  const exportCSV = () => {
    const rows: (string | number)[][] = [
      ["name", "barcode", "sku", "category", "baseUnit", "stock", "cost", "sell", "wholesale", "minStock", "expiry", "value"],
      ...list.map((p) => [p.name, p.barcode ?? "", p.sku ?? "", snap.categories.find((c) => c.id === p.categoryId)?.name ?? "", unitSymbol(p.baseUnit), p.stock, p.costPrice, p.sellPrice, p.wholesalePrice, p.minStock, p.expiryDate ?? "", (p.stock * p.costPrice).toFixed(2)]),
    ];
    download(`${snap.shop.name}-inventory.csv`, toCSV(rows));
    notify(t("rep.export"));
  };

  return (
    <div className="flex h-full flex-col">
      <PageHead
        icon="box"
        title={t("inv.title")}
        sub={`${t("inv.count", { n: snap.products.length })} · ${t("kpi.stockValue")} ${money(stockValue)} · ${t("inv.value")} ${money(retailValue)}`}
        actions={
          <>
            <Button variant="outline" size="sm" icon="download" onClick={exportCSV}>{t("rep.export")}</Button>
            <Button variant="outline" size="sm" icon="upload" onClick={() => setImportOpen(true)}>{t("imp.title")}</Button>
            <Button variant="outline" size="sm" icon="tag" onClick={() => setLabelsFor(list.slice(0, 24))}>{t("lbl.title")}</Button>
            <Button variant="outline" size="sm" icon="trend" onClick={() => setReorderOpen(true)}>{t("re.title")}</Button>
            <Button variant="outline" size="sm" icon="layers" onClick={() => setDeptsOpen(true)}>{t("dept.title")}</Button>
            <Button size="sm" icon="plus" onClick={() => setEdit("new")}>{t("inv.add")}</Button>
          </>
        }
      />
      <PageBody>
        <div className="mb-3 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          <MiniCard icon="box" label={t("inv.count", { n: snap.products.length })} value={money(stockValue)} hint={t("kpi.stockValue")} tone="teal" />
          <MiniCard icon="alert" label={t("inv.lowStock")} value={num(lowIds.size, 0)} hint={t("inv.stockAlert")} tone="amber" onClick={() => setFilter("low")} />
          <MiniCard icon="calendar" label={t("inv.expiry")} value={num(snap.products.filter((p) => p.trackExpiry && p.expiryDate).length, 0)} hint={t("dash.expiry")} tone="rose" onClick={() => setFilter("expiry")} />
          <MiniCard icon="flame" label={t("inv.dead")} value={money([...deadIds].reduce((a, id) => a + (snap.products.find((p) => p.id === id)?.stock ?? 0) * (snap.products.find((p) => p.id === id)?.costPrice ?? 0), 0))} hint={t("dash.dead")} tone="ink" onClick={() => setFilter("dead")} />
        </div>

        <Card className="mb-3 p-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <SearchInput value={q} onChange={setQ} placeholder={t("pos.search")} className="min-w-52 flex-1" />
            <Segmented size="sm" value={filter} onChange={(v) => setFilter(v)}
              options={[
                { value: "all", label: t("inv.filterAll") },
                { value: "low", label: t("inv.lowStock"), icon: "alert" },
                { value: "expiry", label: t("inv.expiry"), icon: "calendar" },
                { value: "dead", label: t("inv.dead"), icon: "flame" },
              ]} />
            <Segmented size="sm" value={view} onChange={(v) => setView(v)} options={[{ value: "table", label: "", icon: "list" }, { value: "grid", label: "", icon: "grid" }]} />
          </div>
          <div className="thin-scroll mt-2 flex items-center gap-1.5 overflow-x-auto">
            <Chip active={cat === "all"} onClick={() => setCat("all")} label={t("pos.all")} emoji="🗂️" />
            {snap.categories.map((c) => (
              <Chip key={c.id} active={cat === c.id} onClick={() => setCat(c.id)} label={isOpenCategory(c.id) ? t("dept.open") : c.name} emoji={isOpenCategory(c.id) ? "💵" : c.emoji} color={c.color} />
            ))}
            <Chip active={false} onClick={() => setDeptsOpen(true)} label={t("dept.manage")} emoji="🗂️" />
            <Chip active={false} onClick={() => setEdit("new")} label={t("inv.add")} emoji="➕" />
          </div>
        </Card>

        {list.length === 0 ? (
          <Card><EmptyState icon="box" title={t("common.noResults")} hint={t("inv.add")} action={<Button icon="plus" onClick={() => setEdit("new")}>{t("inv.add")}</Button>} /></Card>
        ) : view === "table" ? (
          <Card>
            <TableWrap>
              <thead>
                <tr>
                  <TH>{t("rc.code")}</TH>
                  <TH>{t("common.product")}</TH>
                  <TH>{t("inv.barcode")}</TH>
                  <TH>{t("inv.category")}</TH>
                  <TH align="end">{t("inv.stock")}</TH>
                  <TH align="end">{t("inv.cost")}</TH>
                  <TH align="end">{t("inv.sell")}</TH>
                  <TH align="end">{t("inv.margin")}</TH>
                  <TH align="end">{t("kpi.sellThrough")}</TH>
                  <TH align="end">{t("inv.value")}</TH>
                  <TH align="center">{t("common.status")}</TH>
                  <TH align="center">{t("common.actions")}</TH>
                </tr>
              </thead>
              <tbody>
                {list.map((p) => {
                  const st = stats.find((s) => s.product.id === p.id);
                  const margin = p.sellPrice > 0 ? (p.sellPrice - p.costPrice) / p.sellPrice : 0;
                  const daysLeft = p.expiryDate ? Math.ceil((new Date(p.expiryDate).getTime() - Date.now()) / 86400000) : null;
                  return (
                    <tr key={p.id} className="transition hover:bg-brand-50/40 dark:hover:bg-white/[0.03]">
                      <TD>
                        <span className="tnum inline-block rounded-lg bg-ink-950 px-2 py-0.5 text-[11px] font-extrabold text-white dark:bg-white dark:text-ink-950">{p.code ?? "—"}</span>
                      </TD>
                      <TD>
                        <div className="flex items-center gap-2">
                          <span className="grid size-9 shrink-0 place-items-center rounded-xl text-lg" style={{ background: `${p.color}1f` }}>{p.emoji}</span>
                          <div className="min-w-0">
                            <p className="truncate text-[12.5px] font-extrabold text-ink-900 dark:text-white">{p.name}</p>
                            <p className="tnum truncate text-[10.5px] font-bold text-ink-400">{p.sku} · {p.conversions.length ? p.conversions.map((c) => `${unitSymbol(c.unit)}=${num(c.factor, 3)}`).join(" · ") : unitSymbol(p.baseUnit)}</p>
                          </div>
                        </div>
                      </TD>
                      <TD className="tnum text-[11px] font-bold text-ink-500 dark:text-ink-300">{p.barcode ?? "—"}</TD>
                      <TD><Badge tone="slate">{snap.categories.find((c) => c.id === p.categoryId)?.emoji} {snap.categories.find((c) => c.id === p.categoryId)?.name ?? "—"}</Badge></TD>
                      <TD align="end">
                        <span className={cx("tnum text-[12.5px] font-extrabold", p.stock <= p.minStock ? "text-amber-600" : "text-ink-900 dark:text-white")}>
                          {num(p.stock, 2)} <span className="text-[10px] font-bold text-ink-400">{unitSymbol(p.baseUnit)}</span>
                        </span>
                        {p.conversions.length ? (
                          <p className="tnum text-[10px] font-bold text-ink-400">
                            = {stockViews(p, { otherSize: false }).slice(1).map((v) => `${num(v.qty, 2)} ${unitSymbol(v.unit)}`).join(" · ")}
                          </p>
                        ) : null}
                      </TD>
                      <TD align="end" className="tnum text-[12px] font-bold text-ink-600 dark:text-ink-300">{money(p.costPrice)}</TD>
                      <TD align="end" className="tnum text-[12.5px] font-extrabold text-brand-700 dark:text-brand-300">{money(p.sellPrice)}</TD>
                      <TD align="end">
                        <span className="tnum text-[12px] font-extrabold text-emerald-600 dark:text-emerald-400">{pct(margin)}</span>
                        <Progress className="mt-1 w-16" height={4} value={margin * 100} tone="mint" />
                      </TD>
                      <TD align="end" className="tnum text-[12px] font-bold text-ink-700 dark:text-ink-200">
                        {st ? pct(st.sellThrough) : "—"}
                        {st ? <p className="text-[10px] font-bold text-ink-400">{num(st.soldQty, 1)}/{num(st.purchasedQty, 1)}</p> : null}
                      </TD>
                      <TD align="end" className="tnum text-[12px] font-extrabold">{money(p.stock * p.costPrice)}</TD>
                      <TD align="center">
                        <div className="flex flex-wrap justify-center gap-1">
                          {p.stock <= p.minStock ? <Badge tone="amber" icon="alert">{t("inv.lowStock")}</Badge> : null}
                          {daysLeft !== null ? <Badge tone={daysLeft < 0 ? "rose" : daysLeft < 15 ? "amber" : "slate"} icon="calendar">{daysLeft < 0 ? t("inv.expired") : `${num(daysLeft, 0)}${t("common.days")}`}</Badge> : null}
                          {p.trackSerial ? <Badge tone="indigo" icon="shield">{p.serials.filter((s) => !s.sold).length} IMEI</Badge> : null}
                          {p.variants.length ? <Badge tone="teal" icon="tag">{p.variants.length}</Badge> : null}
                          {deadIds.has(p.id) ? <Badge tone="rose" icon="flame">{t("inv.dead")}</Badge> : null}
                        </div>
                      </TD>
                      <TD align="center">
                        <div className="flex justify-center gap-1">
                          <IconButton icon="scale" label={t("inv.stock")} variant="outline" size={32} onClick={() => setQuick(p)} />
                          <IconButton icon="edit" label={t("common.edit")} variant="outline" size={32} onClick={() => setEdit(p)} />
                          {can("canDelete") ? (
                            <IconButton icon="trash" label={t("common.delete")} variant="outline" size={32} className="hover:border-rose-400 hover:text-rose-600"
                              onClick={() => { if (confirm(`${t("common.confirmDelete")}\n${p.name}`)) { remove("products", p.id, `حذف منتج: ${p.name}`); notify(t("common.delete"), "warn"); } }} />
                          ) : null}
                        </div>
                      </TD>
                    </tr>
                  );
                })}
              </tbody>
            </TableWrap>
          </Card>
        ) : (
          <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 xl:grid-cols-5">
            {list.map((p) => (
              <Card key={p.id} className="p-3 transition hover:-translate-y-0.5 hover:shadow-pop">
                <div className="flex items-start gap-2">
                  <span className="grid size-11 shrink-0 place-items-center rounded-xl text-2xl" style={{ background: `${p.color}1f` }}>{p.emoji}</span>
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-[12.5px] font-extrabold leading-tight">{p.name}</p>
                    <p className="tnum mt-0.5 text-[10.5px] font-bold text-ink-400">{p.barcode ?? p.sku}</p>
                  </div>
                </div>
                <div className="mt-2 flex items-end justify-between">
                  <div>
                    <p className="tnum text-base font-extrabold text-brand-700 dark:text-brand-300">{money(p.sellPrice)}</p>
                    <p className="tnum text-[10px] font-bold text-ink-400">{t("inv.cost")} {money(p.costPrice)}</p>
                  </div>
                  <div className="text-end">
                    <p className={cx("tnum text-[13px] font-extrabold", p.stock <= p.minStock ? "text-amber-600" : "")}>{num(p.stock, 2)}</p>
                    <p className="text-[9.5px] font-bold text-ink-400">{unitSymbol(p.baseUnit)}</p>
                    {p.conversions[0] ? <p className="tnum text-[9.5px] font-bold text-ink-400">= {num(stockIn(p, p.conversions[0].unit), 2)} {unitSymbol(p.conversions[0].unit)}</p> : null}
                  </div>
                </div>
                <div className="mt-2 flex gap-1">
                  <Button size="xs" variant="outline" block icon="scale" onClick={() => setQuick(p)}>{t("inv.stock")}</Button>
                  <Button size="xs" variant="outline" icon="edit" onClick={() => setEdit(p)} />
                </div>
              </Card>
            ))}
          </div>
        )}

        <SectionCard className="mt-3" icon="layers" title={t("inv.shopType")} sub={SHOP_TYPES.map((s) => s.n[lang] ?? s.n.en).join(" · ")}>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {SHOP_TYPES.map((s) => (
              <div key={s.id} className={cx("rounded-2xl border p-2.5 text-center", snap.shop.type === s.id ? "border-brand-500 bg-brand-50 dark:bg-brand-500/10" : "border-ink-100 dark:border-white/10")}>
                <p className="text-2xl">{s.emoji}</p>
                <p className="mt-1 text-[11.5px] font-extrabold">{s.n[lang] ?? s.n.en}</p>
                <p className="tnum mt-0.5 text-[9.5px] font-bold text-ink-400">{s.units.map(unitSymbol).join(" · ")}</p>
              </div>
            ))}
          </div>
        </SectionCard>
      </PageBody>

      {reorderOpen ? <ReorderPanel onClose={() => setReorderOpen(false)} /> : null}
      {labelsFor ? <LabelsSheet products={labelsFor} onClose={() => setLabelsFor(null)} /> : null}
      {importOpen ? <CsvImport onClose={() => setImportOpen(false)} /> : null}
      {deptsOpen ? <DepartmentsModal onClose={() => setDeptsOpen(false)} /> : null}

      {edit ? <ProductEditor product={edit === "new" ? null : edit} onClose={() => setEdit(null)} /> : null}
      {quick ? <StockAdjust product={quick} onClose={() => setQuick(null)} /> : null}
    </div>
  );
}

/* ─────────────────────────── pieces ─────────────────────────── */

function MiniCard({ icon, label, value, hint, tone, onClick }: { icon: "box" | "alert" | "calendar" | "flame"; label: string; value: string; hint: string; tone: "teal" | "amber" | "rose" | "ink"; onClick?: () => void }) {
  const tones: Record<string, string> = {
    teal: "text-brand-700 bg-brand-50 dark:bg-brand-500/10 dark:text-brand-300",
    amber: "text-amber-700 bg-amber-50 dark:bg-amber-500/10 dark:text-amber-300",
    rose: "text-rose-700 bg-rose-50 dark:bg-rose-500/10 dark:text-rose-300",
    ink: "text-ink-800 bg-ink-100 dark:bg-white/10 dark:text-ink-100",
  };
  return (
    <button onClick={onClick} className={cx("flex items-center gap-2.5 rounded-2xl border border-ink-100 bg-white p-3 text-start shadow-card transition hover:-translate-y-0.5 dark:border-white/[0.07] dark:bg-ink-900/70", onClick && "cursor-pointer")}>
      <span className={cx("grid size-10 shrink-0 place-items-center rounded-xl", tones[tone])}><Icon name={icon} size={18} /></span>
      <span className="min-w-0">
        <span className="block truncate text-[10.5px] font-extrabold text-ink-500 dark:text-ink-300">{label}</span>
        <span className="tnum amount block text-base font-extrabold leading-tight sm:text-lg">{value}</span>
        <span className="block truncate text-[10px] font-bold text-ink-400">{hint}</span>
      </span>
    </button>
  );
}

function Chip({ active, onClick, label, emoji, color }: { active: boolean; onClick: () => void; label: string; emoji: string; color?: string }) {
  return (
    <button onClick={onClick}
      className={cx("flex shrink-0 items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11.5px] font-extrabold transition",
        active ? "border-transparent text-white" : "border-ink-200 bg-white text-ink-600 hover:border-brand-400 dark:border-white/10 dark:bg-white/[0.03] dark:text-ink-200")}
      style={active ? { background: color ?? "#0e7490" } : undefined}>
      <span>{emoji}</span>{label}
    </button>
  );
}

/** A unit of the same measure as the base (g of a kg product, ml of a litre): its factor is known, not typed. */
const autoFactor = (u: string, base: string) => u !== base && unitDef(u).family === unitDef(base).family && unitDef(u).family !== "count";

/**
 * A number box of a pack row (what it holds, its own price): what is typed stays as typed while the box
 * is in use ("0.02", "12.5"); a value the system knows is shown locked.
 */
function FactorInput({ value, locked = false, title, placeholder, ariaLabel, onChange }: {
  value: number | undefined; locked?: boolean; title?: string; placeholder?: string; ariaLabel?: string; onChange: (n: number) => void;
}) {
  const [text, setText] = useState<string | null>(null);
  const fmt = (v: number | undefined) => (v ? String(Number(v.toFixed(6))) : locked ? "0" : "");
  const shown = locked || text === null ? fmt(value) : text;
  return (
    <Input className={cx("tnum h-9 w-24 font-extrabold", locked && "bg-ink-50 text-ink-500 dark:bg-white/5")} value={shown} inputMode="decimal"
      readOnly={locked} title={title} placeholder={placeholder} aria-label={ariaLabel}
      onFocus={() => { if (!locked) setText(fmt(value)); }}
      onBlur={() => setText(null)}
      onChange={(e) => {
        if (locked) return;
        const v = decimalInput(e.target.value);
        setText(v);
        onChange(Number(v || 0));
      }} />
  );
}

function ProductEditor({ product, onClose }: { product: Product | null; onClose: () => void }) {
  const { t, money, num, lang } = useI18n();
  const { snap, upsert, notify } = useStore();
  const isNew = !product;
  const [f, setF] = useState({
    name: product?.name ?? "",
    code: product?.code ?? "",
    barcode: product?.barcode ?? "",
    sku: product?.sku ?? `SKU-${Math.floor(Math.random() * 9000 + 1000)}`,
    categoryId: product?.categoryId ?? snap?.categories[0]?.id ?? "",
    baseUnit: product?.baseUnit ?? "piece",
    costPrice: String(product?.costPrice ?? ""),
    sellPrice: String(product?.sellPrice ?? ""),
    wholesalePrice: String(product?.wholesalePrice ?? ""),
    stock: String(product?.stock ?? "0"),
    minStock: String(product?.minStock ?? "5"),
    trackExpiry: product?.trackExpiry ?? false,
    expiryDate: product?.expiryDate ? product.expiryDate.slice(0, 10) : "",
    trackSerial: product?.trackSerial ?? false,
    warranty: String(product?.serials[0]?.warrantyMonths ?? 12),
    serialText: (product?.serials ?? []).map((s) => s.serial).join("\n"),
    emoji: product?.emoji ?? "📦",
    color: product?.color ?? "#0ea5a4",
    conversions: (product?.conversions ?? []) as UnitConversion[],
    sizes: (product?.variants ?? []).map((v) => v.size).filter(Boolean).join(", "),
    colors: (product?.variants ?? []).map((v) => v.color).filter(Boolean).join(", "),
    note: "",
  });

  const cost = Number(f.costPrice || 0);
  const sell = Number(f.sellPrice || 0);
  const margin = sell > 0 ? (sell - cost) / sell : 0;
  const shopType = snap?.shop.type ?? "grocery";
  const preset = SHOP_TYPES.find((s) => s.id === shopType) ?? SHOP_TYPES[0];

  const set = (patch: Partial<typeof f>) => setF((v) => ({ ...v, ...patch }));

  /**
   * Another base unit. Within the same kind of measure (kg → g, L → ml) the goods stay the same, so the
   * numbers follow: 10 kg at 32 become 10000 g at 0.032, a carton of 5 kg holds 5000 g. Between kinds
   * (kg → piece) nothing can be converted: the stock and prices are left for the owner to check.
   */
  const changeBase = (u: string) => {
    const old = f.baseUnit;
    if (u === old) return;
    const a = unitDef(old), b = unitDef(u);
    const k = a.family === b.family && a.family !== "count" ? a.factor / b.factor : null;
    const scale = (v: string, by: number) => (v.trim() === "" || !Number.isFinite(Number(v)) ? v : String(Math.round(Number(v) * by * 1e6) / 1e6));
    set({
      baseUnit: u,
      ...(k ? {
        stock: scale(f.stock, k), minStock: scale(f.minStock, k),
        costPrice: scale(f.costPrice, 1 / k), sellPrice: scale(f.sellPrice, 1 / k), wholesalePrice: scale(f.wholesalePrice, 1 / k),
      } : {}),
      conversions: f.conversions.filter((c) => c.unit !== u).map((c) => (autoFactor(c.unit, u)
        ? { ...c, factor: Math.round(convert(1, c.unit, u) * 1e6) / 1e6 }
        : k ? { ...c, factor: Math.round(c.factor * k * 1e6) / 1e6 } : c)),
    });
  };
  const baseMoved = Boolean(product && f.baseUnit !== product.baseUnit);
  const baseConverted = baseMoved && unitDef(product!.baseUnit).family === unitDef(f.baseUnit).family && unitDef(f.baseUnit).family !== "count";

  /** A smart line fills the form: name, units and packs, prices, and the stock it says. Nothing is saved yet. */
  const fillFrom = (plans: SmartPlan[]) => {
    const plan = plans[0];
    if (!plan) return;
    const cost = plan.costPrice;
    const sellP = plan.sellPrice ?? (cost !== null && !Number(f.sellPrice) ? sellFromMargin(cost, snap?.shop.defaultMargin ?? 15) : null);
    set({
      ...(plan.name ? { name: plan.name } : {}),
      // an existing product keeps its base unit (its stock is counted in it)
      ...(isNew ? { baseUnit: plan.baseUnit } : {}),
      conversions: plan.conversions,
      ...(cost !== null ? { costPrice: String(Math.round(cost * 1e6) / 1e6) } : {}),
      ...(sellP !== null ? { sellPrice: String(round2(sellP)) } : {}),
      ...(plan.qtyGiven ? { stock: String(Math.round(plan.qty * plan.factor * 1000) / 1000) } : {}),
      ...(plan.barcode ? { barcode: plan.barcode } : {}),
    });
    if (isNew && plan.product && plan.candidates[0]?.score >= 0.9) notify(t("sl.exists", { name: plan.product.name }), "warn");
    else notify(t("sl.filled"));
  };

  const save = () => {
    if (!f.name.trim()) { notify(t("inv.name"), "err"); return; }
    const id = product?.id ?? uid("prd");
    const sizes = f.sizes.split(",").map((s) => s.trim()).filter(Boolean);
    const colors = f.colors.split(",").map((s) => s.trim()).filter(Boolean);
    // an edit keeps the stock of every size/colour that is still there
    const variants = sizes.length || colors.length
      ? (sizes.length ? sizes : [""]).flatMap((s) => (colors.length ? colors : [""]).map((c) => ({
        size: s || undefined, color: c || undefined,
        stock: product?.variants.find((v) => (v.size ?? "") === s && (v.color ?? "") === c)?.stock ?? 0,
      })))
      : [];
    const serials = f.trackSerial
      ? f.serialText.split("\n").map((s) => s.trim()).filter(Boolean).map((s) => ({ serial: s, warrantyMonths: Number(f.warranty || 12), sold: product?.serials.find((x) => x.serial === s)?.sold ?? false }))
      : [];
    upsert("products", {
      id,
      shopId: snap?.shop.id,
      name: f.name.trim(),
      code: f.code.trim() || null,
      barcode: f.barcode.trim() || null,
      sku: f.sku.trim() || null,
      categoryId: f.categoryId || null,
      baseUnit: f.baseUnit,
      conversions: f.conversions.filter((c) => c.unit && c.factor > 0).map((c) => (c.price && c.price > 0 ? { ...c, price: round2(c.price) } : { unit: c.unit, factor: c.factor, ...(c.barcode ? { barcode: c.barcode } : {}) })),
      stock: Number(f.stock || 0),
      purchasedQty: product?.purchasedQty ?? 0,
      costPrice: cost,
      sellPrice: sell,
      wholesalePrice: Number(f.wholesalePrice || 0) || round2(sell * 0.9),
      minStock: Number(f.minStock || 0),
      trackExpiry: f.trackExpiry,
      expiryDate: f.trackExpiry && f.expiryDate ? new Date(f.expiryDate).toISOString() : null,
      trackSerial: f.trackSerial,
      serials,
      variants,
      emoji: f.emoji,
      color: f.color,
      active: true,
    } as unknown as Record<string, unknown>, `${isNew ? "إضافة" : "تعديل"} منتج: ${f.name}`);
    notify(t("set.saved"));
    onClose();
  };

  return (
    <Modal open onClose={onClose} size="lg" icon={isNew ? "plus" : "edit"} title={isNew ? t("inv.add") : t("inv.edit")}
      sub={`${preset.emoji} ${preset.n[lang] ?? preset.n.en} · ${t("inv.conversionHint")}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{t("common.cancel")}</Button>
          <Button icon="check" onClick={save}>{t("common.save")}</Button>
        </>
      }>
      <div className="space-y-4">
        <SmartLineBox context="product" products={snap?.products ?? []} onAdd={fillFrom} addLabel={t("sl.fill")} autoFocus={isNew} fixedPick={product?.id} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("inv.name")} required className="sm:col-span-2">
            <Input value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder="زيت زيتون بلدي 1 لتر" autoFocus={!isNew} />
          </Field>
          <Field label={t("rc.code")} hint="1xx">
            <Input value={f.code} onChange={(e) => set({ code: e.target.value.replace(/[^\dA-Za-z-]/g, "") })} placeholder="101" className="tnum font-extrabold" />
          </Field>
          <Field label={t("inv.barcode")}>
            <Input value={f.barcode} onChange={(e) => set({ barcode: e.target.value })} placeholder="6111000000086" className="tnum" />
          </Field>
          <Field label={t("inv.sku")}>
            <Input value={f.sku} onChange={(e) => set({ sku: e.target.value })} className="tnum" />
          </Field>
          <Field label={t("inv.category")}>
            <DepartmentSelect value={f.categoryId} onChange={(id) => set({ categoryId: id })} none />
          </Field>
          <Field label={t("inv.opening") + " / " + t("inv.stock")}>
            <Input value={f.stock} inputMode="decimal" onChange={(e) => set({ stock: e.target.value.replace(/[^\d.-]/g, "") })} className="tnum font-extrabold" />
          </Field>
        </div>

        <div className="rounded-2xl border border-ink-100 p-3 dark:border-white/10">
          <p className="mb-2 flex items-center gap-1.5 text-xs font-extrabold text-ink-700 dark:text-ink-100"><Icon name="scale" size={14} /> {t("inv.baseUnit")}</p>
          <div className="flex flex-wrap gap-1.5">
            {preset.units.map((u) => (
              <button key={u} onClick={() => changeBase(u)}
                className={cx("rounded-lg border px-2.5 py-1.5 text-[11px] font-extrabold transition", f.baseUnit === u ? "border-brand-500 bg-brand-500 text-white" : "border-ink-200 text-ink-600 hover:border-brand-400 dark:border-white/10 dark:text-ink-200")}>
                {unitSymbol(u)}
              </button>
            ))}
            <Select className="h-8 w-auto py-0 text-[11px]" value="" onChange={(e) => e.target.value && changeBase(e.target.value)}>
              <option value="">+ {t("common.all")}</option>
              {FAMILIES.map((fam) => (
                <optgroup key={fam.id} label={fam.n[lang] ?? fam.n.en}>
                  {UNITS.filter((u) => u.family === fam.id).map((u) => <option key={u.id} value={u.id}>{u.symbol} — {u.n[lang] ?? u.n.en}</option>)}
                </optgroup>
              ))}
            </Select>
          </div>

          {baseMoved ? (
            <p className={cx("mt-2 rounded-xl p-2 text-[11px] font-extrabold", baseConverted ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300" : "bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300")}>
              {t(baseConverted ? "inv.baseConverted" : "inv.baseNotConverted", { a: unitSymbol(product!.baseUnit), b: unitSymbol(f.baseUnit) })}
            </p>
          ) : null}
          <p className="mt-3 mb-2 text-xs font-extrabold text-ink-700 dark:text-ink-100">{t("inv.conversions")}</p>
          <div className="space-y-1.5">
            {f.conversions.length ? (
              // what each box of a pack row is: the 5 kg box of dates at its own 145
              <div aria-hidden className="flex items-center gap-2 text-[10px] font-extrabold text-ink-400">
                <span className="invisible text-[11px]">1</span>
                <span className="w-36">{t("inv.convUnit")}</span>
                <span className="invisible text-[11px]">=</span>
                <span className="w-24">{t("inv.convHolds", { u: unitSymbol(f.baseUnit) })}</span>
                <span className="invisible text-[11px]">{unitSymbol(f.baseUnit)}</span>
                <span className="w-24">{t("inv.convPrice")}</span>
              </div>
            ) : null}
            {f.conversions.map((c, i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="text-[11px] font-extrabold text-ink-500">1</span>
                <Select className="h-9 w-36" value={c.unit}
                  onChange={(e) => {
                    const u = e.target.value;
                    // a gram of a kilo product is always 0.001 kg: the system knows it
                    const factor = autoFactor(u, f.baseUnit) ? Math.round(convert(1, u, f.baseUnit) * 1e6) / 1e6 : c.factor;
                    set({ conversions: f.conversions.map((x, xi) => (xi === i ? { ...x, unit: u, factor } : x)) });
                  }}>
                  {UNITS.map((u) => <option key={u.id} value={u.id}>{u.symbol} — {u.n[lang] ?? u.n.en}</option>)}
                </Select>
                <span className="text-[11px] font-extrabold text-ink-500">=</span>
                <FactorInput value={c.factor} locked={autoFactor(c.unit, f.baseUnit)} title={autoFactor(c.unit, f.baseUnit) ? t("inv.factorAuto") : undefined}
                  onChange={(n) => set({ conversions: f.conversions.map((x, xi) => (xi === i ? { ...x, factor: n } : x)) })} />
                <span className="text-[11px] font-bold text-ink-400">{unitSymbol(f.baseUnit)}</span>
                <FactorInput value={c.price} ariaLabel={t("inv.unitPrice")}
                  placeholder={String(round2(Number(f.sellPrice || 0) * (c.factor || 0)) || "")} title={t("inv.unitPriceHint")}
                  onChange={(n) => set({ conversions: f.conversions.map((x, xi) => (xi === i ? { ...x, price: n || undefined } : x)) })} />
                <IconButton icon="trash" label={t("common.delete")} variant="ghost" size={30} onClick={() => set({ conversions: f.conversions.filter((_, xi) => xi !== i) })} />
              </div>
            ))}
            {f.conversions.length ? <p className="text-[10.5px] font-bold text-ink-400">{t("inv.unitPriceHint")}</p> : null}
            <Button size="sm" variant="outline" icon="plus" onClick={() => set({ conversions: [...f.conversions, { unit: "carton", factor: 24 }] })}>{t("inv.addConversion")}</Button>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t("inv.cost")}>
            <Input value={f.costPrice} inputMode="decimal" onChange={(e) => set({ costPrice: decimalInput(e.target.value) })} className="tnum font-extrabold" />
          </Field>
          <Field label={t("inv.sell")}>
            <Input value={f.sellPrice} inputMode="decimal" onChange={(e) => set({ sellPrice: decimalInput(e.target.value) })} className="tnum font-extrabold" />
          </Field>
          <Field label={t("inv.wholesale")}>
            <Input value={f.wholesalePrice} inputMode="decimal" onChange={(e) => set({ wholesalePrice: decimalInput(e.target.value) })} className="tnum font-extrabold" />
          </Field>
        </div>
        <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-emerald-50 p-3 text-[12px] font-extrabold text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300">
          <span>{t("inv.margin")}: {num(margin * 100, 1)}%</span>
          <span className="text-emerald-600/60">|</span>
          <span>{t("rep.grossProfit")}: {money(sell - cost)}</span>
          <span className="text-emerald-600/60">|</span>
          <span>{t("inv.minStock")}:
            <Input value={f.minStock} inputMode="decimal" onChange={(e) => set({ minStock: decimalInput(e.target.value) })} className="tnum ms-1.5 inline-block h-7 w-16 rounded-lg px-2 text-[12px]" />
          </span>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-2xl border border-ink-100 p-3 dark:border-white/10">
            <Toggle checked={f.trackExpiry} onChange={(v) => set({ trackExpiry: v })} label={t("inv.trackExpiry")} hint={`${t("inv.shopType")}: ${t("inv.shopType")} 🛒 🌸`} />
            {f.trackExpiry ? <Field className="mt-2" label={t("inv.expiry")}><Input type="date" value={f.expiryDate} onChange={(e) => set({ expiryDate: e.target.value })} /></Field> : null}
          </div>
          <div className="rounded-2xl border border-ink-100 p-3 dark:border-white/10">
            <Toggle checked={f.trackSerial} onChange={(v) => set({ trackSerial: v })} label={t("inv.trackSerial")} hint="IMEI · Serial · warranty" />
            {f.trackSerial ? (
              <div className="mt-2 space-y-2">
                <Field label={t("inv.warranty")}><Input value={f.warranty} inputMode="numeric" onChange={(e) => set({ warranty: e.target.value.replace(/\D/g, "") })} className="tnum" /></Field>
                <Field label={t("inv.serials")} hint={t("common.optional")}>
                  <Textarea value={f.serialText} onChange={(e) => set({ serialText: e.target.value })} placeholder={"IMEI-350000001\nIMEI-350000002"} className="tnum font-mono text-[11px]" />
                </Field>
              </div>
            ) : null}
          </div>
        </div>

        <div className="rounded-2xl border border-ink-100 p-3 dark:border-white/10">
          <p className="mb-2 text-xs font-extrabold text-ink-700 dark:text-ink-100">{t("inv.variants")}</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <Field label={t("inv.sizes")} hint="S, M, L, XL · 40, 42, 44">
              <Input value={f.sizes} onChange={(e) => set({ sizes: e.target.value })} placeholder="S, M, L, XL" />
            </Field>
            <Field label={t("inv.colors")} hint="أبيض, أسود, أزرق">
              <Input value={f.colors} onChange={(e) => set({ colors: e.target.value })} placeholder="أبيض, أسود" />
            </Field>
          </div>
          {sizesPreview(f.sizes, f.colors).length ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {sizesPreview(f.sizes, f.colors).map((v, i) => <Badge key={i} tone="teal">{v}</Badge>)}
            </div>
          ) : null}
        </div>

        <div className="rounded-2xl border border-ink-100 p-3 dark:border-white/10">
          <p className="mb-2 text-xs font-extrabold text-ink-700 dark:text-ink-100">{t("common.details")} · icon</p>
          <div className="flex flex-wrap gap-1.5">
            {EMOJIS.map((e) => (
              <button key={e} onClick={() => set({ emoji: e })} className={cx("grid size-9 place-items-center rounded-xl border text-lg transition", f.emoji === e ? "border-brand-500 bg-brand-50 dark:bg-brand-500/15" : "border-ink-200 hover:border-brand-300 dark:border-white/10")}>{e}</button>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {PALETTE.map((c) => (
              <button key={c} onClick={() => set({ color: c })} className={cx("size-8 rounded-xl border-2 transition", f.color === c ? "border-ink-900 dark:border-white scale-110" : "border-transparent")} style={{ background: c }} />
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}

function sizesPreview(sizes: string, colors: string) {
  const s = sizes.split(",").map((x) => x.trim()).filter(Boolean);
  const c = colors.split(",").map((x) => x.trim()).filter(Boolean);
  if (!s.length && !c.length) return [];
  return (s.length ? s : [""]).flatMap((x) => (c.length ? c : [""]).map((y) => `${x} ${y}`.trim())).slice(0, 24);
}

function StockAdjust({ product, onClose }: { product: Product; onClose: () => void }) {
  const { t, money, num, qtyNum, lang } = useI18n();
  const { upsert, notify } = useStore();
  const [unit, setUnit] = useState(product.baseUnit);
  const [delta, setDelta] = useState("");
  const [mode, setMode] = useState<"in" | "out" | "set">("in");
  const factor = factorFor(product, unit);
  const current = stockIn(product, unit);
  const next = mode === "set" ? Number(delta || 0) : current + (mode === "in" ? 1 : -1) * Number(delta || 0);
  const units = unitOptions(product);
  const views = stockViews(product);
  const worth = stockWorth(product);

  return (
    <Modal open onClose={onClose} size="sm" icon="scale" title={t("inv.stock")} sub={product.name}
      footer={<Button block icon="check" onClick={() => {
        upsert("products", { ...product, stock: Math.max(-9999, Number((next * factor).toFixed(3))) } as unknown as Record<string, unknown>, `تعديل مخزون ${product.name}: ${num(current, 2)} → ${num(next, 2)} ${unitSymbol(unit)}`);
        notify(t("set.saved")); onClose();
      }}>{t("common.save")} · {qtyNum(Number(next.toFixed(3)))} {unitSymbol(unit)}</Button>}>
      <div className="space-y-3">
        <div className="rounded-2xl bg-ink-50 p-3 text-center dark:bg-white/5">
          <p className="text-[11px] font-extrabold text-ink-400">{t("inv.stock")}</p>
          <p className="tnum text-2xl font-extrabold">{num(product.stock, 3)} <span className="text-sm text-ink-400">{unitSymbol(product.baseUnit)}</span></p>
          {/* the same stock in every unit it is counted in, and what it is worth in money */}
          {views.length > 1 ? (
            <p className="tnum mt-1 flex flex-wrap justify-center gap-1">
              {views.slice(1).map((v) => (
                <span key={v.unit} className="rounded-md bg-white px-1.5 py-0.5 text-[11px] font-extrabold text-ink-600 dark:bg-white/10 dark:text-ink-200">= {num(v.qty, 3)} {unitSymbol(v.unit)}</span>
              ))}
            </p>
          ) : null}
          <p className="tnum mt-1.5 text-[11px] font-bold text-ink-500 dark:text-ink-300">
            {t("inv.worthCost", { x: money(worth.cost) })} · {t("inv.worthRetail", { x: money(worth.retail) })}
          </p>
        </div>
        <Segmented value={mode} onChange={(v) => setMode(v)} options={[{ value: "in", label: "+", icon: "arrowDown" }, { value: "out", label: "−", icon: "arrowUp" }, { value: "set", label: t("inv.opening") }]} className="w-full justify-center" />
        <Field label={t("pos.unit")}>
          <Select value={unit} onChange={(e) => setUnit(e.target.value)}>
            {units.map((u) => <option key={u} value={u}>{unitSymbol(u)} — {num(factorFor(product, u), 4)} {unitSymbol(product.baseUnit)}</option>)}
          </Select>
        </Field>
        <Field label={mode === "set" ? t("inv.stock") : t("common.qty")} hint={`${t("pos.stock")} = ${num(current, 3)} ${unitSymbol(unit)}`}>
          <Input value={delta} inputMode="decimal" onChange={(e) => setDelta(decimalInput(e.target.value))} placeholder="0" className="tnum text-lg font-extrabold" autoFocus />
        </Field>
        <div className="flex flex-wrap gap-1.5">
          {[1, 5, 10, 24, 50, 100].map((v) => (
            <button key={v} onClick={() => setDelta(String(v))} className="tnum rounded-lg border border-ink-200 px-2.5 py-1 text-[11px] font-extrabold hover:border-brand-400 dark:border-white/10">{v}</button>
          ))}
        </div>
        {product.trackSerial ? (
          <div className="rounded-2xl border border-ink-100 p-2.5 dark:border-white/10">
            <p className="mb-1.5 text-[11px] font-extrabold text-ink-500">IMEI / Serial</p>
            <div className="thin-scroll max-h-32 space-y-1 overflow-y-auto">
              {product.serials.map((s) => (
                <div key={s.serial} className="tnum flex items-center gap-2 rounded-lg bg-ink-50 px-2 py-1 text-[11px] font-bold dark:bg-white/5">
                  <Icon name={s.sold ? "check" : "shield"} size={12} className={s.sold ? "text-emerald-500" : "text-ink-400"} />
                  {s.serial}
                  <span className="ms-auto text-ink-400">{num(s.warrantyMonths, 0)} {t("common.days")}</span>
                </div>
              ))}
            </div>
          </div>
        ) : null}
        <p className="text-[10.5px] font-bold text-ink-400">{lang === "ar" ? "يُسجل التعديل في سجل المراقبة باسمك ووقتك." : "Every adjustment is written to the audit log."}</p>
      </div>
    </Modal>
  );
}


/* ─────────────────────────── reorder engine ─────────────────────────── */

function ReorderPanel({ onClose }: { onClose: () => void }) {
  const { t, money, num, lang } = useI18n();
  const { snap, recordPurchase, notify } = useStore();
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [supplierId, setSupplierId] = useState("");
  const [payCredit, setPayCredit] = useState(true);
  if (!snap) return null;
  const list = reorderSuggestions(snap, 30);
  const active = list.filter((r) => picked[r.product.id] !== false);

  const supplierFor = (productId: string) => {
    const item = snap.purchaseItems.find((i) => i.productId === productId);
    const pur = item ? snap.purchases.find((p) => p.id === item.purchaseId) : null;
    return pur?.supplierId ?? null;
  };
  const defaultSupplier = supplierId || supplierFor(active[0]?.product.id ?? "") || snap.suppliers[0]?.id || "";
  const supplier = snap.suppliers.find((s) => s.id === defaultSupplier) ?? null;
  const total = active.reduce((a, r) => a + r.cost, 0);

  const create = () => {
    if (!active.length) return;
    const lines = active.map((r) =>
      lineFrom(r.product, { unit: r.bestUnit, qty: r.suggested, price: costFor(r.product, r.bestUnit) }),
    ).map((l) => ({ ...l, factor: r2f(active.find((a) => a.product.id === l.productId)!) }));
    // pay exactly the invoice total (the same rounding as the saved purchase)
    const invoiceTotal = cartTotals(lines, 0, false, false, 0).total;
    const res = recordPurchase({
      lines, discount: 0, supplierId: supplier?.id ?? null, supplierName: supplier?.name ?? null,
      note: t("re.title"), paidCash: payCredit ? 0 : invoiceTotal, paidBank: 0,
    });
    if (res) { notify(`${t("re.create")} · ${res.ref}`); onClose(); }
    else notify(t("pur.needSupplierCredit"), "warn");
  };

  return (
    <Modal open onClose={onClose} size="lg" icon="trend" title={t("re.title")} sub={t("re.sub")}
      footer={
        <>
          <span className="me-auto text-[12px] font-extrabold text-ink-500">{active.length} {t("lbl.selected")} · <span className="tnum text-ink-900 dark:text-white">{money(total)}</span></span>
          <Button variant="ghost" onClick={onClose}>{t("common.cancel")}</Button>
          <Button icon="truck" disabled={!active.length} onClick={create}>{t("re.create")}</Button>
        </>
      }>
      <div className="space-y-3">
        <div className="grid gap-2 sm:grid-cols-3">
          <Field label={t("pur.supplier")}>
            <Select value={defaultSupplier} onChange={(e) => setSupplierId(e.target.value)}>
              {snap.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </Field>
          <Field label={t("pos.method")}>
            <Select value={payCredit ? "credit" : "cash"} onChange={(e) => setPayCredit(e.target.value === "credit")}>
              <option value="credit">{t("pos.credit")}</option>
              <option value="cash">{t("pos.cash")}</option>
            </Select>
          </Field>
          <Field label={t("re.cost")}><Input readOnly value={money(total)} className="tnum bg-ink-50 font-extrabold dark:bg-white/5" /></Field>
        </div>
        {list.length === 0 ? <EmptyState icon="shield" title={t("notif.empty")} hint={t("re.sub")} /> : (
          <div className="space-y-1.5">
            {list.map((r) => {
              const on = picked[r.product.id] !== false;
              return (
                <div key={r.product.id} className={cx("flex items-center gap-2.5 rounded-2xl border p-2.5 transition", on ? "border-brand-300 bg-brand-50/50 dark:border-brand-500/30 dark:bg-brand-500/[0.07]" : "border-ink-100 opacity-60 dark:border-white/[0.07]")}>
                  <input type="checkbox" checked={on} onChange={(e) => setPicked({ ...picked, [r.product.id]: e.target.checked })} className="size-4 accent-brand-600" />
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl text-lg" style={{ background: `${r.product.color}1f` }}>{r.product.emoji}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12.5px] font-extrabold">{r.product.name}</span>
                    <span className="tnum block text-[10.5px] font-bold text-ink-400">
                      {t("re.perDay")}: {num(r.soldPerDay, 2)} {unitSymbol(r.product.baseUnit)} · {t("re.cover")}: {r.daysCover >= 999 ? "∞" : `${num(r.daysCover, 0)} ${t("common.days")}`} · {t("inv.stock")}: {num(r.product.stock, 2)}
                    </span>
                  </span>
                  <Badge tone={r.reason === "out" ? "rose" : r.reason === "min" ? "amber" : "teal"}>{r.reason === "out" ? t("re.out") : r.reason === "min" ? t("re.min") : t("re.cover")}</Badge>
                  <span className="w-32 shrink-0 text-end">
                    <span className="tnum block text-[12.5px] font-extrabold">{num(r.suggested, 2)} {unitSymbol(r.bestUnit)}</span>
                    <span className="tnum block text-[10px] font-bold text-ink-400">{money(r.cost)}</span>
                  </span>
                </div>
              );
            })}
          </div>
        )}
        <p className="text-[10.5px] font-bold text-ink-400">{lang === "ar" ? "الكمية المقترحة = تغطية 30 يوماً من البيع الفعلي + حد التنبيه − المخزون الحالي، بأفضل وحدة شراء." : "Suggested qty = 30 days of real consumption + reorder level − current stock, in the best purchase unit."}</p>
      </div>
    </Modal>
  );
}

const r2f = (r: Reorder) => r.factor;

/* ─────────────────────────── barcode labels ─────────────────────────── */

function LabelsSheet({ products, onClose }: { products: Product[]; onClose: () => void }) {
  const { t, money, num } = useI18n();
  const { snap } = useStore();
  const [copies, setCopies] = useState("1");
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const list = products.filter((p) => picked[p.id] !== false);
  const n = Math.max(1, Number(copies || 1));
  const cells = list.flatMap((p) => Array.from({ length: n }, (_, i) => ({ p, i })));
  return (
    <Modal open onClose={onClose} size="lg" icon="tag" title={t("lbl.title")} sub={`${list.length} ${t("lbl.selected")} · ${t("lbl.hint")}`}
      footer={<Button icon="printer" onClick={() => printNow()}>{t("lbl.print")}</Button>}>
      <div className="space-y-3">
        <div className="no-print grid gap-2 sm:grid-cols-3">
          <Field label={t("lbl.copies")}><Input value={copies} inputMode="numeric" onChange={(e) => setCopies(e.target.value.replace(/\D/g, ""))} className="tnum font-extrabold" /></Field>
          <Field label={t("set.printWidth")}>
            <Select value={snap?.shop.printWidth ?? "80"} onChange={() => undefined}>
              <option value="a4">A4 sheet</option><option value="80">80 mm</option><option value="58">58 mm</option>
            </Select>
          </Field>
          <Field label={t("common.product")}>
            <Input readOnly value={`${list.length} / ${products.length}`} className="tnum bg-ink-50 font-extrabold dark:bg-white/5" />
          </Field>
        </div>
        <div className="no-print flex flex-wrap gap-1.5">
          {products.map((p) => (
            <button key={p.id} onClick={() => setPicked({ ...picked, [p.id]: picked[p.id] === false })}
              className={cx("rounded-lg border px-2 py-1 text-[10.5px] font-extrabold transition", picked[p.id] !== false ? "border-brand-400 bg-brand-50 text-brand-800 dark:bg-brand-500/10 dark:text-brand-200" : "border-ink-200 text-ink-400 line-through dark:border-white/10")}>
              {p.emoji} {p.name.slice(0, 22)}
            </button>
          ))}
        </div>
        <div className="print-area grid grid-cols-2 gap-2 rounded-2xl border border-ink-100 bg-white p-3 sm:grid-cols-3 dark:border-white/10">
          {cells.map(({ p, i }, idx) => (
            <div key={`${p.id}-${i}-${idx}`} className="rounded-xl border border-dashed border-ink-300 bg-white p-2 text-center text-ink-900">
              <p className="truncate text-[10.5px] font-extrabold">{snap?.shop.name}</p>
              <p className="truncate text-[11.5px] font-extrabold">{p.name}</p>
              <Barcode value={p.barcode ?? p.sku ?? p.id} height={34} width={1.3} fontSize={10} />
              <p className="tnum text-[13px] font-extrabold">{money(p.sellPrice)} <span className="text-[9px] font-bold opacity-70">/ {unitSymbol(p.baseUnit)}</span></p>
            </div>
          ))}
        </div>
      </div>
    </Modal>
  );
}

/* ─────────────────────────── CSV import ─────────────────────────── */

function CsvImport({ onClose }: { onClose: () => void }) {
  const { t, money, num } = useI18n();
  const { snap, upsert, notify } = useStore();
  const [rows, setRows] = useState<Record<string, string>[]>([]);
  const [name, setName] = useState("");
  if (!snap) return null;

  const parse = (text: string) => {
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    if (lines.length < 2) return;
    const head = lines[0].split(",").map((h) => h.trim().toLowerCase().replace(/"/g, ""));
    const out = lines.slice(1).map((l) => {
      const cells = l.split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
      const row: Record<string, string> = {};
      head.forEach((h, i) => { row[h] = cells[i] ?? ""; });
      return row;
    });
    setRows(out);
    setName(text.split(/\r?\n/)[0]);
  };

  const run = () => {
    let n = 0;
    for (const r of rows) {
      const nm = r.name || r["الاسم"] || r.product;
      if (!nm) continue;
      const cat = snap.categories.find((c) => c.name === (r.category || r.cat));
      const existing = snap.products.find((p) => (r.barcode && p.barcode === r.barcode) || p.name === nm);
      upsert("products", {
        id: existing?.id ?? uid("prd"),
        shopId: snap.shop.id,
        name: nm,
        barcode: r.barcode || null,
        sku: r.sku || `SKU-${1000 + n}`,
        categoryId: cat?.id ?? snap.categories[0]?.id ?? null,
        baseUnit: r.unit || "piece",
        conversions: [],
        stock: Number(r.stock || 0),
        purchasedQty: 0,
        costPrice: Number(r.cost || 0),
        sellPrice: Number(r.sell || r.price || 0),
        wholesalePrice: Number(r.wholesale || 0) || Math.round(Number(r.sell || 0) * 0.9 * 100) / 100,
        minStock: Number(r.min || 5),
        trackExpiry: Boolean(r.expiry),
        expiryDate: r.expiry ? new Date(r.expiry).toISOString() : null,
        trackSerial: false, serials: [], variants: [],
        emoji: r.emoji || "📦", color: "#0ea5a4", active: true,
      } as unknown as Record<string, unknown>, `استيراد CSV: ${nm}`);
      n++;
    }
    notify(`${t("imp.done")}: ${n}`);
    onClose();
  };

  const template = () => download("tahiro-products-template.csv", toCSV([
    ["name", "barcode", "category", "cost", "sell", "stock", "unit", "min", "expiry"],
    ["زيت زيتون 1 لتر", "6111000000086", "بقالة", 62, 78, 40, "l", 10, ""],
    ["قميص قطني", "6112000000014", "ملابس وأقمشة", 78, 129, 25, "piece", 5, ""],
  ]));

  return (
    <Modal open onClose={onClose} size="lg" icon="upload" title={t("imp.title")} sub={t("imp.hint")}
      footer={
        <>
          <Button variant="outline" icon="download" onClick={template}>{t("imp.template")}</Button>
          <Button icon="check" disabled={!rows.length} onClick={run}>{t("imp.run")} · {rows.length} {t("imp.rows")}</Button>
        </>
      }>
      <div className="space-y-3">
        <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-brand-300 bg-brand-50/50 p-6 text-center transition hover:bg-brand-50 dark:border-brand-500/30 dark:bg-brand-500/[0.06]">
          <Icon name="upload" size={22} className="text-brand-600" />
          <span className="text-[13px] font-extrabold">{t("imp.pick")}</span>
          <span className="text-[11px] font-bold text-ink-400">{name || t("imp.hint")}</span>
          <input type="file" accept=".csv,text/csv" className="hidden"
            onChange={async (e) => { const f = e.target.files?.[0]; if (f) parse(await f.text()); }} />
        </label>
        <div className="rounded-2xl bg-ink-50 p-2.5 text-[11px] font-bold text-ink-500 dark:bg-white/[0.04]">
          <p className="mb-1">{t("imp.hint")}</p>
          <code className="tnum block overflow-x-auto whitespace-nowrap text-[10.5px] text-brand-700 dark:text-brand-300">name,barcode,category,cost,sell,stock,unit,min,expiry</code>
        </div>
        {rows.length ? (
          <div className="overflow-hidden rounded-2xl border border-ink-100 dark:border-white/10">
            <p className="border-b border-ink-100 bg-ink-50 px-3 py-2 text-[11px] font-extrabold dark:border-white/[0.07] dark:bg-white/[0.04]">
              {t("imp.preview")} · {num(rows.length, 0)} {t("imp.rows")}
            </p>
            <TableWrap className="max-h-64">
              <thead><tr><TH>name</TH><TH>barcode</TH><TH>category</TH><TH align="end">cost</TH><TH align="end">sell</TH><TH align="end">stock</TH><TH>unit</TH></tr></thead>
              <tbody>
                {rows.slice(0, 60).map((r, i) => (
                  <tr key={i}>
                    <TD className="text-[11.5px] font-extrabold">{r.name}</TD>
                    <TD className="tnum text-[11px]">{r.barcode}</TD>
                    <TD className="text-[11px]">{r.category}</TD>
                    <TD align="end" className="tnum text-[11px]">{money(Number(r.cost || 0))}</TD>
                    <TD align="end" className="tnum text-[11px] font-extrabold">{money(Number(r.sell || r.price || 0))}</TD>
                    <TD align="end" className="tnum text-[11px]">{r.stock}</TD>
                    <TD className="text-[11px]">{r.unit || "piece"}</TD>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
