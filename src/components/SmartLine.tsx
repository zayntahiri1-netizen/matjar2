"use client";
/**
 * The smart line box: type one line ("2 كرتونات تمر شطبة 5k شراء الكرتونة 160 وبيعها 180 والكيلو 45"),
 * see at once what was understood, change the product if it is the wrong one, then add it.
 * Used by the purchase window (several lines at once), the product form and the till.
 */
import React, { useMemo, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { Button, Icon, cx } from "@/components/ui";
import { parseLine, parseLineAI, planLine, splitLines, type SmartContext, type SmartParse, type SmartPlan } from "@/lib/ai/smartline";
import { AiError, aiConfigured } from "@/lib/ai/gemini";
import { priceFor } from "@/lib/cart";
import { round2 } from "@/lib/money";
import { unitSymbol } from "@/lib/units";
import type { Product } from "@/lib/types";

const EXAMPLES: Record<SmartContext, string[]> = {
  purchase: [
    "2 كرتونات تمر شطبة 5k سعر شراء الكرتونة 160 وبيعها 180 والكيلو 45 والبيع بالمبلغ",
    "3 كرطونات حليب 1 لتر فيها 12 حبة ب 75 للكرتونة والحبة ب 7",
    "10 كيلو سكر ب 9 والبيع 11 للكيلو",
    "2 cartons dattes 5kg achat 160 vente 180 kg 45",
  ],
  product: [
    "تمر شطبة كرتونة فيها 5 كيلو ب 180 والكيلو 45 شراء الكيلو 32",
    "حليب 1 لتر كرتونة فيها 12 شراء 6.25 بيع 7",
    "قهوة 250g 25dh",
  ],
  sale: ["2 كرتونة تمر", "تمر 1.5 كيلو", "نص كيلو تمر", "تمر 10 دراهم", "3 حليب"],
};

/** One understood line, in words and numbers. */
export function SmartPreview({ plan, products, onPick, compact }: {
  plan: SmartPlan; products: Product[]; onPick?: (pick: string | "new") => void; compact?: boolean;
}) {
  const { t, money, qtyNum, unitName } = useI18n();
  const sale = plan.context === "sale";
  const base = unitSymbol(plan.baseUnit);
  const p = plan.product;
  const saleUnitPrice = sale && p ? plan.linePrice ?? priceFor(p, plan.lineUnit) : null;
  const total = sale
    ? plan.amount ?? (saleUnitPrice !== null ? round2(saleUnitPrice * plan.qty) : null)
    : plan.total ?? (plan.linePrice !== null ? round2(plan.linePrice * plan.qty) : null);
  const choices = plan.candidates.filter((c) => c.product.id !== p?.id);
  return (
    <div className={cx("rounded-xl border bg-white px-2.5 py-2 text-[11.5px] font-bold dark:bg-ink-900",
      plan.ok ? "border-indigo-200 dark:border-indigo-400/25" : "border-amber-300 dark:border-amber-400/30")}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[12.5px] font-extrabold text-ink-900 dark:text-white">{plan.name || "—"}</span>
        {p ? <span className="rounded-md bg-mint-100 px-1.5 py-0.5 text-[9.5px] font-extrabold text-mint-700 dark:bg-mint-500/15 dark:text-mint-300">{t("sl.existing")}</span>
          : !sale && plan.name ? <span className="rounded-md bg-indigo-100 px-1.5 py-0.5 text-[9.5px] font-extrabold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">{t("sl.new")}</span> : null}
        {onPick && (choices.length || p) ? (
          <select
            className="h-6 rounded-md border border-ink-200 bg-white px-1 text-[10.5px] font-extrabold text-ink-600 outline-none dark:border-white/10 dark:bg-ink-900 dark:text-ink-200"
            value="" aria-label={t("sl.pickOther")}
            onChange={(e) => e.target.value && onPick(e.target.value)}>
            <option value="">{t("sl.pickOther")}</option>
            {choices.map((c) => <option key={c.product.id} value={c.product.id}>{c.product.name}</option>)}
            {!sale && p ? <option value="new">{t("sl.makeNew")}</option> : null}
          </select>
        ) : null}
        {total !== null ? <span className="tnum ms-auto text-[13px] font-extrabold text-indigo-700 dark:text-indigo-300">{money(total)}</span> : null}
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-ink-500 dark:text-ink-300">
        {plan.amount !== null ? (
          <span>{t("sl.byMoney", { x: money(plan.amount) })}{saleUnitPrice ? ` · ${qtyNum(round2(plan.amount / saleUnitPrice * 1000) / 1000)} ${unitSymbol(plan.lineUnit)}` : ""}</span>
        ) : !sale && plan.paidBy && plan.total !== null ? (
          <span className="tnum">{t("sl.paidBy", { x: money(plan.total), q: qtyNum(plan.qty), u: unitName(plan.lineUnit) })}</span>
        ) : (
          <span className="tnum">
            {qtyNum(plan.qty)} {unitName(plan.lineUnit)}
            {plan.factor !== 1 ? ` (${t("sl.holds", { n: qtyNum(plan.factor), u: base })})` : ""}
            {sale && saleUnitPrice !== null ? ` × ${money(saleUnitPrice)}` : !sale && plan.linePrice !== null ? ` × ${money(plan.linePrice)}` : ""}
          </span>
        )}
        {!sale && plan.costPrice !== null ? <span className="tnum">{t("sl.buy")}: {money(plan.costPrice)}/{base}</span> : null}
        {!sale && plan.sellPrice !== null ? <span className="tnum">{t("sl.sell")}: {money(plan.sellPrice)}/{base}</span> : null}
        {!sale ? plan.conversions.filter((c) => c.price).map((c) => (
          <span key={c.unit} className="tnum">{unitName(c.unit)}: {money(c.price!)}</span>
        )) : null}
        {!sale && plan.byAmount ? <span className="text-mint-700 dark:text-mint-300">✓ {t("sl.byAmount")}</span> : null}
        {plan.newPack ? <span className="text-indigo-600 dark:text-indigo-300">＋ {t("sl.packAdded", { u: unitName(plan.newPack) })}</span> : null}
      </div>
      {!compact && plan.warnings.length ? (
        <ul className="mt-1 space-y-0.5 text-[10.5px] font-extrabold text-amber-700 dark:text-amber-300">
          {plan.warnings.map((w) => <li key={w}>• {t(w, { u: unitName(plan.parse.unit ?? plan.lineUnit) })}</li>)}
        </ul>
      ) : null}
      {!p && choices.length && !sale ? (
        <button onClick={() => onPick?.(choices[0].product.id)} className="mt-1 text-[10.5px] font-extrabold text-brand-700 underline-offset-2 hover:underline dark:text-brand-300">
          {t("sl.didYouMean", { name: choices[0].product.name })}
        </button>
      ) : null}
    </div>
  );
}

/** The box with its input, previews and add button. */
export function SmartLineBox({ context, products, onAdd, multi, className, autoFocus, addLabel, fixedPick }: {
  context: SmartContext;
  products: Product[];
  /** the screen applies the lines (creates products, adds lines, fills the form) */
  onAdd: (plans: SmartPlan[]) => void;
  multi?: boolean;
  className?: string;
  autoFocus?: boolean;
  addLabel?: string;
  /** the product every line is about (editing a product) */
  fixedPick?: string;
}) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const [picks, setPicks] = useState<Record<number, string | "new">>({});
  const [ai, setAi] = useState<Record<number, SmartParse>>({});
  const [busy, setBusy] = useState(false);
  const [aiError, setAiError] = useState("");
  const [help, setHelp] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const lines = useMemo(() => (multi ? splitLines(text) : text.trim() ? [text.trim()] : []), [text, multi]);
  const plans = useMemo(
    () => lines.map((l, k) => planLine(ai[k]?.raw === l ? ai[k] : parseLine(l), context, products, picks[k] ?? fixedPick)),
    [lines, ai, picks, context, products, fixedPick],
  );
  const ready = plans.length > 0 && plans.every((p) => p.ok);
  const unsure = plans.some((p) => !p.ok || p.warnings.some((w) => w === "sl.noName" || w === "sl.noCost" || w === "sl.notFound"));

  const add = () => {
    if (!ready) return;
    onAdd(plans);
    setText(""); setPicks({}); setAi({}); setAiError("");
    requestAnimationFrame(() => ref.current?.focus());
  };
  const readWithAi = async () => {
    setBusy(true); setAiError("");
    try {
      const read: Record<number, SmartParse> = {};
      for (const [k, l] of lines.entries()) read[k] = await parseLineAI(l, context);
      setAi(read);
    } catch (e) {
      setAiError(t(`sl.ai.${e instanceof AiError ? e.kind : "other"}`));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={cx("rounded-2xl border border-indigo-300/70 bg-gradient-to-br from-indigo-50/80 to-mint-50/50 p-2.5 dark:border-indigo-400/25 dark:from-indigo-500/[0.08] dark:to-mint-500/[0.04]", className)}>
      <div className="mb-1.5 flex items-center gap-1.5">
        <span className="grid size-7 place-items-center rounded-lg bg-gradient-to-br from-indigo-600 to-mint-500 text-white"><Icon name="sparkle" size={14} /></span>
        <span className="text-[12px] font-extrabold text-ink-800 dark:text-ink-100">{t("sl.title")}</span>
        <span className="hidden text-[10.5px] font-bold text-ink-400 sm:inline">{t(multi ? "sl.subMulti" : "sl.sub")}</span>
        <button onClick={() => setHelp((v) => !v)} className="ms-auto rounded-lg px-2 py-0.5 text-[10.5px] font-extrabold text-indigo-700 hover:bg-indigo-100 dark:text-indigo-300 dark:hover:bg-indigo-500/15">
          {t("sl.examples")}
        </button>
      </div>
      {help ? (
        <div className="mb-1.5 space-y-1">
          {EXAMPLES[context].map((x) => (
            <button key={x} onClick={() => { setText(x); setHelp(false); requestAnimationFrame(() => ref.current?.focus()); }}
              className="block w-full rounded-lg bg-white/80 px-2 py-1 text-start text-[11px] font-bold text-ink-600 hover:bg-white dark:bg-ink-900/60 dark:text-ink-200">
              {x}
            </button>
          ))}
        </div>
      ) : null}
      <div className="flex items-start gap-1.5">
        <textarea
          ref={ref}
          value={text}
          rows={multi ? Math.min(4, Math.max(1, text.split("\n").length)) : 1}
          autoFocus={autoFocus}
          onChange={(e) => { setText(multi ? e.target.value : e.target.value.replace(/\n/g, " ")); setAi({}); setPicks({}); }}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); add(); } }}
          placeholder={t(`sl.ph.${context}`)}
          className="min-h-11 min-w-0 flex-1 resize-none rounded-xl border border-indigo-200 bg-white px-3 py-2.5 text-[13.5px] font-bold leading-6 text-ink-900 outline-none transition focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/15 dark:border-white/10 dark:bg-ink-900 dark:text-white"
        />
        <Button size="md" icon="plus" onClick={add} disabled={!ready}>{addLabel ?? t("common.add")}</Button>
      </div>
      {plans.length ? (
        <div className="mt-1.5 space-y-1.5">
          {plans.map((plan, k) => (
            <SmartPreview key={k} plan={plan} products={products} onPick={(pick) => setPicks((v) => ({ ...v, [k]: pick }))} />
          ))}
        </div>
      ) : null}
      {unsure && text.trim() ? (
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          {aiConfigured() ? (
            <Button size="xs" variant="outline" icon="sparkle" loading={busy} onClick={readWithAi}>{t("sl.aiRead")}</Button>
          ) : (
            <span className="text-[10.5px] font-bold text-ink-400">{t("sl.aiOff")}</span>
          )}
          {aiError ? <span className="text-[10.5px] font-extrabold text-rose-600">{aiError}</span> : null}
        </div>
      ) : null}
      {multi && plans.length > 1 ? <p className="mt-1 text-[10px] font-bold text-ink-400">{t("sl.multiHint", { n: plans.length })}</p> : null}
    </div>
  );
}
