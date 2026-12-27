"use client";

/**
 * Invoice settings (owner): what every printed invoice says — its title, the shop's address,
 * header lines, the offers box and the thank-you line — and the next-visit discount: an invoice
 * that reaches a level prints a coupon (code + barcode) that the customer keeps and shows next
 * time for his discount. Several levels give several discounts. A live preview shows the paper.
 */
import React, { useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { useStore } from "@/lib/store";
import { PageBody, PageHead, SectionCard } from "@/components/Page";
import { Badge, Button, Field, Icon, Input, Segmented, Textarea, Toggle, cx } from "@/components/ui";
import { Receipt, receiptSize, receiptWeight, type ReceiptItem, type ReceiptSale } from "@/components/Receipt";
import { cleanTiers, expiryDay, localDay, ruleDays, tierFor } from "@/lib/coupons";
import { decimalInput, round2, sum2 } from "@/lib/money";
import { nativePrint } from "@/lib/native";
import { OwnerNameField } from "@/components/AccountMenu";
import type { CouponRule, Shop } from "@/lib/types";

type TierDraft = { minSpend: string; kind: "pct" | "amount"; value: string; maxDiscount: string; minNext: string };
const TEXT_FIELDS = ["receiptTitle", "address", "receiptHeader", "receiptOffers", "receiptFooter"] as const;
type TextField = (typeof TEXT_FIELDS)[number];

const asDraft = (rule: CouponRule | null | undefined): TierDraft[] =>
  (rule?.tiers?.length ? rule.tiers : []).map((x) => ({
    minSpend: String(x.minSpend ?? 0), kind: x.kind === "amount" ? "amount" : "pct", value: String(x.value ?? ""),
    maxDiscount: x.maxDiscount ? String(x.maxDiscount) : "", minNext: x.minNext ? String(x.minNext) : "",
  }));
const fromDraft = (tiers: TierDraft[]) =>
  cleanTiers(tiers.map((x) => ({ minSpend: Number(x.minSpend || 0), kind: x.kind, value: Number(x.value || 0), maxDiscount: Number(x.maxDiscount || 0) || null, minNext: Number(x.minNext || 0) })));

export default function InvoiceSettingsPage() {
  const { t } = useI18n();
  const { snap, isOwner } = useStore();
  if (!snap) return <div className="grid h-full place-items-center text-sm font-bold text-ink-400">{t("common.loading")}</div>;
  return (
    <div className="flex h-full flex-col">
      <PageHead icon="receipt" title={t("rcp.settings")} sub={t("rcp.settingsSub")} />
      <PageBody>
        {isOwner ? <InvoiceSettings key={snap.shop.id} shop={snap.shop} /> : (
          <p className="rounded-2xl bg-amber-50 p-4 text-sm font-extrabold text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">{t("own.notOwner")}</p>
        )}
      </PageBody>
    </div>
  );
}

function InvoiceSettings({ shop }: { shop: Shop }) {
  const { t, money, date, num } = useI18n();
  const { snap, upsert, notify, currentStaffId } = useStore();
  const [text, setText] = useState<Record<TextField, string>>(() =>
    Object.fromEntries(TEXT_FIELDS.map((f) => [f, String(shop[f] ?? "")])) as Record<TextField, string>);
  const [enabled, setEnabled] = useState(Boolean(shop.coupons?.enabled));
  const [chain, setChain] = useState(Boolean(shop.coupons?.chain));
  const [days, setDays] = useState(String(shop.coupons ? ruleDays(shop.coupons) : 30));
  const [tiers, setTiers] = useState<TierDraft[]>(() => {
    const d = asDraft(shop.coupons);
    return d.length ? d : [{ minSpend: "200", kind: "pct", value: "5", maxDiscount: "", minNext: "" }];
  });

  const rule: CouponRule = { enabled, tiers: fromDraft(tiers), days: Math.min(365, Math.max(1, Math.round(Number(days) || 30))), chain };
  const save = (patch: Partial<Shop>, summary: string) => {
    upsert("shops", { ...shop, ...patch } as unknown as Record<string, unknown>, summary);
    notify(t("set.saved"));
  };
  const saveText = (f: TextField) => {
    const v = text[f].trim();
    if (v === String(shop[f] ?? "").trim()) return;
    save({ [f]: v || null } as Partial<Shop>, `تعديل الفاتورة: ${f}`);
  };
  const saveRule = (next: Partial<{ enabled: boolean; chain: boolean; tiers: TierDraft[]; days: string }> = {}) => {
    const r: CouponRule = {
      enabled: next.enabled ?? enabled, chain: next.chain ?? chain,
      tiers: fromDraft(next.tiers ?? tiers),
      days: Math.min(365, Math.max(1, Math.round(Number(next.days ?? days) || 30))),
    };
    if (JSON.stringify(r) === JSON.stringify(shop.coupons ?? null)) return;
    save({ coupons: r }, `خصم الزيارة القادمة: ${r.enabled ? "مفعّل" : "متوقف"} · ${r.tiers.map((x) => `${x.minSpend}→${x.value}${x.kind === "pct" ? "%" : ""}`).join("، ")} · ${r.days} يومًا`);
  };
  const setTier = (k: number, patch: Partial<TierDraft>, persist = false) => {
    const next = tiers.map((x, i) => (i === k ? { ...x, ...patch } : x));
    setTiers(next);
    if (persist) saveRule({ tiers: next });
  };

  // the preview: a sample invoice of the first products, with the coupon it would earn
  const sample = useMemo(() => {
    const ps = (snap?.products ?? []).filter((p) => p.active && p.sellPrice > 0).slice(0, 3);
    const items: ReceiptItem[] = ps.length
      ? ps.map((p, i) => ({ id: `s${i}`, name: p.name, displayQty: 1, unit: p.baseUnit, price: p.sellPrice, discount: 0, total: round2(p.sellPrice) }))
      : [{ id: "s0", name: t("rcp.sampleItem"), displayQty: 2, unit: "piece", price: 125, discount: 0, total: 250 }];
    const total = sum2(items.map((x) => x.total));
    return { items, total };
  }, [snap, t]);
  const view: Shop = { ...shop, ...Object.fromEntries(TEXT_FIELDS.map((f) => [f, text[f].trim() || null])), coupons: rule };
  const tier = tierFor(rule, sample.total) ?? (rule.enabled ? rule.tiers[0] ?? null : null);
  // the sample invoice is dated when the page opens
  const [at] = useState(() => new Date().toISOString());
  const sampleSale: ReceiptSale = {
    id: "sample", ref: "INV-00593", createdAt: at, customerName: null, staffId: currentStaffId, staffName: null, subtotal: sample.total, discount: 0,
    total: sample.total, tax: 0, tendered: sample.total, paidCash: sample.total, paidCard: 0, paidCredit: 0, device: null,
  };
  const sampleCoupon = rule.enabled && tier ? {
    code: "CP-K7Q39P", kind: tier.kind, value: tier.value, maxDiscount: tier.maxDiscount ?? null, minNext: tier.minNext ?? 0,
    expiresOn: expiryDay(at, rule.days),
  } : null;

  // what the coupons did so far in this shop
  const coupons = snap?.coupons ?? [];
  const today = localDay();
  const usedSales = (snap?.sales ?? []).filter((s) => s.couponId && s.status !== "void" && s.status !== "return");
  const stats = {
    issued: coupons.length,
    used: coupons.filter((c) => c.usedBy).length,
    open: coupons.filter((c) => !c.usedBy && !c.voided && c.expiresOn >= today).length,
    given: sum2(usedSales.map((s) => s.discount)),
  };
  const recent = [...coupons].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 8);

  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="space-y-3">
        <SectionCard icon="user" title={t("rcp.sellerTitle")} sub={t("rcp.sellerSub")}>
          <div className="space-y-3">
            <Toggle checked={shop.receiptSeller !== false} onChange={(v) => save({ receiptSeller: v }, `اسم البائع في الفاتورة: ${v ? "يُطبع" : "لا يُطبع"}`)}
              label={t("rcp.sellerToggle")} hint={t("rcp.sellerToggleHint")} />
            {shop.receiptSeller !== false ? <OwnerNameField key={currentStaffId ?? "none"} /> : null}
          </div>
        </SectionCard>

        <SectionCard icon="edit" title={t("rcp.texts")} sub={t("rcp.textsSub")}>
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t("rcp.title")} hint={t("rcp.titleHint")}>
                <Input value={text.receiptTitle} placeholder={t("rcp.titlePh")} onChange={(e) => setText({ ...text, receiptTitle: e.target.value })} onBlur={() => saveText("receiptTitle")} />
              </Field>
              <Field label={t("rcp.address")}>
                <Input value={text.address} placeholder={t("rcp.addressPh")} onChange={(e) => setText({ ...text, address: e.target.value })} onBlur={() => saveText("address")} />
              </Field>
            </div>
            <Field label={t("rcp.header")} hint={t("rcp.headerHint")}>
              <Textarea rows={2} value={text.receiptHeader} onChange={(e) => setText({ ...text, receiptHeader: e.target.value })} onBlur={() => saveText("receiptHeader")} />
            </Field>
            <Field label={t("rcp.offers")} hint={t("rcp.offersHint")}>
              <Textarea rows={3} value={text.receiptOffers} placeholder={t("rcp.offersPh")} onChange={(e) => setText({ ...text, receiptOffers: e.target.value })} onBlur={() => saveText("receiptOffers")} />
            </Field>
            <Field label={t("rcp.thanks")}>
              <Textarea rows={2} value={text.receiptFooter} placeholder={t("pos.thanks")} onChange={(e) => setText({ ...text, receiptFooter: e.target.value })} onBlur={() => saveText("receiptFooter")} />
            </Field>
            <p className="text-[11px] font-bold text-ink-400">{t("rcp.phoneHint")}</p>
          </div>
        </SectionCard>

        <SectionCard icon="tag" title={t("rcp.next")} sub={enabled ? t("rcp.nextOn", { n: rule.tiers.length }) : t("rcp.nextOff")}>
          <div className="space-y-3">
            <Toggle checked={enabled} onChange={(v) => { setEnabled(v); saveRule({ enabled: v }); }} label={t("rcp.nextToggle")} hint={t("rcp.nextHint")} />
            {enabled ? (
              <>
                <div className="space-y-2">
                  {tiers.map((x, k) => {
                    const v = Number(x.value || 0);
                    const bad = !(v > 0) || (x.kind === "pct" && v > 100);
                    return (
                      <div key={k} className={cx("space-y-2 rounded-2xl border p-3", bad ? "border-rose-300 dark:border-rose-500/40" : "border-ink-100 dark:border-white/10")}>
                        <div className="flex items-center justify-between gap-2">
                          <Badge tone="teal">{t("rcp.level", { n: k + 1 })}</Badge>
                          {tiers.length > 1 ? (
                            <button onClick={() => { const next = tiers.filter((_, i) => i !== k); setTiers(next); saveRule({ tiers: next }); }}
                              aria-label={t("common.delete")} className="grid size-8 place-items-center rounded-lg text-ink-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15">
                              <Icon name="trash" size={14} />
                            </button>
                          ) : null}
                        </div>
                        <div className="grid gap-2 sm:grid-cols-2">
                          <Field label={t("rcp.whenTotal")}>
                            <Input value={x.minSpend} inputMode="decimal" className="tnum font-extrabold"
                              onChange={(e) => setTier(k, { minSpend: decimalInput(e.target.value) })} onBlur={() => saveRule()} />
                          </Field>
                          <Field label={t("rcp.gives")}>
                            <div className="flex gap-1.5">
                              <Input value={x.value} inputMode="decimal" className="tnum min-w-0 flex-1 font-extrabold"
                                onChange={(e) => setTier(k, { value: decimalInput(e.target.value) })} onBlur={() => saveRule()} />
                              <Segmented size="sm" value={x.kind} onChange={(kind) => setTier(k, { kind }, true)}
                                options={[{ value: "pct", label: "%" }, { value: "amount", label: t("rcp.dh") }]} />
                            </div>
                          </Field>
                          {x.kind === "pct" ? (
                            <Field label={t("rcp.cap")} hint={t("rcp.capHint")}>
                              <Input value={x.maxDiscount} inputMode="decimal" className="tnum font-extrabold" placeholder="—"
                                onChange={(e) => setTier(k, { maxDiscount: decimalInput(e.target.value) })} onBlur={() => saveRule()} />
                            </Field>
                          ) : null}
                          <Field label={t("rcp.minNext")} hint={t("rcp.minNextHint")}>
                            <Input value={x.minNext} inputMode="decimal" className="tnum font-extrabold" placeholder="0"
                              onChange={(e) => setTier(k, { minNext: decimalInput(e.target.value) })} onBlur={() => saveRule()} />
                          </Field>
                        </div>
                        <p className="tnum text-[11.5px] font-bold leading-relaxed text-ink-500 dark:text-ink-300">
                          {bad ? <span className="text-rose-600">{t("rcp.badValue")}</span> : t(x.kind === "pct" ? "rcp.examplePct" : "rcp.exampleAmount", {
                            t: money(Number(x.minSpend || 0)), v: x.kind === "pct" ? num(v, 2) : money(v),
                            cap: x.kind === "pct" && Number(x.maxDiscount) > 0 ? t("rcp.upTo", { x: money(Number(x.maxDiscount)) }) : "",
                            min: Number(x.minNext) > 0 ? t("rcp.minNextShort", { x: money(Number(x.minNext)) }) : t("rcp.anyNext"),
                          })}
                        </p>
                      </div>
                    );
                  })}
                </div>
                <Button variant="outline" icon="plus" onClick={() => {
                  const top = Math.max(0, ...tiers.map((x) => Number(x.minSpend || 0)));
                  const next: TierDraft[] = [...tiers, { minSpend: String(top ? top * 2 : 200), kind: "pct", value: "10", maxDiscount: "", minNext: "" }];
                  setTiers(next); saveRule({ tiers: next });
                }}>{t("rcp.addLevel")}</Button>
                <p className="text-[11px] font-bold text-ink-400">{t("rcp.levelsHint")}</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <Field label={t("rcp.days")}>
                    <Input value={days} inputMode="numeric" className="tnum font-extrabold" onChange={(e) => setDays(e.target.value.replace(/\D/g, "").slice(0, 3))} onBlur={() => saveRule()} />
                  </Field>
                </div>
                <Toggle checked={chain} onChange={(v) => { setChain(v); saveRule({ chain: v }); }} label={t("rcp.chain")} hint={t("rcp.chainHint")} />
              </>
            ) : null}

            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {([["rcp.statIssued", String(stats.issued)], ["rcp.statOpen", String(stats.open)], ["rcp.statUsed", String(stats.used)], ["rcp.statGiven", money(stats.given)]] as const).map(([k, v]) => (
                <div key={k} className="rounded-xl bg-ink-50 p-2 text-center dark:bg-white/5">
                  <p className="text-[10px] font-bold text-ink-500 dark:text-ink-300">{t(k)}</p>
                  <p className="tnum amount text-[13px] font-extrabold leading-tight">{v}</p>
                </div>
              ))}
            </div>
            {recent.length ? (
              <ul className="divide-y divide-ink-100 rounded-2xl border border-ink-100 dark:divide-white/10 dark:border-white/10">
                {recent.map((c) => {
                  const state = c.voided ? "voided" : c.usedBy ? "used" : c.expiresOn < today ? "expired" : "open";
                  return (
                    <li key={c.id} className="flex items-center gap-2 px-3 py-2">
                      <span className="min-w-0 flex-1">
                        <span className="tnum block text-[12px] font-extrabold" dir="ltr">{c.code}</span>
                        <span className="tnum block text-[10.5px] font-bold text-ink-400">
                          {c.invoiceNo} · {date(c.createdAt, "short")} · {c.kind === "pct" ? `${num(c.value, 2)}%` : money(c.value)}{c.usedInvoice ? ` → ${c.usedInvoice}` : ""}
                        </span>
                      </span>
                      <Badge tone={state === "open" ? "mint" : state === "used" ? "indigo" : state === "expired" ? "slate" : "rose"}>{t(`rcp.state.${state}`)}</Badge>
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </div>
        </SectionCard>
      </div>

      <div className="lg:sticky lg:top-0 lg:self-start">
        <SectionCard icon="receipt" title={t("rcp.preview")} sub={t("rcp.live")}
          action={<Button size="xs" variant="outline" icon="printer" onClick={() => nativePrint()}>{t("pos.print")}</Button>}>
          <div className="space-y-3">
            <div className="rounded-2xl bg-ink-100/70 p-3 dark:bg-black/30">
              <Receipt shop={view} sale={sampleSale} items={sample.items} coupon={sampleCoupon} width={shop.printWidth} sample />
            </div>
            <div className="flex w-full gap-1.5">
              {(["58", "80", "share"] as const).map((w) => (
                <button key={w} onClick={() => save({ printWidth: w }, `عرض الطباعة: ${w}`)}
                  className={cx("flex-1 rounded-xl border py-2 text-[11px] font-extrabold transition", shop.printWidth === w ? "border-brand-500 bg-brand-50 text-brand-800 dark:bg-brand-500/10 dark:text-brand-200" : "border-ink-200 text-ink-500 dark:border-white/10")}>
                  {w === "share" ? "share / PDF" : `${w} mm`}
                </button>
              ))}
            </div>
            {/* how thick and how big the text prints: bold reads best on thermal paper */}
            <Field label={t("rcp.weight")} hint={t("rcp.weightHint")}>
              <Segmented className="w-full [&>button]:flex-1 [&>button]:justify-center" size="sm" value={receiptWeight(shop)}
                onChange={(w) => save({ receiptWeight: w }, `خط الفاتورة: ${w}`)}
                options={[{ value: "normal", label: t("rcp.weightNormal") }, { value: "bold", label: t("rcp.weightBold") }, { value: "heavy", label: t("rcp.weightHeavy") }]} />
            </Field>
            <Field label={t("rcp.size")}>
              <Segmented className="w-full [&>button]:flex-1 [&>button]:justify-center" size="sm" value={receiptSize(shop)}
                onChange={(z) => save({ receiptSize: z }, `حجم خط الفاتورة: ${z}`)}
                options={[{ value: "s", label: t("rcp.sizeS") }, { value: "m", label: t("rcp.sizeM") }, { value: "l", label: t("rcp.sizeL") }]} />
            </Field>
            {rule.enabled && !tierFor(rule, sample.total) && rule.tiers.length ? (
              <p className="text-[11px] font-bold text-ink-400">{t("rcp.previewNote", { x: money(rule.tiers[0].minSpend) })}</p>
            ) : null}
          </div>
        </SectionCard>
      </div>
    </div>
  );
}
