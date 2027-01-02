"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { useStore } from "@/lib/store";
import { MARGIN_PRESETS, amountLine, cartTotals, costFromMargin, factorFor, freeLine, isAdHoc, isMeasured, lineFrom, lineTotal, needsSellChoice, priceFor, profitOf, qtyForAmount, quickCash, sellOptions, stockIn, unitOptions, type SellOption } from "@/lib/cart";
import { decimalInput, round2, round3, sum2 } from "@/lib/money";
import type { CartLine, Coupon, Product, Sale, SaleItem, SaleTab } from "@/lib/types";
import { couponDiscount, couponProblem, localDay, looksLikeCoupon, normalizeCouponCode, saleTotals, type CouponProblem } from "@/lib/coupons";
import { Receipt, useCouponLines } from "@/components/Receipt";
import Link from "next/link";
import { FAMILIES, UNITS, unitDef, unitSymbol } from "@/lib/units";
import { Badge, Button, Card, EmptyState, Field, Icon, IconButton, Input, Keypad, Modal, SearchInput, Segmented, Select, Sheet, cx } from "@/components/ui";
import type { IconName } from "@/components/Icon";
import { nativePrint, nativeScan, nativeShare, useBarcodeScanner } from "@/lib/native";
import { SmartPreview } from "@/components/SmartLine";
import { smartLine, type SmartPlan } from "@/lib/ai/smartline";

type PayMode = "cash" | "credit" | "split" | null;

