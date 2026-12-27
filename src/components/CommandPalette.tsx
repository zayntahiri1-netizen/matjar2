"use client";

import { useRouter } from "next/navigation";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { LANGS } from "@/lib/i18n/dict";
import { useStore } from "@/lib/store";
import { lineFrom } from "@/lib/cart";
import { recall as recallByCode } from "@/lib/recall";
import { unitSymbol } from "@/lib/units";
import { Icon, cx, type IconName } from "./ui";
import { InvoiceSheet } from "./InvoiceSheet";
import { printNow } from "@/lib/print";
import { staffLabel } from "@/lib/seller";

type Item = {
  id: string;
  group: string;
  label: string;
  sub?: string;
  icon: IconName;
  badge?: string;
  run: () => void;
};

/**
 * ⌘K command palette — sell, navigate and act without touching the mouse.
 * Products are added straight to the active POS window (3-second checkout).
 */
export function CommandPalette({ open, onClose, trigger }: { open: boolean; onClose: () => void; trigger?: React.ReactNode }) {
  const { t, money, num, lang, setLang } = useI18n();
  const { snap, tabs, activeTabId, addLine, newTab, setActiveTab, syncNow, notify, currentStaffId } = useStore();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [cursor, setCursor] = useState(0);
  const [invoice, setInvoice] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [internalOpen, setInternalOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setInternalOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isOpen = open || internalOpen;
  const close = () => { onClose(); setInternalOpen(false); setQ(""); setCursor(0); };

  useEffect(() => {
    if (isOpen) setTimeout(() => inputRef.current?.focus(), 30);
  }, [isOpen]);

  const items = useMemo<Item[]>(() => {
    if (!snap) return [];
    const qq = q.trim().toLowerCase();
    const go = (href: string) => () => { close(); router.push(href); };
    const list: Item[] = [];

    // pages
    const pages: [string, string, IconName][] = [
      ["/", "nav.dashboard", "dashboard"], ["/pos", "nav.pos", "cart"], ["/sales", "dash.sales", "receipt"],
      ["/inventory", "nav.inventory", "box"], ["/purchases", "nav.purchases", "truck"], ["/ledger", "nav.ledger", "book"],
      ["/staff", "nav.staff", "users"], ["/shops", "nav.shops", "store"], ["/invoice", "nav.invoice", "receipt"], ["/reports", "nav.reports", "chart"], ["/expenses", "nav.expenses", "wallet"],
      ["/settings", "nav.settings", "settings"], ["/audit", "nav.audit", "shield"],
    ];
    for (const [href, key, icon] of pages) {
      const label = t(key);
      if (!qq || label.toLowerCase().includes(qq) || href.includes(qq)) list.push({ id: `p-${href}`, group: t("cmd.pages"), label, sub: href, icon, run: go(href) });
    }

    // code-first recall: products, customers (with debt) and suppliers (with debt)
    if (qq) {
      for (const m of recallByCode(snap, q, 6)) {
        if (m.kind === "product") {
          const p = m.product;
          list.push({
            id: `rc-${p.id}`, group: t("rc.title"), icon: "tag", badge: p.code ?? undefined,
            label: `${p.emoji} ${p.name}`, sub: `${money(p.sellPrice)} · ${t("inv.stock")} ${num(p.stock, 2)} ${unitSymbol(p.baseUnit)}`,
            run: () => {
              const tabId = activeTabId || tabs[0]?.id || newTab();
              addLine(tabId, lineFrom(p));
              close(); router.push("/pos"); notify(`${p.emoji} ${p.name} → ${t("pos.cart")}`);
            },
          });
        } else if (m.kind === "customer") {
          const c = m.customer;
          list.push({ id: `rc-${c.id}`, group: t("rc.title"), icon: "user", badge: c.code ?? undefined, label: `👤 ${c.name}`,
            sub: `${t("rc.debtNow")}: ${money(c.balance)} · ${c.phone ?? ""}`, run: () => { close(); router.push(`/recall?c=${c.code ?? c.id}`); } });
        } else {
          const sp = m.supplier;
          list.push({ id: `rc-${sp.id}`, group: t("rc.title"), icon: "truck", badge: sp.code ?? undefined, label: `🚚 ${sp.name}`,
            sub: `${t("rc.owedNow")}: ${money(sp.balance)} · ${sp.phone ?? ""}`, run: () => { close(); router.push(`/recall?s=${sp.code ?? sp.id}`); } });
        }
      }
    }

    // products → add to the active sale window
    const prods = snap.products
      .filter((p) => p.active && (!qq || p.name.toLowerCase().includes(qq) || (p.barcode ?? "").includes(qq) || (p.sku ?? "").toLowerCase().includes(qq) || (p.code ?? "").toLowerCase().includes(qq)))
      .slice(0, qq ? 6 : 4);
    for (const p of prods) {
      list.push({
        id: `pr-${p.id}`, group: t("cmd.products"), icon: "cart", badge: money(p.sellPrice),
        label: `${p.emoji} ${p.name}`,
        sub: `${t("inv.stock")} ${num(p.stock, 2)} ${unitSymbol(p.baseUnit)} · ${p.barcode ?? p.sku ?? ""}`,
        run: () => {
          const tabId = activeTabId || tabs[0]?.id || newTab();
          addLine(tabId, lineFrom(p));
          close();
          router.push("/pos");
          notify(`${p.emoji} ${p.name} → ${t("pos.cart")}`);
        },
      });
    }

    // invoices
    const sales = snap.sales.filter((s) => !qq || s.ref.toLowerCase().includes(qq) || (s.customerName ?? "").toLowerCase().includes(qq)).slice(0, 5);
    for (const s of sales) {
      list.push({
        id: `s-${s.id}`, group: t("cmd.invoices"), icon: "receipt", badge: money(s.total),
        label: `${s.ref} · ${s.customerName ?? t("pos.walkIn")}`, sub: `${staffLabel(s.staffName, t("wk.owner"))} · ${s.status} · ${new Date(s.createdAt).toLocaleDateString()}`,
        run: () => { setInvoice(s.id); },
      });
    }

    // customers
    const custs = snap.customers.filter((c) => qq && (c.name.toLowerCase().includes(qq) || (c.phone ?? "").includes(qq))).slice(0, 4);
    for (const c of custs) {
      list.push({ id: `c-${c.id}`, group: t("led.customers"), icon: "user", badge: c.balance > 0 ? money(c.balance) : undefined, label: c.name, sub: c.phone ?? "", run: go("/ledger") });
    }

    // actions
    const actions: [string, IconName, () => void, string?][] = [
      [t("act.newSale"), "cart", () => { const id = newTab(); setActiveTab(id); close(); router.push("/pos"); }],
      [t("act.newPurchase"), "truck", go("/purchases")],
      [t("act.collect"), "book", go("/ledger")],
      [t("act.expense"), "wallet", go("/expenses")],
      [t("set.syncNow"), "cloud", () => { void syncNow(); close(); notify(t("set.syncNow")); }],
      [t("staff.shifts"), "clock", go("/staff")],
      [t("lbl.title"), "tag", go("/inventory")],
      [t("rep.print"), "printer", () => { close(); setTimeout(() => printNow(), 200); }],
    ];
    for (const [label, icon, run] of actions) {
      if (!qq || label.toLowerCase().includes(qq)) list.push({ id: `a-${label}`, group: t("cmd.actions"), label, icon, run });
    }

    // languages
    for (const l of LANGS) {
      if (!qq || l.label.toLowerCase().includes(qq) || l.id.includes(qq)) {
        list.push({ id: `l-${l.id}`, group: t("onb.language"), label: `${l.flag} ${l.label}`, sub: `${l.id} · ${l.dir}`, icon: "globe", run: () => { setLang(l.id as typeof lang); close(); notify(l.label); } });
      }
    }

    return qq ? list.slice(0, 40) : list.slice(0, 22);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, snap, activeTabId, tabs, lang]);

  useEffect(() => setCursor(0), [q]);

  if (!isOpen) return null;

  const groups: string[] = [];
  for (const it of items) if (!groups.includes(it.group)) groups.push(it.group);

  const flat = items;
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setCursor((c) => Math.min(flat.length - 1, c + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setCursor((c) => Math.max(0, c - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); flat[cursor]?.run(); }
    else if (e.key === "Escape") close();
  };

  return (
    <>
      <div className="no-print fixed inset-0 z-[90] flex items-start justify-center bg-ink-950/60 p-3 pt-[8vh] glass" onClick={close}>
        <div className="anim-pop w-full max-w-2xl overflow-hidden rounded-3xl border border-white/40 bg-white shadow-pop dark:border-white/10 dark:bg-ink-900" onClick={(e) => e.stopPropagation()}>
          <div className="flex items-center gap-2.5 border-b border-ink-100 px-4 py-3 dark:border-white/[0.07]">
            <Icon name="search" size={18} className="text-brand-600" />
            <input
              ref={inputRef}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={onKey}
              placeholder={t("cmd.hint")}
              className="flex-1 bg-transparent text-[15px] font-bold text-ink-900 outline-none placeholder:text-ink-400 dark:text-white"
            />
            <kbd className="hidden rounded-lg border border-ink-200 px-1.5 py-0.5 text-[10px] font-extrabold text-ink-400 sm:block dark:border-white/15">ESC</kbd>
          </div>
          <div ref={listRef} className="thin-scroll max-h-[58vh] overflow-y-auto p-2">
            {flat.length === 0 ? (
              <p className="px-3 py-8 text-center text-sm font-bold text-ink-400">{t("cmd.noResults")}</p>
            ) : (
              groups.map((g) => (
                <div key={g} className="mb-1">
                  <p className="px-3 py-1.5 text-[10px] font-extrabold tracking-wide text-ink-400 uppercase">{g}</p>
                  {flat.filter((i) => i.group === g).map((it) => {
                    const idx = flat.indexOf(it);
                    return (
                      <button key={it.id} onClick={it.run} onMouseEnter={() => setCursor(idx)}
                        className={cx("flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-start transition",
                          idx === cursor ? "bg-brand-600 text-white" : "text-ink-800 hover:bg-ink-50 dark:text-ink-100 dark:hover:bg-white/[0.06]")}>
                        <Icon name={it.icon} size={16} className={idx === cursor ? "text-white" : "text-brand-600 dark:text-brand-300"} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px] font-extrabold">{it.label}</span>
                          {it.sub ? <span className={cx("block truncate text-[10.5px] font-bold", idx === cursor ? "text-white/75" : "text-ink-400")}>{it.sub}</span> : null}
                        </span>
                        {it.badge ? <span className="tnum shrink-0 text-[11.5px] font-extrabold">{it.badge}</span> : null}
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>
          <div className="flex items-center gap-3 border-t border-ink-100 px-4 py-2 text-[10px] font-extrabold text-ink-400 dark:border-white/[0.07]">
            <span>↑↓ {t("common.search")}</span><span>↵ {t("pos.confirm")}</span>
            <span className="ms-auto">{snap?.staff.find((s) => s.id === currentStaffId)?.name ?? t("pos.selectStaff")}</span>
          </div>
        </div>
      </div>
      <InvoiceSheet saleId={invoice} onClose={() => setInvoice(null)} />
      {trigger}
    </>
  );
}