export default function POSPage() {
  const { t, money, num, qtyNum, lang, numbering, unitName, date } = useI18n();
  const {
    snap, tabs, activeTabId, setActiveTab, newTab, closeTab, renameTab, updateTab, addLine, updateLine,
    removeLine, clearTab, recordSale, openProduct, currentStaffId, notify, device, session, can, isOwner,
  } = useStore();

  const tab = useMemo(() => tabs.find((x) => x.id === activeTabId) ?? tabs[0], [tabs, activeTabId]);
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState("all");
  const [view, setView] = useState<"grid" | "list">("grid");
  const [cartOpen, setCartOpen] = useState(false);
  const [payMode, setPayMode] = useState<PayMode>(null);
  const [received, setReceived] = useState("");
  const [split, setSplit] = useState({ cash: "", card: "", credit: "" });
  const [editLine, setEditLine] = useState<CartLine | null>(null);
  const [variantFor, setVariantFor] = useState<Product | null>(null);
  // a product sold several ways (5 kg box at 145, by the kg at 45, or "10 dirhams of it"): ask how
  const [chooseFor, setChooseFor] = useState<{ p: Product; variant: string | null } | null>(null);
  const [scanOpen, setScanOpen] = useState(false);
  const [done, setDone] = useState<{ sale: Sale; items: SaleItem[]; change: number; toDebt: number; coupon: Coupon | null } | null>(null);
  // the next-visit coupon window: null closed, "" empty, or the code the scanner read
  const [couponCode, setCouponCode] = useState<string | null>(null);
  const [freeOpen, setFreeOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  const snapRef = useRef(snap);
  snapRef.current = snap;
  const staff = snap?.staff.find((s) => s.id === currentStaffId) ?? (isOwner ? snap?.staff.find((s) => s.role === "owner") ?? snap?.staff[0] : null) ?? null;
  // a worker account: its own permissions; the owner's device: the cashier picked with his PIN
  const worker = session?.kind === "worker";
  const canDiscount = worker ? can("canDiscount") : staff ? staff.role === "owner" || staff.perms.canDiscount : true;
  const seeCost = worker ? can("seeCost") : staff ? staff.perms.seeCost : true;
  const canDebt = worker ? can("canManageDebt") : true;
  const shop = snap?.shop;
  /** A sale's totals with its coupon — only while the coupon can really be used (else the screen says why). */
  const tabTotals = useCallback((tb: SaleTab | undefined) => {
    const lines = tb?.lines ?? [];
    const cp = tb?.couponId ? snap?.coupons.find((x) => x.id === tb.couponId) ?? null : null;
    const problem: CouponProblem | null = tb?.couponId
      ? couponProblem(cp, { shopId: shop?.id ?? "", subtotal: sum2(lines.map(lineTotal)), today: localDay() })
      : null;
    const T = saleTotals(lines, {
      discount: tb?.discount ?? 0, discountIsPct: Boolean(tb?.discountIsPct), coupon: cp && !problem ? cp : null,
      taxEnabled: Boolean(shop?.taxEnabled), taxRate: shop?.taxRate ?? 0,
    });
    return { ...T, coupon: cp, couponIssue: problem };
  }, [snap, shop]);
  const totals = tabTotals(tab);
  // the coupon button shows where the owner uses next-visit discounts
  const couponsOn = Boolean(shop?.coupons?.enabled) || Boolean(snap?.coupons.length);

  /**
   * The search box is also a smart line: "2 كرتونة تمر", "تمر 1.5 كيلو", "تمر 10 دراهم" — Enter adds it.
   * Only when the text has a number (or نص/ربع/جوج) and words; a bare barcode or a coupon code stays as before.
   */
  const smart = useMemo<SmartPlan | null>(() => {
    const q = query.trim();
    if (!snap || !q || looksLikeCoupon(q) || /^\d{6,}$/.test(q)) return null;
    if (!/[0-9٠-٩]|(^|\s)(نص|نصف|ربع|جوج|زوج)(\s|$)/.test(q) || !/[\p{L}]/u.test(q.replace(/\b(kg|g|l|ml)\b/gi, ""))) return null;
    const plan = smartLine(q, "sale", snap.products.filter((p) => p.active));
    return plan.product ? plan : null;
  }, [query, snap]);

  const products = useMemo(() => {
    if (!snap) return [];
    if (smart) return smart.candidates.map((c) => c.product).filter((p) => cat === "all" || p.categoryId === cat);
    const q = query.trim().toLowerCase();
    return snap.products
      .filter((p) => p.active)
      .filter((p) => cat === "all" || p.categoryId === cat)
      .filter((p) => !q || p.name.toLowerCase().includes(q) || (p.barcode ?? "").includes(q) || (p.sku ?? "").toLowerCase().includes(q) || (p.code ?? "").toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name, lang === "ar" ? "ar" : "en"));
  }, [snap, query, cat, lang, smart]);

  const freeRef = useRef<HTMLInputElement>(null);
  const [freeAmount, setFreeAmount] = useState("");
  const [freeMargin, setFreeMargin] = useState<number | "manual">(15);
  const [freeCost, setFreeCost] = useState("");
  const [marginLoaded, setMarginLoaded] = useState(false);

  useEffect(() => {
    if (snap && !marginLoaded) { setFreeMargin(snap.shop.defaultMargin ?? 15); setMarginLoaded(true); }
  }, [snap, marginLoaded]);

  /** Open amount → creates/reuses a real catalogue item, then adds it as its own line. */
  const addFree = useCallback(
    (amount: number, opts?: { name?: string; unit?: string; qty?: number; cost?: number; silent?: boolean }) => {
      const unit = opts?.unit ?? "piece";
      const cost = opts?.cost ?? 0;
      const p = openProduct({
        name: opts?.name?.trim() || t("free.defaultName"),
        unit, sellPrice: amount, costPrice: cost, kind: "sale",
      });
      if (!p) return;
      const tabId = activeTabId || tabs[0]?.id || newTab();
      addLine(tabId, { ...lineFrom(p, { unit, qty: opts?.qty ?? 1, price: amount }), cost, noMerge: true, free: true });
      if (!opts?.silent) notify(`${money(amount * (opts?.qty ?? 1))} → ${t("pos.cart")}`);
    },
    [openProduct, t, activeTabId, tabs, newTab, addLine, notify, money],
  );

  /** Enter = add this amount as a new line, clear, and stay on the next line. */
  const submitFree = useCallback(() => {
    const raw = freeAmount.trim();
    if (!raw) return;
    const m = raw.match(/^(\d+(?:[.,]\d+)?)\s*[*xX×]\s*(\d+(?:[.,]\d+)?)$/);
    const qty = m ? Number(m[1].replace(",", ".")) : 1;
    const price = Number((m ? m[2] : raw).replace(",", "."));
    if (!(price > 0) || !(qty > 0)) { notify(t("free.price"), "warn"); return; }
    const cost = freeMargin === "manual" ? Number(freeCost || 0) : costFromMargin(price, freeMargin);
    addFree(price, { qty, cost, silent: true });
    setFreeAmount("");
    requestAnimationFrame(() => freeRef.current?.focus());
  }, [freeAmount, freeMargin, freeCost, addFree, notify, t]);

  const freeLines = (tab?.lines ?? []).filter((l) => l.free);

  const add = useCallback(
    (p: Product, unit?: string, variant?: string | null, qty = 1) => {
      if (!tab) return;
      addLine(tab.id, lineFrom(p, { unit: unit ?? p.baseUnit, variant, qty }));
      if (device === "phone") setCartOpen(true);
    },
    [addLine, tab, device],
  );

  /** A line made by the "how is it sold" window (a box, a weight, or an amount). */
  const addSold = useCallback(
    (line: CartLine) => {
      if (!tab) return;
      addLine(tab.id, line);
      setChooseFor(null);
      if (device === "phone") setCartOpen(true);
    },
    [addLine, tab, device],
  );

  /** Tapping or scanning a product: its size/colour first, then how it is sold when there is a choice. */
  const pick = useCallback(
    (p: Product, variant?: string | null) => {
      if (variant === undefined && p.variants.length) { setVariantFor(p); return; }
      if (needsSellChoice(p)) { setChooseFor({ p, variant: variant ?? null }); return; }
      add(p, undefined, variant ?? null);
    },
    [add],
  );

  /** A smart line from the search box: the product at the quantity, unit, price or amount it says. */
  const addSmart = useCallback((plan: SmartPlan) => {
    const p = plan.product;
    if (!p || !tab) return false;
    // nothing said about how much, or a size/colour to choose: as if the product was tapped
    if (!plan.explicit || p.variants.length) { pick(p); return true; }
    if (plan.amount !== null) {
      const line = amountLine(p, plan.amount, { unit: plan.lineUnit });
      if (!line) return false;
      addLine(tab.id, line);
    } else {
      let price: number | undefined;
      if (plan.linePrice !== null) {
        const normal = priceFor(p, plan.lineUnit);
        if (plan.linePrice < normal - 0.001 && !canDiscount) notify(t("sl.noDiscount"), "warn");
        else price = plan.linePrice;
      }
      addLine(tab.id, lineFrom(p, { unit: plan.lineUnit, qty: plan.qty, price }));
    }
    if (device === "phone") setCartOpen(true);
    return true;
  }, [tab, pick, addLine, canDiscount, notify, t, device]);

  /** Why a coupon cannot go on this sale, in words for the cashier. */
  const couponIssueText = useCallback((problem: CouponProblem, c: Coupon | null) => {
    switch (problem) {
      case "used": return t("cpn.err.used", { d: c?.usedAt ? date(c.usedAt, "short") : "", inv: c?.usedInvoice ?? "" });
      case "expired": return t("cpn.err.expired", { d: c ? date(`${c.expiresOn}T12:00:00`, "short") : "" });
      case "minNext": return t("cpn.err.minNext", { x: money(c?.minNext ?? 0) });
      case "voided": return t("cpn.err.voided", { inv: c?.invoiceNo ?? "" });
      default: return t("cpn.err.missing");
    }
  }, [t, date, money]);

  /**
   * `received` = cash handed over (more than the invoice: change, or — for a customer, when chosen —
   * a payment on his old debt), `card` = card / transfer.
   */
  const finish = useCallback(
    (mode: Exclude<PayMode, null>, received: number, card: number, customerId: string | null, excessToDebt = false) => {
      if (!tab || !snap || !tab.lines.length) return;
      if (tab.couponId && totals.couponIssue) {
        notify(couponIssueText(totals.couponIssue, totals.coupon), "err");
        // a coupon that can never be used again leaves the sale; one short of its minimum stays
        if (totals.couponIssue !== "minNext") updateTab(tab.id, { couponId: null });
        setPayMode(null);
        return;
      }
      const customer = snap.customers.find((c) => c.id === customerId) ?? null;
      const credit = round2(Math.max(0, totals.total - Math.min(card, totals.total) - received));
      if (credit > 0 && !customer) {
        notify(t("pos.customerRequired"), "warn");
        setPayMode("credit");
        return;
      }
      if (customer && customer.creditLimit > 0 && customer.balance + credit > customer.creditLimit) {
        notify(`${t("pos.overLimit")} · ${money(customer.balance + credit - customer.creditLimit)}`, "err");
      }
      const res = recordSale({
        lines: tab.lines, discount: tab.discount, discountIsPct: tab.discountIsPct,
        customerId: customer?.id ?? null, customerName: customer?.name ?? null, note: tab.note,
        received, card, excessToDebt: excessToDebt && Boolean(customer) && canDebt, tabLabel: tab.label,
        couponId: tab.couponId ?? null,
      });
      if (!res) { notify(t("pos.customerRequired"), "warn"); return; }
      void mode;
      setDone({ sale: res.sale, items: res.items, change: res.change, toDebt: res.toDebt, coupon: res.coupon });
      clearTab(tab.id);
      setPayMode(null);
      setCartOpen(false);
      setReceived("");
      notify(`${t("pos.done")} · ${res.ref}${res.change > 0 ? ` · ${t("pos.change")} ${money(res.change)}` : ""}`);
    },
    [tab, snap, totals, recordSale, clearTab, notify, t, money, canDebt, updateTab, couponIssueText],
  );

  /* deep link: /pos?free=1 opens the open-amount (no product) dialog */
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("free") === "1") requestAnimationFrame(() => freeRef.current?.focus());
    if (params.get("free") === "2") setFreeOpen(true);
    const c = params.get("customer");
    if (c && snap) {
      const found = snap.customers.find((x) => x.code === c || x.id === c);
      if (found && tab) updateTab(tab.id, { customerId: found.id, customerName: found.name });
    }
  }, [snap, tab, updateTab]);

  /* keyboard shortcuts for the desktop / tablet cashier */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const typing = /input|textarea|select/i.test(target?.tagName ?? "");
      if (e.key === "F2") { e.preventDefault(); newTab(); }
      if (e.key === "F4" && tab) { e.preventDefault(); updateTab(tab.id, { hold: !tab.hold }); }
      if (e.key === "F6") { e.preventDefault(); freeRef.current?.focus(); }
      if (e.key === "F9" && tab?.lines.length) { e.preventDefault(); setPayMode("cash"); }
      if (e.key === "F8" && tab?.lines.length) { e.preventDefault(); setPayMode("credit"); }
      if (!typing && e.key === "/") { e.preventDefault(); searchRef.current?.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [newTab, tab, updateTab]);

  /* hardware barcode scanners: USB/Bluetooth HID (typing + Enter) and Android/Huawei
     scanner intents forwarded by the wrapper. Works with no input focused. */
  useBarcodeScanner(
    useCallback(
      (code: string) => {
        const s2 = snapRef.current;
        if (!s2) return;
        if (looksLikeCoupon(code)) { setCouponCode(code); return; }
        const found = s2.products.find((p) => p.barcode === code || p.code === code || p.sku === code);
        if (found) {
          pick(found);
          notify(`${found.emoji} ${found.name}`);
        } else {
          setQuery(code);
          notify(t("pos.noResults"), "warn");
        }
      },
      [pick, notify, t],
    ),
  );

  if (!snap || !tab) {
    return (
      <div className="grid h-full place-items-center p-6">
        <div className="text-center">
          <span className="anim-spin mx-auto block size-8 rounded-full border-2 border-brand-500 border-t-transparent" />
          <p className="mt-3 text-sm font-bold text-ink-400">{t("common.loading")}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden bg-ink-50/60 dark:bg-ink-950">
      {/* ── 1. open sale windows ─────────────────────────────── */}
      <div className="no-print flex items-center gap-1.5 border-b border-ink-100 bg-white/80 px-2 py-1.5 glass sm:px-3 dark:border-white/[0.07] dark:bg-ink-900/60">
        <div className="thin-scroll flex flex-1 items-center gap-1.5 overflow-x-auto">
          {tabs.map((tb) => {
            const tt = tabTotals(tb);
            const active = tb.id === tab.id;
            return (
              <div key={tb.id}
                className={cx(
                  "group relative flex shrink-0 items-center gap-2 rounded-xl border px-2.5 py-1.5 transition",
                  active ? "border-brand-500 bg-brand-50 shadow-sm dark:bg-brand-500/15" : "border-ink-200 bg-white hover:border-brand-300 dark:border-white/10 dark:bg-white/[0.03]",
                  tb.hold && !active && "opacity-60",
                )}>
                <button onClick={() => setActiveTab(tb.id)} onDoubleClick={() => { const n = prompt(t("pos.tabName"), tb.label); if (n) renameTab(tb.id, n); }} className="flex items-center gap-2 text-start">
                  <span className={cx("size-2 rounded-full", tb.lines.length ? (tb.hold ? "bg-amber-400" : "bg-mint-500") : "bg-ink-300 dark:bg-white/20")} />
                  <span className="min-w-0">
                    <span className={cx("block max-w-[9rem] truncate text-[12px] font-extrabold", active ? "text-brand-800 dark:text-white" : "text-ink-700 dark:text-ink-200")}>
                      {tb.customerName ?? tb.label}
                    </span>
                    <span className="tnum block text-[10px] font-bold text-ink-400">
                      {t("pos.items", { n: tb.lines.length })} · {money(tt.total)}
                    </span>
                  </span>
                </button>
                {tabs.length > 1 ? (
                  <button onClick={() => closeTab(tb.id)} className="grid size-5 place-items-center rounded-md text-ink-300 opacity-0 transition group-hover:opacity-100 hover:bg-rose-100 hover:text-rose-600 dark:hover:bg-rose-500/20" title={t("pos.closeTab")}>
                    <Icon name="x" size={12} />
                  </button>
                ) : null}
              </div>
            );
          })}
          <button onClick={() => newTab()} className="flex shrink-0 items-center gap-1 rounded-xl border border-dashed border-brand-400 bg-brand-50/60 px-2.5 py-2 text-[12px] font-extrabold text-brand-700 transition hover:bg-brand-100 dark:border-brand-500/40 dark:bg-brand-500/10 dark:text-brand-300">
            <Icon name="plus" size={14} />
            <span className="hidden sm:inline">{t("pos.newTab")}</span>
            <span className="sm:hidden">{t("common.new")}</span>
          </button>
        </div>
        <div className="hidden items-center gap-1.5 md:flex">
          <IconButton icon={tab.hold ? "clock" : "clock"} label={t("pos.hold")} variant={tab.hold ? "gold" : "outline"} size={34}
            onClick={() => { updateTab(tab.id, { hold: !tab.hold }); notify(tab.hold ? t("pos.newTab") : t("pos.hold")); }} />
          <IconButton icon="trash" label={t("pos.clear")} variant="outline" size={34} onClick={() => clearTab(tab.id)} />
          <IconButton icon="scan" label={t("pos.scan")} variant="outline" size={34} onClick={() => setScanOpen(true)} />
          <IconButton icon="cash" label={t("free.sale")} variant="gold" size={34} onClick={() => setFreeOpen(true)} />
          <Link href="/recall"><IconButton icon="tag" label={t("rc.title")} variant="outline" size={34} /></Link>
        </div>
      </div>

      {/* ── 2. body: catalogue + cart ────────────────────────── */}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* catalogue */}
        <section className="flex min-h-0 flex-1 flex-col">
          <div className="space-y-2 border-b border-ink-100 bg-white px-2.5 py-2 sm:px-3 dark:border-white/[0.07] dark:bg-ink-900/50">
            <div className="flex items-center gap-2">
              <SearchInput
                value={query} onChange={setQuery} placeholder={t("sl.ph.sale")} className="flex-1"
                onEnter={() => {
                  if (looksLikeCoupon(query)) { setCouponCode(query.trim()); setQuery(""); return; }
                  const exact = products.find((p) => p.barcode === query.trim() || p.sku?.toLowerCase() === query.trim().toLowerCase() || p.code === query.trim());
                  if (exact) { pick(exact); setQuery(""); return; }
                  if (smart && addSmart(smart)) setQuery("");
                }}
                right={<kbd className="hidden rounded border border-ink-200 px-1.5 text-[10px] font-bold text-ink-400 sm:block">/</kbd>}
              />
              <IconButton icon="scan" label={t("pos.scan")} variant="ink" size={44} className="shrink-0 lg:hidden" onClick={() => setScanOpen(true)} />
              <IconButton icon="cash" label={t("free.sale")} variant="gold" size={44} className="shrink-0 lg:hidden" onClick={() => setFreeOpen(true)} />
              <div className="hidden shrink-0 lg:block">
                <Segmented size="sm" value={view} onChange={(v) => setView(v)} options={[{ value: "grid", label: "", icon: "grid" }, { value: "list", label: "", icon: "list" }]} />
              </div>
            </div>

            {smart ? (
              <div className="flex items-stretch gap-1.5">
                <div className="min-w-0 flex-1"><SmartPreview plan={smart} products={snap?.products ?? []} compact /></div>
                <Button size="sm" icon="plus" className="shrink-0 self-center" onClick={() => { if (addSmart(smart)) setQuery(""); }}>
                  {t("common.add")} <kbd className="ms-1 hidden rounded border border-white/40 px-1 text-[9px] sm:inline">↵</kbd>
                </Button>
              </div>
            ) : null}

            {/* ── open amount: nothing but the price · Enter = next line ── */}
            <div className="rounded-2xl border border-dashed border-gold-500/70 bg-gold-400/[0.09] px-2 py-2">
              <div className="flex items-center gap-1.5">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-gold-500 to-amber-300 text-ink-900 shadow-sm">
                  <Icon name="cash" size={18} />
                </span>
                <input
                  ref={freeRef}
                  value={freeAmount}
                  onChange={(e) => setFreeAmount(e.target.value.replace(/[^\d.,*xX× ]/g, ""))}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); submitFree(); } }}
                  inputMode="decimal"
                  placeholder={t("free.quickHint")}
                  className="tnum h-11 min-w-0 flex-1 rounded-xl border border-gold-500/50 bg-white px-3 text-lg font-extrabold text-ink-900 outline-none transition focus:border-gold-500 focus:ring-4 focus:ring-gold-500/15 dark:bg-ink-900 dark:text-white"
                />
                <Button size="md" variant="gold" icon="plus" onClick={submitFree}>{t("common.add")}</Button>
                <IconButton icon="more" label={t("free.details")} variant="outline" size={40} onClick={() => setFreeOpen(true)} />
              </div>
              {/* profit margin: presets + manual */}
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <span className="flex items-center gap-1 text-[10px] font-extrabold text-ink-500 dark:text-ink-300">
                  <Icon name="percent" size={11} /> {t("free.margin")}:
                </span>
                {MARGIN_PRESETS.map((m) => (
                  <button key={m} onClick={() => { setFreeMargin(m); setFreeCost(""); }}
                    className={cx("tnum rounded-lg border px-2 py-1 text-[10.5px] font-extrabold transition",
                      freeMargin === m ? "border-mint-500 bg-mint-500 text-white shadow-sm" : "border-ink-200 bg-white text-ink-600 hover:border-mint-400 dark:border-white/10 dark:bg-ink-900 dark:text-ink-200")}>
                    {num(m, 1)}%
                  </button>
                ))}
                <button onClick={() => setFreeMargin("manual")}
                  className={cx("rounded-lg border px-2 py-1 text-[10.5px] font-extrabold transition",
                    freeMargin === "manual" ? "border-ink-900 bg-ink-900 text-white dark:border-white dark:bg-white dark:text-ink-950" : "border-ink-200 bg-white text-ink-600 hover:border-ink-400 dark:border-white/10 dark:bg-ink-900 dark:text-ink-200")}>
                  {t("free.manual")}
                </button>
                {freeMargin === "manual" ? (
                  <input value={freeCost} onChange={(e) => setFreeCost(decimalInput(e.target.value))} inputMode="decimal"
                    placeholder={t("free.manualCost")}
                    className="tnum h-7 w-32 rounded-lg border border-ink-200 bg-white px-2 text-[11px] font-extrabold outline-none focus:border-mint-500 dark:border-white/10 dark:bg-ink-900" />
                ) : null}
                {Number(freeAmount.replace(",", ".")) > 0 ? (() => {
                  const price = Number(decimalInput(freeAmount)) || 0;
                  const cost = freeMargin === "manual" ? Number(freeCost || 0) : costFromMargin(price, freeMargin);
                  return (
                    <span className="tnum ms-auto flex items-center gap-2 text-[10.5px] font-extrabold">
                      <span className="text-ink-500 dark:text-ink-300">{t("free.costNow")} {money(cost)}</span>
                      <span className="text-emerald-600 dark:text-emerald-400">{t("free.profitNow")} {money(profitOf(price, cost))}</span>
                    </span>
                  );
                })() : null}
              </div>

              {freeLines.length ? (
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-extrabold text-ink-400">{t("free.lines")}:</span>
                  {freeLines.map((l) => (
                    <span key={l.id} className="tnum inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-[11px] font-extrabold shadow-sm dark:bg-ink-900">
                      {num(l.displayQty, 2)} × {money(l.price)} = {money(lineTotal(l))}
                      <button onClick={() => tab && removeLine(tab.id, l.id)} className="text-ink-300 transition hover:text-rose-600"><Icon name="x" size={11} /></button>
                    </span>
                  ))}
                  <span className="tnum ms-auto text-[11.5px] font-extrabold text-gold-500">
                    {money(freeLines.reduce((a, l) => a + lineTotal(l), 0))}
                  </span>
                </div>
              ) : (
                <p className="mt-1 px-1 text-[10px] font-bold text-ink-400">{t("free.enterNext")} · {t("free.qtyTimes")}</p>
              )}
            </div>

            <div className="thin-scroll -mx-1 flex items-center gap-1.5 overflow-x-auto px-1 pb-0.5">
              <CatChip active={cat === "all"} onClick={() => setCat("all")} label={t("pos.all")} emoji="🗂️" />
              {snap.categories.map((c) => (
                <CatChip key={c.id} active={cat === c.id} onClick={() => setCat(c.id)} label={c.name} emoji={c.emoji} color={c.color} />
              ))}
            </div>
          </div>

          <div className="thin-scroll min-h-0 flex-1 overflow-y-auto p-2.5 sm:p-3">
            {products.length === 0 ? (
              <EmptyState icon="search" title={t("pos.noResults")} hint={t("pos.search")} />
            ) : view === "grid" || (typeof window !== "undefined" && window.innerWidth < 1024) ? (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
                {products.map((p) => (
                  <ProductTile key={p.id} p={p} onAdd={() => pick(p)} money={money} num={qtyNum} lowStock={p.stock <= p.minStock && p.minStock > 0} />
                ))}
              </div>
            ) : (
              <Card className="divide-y divide-ink-100 dark:divide-white/[0.06]">
                {products.map((p) => (
                  <button key={p.id} onClick={() => pick(p)} className="flex w-full items-center gap-3 px-3 py-2.5 text-start transition hover:bg-brand-50/60 dark:hover:bg-white/[0.04]">
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl text-xl" style={{ background: `${p.color}1f` }}>{p.emoji}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-extrabold text-ink-900 dark:text-white">{p.name}</span>
                      <span className="tnum block text-[11px] font-bold text-ink-400">
                        {p.barcode ?? p.sku} · {t("inv.stock")}: {num(stockIn(p, p.baseUnit))} {unitSymbol(p.baseUnit)}
                      </span>
                    </span>
                    <span className="tnum shrink-0 text-sm font-extrabold text-brand-700 dark:text-brand-300">{money(p.sellPrice)}</span>
                    <Icon name="plus" size={16} className="shrink-0 text-ink-300" />
                  </button>
                ))}
              </Card>
            )}
          </div>
        </section>

        {/* cart (desktop / tablet) */}
        <aside className="hidden h-full w-[380px] shrink-0 flex-col overflow-hidden border-s border-ink-100 bg-white lg:flex xl:w-[430px] dark:border-white/[0.07] dark:bg-ink-900/60">
          <CartPanel
            tab={tab} totals={totals} t={t} money={money} num={num} qtyNum={qtyNum} lang={lang} numbering={numbering === "arabic"}
            customers={snap.customers} staff={staff} canDiscount={canDiscount} seeCost={seeCost} shopCurrency={shop?.currency ?? "MAD"}
            coupon={totals.coupon} couponIssue={totals.couponIssue ? couponIssueText(totals.couponIssue, totals.coupon) : null} couponsOn={couponsOn}
            onCoupon={() => setCouponCode("")} onRemoveCoupon={() => updateTab(tab.id, { couponId: null })}
            onUpdateTab={(patch) => updateTab(tab.id, patch)}
            onLine={(l) => setEditLine(l)}
            onRemove={(id) => removeLine(tab.id, id)}
            onQty={(id, delta) => {
              const l = tab.lines.find((x) => x.id === id);
              if (l) updateLine(tab.id, id, { displayQty: Math.max(0.001, round3(l.displayQty + delta)), amount: null });
            }}
            onPay={(m) => setPayMode(m)}
            onClear={() => clearTab(tab.id)}
          />
        </aside>
      </div>

      {/* ── 3. mobile floating cart bar ──────────────────────── */}
      <div className="no-print sticky bottom-0 z-30 flex shrink-0 items-center gap-2 border-t border-ink-100 bg-white/95 px-2.5 py-2 glass safe-bottom lg:hidden dark:border-white/[0.07] dark:bg-ink-900/95">
        <button onClick={() => setCartOpen(true)} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-2xl bg-ink-950 px-3 py-2.5 text-start text-white dark:bg-white dark:text-ink-950">
          <span className="tnum grid size-8 shrink-0 place-items-center rounded-xl bg-brand-500 text-[12px] font-extrabold text-white">{tab.lines.length}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[11px] font-bold opacity-70">{tab.customerName ?? tab.label}</span>
            <span className="tnum amount block text-base font-extrabold leading-tight">{money(totals.total)}</span>
          </span>
          <Icon name="chevronDown" size={18} className="shrink-0 rotate-180 opacity-60" />
        </button>
        <Button size="lg" variant="mint" icon="cash" className="shrink-0" onClick={() => { if (!tab.lines.length) return; setPayMode("cash"); }}>
          {t("pos.payCash")}
        </Button>
      </div>

      {/* ── mobile cart sheet ────────────────────────────────── */}
      <Sheet open={cartOpen} onClose={() => setCartOpen(false)} wide flush title={t("pos.cart")} sub={`${tab.label} · ${t("pos.items", { n: tab.lines.length })}`}>
        <CartPanel
          tab={tab} totals={totals} t={t} money={money} num={num} qtyNum={qtyNum} lang={lang} numbering={numbering === "arabic"}
          customers={snap.customers} staff={staff} canDiscount={canDiscount} seeCost={seeCost} shopCurrency={shop?.currency ?? "MAD"}
          embedded
          coupon={totals.coupon} couponIssue={totals.couponIssue ? couponIssueText(totals.couponIssue, totals.coupon) : null} couponsOn={couponsOn}
          onCoupon={() => setCouponCode("")} onRemoveCoupon={() => updateTab(tab.id, { couponId: null })}
          onUpdateTab={(patch) => updateTab(tab.id, patch)}
          onLine={(l) => setEditLine(l)}
          onRemove={(id) => removeLine(tab.id, id)}
          onQty={(id, delta) => {
            const l = tab.lines.find((x) => x.id === id);
            if (l) updateLine(tab.id, id, { displayQty: Math.max(0.001, round3(l.displayQty + delta)), amount: null });
          }}
          onPay={(m) => { setCartOpen(false); setPayMode(m); }}
          onClear={() => clearTab(tab.id)}
        />
      </Sheet>

      {/* ── line editor ──────────────────────────────────────── */}
      <Modal open={Boolean(editLine)} onClose={() => setEditLine(null)} title={editLine?.name ?? ""} sub={t("pos.qty")} size="sm" icon="edit">
        {editLine ? (
          <LineEditor
            line={editLine}
            product={snap.products.find((p) => p.id === editLine.productId)!}
            canDiscount={canDiscount}
            money={money} num={num} qtyNum={qtyNum}
            t={t}
            onSave={(patch) => { updateLine(tab.id, editLine.id, patch); setEditLine(null); }}
            onDelete={() => { removeLine(tab.id, editLine.id); setEditLine(null); }}
          />
        ) : null}
      </Modal>

      {/* ── variant picker ───────────────────────────────────── */}
      <Modal open={Boolean(variantFor)} onClose={() => setVariantFor(null)} title={variantFor?.name ?? ""} sub={t("pos.variant")} size="sm" icon="tag">
        <div className="grid grid-cols-2 gap-2">
          {(variantFor?.variants ?? []).map((v, i) => (
            <button key={i} onClick={() => { const p = variantFor!; setVariantFor(null); pick(p, `${v.size ?? ""} ${v.color ?? ""}`.trim()); }}
              className="rounded-2xl border border-ink-200 p-3 text-start transition hover:border-brand-500 hover:bg-brand-50 dark:border-white/10 dark:hover:bg-white/5">
              <p className="text-[13px] font-extrabold text-ink-900 dark:text-white">{v.size ?? "—"} · {v.color ?? "—"}</p>
              <p className="tnum mt-1 text-xs font-bold text-brand-700 dark:text-brand-300">{money(priceFor(variantFor!, variantFor!.baseUnit))}</p>
            </button>
          ))}
        </div>
      </Modal>

      {/* ── next-visit coupon: type or scan the code from an earlier invoice ─── */}
      {couponCode !== null ? (
        <CouponModal initial={couponCode} coupons={snap.coupons} shopId={shop?.id ?? ""} subtotal={totals.subtotal}
          issueText={couponIssueText}
          onClose={() => setCouponCode(null)}
          onApply={(c) => {
            updateTab(tab.id, { couponId: c.id });
            setCouponCode(null);
            notify(t("cpn.applied", { code: c.code }));
          }} />
      ) : null}

      {/* ── how is it sold: a pack, by weight, or an amount ─────── */}
      {chooseFor ? (
        <SellChooser key={`${chooseFor.p.id}-${chooseFor.variant ?? ""}`} p={chooseFor.p} variant={chooseFor.variant}
          money={money} qtyNum={qtyNum} unitName={unitName} t={t} onAdd={addSold} onClose={() => setChooseFor(null)} />
      ) : null}

      {/* ── barcode scanner ──────────────────────────────────── */}
      <Scanner open={scanOpen} onClose={() => setScanOpen(false)} onCode={(code) => {
        const p = snap.products.find((x) => x.barcode === code);
        if (looksLikeCoupon(code)) { setScanOpen(false); setCouponCode(code); return; }
        if (p) { setScanOpen(false); pick(p); notify(`${p.emoji} ${p.name}`); }
        else { setQuery(code); setScanOpen(false); notify(t("pos.noResults"), "warn"); }
      }} t={t} />

      {/* ── open amount (sell a price without a product) ─────── */}
      {freeOpen ? <FreeItemModal onClose={() => setFreeOpen(false)} onAdd={addFree} margin={freeMargin} setMargin={setFreeMargin} /> : null}

      {/* ── payment modals ───────────────────────────────────── */}
      {payMode === "cash" ? (
        <CashModal total={totals.total} received={received} setReceived={setReceived} money={money} t={t}
          onClose={() => setPayMode(null)}
          onConfirm={(v) => finish("cash", v, 0, tab.customerId)} />
      ) : null}

      {payMode === "credit" ? (
        <CreditModal
          total={totals.total} customers={snap.customers.map((c) => ({ ...c, balance: canDebt ? c.balance : 0 }))} selectedId={tab.customerId} money={money} t={t} num={num}
          onSelect={(id) => updateTab(tab.id, { customerId: id, customerName: snap.customers.find((c) => c.id === id)?.name ?? null })}
          onClose={() => setPayMode(null)}
          canDebt={canDebt}
          onConfirm={(id, partCash) => finish("credit", partCash, 0, id, true)}
        />
      ) : null}

      {payMode === "split" ? (
        <SplitModal total={totals.total} split={split} setSplit={setSplit} customers={snap.customers} selectedId={tab.customerId}
          money={money} t={t}
          onSelect={(id) => updateTab(tab.id, { customerId: id, customerName: snap.customers.find((c) => c.id === id)?.name ?? null })}
          onClose={() => setPayMode(null)}
          onConfirm={(cash, card, id) => finish("split", cash, card, id)} />
      ) : null}

      {/* ── receipt ──────────────────────────────────────────── */}
      {done ? <ReceiptModal done={done} onClose={() => setDone(null)} width={shop?.printWidth ?? "80"} /> : null}
    </div>
  );
}

/* ─────────────────────────── pieces ─────────────────────────── */

function CatChip({ active, onClick, label, emoji, color }: { active: boolean; onClick: () => void; label: string; emoji: string; color?: string }) {
  return (
    <button onClick={onClick}
      className={cx("flex shrink-0 items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[12px] font-extrabold transition",
        active ? "border-transparent text-white shadow-sm" : "border-ink-200 bg-white text-ink-600 hover:border-brand-400 dark:border-white/10 dark:bg-white/[0.03] dark:text-ink-200")}
      style={active ? { background: color ?? "#0e7490" } : undefined}>
      <span>{emoji}</span>{label}
    </button>
  );
}

function ProductTile({ p, onAdd, money, num, lowStock }: { p: Product; onAdd: () => void; money: (v: number) => string; num: (v: number) => string; lowStock: boolean }) {
  return (
    <button onClick={onAdd}
      className="group relative flex flex-col overflow-hidden rounded-2xl border border-ink-100 bg-white p-2.5 text-start shadow-card transition hover:-translate-y-0.5 hover:border-brand-400 hover:shadow-pop active:scale-[.98] dark:border-white/[0.07] dark:bg-ink-900/70">
      <span className="grid h-16 w-full place-items-center rounded-xl text-3xl transition group-hover:scale-105" style={{ background: `linear-gradient(135deg, ${p.color}22, ${p.color}0a)` }}>
        {p.emoji}
      </span>
      {lowStock ? (
        <span className="absolute top-1.5 end-1.5 rounded-md bg-amber-400 px-1.5 py-0.5 text-[9px] font-extrabold text-ink-900">{num(p.stock)}</span>
      ) : null}
      {p.conversions.length ? (
        <span className="absolute top-1.5 start-1.5 rounded-md bg-ink-900/75 px-1.5 py-0.5 text-[9px] font-extrabold text-white">{p.conversions.map((c) => unitSymbol(c.unit)).join(" · ")}</span>
      ) : null}
      <span className="mt-2 line-clamp-2 min-h-[2.1rem] text-[12px] leading-tight font-extrabold text-ink-900 dark:text-white">{p.name}</span>
      <span className="mt-1 flex items-end justify-between gap-1">
        <span className="tnum text-[13px] font-extrabold text-brand-700 dark:text-brand-300">{money(p.sellPrice)}</span>
        <span className="tnum text-[10px] font-bold text-ink-400">/{unitSymbol(p.baseUnit)}</span>
      </span>
    </button>
  );
}

type CartPanelProps = {
  tab: SaleTab;
  totals: ReturnType<typeof cartTotals> & { couponDiscount: number };
  /** the next-visit coupon on this sale, and why it cannot be used now (null: it is used) */
  coupon: Coupon | null;
  couponIssue: string | null;
  couponsOn: boolean;
  onCoupon: () => void;
  onRemoveCoupon: () => void;
  t: (k: string, v?: Record<string, string | number>) => string;
  money: (v: number, o?: { currency?: string; sign?: boolean }) => string;
  num: (v: number, d?: number) => string;
  qtyNum: (v: number) => string;
  lang: string;
  numbering: boolean;
  customers: { id: string; name: string; phone: string | null; balance: number; creditLimit: number }[];
  staff: { name: string; emoji: string | null; color: string; perms: { canDiscount: boolean; seeCost: boolean } } | null;
  canDiscount: boolean;
  seeCost: boolean;
  shopCurrency: string;
  embedded?: boolean;
  onUpdateTab: (patch: Partial<SaleTab>) => void;
  onLine: (l: CartLine) => void;
  onRemove: (id: string) => void;
  onQty: (id: string, delta: number) => void;
  onPay: (m: "cash" | "credit" | "split") => void;
  onClear: () => void;
};

function CartPanel({ tab, totals, t, money, num, customers, canDiscount, seeCost, embedded, onUpdateTab, onLine, onRemove, onQty, onPay, onClear, coupon, couponIssue, couponsOn, onCoupon, onRemoveCoupon }: CartPanelProps) {
  const [custOpen, setCustOpen] = useState(false);
  const { secondaryCurrency, fxRate } = useI18n();
  return (
    <div className={cx("flex h-full min-h-0 flex-1 flex-col overflow-hidden")}>
      <div className="flex shrink-0 items-center gap-2 border-b border-ink-100 px-3 py-2 dark:border-white/[0.07]">
        <button onClick={() => setCustOpen(true)} className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-ink-200 px-2.5 py-2 text-start transition hover:border-brand-400 dark:border-white/10">
          <Icon name="user" size={15} className="shrink-0 text-ink-400" />
          <span className="min-w-0 flex-1 truncate text-[12px] font-extrabold text-ink-800 dark:text-ink-100">{tab.customerName ?? t("pos.walkIn")}</span>
          <Icon name="chevronDown" size={13} className="text-ink-400" />
        </button>
        <IconButton icon="trash" label={t("pos.clear")} variant="outline" size={38} onClick={onClear} />
      </div>

      <div className={cx("thin-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain", embedded && "max-h-none")}>
        {tab.lines.length === 0 ? (
          <EmptyState icon="cart" title={t("pos.empty")} hint={t("pos.search")} />
        ) : (
          <ul className="divide-y divide-ink-100 dark:divide-white/[0.06]">
            {tab.lines.map((l) => (
              <li key={l.id} className="flex items-center gap-2 px-2.5 py-2">
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-ink-50 text-lg dark:bg-white/5">{l.emoji ?? "📦"}</span>
                <button onClick={() => onLine(l)} className="min-w-0 flex-1 text-start">
                  <span className="flex items-center gap-1">
                    <span className="truncate text-[12.5px] font-extrabold text-ink-900 dark:text-white">{l.name || t("free.defaultName")}</span>
                    {isAdHoc(l.productId) ? <Badge tone="amber">{t("free.badge")}</Badge> : null}
                  </span>
                  <span className="tnum block text-[10.5px] font-bold leading-snug text-ink-400">
                    {l.amount ? `${t("sell.byAmount")} · ` : ""}
                    {Math.abs(l.price * 100 - Math.round(l.price * 100)) > 1e-9 ? num(l.price, 4) : money(l.price)} / {unitSymbol(l.unit)}
                    {l.variant ? ` · ${l.variant}` : ""}
                    {l.discount > 0 ? ` · −${money(l.discount)}` : ""}
                  </span>
                </button>
                <div className="flex shrink-0 items-center gap-1 rounded-xl border border-ink-200 bg-white p-0.5 dark:border-white/10 dark:bg-white/[0.03]">
                  <button onClick={() => onQty(l.id, -1)} className="grid size-7 place-items-center rounded-lg text-ink-500 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15"><Icon name="minus" size={13} /></button>
                  <span className="tnum min-w-7 text-center text-[12px] font-extrabold">{num(l.displayQty, 3)}</span>
                  <button onClick={() => onQty(l.id, 1)} className="grid size-7 place-items-center rounded-lg text-ink-500 transition hover:bg-mint-500/15 hover:text-mint-600"><Icon name="plus" size={13} /></button>
                </div>
                <span className="tnum w-16 shrink-0 text-end text-[12.5px] font-extrabold text-ink-900 dark:text-white">{money(lineTotal(l))}</span>
                <button onClick={() => onRemove(l.id)} className="grid size-7 shrink-0 place-items-center rounded-lg text-ink-300 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15"><Icon name="x" size={13} /></button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* totals */}
      <div className="sticky bottom-0 z-20 shrink-0 border-t border-ink-100 bg-ink-50/95 px-3 py-2.5 shadow-[0_-10px_24px_-18px_rgba(11,28,49,.85)] glass dark:border-white/[0.07] dark:bg-ink-900/95">
        <div className="space-y-1 text-[12px]">
          <Row label={t("pos.subtotal")} value={money(totals.subtotal)} />
          {coupon ? (
            // a coupon replaces the manual discount (they are not added together)
            <div className={cx("flex items-center gap-2 rounded-xl px-2 py-1.5", couponIssue ? "bg-rose-50 dark:bg-rose-500/10" : "bg-mint-500/10")}>
              <Icon name="tag" size={14} className={couponIssue ? "shrink-0 text-rose-600" : "shrink-0 text-mint-600"} />
              <span className="min-w-0 flex-1">
                <span className="tnum block text-[11.5px] font-extrabold text-ink-800 dark:text-ink-100">{t("cpn.row", { code: coupon.code })}</span>
                {couponIssue ? <span className="block text-[10.5px] font-bold leading-snug text-rose-600">{couponIssue}</span> : null}
              </span>
              <span className="tnum shrink-0 font-extrabold text-ink-900 dark:text-white">−{money(totals.couponDiscount)}</span>
              <button onClick={onRemoveCoupon} aria-label={t("cpn.remove")}
                className="grid size-7 shrink-0 place-items-center rounded-lg text-ink-400 transition hover:bg-rose-100 hover:text-rose-600 dark:hover:bg-rose-500/20"><Icon name="x" size={13} /></button>
            </div>
          ) : canDiscount ? (
            <div className="flex items-center gap-2">
              <span className="flex-1 font-bold text-ink-500 dark:text-ink-300">{t("pos.discount")}</span>
              <div className="flex items-center gap-1">
                <input
                  value={String(tab.discount || "")}
                  onChange={(e) => onUpdateTab({ discount: Number(decimalInput(e.target.value)) || 0 })}
                  placeholder="0"
                  className="tnum h-8 w-20 rounded-lg border border-ink-200 bg-white px-2 text-end text-[12px] font-extrabold outline-none focus:border-brand-500 dark:border-white/10 dark:bg-white/5"
                />
                <button onClick={() => onUpdateTab({ discountIsPct: !tab.discountIsPct })}
                  className={cx("h-8 rounded-lg border px-2 text-[11px] font-extrabold transition", tab.discountIsPct ? "border-brand-500 bg-brand-500 text-white" : "border-ink-200 text-ink-500 dark:border-white/10")}>%</button>
              </div>
            </div>
          ) : <Row label={t("pos.discount")} value={money(totals.discount)} />}
          {!coupon && couponsOn ? (
            <button onClick={onCoupon} className="flex items-center gap-1.5 text-[11.5px] font-extrabold text-brand-700 transition hover:text-brand-900 dark:text-brand-300">
              <Icon name="tag" size={13} /> {t("cpn.open")}
            </button>
          ) : null}
          {totals.tax > 0 ? <Row label={t("pos.tax")} value={money(totals.tax)} /> : null}
          {seeCost ? <Row label={t("rep.grossProfit")} value={money(totals.profit)} tone="mint" /> : null}
        </div>
        <div className="mt-2 flex items-end justify-between rounded-2xl bg-ink-950 px-3.5 py-3 text-white dark:bg-white dark:text-ink-950">
          <div>
            <p className="text-[10px] font-extrabold tracking-wide uppercase opacity-70">{t("pos.total")}</p>
            <p className="text-[10px] font-bold opacity-60">{t("pos.items", { n: tab.lines.length })}</p>
          </div>
          <p className="tnum text-end">
            <span className="tnum block text-2xl font-extrabold">{money(totals.total)}</span>
            {secondaryCurrency ? (
              <span className="tnum block text-[10px] font-bold opacity-70">≈ {money(totals.total * (fxRate || 1), { currency: secondaryCurrency })}</span>
            ) : null}
          </p>
        </div>

        <div className="mt-2.5 grid grid-cols-3 gap-2">
          <Button variant="mint" size="lg" icon="cash" disabled={!tab.lines.length} onClick={() => onPay("cash")}>{t("pos.payCash")}</Button>
          <Button variant="gold" size="lg" icon="book" disabled={!tab.lines.length} onClick={() => onPay("credit")}>{t("pos.payCredit")}</Button>
          <Button variant="ink" size="lg" icon="layers" disabled={!tab.lines.length} onClick={() => onPay("split")}>{t("pos.paySplit")}</Button>
        </div>
        <p className="mt-1.5 text-center text-[10px] font-bold text-ink-400">F6 {t("free.title")} · F9 {t("pos.payCash")} · F8 {t("pos.payCredit")} · F2 {t("pos.newTab")}</p>
      </div>

      <Sheet open={custOpen} onClose={() => setCustOpen(false)} title={t("pos.customer")} sub={t("pos.creditLimit")}>
        <CustomerList customers={customers} money={money} t={t}
          selected={tab.customerId}
          onPick={(id, name) => { onUpdateTab({ customerId: id, customerName: name }); setCustOpen(false); }} />
      </Sheet>
    </div>
  );
}

function Row({ label, value, tone }: { label: string; value: string; tone?: "mint" }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="font-bold text-ink-500 dark:text-ink-300">{label}</span>
      <span className={cx("tnum font-extrabold", tone === "mint" ? "text-emerald-600 dark:text-emerald-400" : "text-ink-800 dark:text-ink-100")}>{value}</span>
    </div>
  );
}

function CustomerList({ customers, money, t, selected, onPick }: {
  customers: { id: string; name: string; phone: string | null; balance: number; creditLimit: number; code?: string | null }[];
  money: (v: number) => string; t: (k: string) => string; selected: string | null;
  onPick: (id: string | null, name: string | null) => void;
}) {
  const [q, setQ] = useState("");
  const list = customers.filter((c) => !q || c.name.includes(q) || (c.phone ?? "").includes(q) || (c.code ?? "").includes(q));
  return (
    <div className="space-y-2">
      <SearchInput value={q} onChange={setQ} placeholder={t("common.search")} />
      <button onClick={() => onPick(null, null)} className={cx("flex w-full items-center gap-3 rounded-2xl border p-3 text-start transition", !selected ? "border-brand-500 bg-brand-50 dark:bg-brand-500/10" : "border-ink-200 dark:border-white/10")}>
        <span className="grid size-10 place-items-center rounded-xl bg-ink-100 text-lg dark:bg-white/10">🚶</span>
        <span className="flex-1 text-sm font-extrabold">{t("pos.walkIn")}</span>
      </button>
      {list.map((c) => {
        const over = c.creditLimit > 0 && c.balance >= c.creditLimit;
        return (
          <button key={c.id} onClick={() => onPick(c.id, c.name)}
            className={cx("flex w-full items-center gap-3 rounded-2xl border p-3 text-start transition hover:border-brand-400", selected === c.id ? "border-brand-500 bg-brand-50 dark:bg-brand-500/10" : "border-ink-200 dark:border-white/10")}>
            <span className="grid size-10 place-items-center rounded-xl bg-brand-50 text-lg dark:bg-brand-500/15">{c.code ? <span className="tnum text-[11px] font-extrabold text-brand-700 dark:text-brand-300">{c.code}</span> : "👤"}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-extrabold">{c.name}</span>
              <span className="tnum block text-[11px] font-bold text-ink-400">{c.phone ?? "—"} · {c.balance < 0 ? `${t("led.advance")}: ${money(-c.balance)}` : `${t("led.debt")}: ${money(c.balance)}`}{c.creditLimit ? ` / ${money(c.creditLimit)}` : ""}</span>
            </span>
            {over ? <Badge tone="rose" icon="alert">{t("pos.overLimit")}</Badge> : null}
          </button>
        );
      })}
    </div>
  );
}

/**
 * The next-visit coupon window: the code printed on an earlier invoice (typed, or read by the
 * scanner from its barcode). It shows what the coupon gives and, when it cannot be used, why.
 */
function CouponModal({ initial, coupons, shopId, subtotal, issueText, onApply, onClose }: {
  initial: string; coupons: Coupon[]; shopId: string; subtotal: number;
  issueText: (p: CouponProblem, c: Coupon | null) => string;
  onApply: (c: Coupon) => void; onClose: () => void;
}) {
  const { t, money, date } = useI18n();
  const lines = useCouponLines();
  const [code, setCode] = useState(initial.trim().toUpperCase());
  const norm = normalizeCouponCode(code);
  const found = norm ? coupons.find((c) => c.code === norm) ?? null : null;
  const problem = norm ? couponProblem(found, { shopId, subtotal, today: localDay() }) : null;
  const off = found && !problem ? couponDiscount(found, subtotal) : 0;
  const ok = Boolean(found) && !problem;
  const info = found ? lines(found) : null;
  return (
    <Modal open onClose={onClose} size="sm" icon="tag" title={t("cpn.title")} sub={t("cpn.sub")}
      footer={<Button block size="lg" icon="check" disabled={!ok} onClick={() => found && onApply(found)}>{ok ? t("cpn.apply", { x: money(off) }) : t("cpn.applyBare")}</Button>}>
      <div className="space-y-3">
        <Field label={t("cpn.code")} hint={t("cpn.codeHint")}>
          <Input value={code} dir="ltr" autoFocus placeholder="CP-K7Q39P" autoComplete="off"
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            onKeyDown={(e) => { if (e.key === "Enter" && ok && found) { e.preventDefault(); onApply(found); } }}
            className="tnum h-12 text-center text-lg font-extrabold tracking-widest" />
        </Field>
        {found && info ? (
          <div className={cx("space-y-1 rounded-2xl border p-3", ok ? "border-mint-300 bg-mint-500/10" : "border-ink-200 dark:border-white/10")}>
            <p className="text-[13px] font-extrabold text-ink-900 dark:text-white">{info.what}</p>
            {info.terms ? <p className="text-[11.5px] font-bold text-ink-600 dark:text-ink-300">{info.terms}</p> : null}
            <p className="text-[11.5px] font-bold text-ink-600 dark:text-ink-300">{info.until}</p>
            <p className="tnum text-[11px] font-bold text-ink-500 dark:text-ink-400">
              {t("cpn.from", { inv: found.invoiceNo, d: date(found.createdAt, "short") })}{found.customerName ? ` · ${found.customerName}` : ""}
            </p>
            {ok ? <p className="tnum pt-1 text-[12.5px] font-extrabold text-mint-700 dark:text-mint-300">{t("cpn.takesOff", { x: money(off) })}</p> : null}
          </div>
        ) : null}
        {norm && problem ? (
          <p role="alert" className="rounded-xl bg-rose-50 p-2.5 text-[12px] font-extrabold text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">{issueText(problem, found)}</p>
        ) : !norm && code.replace(/[\s-]/g, "").length >= 6 ? (
          <p className="rounded-xl bg-amber-50 p-2.5 text-[12px] font-extrabold text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">{t("cpn.err.format")}</p>
        ) : null}
      </div>
    </Modal>
  );
}

/** Quick weights / quantities for a unit: kilos, litres and metres in parts, grams by the hundred. */
function quickQty(unit: string): number[] {
  const u = unitDef(unit);
  if (u.family === "count") return [1, 2, 3, 5, 10];
  if (u.family === "money") return [5, 10, 20, 50, 100];
  if (u.factor >= 100) return [0.25, 0.5, 1, 2, 5];
  if (u.factor >= 10) return [5, 10, 25, 50];
  return [50, 100, 250, 500];
}

/**
 * "How is it sold?" — the window a product sold several ways opens with: each pack at its own
 * price (added at once), the base unit by weight or quantity, or the amount the customer asks for,
 * from the base price. The line it adds is the one the cart and the invoice use, so the money is
 * the same everywhere: 1 box = 145.00, 2.5 kg × 45 = 112.50, "10 dirhams" = 10.00 for 0.222 kg.
 */
function SellChooser({ p, variant, money, qtyNum, unitName, t, onAdd, onClose }: {
  p: Product; variant: string | null; money: (v: number) => string; qtyNum: (v: number) => string;
  unitName: (u: string) => string; t: (k: string, v?: Record<string, string | number>) => string;
  onAdd: (line: CartLine) => void; onClose: () => void;
}) {
  const options = useMemo(() => sellOptions(p), [p]);
  // one way only (credit counted in money): straight to typing how much
  const [step, setStep] = useState<SellOption | null>(() => (options.length === 1 && options[0].kind === "unit" && options[0].ask ? options[0] : null));
  const [val, setVal] = useState("");
  const base = unitSymbol(p.baseUnit);
  const baseName = unitName(p.baseUnit);
  const weight = unitDef(p.baseUnit).family === "weight";
  const credit = unitDef(p.baseUnit).family === "money";

  const choose = (o: SellOption) => {
    if (o.kind === "unit" && !o.ask) { onAdd(lineFrom(p, { unit: o.unit, qty: 1, variant })); return; }
    setStep(o);
    setVal(o.kind === "unit" ? "1" : "");
  };

  const isAmount = step?.kind === "amount";
  const v = Number(val || 0);
  const qty = !step ? 0 : isAmount ? qtyForAmount(v, step.price) : round3(v);
  const total = !step ? 0 : isAmount ? round2(v) : lineTotal({ displayQty: qty, price: step.price, amount: null, discount: 0 });
  const baseQty = !step ? 0 : round3(qty * (step.kind === "unit" ? step.factor : 1));
  const ok = Boolean(step) && v > 0 && qty > 0;
  const submit = () => {
    if (!step || !ok) return;
    const line = step.kind === "amount" ? amountLine(p, v, { unit: step.unit, variant }) : lineFrom(p, { unit: step.unit, qty, variant });
    if (line) onAdd(line);
  };

  const title = (o: SellOption) =>
    o.kind === "amount" ? t("sell.manual", { u: baseName })
      : o.unit === p.baseUnit ? t("sell.perUnit", { u: unitName(o.unit) })
        : unitName(o.unit);
  const detail = (o: SellOption) =>
    o.kind === "amount" ? t("sell.manualHint", { a: money(10), q: qtyNum(qtyForAmount(10, o.price)), u: base })
      : o.unit !== p.baseUnit ? (o.factor >= 1 ? t("sell.packOf", { n: qtyNum(o.factor), u: base }) : `= ${qtyNum(o.factor)} ${base}`)
        : o.ask ? (credit ? t("sell.typeCredit") : weight ? t("sell.typeWeight") : t("sell.typeQty")) : "";

  return (
    <Modal open onClose={onClose} size="sm" icon={step ? (isAmount ? "cash" : "scale") : "layers"} title={p.name}
      sub={`${variant ? `${variant} · ` : ""}${step ? title(step) : t("sell.how")}`}
      footer={step ? <Button size="lg" block icon="plus" disabled={!ok} onClick={submit}>{t("sell.add", { x: money(total) })}</Button> : undefined}>
      {!step ? (
        <div className="space-y-2">
          {options.map((o, i) => (
            <button key={i} onClick={() => choose(o)}
              className="flex w-full items-center gap-3 rounded-2xl border border-ink-200 p-3 text-start transition hover:border-brand-500 hover:bg-brand-50 dark:border-white/10 dark:hover:bg-white/5">
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300">
                <Icon name={o.kind === "amount" ? "cash" : o.ask ? "scale" : "box"} size={20} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-extrabold text-ink-900 dark:text-white">{title(o)}</span>
                {detail(o) ? <span className="tnum block text-[11.5px] font-bold text-ink-500 dark:text-ink-300">{detail(o)}</span> : null}
              </span>
              {o.kind === "unit" ? (
                <span className="tnum amount shrink-0 text-end text-[15px] font-extrabold leading-tight text-brand-700 dark:text-brand-300">
                  {money(o.price)}{o.ask ? <span className="block text-[10.5px] font-bold text-ink-400">/ {unitSymbol(o.unit)}</span> : null}
                </span>
              ) : <Icon name="chevronLeft" size={18} className="shrink-0 text-ink-400 ltr:rotate-180" />}
            </button>
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2 rounded-2xl bg-ink-50 px-3 py-2.5 dark:bg-white/5">
            <p className="tnum min-w-0 text-[12px] font-bold text-ink-600 dark:text-ink-200">
              {money(step.price)} / {unitSymbol(step.unit)}
            </p>
            {options.length > 1 ? (
              <button onClick={() => setStep(null)} className="shrink-0 rounded-lg border border-ink-200 px-2.5 py-1 text-[11.5px] font-extrabold text-ink-600 transition hover:border-brand-400 dark:border-white/10 dark:text-ink-200">
                {t("sell.other")}
              </button>
            ) : null}
          </div>
          <Field label={isAmount ? t("sell.amount") : credit && step.unit === p.baseUnit ? t("sell.creditIn", { u: unitSymbol(step.unit) }) : weight ? t("sell.weightIn", { u: unitSymbol(step.unit) }) : t("sell.qtyIn", { u: unitSymbol(step.unit) })}>
            <Input value={val} inputMode="decimal" autoFocus placeholder={isAmount ? "10" : "1"}
              onChange={(e) => setVal(decimalInput(e.target.value))}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); submit(); } }}
              className="tnum h-12 text-lg font-extrabold" />
          </Field>
          <div className="flex flex-wrap gap-1.5">
            {(isAmount ? [5, 10, 20, 50, 100] : quickQty(step.unit)).map((c) => (
              <button key={c} onClick={() => setVal(String(c))}
                className={cx("tnum rounded-lg border px-3 py-1.5 text-[12px] font-extrabold transition", v === c ? "border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-200" : "border-ink-200 text-ink-600 hover:border-brand-400 dark:border-white/10 dark:text-ink-200")}>
                {isAmount ? money(c) : `${qtyNum(c)} ${unitSymbol(step.unit)}`}
              </button>
            ))}
          </div>
          <div className="rounded-2xl border border-ink-100 p-3 dark:border-white/10">
            <div className="flex items-baseline justify-between gap-3">
              <span className="tnum text-[12px] font-bold text-ink-500 dark:text-ink-300">
                {isAmount ? `= ${qtyNum(qty)} ${unitSymbol(step.unit)}` : `${qtyNum(qty)} ${unitSymbol(step.unit)} × ${money(step.price)}`}
              </span>
              <span className="tnum amount text-xl font-extrabold leading-tight text-ink-900 dark:text-white">{money(total)}</span>
            </div>
            {isAmount && v > 0 && !(qty > 0) ? (
              <p className="mt-2 text-[11px] font-extrabold text-rose-600">{t("sell.tooSmall", { u: unitSymbol(step.unit) })}</p>
            ) : null}
            {ok && p.stock - baseQty < 0 ? (
              <p className="mt-2 flex items-center gap-1.5 rounded-xl bg-amber-50 px-2.5 py-1.5 text-[11px] font-extrabold text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
                <Icon name="alert" size={13} /> {t("pos.negativeWarn")}
              </p>
            ) : null}
          </div>
        </div>
      )}
    </Modal>
  );
}

function LineEditor({ line, product, canDiscount, money, num, qtyNum, t, onSave, onDelete }: {
  line: CartLine; product: Product; canDiscount: boolean; money: (v: number) => string; num: (v: number, d?: number) => string;
  qtyNum: (v: number) => string; t: (k: string, v?: Record<string, string | number>) => string;
  onSave: (patch: Partial<CartLine>) => void; onDelete: () => void;
}) {
  const [mode, setMode] = useState<"qty" | "amount">(line.amount ? "amount" : "qty");
  const [qty, setQty] = useState(String(line.displayQty));
  const [amount, setAmount] = useState(line.amount ? String(line.amount) : "");
  const [unit, setUnit] = useState(line.unit);
  const [price, setPrice] = useState(String(line.price));
  const [disc, setDisc] = useState(String(line.discount || ""));
  const factor = factorFor(product, unit);
  const p = Number(price || 0);
  const a = Number(amount || 0);
  // by amount: the quantity follows from the price (10 MAD at 45/kg = 0.222 kg)
  const q = mode === "amount" ? qtyForAmount(a, p) : Number(qty || 0);
  const baseQty = round3(q * factor);
  const negative = product.stock - baseQty < 0;
  const preview = lineTotal({ displayQty: q, price: p, amount: mode === "amount" ? a : null, discount: mode === "amount" ? 0 : Number(disc || 0) });
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3 rounded-2xl bg-ink-50 p-3 dark:bg-white/5">
        <span className="grid size-12 place-items-center rounded-xl text-2xl" style={{ background: `${product.color}22` }}>{product.emoji}</span>
        <div className="min-w-0">
          <p className="truncate text-sm font-extrabold">{product.name}</p>
          <p className="tnum text-[11px] font-bold text-ink-400">{t("inv.stock")}: {num(product.stock, 3)} {unitSymbol(product.baseUnit)} · {t("inv.sell")}: {money(product.sellPrice)}</p>
        </div>
      </div>

      <Segmented value={mode} onChange={(v) => setMode(v)} options={[{ value: "qty", label: t("sell.byQty"), icon: "scale" }, { value: "amount", label: t("sell.byAmount"), icon: "cash" }]} />

      <div className="grid grid-cols-2 gap-2">
        {mode === "amount" ? (
          <Field label={t("sell.amount")} hint={`= ${num(q, 3)} ${unitSymbol(unit)}`}>
            <Input value={amount} inputMode="decimal" autoFocus onChange={(e) => setAmount(decimalInput(e.target.value))} className="tnum font-extrabold" placeholder="10" />
          </Field>
        ) : (
          <Field label={t("pos.qty")}>
            <Input value={qty} inputMode="decimal" onChange={(e) => setQty(decimalInput(e.target.value))} className="tnum font-extrabold" />
          </Field>
        )}
        <Field label={t("pos.unit")}>
          <Select value={unit} onChange={(e) => { const u = e.target.value; setUnit(u); setPrice(String(priceFor(product, u))); }}>
            {unitOptions(product).map((u) => (
              <option key={u} value={u}>{unitSymbol(u)} — {num(factorFor(product, u), 4)} {unitSymbol(product.baseUnit)}</option>
            ))}
          </Select>
        </Field>
        <Field label={`${t("pos.price")} / ${unitSymbol(unit)}`}>
          <Input value={price} inputMode="decimal" onChange={(e) => setPrice(decimalInput(e.target.value))} className="tnum font-extrabold" />
        </Field>
        {canDiscount && mode === "qty" ? (
          <Field label={t("pos.discount")}>
            <Input value={disc} inputMode="decimal" placeholder="0" onChange={(e) => setDisc(decimalInput(e.target.value))} className="tnum font-extrabold" />
          </Field>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {(mode === "amount" ? [5, 10, 20, 50, 100] : [0.25, 0.5, 1, 2, 5, 10]).map((v) => (
          <button key={v} onClick={() => (mode === "amount" ? setAmount(String(v)) : setQty(String(v)))} className="tnum rounded-lg border border-ink-200 px-2.5 py-1 text-[11px] font-extrabold text-ink-600 transition hover:border-brand-400 dark:border-white/10 dark:text-ink-200">{mode === "amount" ? money(v) : qtyNum(v)}</button>
        ))}
      </div>

      <div className="rounded-2xl border border-ink-100 p-3 text-[12px] dark:border-white/10">
        <Row label={`${t("common.total")} (${num(baseQty, 3)} ${unitSymbol(product.baseUnit)})`} value={money(preview)} />
        {negative ? (
          <p className="mt-2 flex items-center gap-1.5 rounded-xl bg-amber-50 px-2.5 py-1.5 text-[11px] font-extrabold text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
            <Icon name="alert" size={13} /> {t("pos.negativeWarn")}
          </p>
        ) : null}
      </div>

      <div className="flex gap-2">
        <Button variant="danger" icon="trash" onClick={onDelete}>{t("common.delete")}</Button>
        <Button className="flex-1" icon="check" disabled={!(q > 0)} onClick={() => onSave(mode === "amount"
          ? { displayQty: q, unit, factor, price: p, discount: 0, amount: round2(a), noMerge: true }
          : { displayQty: q, unit, factor, price: p, discount: Number(disc || 0), amount: null })}>
          {t("common.save")}
        </Button>
      </div>
    </div>
  );
}

function CashModal({ total, received, setReceived, money, t, onClose, onConfirm }: {
  total: number; received: string; setReceived: React.Dispatch<React.SetStateAction<string>>; money: (v: number) => string;
  t: (k: string) => string; onClose: () => void; onConfirm: (v: number) => void;
}) {
  const got = Number(received || 0);
  const change = got - total;
  return (
    <Modal open onClose={onClose} title={t("pos.payCash")} sub={`${t("pos.total")}: ${money(total)}`} size="sm" icon="cash"
      footer={<Button size="lg" block icon="check" disabled={got + 0.001 < total} onClick={() => onConfirm(got)}>{t("pos.confirm")} · {money(Math.max(got, total))}</Button>}>
      <div className="space-y-3">
        <div className="rounded-2xl bg-ink-950 p-4 text-center text-white dark:bg-white dark:text-ink-950">
          <p className="text-[11px] font-extrabold tracking-wide uppercase opacity-70">{t("pos.received")}</p>
          <p className="tnum text-3xl font-extrabold">{received || "0"}</p>
          <p className={cx("tnum mt-1 text-sm font-extrabold", change >= 0 ? "text-mint-400 dark:text-mint-600" : "text-rose-400")}>
            {t("pos.change")}: {money(Math.max(0, change))}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {quickCash(total).map((q) => (
            <button key={q} onClick={() => setReceived(String(q))} className="tnum rounded-xl border border-ink-200 px-3 py-1.5 text-[12px] font-extrabold transition hover:border-brand-500 hover:bg-brand-50 dark:border-white/10 dark:hover:bg-white/5">
              {money(q)}
            </button>
          ))}
        </div>
        <Keypad onKey={(k) => setReceived((v) => (k === "." && v.includes(".") ? v : (v + k).slice(0, 10)))} onBack={() => setReceived((v) => v.slice(0, -1))}
          onEnterKey={() => { if (got + 0.001 >= total) onConfirm(got); }} />
      </div>
    </Modal>
  );
}

function CreditModal({ total, customers, selectedId, money, t, num, canDebt, onSelect, onClose, onConfirm }: {
  total: number; customers: { id: string; name: string; phone: string | null; balance: number; creditLimit: number; code?: string | null }[];
  selectedId: string | null; money: (v: number) => string; t: (k: string, v?: Record<string, string | number>) => string; num: (v: number, d?: number) => string;
  canDebt: boolean;
  onSelect: (id: string) => void; onClose: () => void; onConfirm: (id: string, partCash: number) => void;
}) {
  const [part, setPart] = useState("0");
  const cust = customers.find((c) => c.id === selectedId) ?? null;
  const paidNow = Number(part || 0);
  // more than the invoice: the extra pays down the old debt (only for staff allowed to take debt payments)
  const excess = round2(Math.max(0, paidNow - total));
  const allowedPaid = canDebt ? paidNow : Math.min(paidNow, total);
  const after = round2((cust?.balance ?? 0) + total - allowedPaid);
  const over = cust ? cust.creditLimit > 0 && after > cust.creditLimit : false;
  return (
    <Modal open onClose={onClose} title={t("pos.payCredit")} sub={t("pos.customerRequired")} size="md" icon="book"
      footer={
        <Button size="lg" block variant="gold" icon="check" disabled={!cust} onClick={() => cust && onConfirm(cust.id, allowedPaid)}>
          {t("pos.confirm")} · {cust ? `${t("led.remaining")} ${money(Math.max(0, total - paidNow))}` : t("pos.customer")}
        </Button>
      }>
      <div className="space-y-3">
        <div className="max-h-64 overflow-y-auto rounded-2xl border border-ink-100 p-2 dark:border-white/10">
          <CustomerList customers={customers} money={money} t={t} selected={selectedId} onPick={(id) => id && onSelect(id)} />
        </div>
        {cust ? (
          <div className="space-y-2 rounded-2xl bg-ink-50 p-3 dark:bg-white/5">
            <div className="grid grid-cols-3 gap-2 text-center">
              <Mini label={cust.balance < 0 ? t("led.advance") : t("led.debt")} value={money(Math.abs(cust.balance))} />
              <Mini label={t("led.limit")} value={cust.creditLimit ? money(cust.creditLimit) : "∞"} />
              <Mini label={t("led.available")} value={cust.creditLimit ? money(Math.max(0, cust.creditLimit - cust.balance)) : "∞"} tone="mint" />
            </div>
            {over ? (
              <p className="flex items-center gap-1.5 rounded-xl bg-rose-50 px-2.5 py-2 text-[11px] font-extrabold text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">
                <Icon name="alert" size={13} /> {t("pos.overLimit")} ({money(after - cust.creditLimit)})
              </p>
            ) : null}
            <Field label={`${t("pos.paid")} (${t("common.optional")})`}>
              <div className="flex items-center gap-2">
                <Input value={part} inputMode="decimal" onChange={(e) => setPart(decimalInput(e.target.value))} className="tnum font-extrabold" />
                <span className="tnum shrink-0 text-xs font-extrabold text-ink-500">{t("pos.due")}: {money(Math.max(0, total - paidNow))}</span>
              </div>
            </Field>
            {excess > 0 ? (
              <p className={cx("rounded-xl px-2.5 py-2 text-[11px] font-extrabold", canDebt ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200" : "bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-200")}>
                {canDebt ? t("pay.excessToDebt", { x: money(excess), after: money(after) }) : t("pay.excessChange", { x: money(excess) })}
              </p>
            ) : null}
            <p className="text-[11px] font-bold text-ink-400">{t("led.totalBought")}: {num(cust.balance, 2)}</p>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

function Mini({ label, value, tone }: { label: string; value: string; tone?: "mint" }) {
  return (
    <div className="rounded-xl bg-white p-2 dark:bg-ink-900">
      <p className="text-[10px] font-extrabold text-ink-400">{label}</p>
      <p className={cx("tnum amount text-[13px] font-extrabold leading-tight", tone === "mint" ? "text-emerald-600 dark:text-emerald-400" : "text-ink-900 dark:text-white")}>{value}</p>
    </div>
  );
}

function SplitModal({ total, split, setSplit, customers, selectedId, money, t, onSelect, onClose, onConfirm }: {
  total: number; split: { cash: string; card: string; credit: string }; setSplit: (s: { cash: string; card: string; credit: string }) => void;
  customers: { id: string; name: string; phone: string | null; balance: number; creditLimit: number; code?: string | null }[]; selectedId: string | null;
  money: (v: number) => string; t: (k: string) => string; onSelect: (id: string) => void; onClose: () => void; onConfirm: (cash: number, card: number, id: string | null) => void;
}) {
  const cash = Number(split.cash || 0), card = Number(split.card || 0), credit = Number(split.credit || 0);
  const sum = cash + card + credit;
  const rest = total - sum;
  return (
    <Modal open onClose={onClose} title={t("pos.paySplit")} sub={t("pos.splitHint")} size="sm" icon="layers"
      footer={
        <Button size="lg" block variant="ink" icon="check" disabled={Math.abs(rest) > 0.01 || (credit > 0 && !selectedId)}
          onClick={() => onConfirm(cash, card, credit > 0 ? selectedId : null)}>
          {t("pos.confirm")} · {money(sum)}
        </Button>
      }>
      <div className="space-y-3">
        <div className="rounded-2xl bg-ink-950 p-3 text-center text-white dark:bg-white dark:text-ink-950">
          <p className="text-[11px] font-extrabold uppercase opacity-70">{t("pos.total")}</p>
          <p className="tnum text-2xl font-extrabold">{money(total)}</p>
          <p className={cx("tnum text-xs font-extrabold", Math.abs(rest) < 0.01 ? "text-mint-400 dark:text-mint-600" : "text-amber-400")}>
            {rest > 0 ? `${t("led.remaining")} ${money(rest)}` : rest < 0 ? `${t("pos.change")} ${money(-rest)}` : t("pos.confirm")}
          </p>
        </div>
        {([["cash", "pos.cash", "cash"], ["card", "pos.card", "card"], ["credit", "pos.credit", "book"]] as [keyof typeof split, string, IconName][]).map(([key, label, icon]) => (
          <div key={key} className="flex items-center gap-2">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-ink-100 text-ink-600 dark:bg-white/10 dark:text-ink-200"><Icon name={icon} size={16} /></span>
            <span className="w-20 shrink-0 text-[12px] font-extrabold text-ink-600 dark:text-ink-200">{t(label)}</span>
            <Input value={split[key]} inputMode="decimal" placeholder="0"
              onChange={(e) => setSplit({ ...split, [key]: decimalInput(e.target.value) })} className="tnum font-extrabold" />
            <button onClick={() => setSplit({ ...split, [key]: String(Math.max(0, Number((total - (sum - Number(split[key] || 0))).toFixed(2)))) })}
              className="shrink-0 rounded-lg border border-ink-200 px-2 py-1.5 text-[10px] font-extrabold text-ink-500 dark:border-white/10">MAX</button>
          </div>
        ))}
        {credit > 0 ? (
          <div className="rounded-2xl border border-ink-100 p-2 dark:border-white/10">
            <CustomerList customers={customers} money={money} t={t} selected={selectedId} onPick={(id) => id && onSelect(id)} />
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

function Scanner({ open, onClose, onCode, t }: { open: boolean; onClose: () => void; onCode: (code: string) => void; t: (k: string) => string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [manual, setManual] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [active, setActive] = useState(false);

  useEffect(() => {
    if (!open) return;
    let stream: MediaStream | null = null;
    let raf = 0;
    const stop = () => {
      if (raf) cancelAnimationFrame(raf);
      stream?.getTracks().forEach((tr) => tr.stop());
      setActive(false);
    };
    const start = async () => {
      const w = window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => { detect: (v: HTMLVideoElement) => Promise<{ rawValue: string }[]> } };
      if (!w.BarcodeDetector || !navigator.mediaDevices?.getUserMedia) {
        setErr("BarcodeDetector / camera not available — use the manual field or a USB scanner.");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setActive(true);
        const det = new w.BarcodeDetector({ formats: ["ean_13", "ean_8", "code_128", "code_39", "qr_code", "upc_a", "upc_e"] });
        const tick = async () => {
          if (videoRef.current && videoRef.current.readyState >= 2) {
            try {
              const codes = await det.detect(videoRef.current);
              if (codes?.length) { onCode(codes[0].rawValue); stop(); onClose(); return; }
            } catch { /* keep scanning */ }
          }
          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      } catch {
        setErr("Camera permission denied — type the barcode below.");
      }
    };
    void start();
    return stop;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <Modal open={open} onClose={onClose} title={t("pos.scan")} sub={t("pos.scanning")} size="sm" icon="scan">
      <div className="space-y-3">
        <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-ink-950">
          <video ref={videoRef} muted playsInline className="size-full object-cover" />
          {active ? (
            <>
              <div className="pointer-events-none absolute inset-6 rounded-xl border-2 border-mint-400/80" />
              <div className="pointer-events-none absolute inset-x-6 top-1/2 h-0.5 animate-pulse bg-mint-400 shadow-[0_0_12px_2px_rgba(45,212,191,.8)]" />
            </>
          ) : (
            <div className="absolute inset-0 grid place-items-center text-center">
              <div>
                <Icon name="camera" size={30} className="mx-auto text-ink-500" />
                <p className="mt-2 px-6 text-[11px] font-bold text-ink-400">{err ?? t("pos.scanning")}</p>
              </div>
            </div>
          )}
        </div>
        <Button block variant="outline" icon="scan" onClick={() => nativeScan()}>
          {t("pos.scan")} — laser / HID
        </Button>
        <Field label={t("inv.barcode")}>
          <div className="flex gap-2">
            <Input value={manual} onChange={(e) => setManual(e.target.value)} placeholder="6111000000017" className="tnum" autoFocus
              onKeyDown={(e) => { if (e.key === "Enter" && manual.trim()) onCode(manual.trim()); }} />
            <Button icon="check" onClick={() => manual.trim() && onCode(manual.trim())}>{t("pos.confirm")}</Button>
          </div>
        </Field>
        <p className="rounded-xl bg-brand-50 p-2.5 text-[11px] font-bold text-brand-800 dark:bg-brand-500/10 dark:text-brand-200">
          📷 كاميرا الهاتف العادي تعمل كقارئ ليزر · ماسح USB يعمل مباشرة داخل خانة البحث (اكتب ثم Enter)
        </p>
      </div>
    </Modal>
  );
}

function ReceiptModal({ done, onClose, width }: { done: { sale: Sale; items: SaleItem[]; change: number; toDebt: number; coupon: Coupon | null }; onClose: () => void; width: string }) {
  const { t, money, date, num } = useI18n();
  const { snap } = useStore();
  const couponLines = useCouponLines();
  const sale = done.sale;
  const shop = snap?.shop;
  const cp = done.coupon ? couponLines(done.coupon) : null;

  const share = async () => {
    const text = [
      `${shop?.name ?? "Tahiro POS"}`,
      ...(shop?.receiptTitle?.trim() ? [shop.receiptTitle.trim()] : []),
      `${t("common.ref")}: ${sale.ref} — ${date(sale.createdAt, "datetime")}`,
      ...done.items.map((l) => `${l.name} × ${num(l.displayQty, 3)} ${unitSymbol(l.unit)} = ${money(l.total)}`),
      ...(sale.discount > 0 ? [`${sale.couponCode ? t("rcp.usedCoupon", { code: sale.couponCode }) : t("pos.discount")}: −${money(sale.discount)}`] : []),
      `${t("pos.total")}: ${money(sale.total)}`,
      `${t("pos.paid")}: ${money(sale.paidCash + sale.paidCard)} · ${t("pos.due")}: ${money(sale.paidCredit)}`,
      ...(done.change > 0 ? [`${t("pos.change")}: ${money(done.change)}`] : []),
      ...(done.toDebt > 0 ? [`${t("pay.toDebtLine")}: ${money(done.toDebt)}`] : []),
      ...(shop?.receiptOffers?.trim() ? [`${t("rcp.offers")}: ${shop.receiptOffers.trim()}`] : []),
      ...(cp ? [`★ ${t("rcp.keep")} ★`, cp.what, ...(cp.terms ? [cp.terms] : []), cp.until, `${t("cpn.code")}: ${cp.code}`] : []),
      shop?.receiptFooter?.trim() || t("pos.thanks"),
    ].join("\n");
    const res = await nativeShare(text, `${sale.ref} · Tahiro POS`);
    if (res === "copied") notifyCopy();
  };
  const notifyCopy = () => alert("✔ copied");

  return (
    <Modal open onClose={onClose} title={`${t("pos.done")} · ${sale.ref}`} sub={done.change > 0 ? `${money(sale.total)} · ${t("pos.change")} ${money(done.change)}` : money(sale.total)} size="sm" icon="receipt"
      footer={
        <div className="flex w-full gap-2">
          <Button variant="outline" icon="share" onClick={share}>{t("pos.share")}</Button>
          <Button className="flex-1" icon="printer" onClick={() => nativePrint()}>{t("pos.print")} {width}mm</Button>
        </div>
      }>
      {shop ? <Receipt shop={shop} sale={sale} items={done.items} change={done.change} toDebt={done.toDebt} coupon={done.coupon} width={width} /> : null}
      <div className="mt-3 flex items-center justify-center gap-2">
        <Button variant="ghost" size="sm" icon="plus" onClick={() => { onClose(); }}>{t("act.newSale")}</Button>
      </div>
    </Modal>
  );
}


/**
 * Open amount dialog — sells a price with no pre-existing product.
 * It creates (or reuses) a REAL catalogue item in the "open items" category, so the
 * operation impacts stock, capital, margins, staff stats, sell-through and every report
 * exactly like a normal product. All measurement units are available.
 */
function FreeItemModal({ onClose, onAdd, margin, setMargin }: {
  onClose: () => void;
  onAdd: (amount: number, opts: { name?: string; unit?: string; qty?: number; cost?: number }) => void;
  margin: number | "manual";
  setMargin: (m: number | "manual") => void;
}) {
  const { t, money, num, unitName } = useI18n();
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [qty, setQty] = useState("1");
  const [cost, setCost] = useState("");
  const [family, setFamily] = useState<string>("count");
  const [unit, setUnit] = useState("unit_service");
  const q = Number(qty || 0);
  const p = Number(price || 0);
  const total = q * p;
  const profit = total - q * Number(cost || 0);

  const submit = () => {
    if (p <= 0 || q <= 0) { notifyWarn(t("free.price")); return; }
    const c = margin === "manual" ? Number(cost || 0) : costFromMargin(p, margin);
    onAdd(p, { name, unit, qty: q, cost: c });
    onClose();
  };
  const notifyWarn = (m: string) => alert(m);

  return (
    <Modal open onClose={onClose} size="md" icon="cash" title={t("free.sale")} sub={t("free.sub")}
      footer={
        <Button block size="lg" icon="check" disabled={p <= 0 || q <= 0} onClick={submit}>
          {t("common.add")} · {money(total)}
        </Button>
      }>
      <div className="space-y-3">
        <div className="rounded-2xl bg-ink-950 p-3 text-white dark:bg-white dark:text-ink-950">
          <div className="flex items-end justify-between gap-3">
            <div>
              <p className="text-[10.5px] font-extrabold uppercase opacity-70">{t("free.total")}</p>
              <p className="tnum text-3xl font-extrabold">{money(total)}</p>
            </div>
            <div className="text-end">
              <p className="text-[10.5px] font-extrabold uppercase opacity-70">{t("rep.grossProfit")}</p>
              <p className="tnum text-lg font-extrabold">{money(profit)}</p>
            </div>
          </div>
          <p className="tnum mt-1 text-[10.5px] font-bold opacity-75">
            {num(q, 3)} {unitSymbol(unit)} × {money(p)} {cost ? `− ${t("inv.cost")} ${money(Number(cost))}` : `· ${t("free.profitNote")}`}
          </p>
        </div>

        {/* every measurement unit */}
        <div className="rounded-2xl border border-ink-100 p-3 dark:border-white/10">
          <p className="mb-2 flex items-center gap-1.5 text-xs font-extrabold text-ink-700 dark:text-ink-100">
            <Icon name="scale" size={14} /> {t("free.chooseUnit")}
            <span className="ms-auto text-[10px] font-bold text-ink-400">{t("free.allUnits")}</span>
          </p>
          <div className="mb-2 flex flex-wrap gap-1.5">
            {FAMILIES.map((f) => (
              <button key={f.id} onClick={() => { setFamily(f.id); const first = UNITS.find((u) => u.family === f.id); if (first) setUnit(first.id); }}
                className={cx("rounded-lg border px-2.5 py-1.5 text-[11px] font-extrabold transition", family === f.id ? "border-brand-500 bg-brand-500 text-white" : "border-ink-200 text-ink-600 hover:border-brand-400 dark:border-white/10 dark:text-ink-200")}>
                {f.n[langCode()] ?? f.n.en}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {UNITS.filter((u) => u.family === family).map((u) => (
              <button key={u.id} onClick={() => setUnit(u.id)}
                className={cx("flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-extrabold transition", unit === u.id ? "border-gold-500 bg-gold-400/25 text-ink-900 dark:text-white" : "border-ink-200 text-ink-600 hover:border-gold-400 dark:border-white/10 dark:text-ink-200")}>
                <span className="tnum">{u.symbol}</span>
                <span className="hidden sm:inline">{unitName(u.id)}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-2 sm:grid-cols-3">
          <Field label={`${t("free.unitPrice")} / ${unitSymbol(unit)}`} required>
            <Input value={price} inputMode="decimal" onChange={(e) => setPrice(decimalInput(e.target.value))} className="tnum text-center text-xl font-extrabold" autoFocus />
          </Field>
          <Field label={`${t("free.qty")} (${unitSymbol(unit)})`}>
            <Input value={qty} inputMode="decimal" onChange={(e) => setQty(decimalInput(e.target.value))} className="tnum text-center text-xl font-extrabold" />
          </Field>
          <Field label={margin === "manual" ? t("free.manualCost") : t("free.costNow")} hint={margin === "manual" ? t("common.optional") : `${t("free.margin")} ${num(margin, 1)}%`}>
            <Input value={margin === "manual" ? cost : money(costFromMargin(p, margin))} readOnly={margin !== "manual"} inputMode="decimal" placeholder="0"
              onChange={(e) => setCost(decimalInput(e.target.value))} className="tnum text-center text-xl font-extrabold" />
          </Field>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-ink-100 p-2 dark:border-white/10">
          <span className="flex items-center gap-1 text-[10.5px] font-extrabold text-ink-500 dark:text-ink-300"><Icon name="percent" size={11} /> {t("free.margin")}:</span>
          {MARGIN_PRESETS.map((m) => (
            <button key={m} onClick={() => setMargin(m)}
              className={cx("tnum rounded-lg border px-2 py-1 text-[10.5px] font-extrabold transition", margin === m ? "border-mint-500 bg-mint-500 text-white" : "border-ink-200 text-ink-600 hover:border-mint-400 dark:border-white/10 dark:text-ink-200")}>
              {num(m, 1)}%
            </button>
          ))}
          <button onClick={() => setMargin("manual")}
            className={cx("rounded-lg border px-2 py-1 text-[10.5px] font-extrabold transition", margin === "manual" ? "border-ink-900 bg-ink-900 text-white dark:border-white dark:bg-white dark:text-ink-950" : "border-ink-200 text-ink-600 dark:border-white/10 dark:text-ink-200")}>
            {t("free.manual")}
          </button>
          <span className="tnum ms-auto text-[10.5px] font-extrabold text-emerald-600 dark:text-emerald-400">
            {t("free.profitNow")} {money(Math.max(0, total - q * (margin === "manual" ? Number(cost || 0) : costFromMargin(p, margin))))}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10.5px] font-extrabold text-ink-400">{t("free.presets")}:</span>
          {[1, 2, 5, 10, 20, 50, 100, 200, 500].map((v) => (
            <button key={v} onClick={() => setPrice(String(v))} className="tnum rounded-lg border border-ink-200 px-2.5 py-1 text-[11px] font-extrabold transition hover:border-brand-500 hover:bg-brand-50 dark:border-white/10">{money(v)}</button>
          ))}
          <span className="mx-1 h-5 w-px bg-ink-200 dark:bg-white/10" />
          <span className="text-[10.5px] font-extrabold text-ink-400">{t("free.qty")}:</span>
          {[0.25, 0.5, 1, 2, 5, 10].map((v) => (
            <button key={v} onClick={() => setQty(String(v))} className="tnum rounded-lg border border-ink-200 px-2.5 py-1 text-[11px] font-extrabold transition hover:border-brand-500 hover:bg-brand-50 dark:border-white/10">{num(v, 2)}</button>
          ))}
        </div>

        <Field label={`${t("free.desc")} (${t("common.optional")})`} hint={t("free.service")}>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("free.defaultName")} />
        </Field>

        <Keypad onKey={(k) => setPrice((v) => (k === "." && v.includes(".") ? v : (v + k).slice(0, 10)))} onBack={() => setPrice((v) => v.slice(0, -1))} />

        <p className="flex items-start gap-2 rounded-xl bg-emerald-50 p-2.5 text-[11px] font-extrabold text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200">
          <Icon name="box" size={14} className="mt-0.5 shrink-0" />
          <span>{t("free.affects")} — {t("free.category")} · {t("inv.stock")} −{num(q, 2)} {unitSymbol(unit)}</span>
        </p>
      </div>
    </Modal>
  );
}

/** family labels are localized through the units table itself */
function langCode(): string {
  if (typeof document === "undefined") return "en";
  return document.documentElement.lang?.slice(0, 2) || "en";
}
