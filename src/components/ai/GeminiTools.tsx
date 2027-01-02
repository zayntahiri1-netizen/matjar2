"use client";
/**
 * The AI center's tools that use Gemini: ask the shop, the written report, debt reminders, the ad
 * writer, a product or an expense from a photo, and auto departments. The writing tools also work
 * without Gemini, with texts written on the device.
 */
import React, { useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { uid, useStore } from "@/lib/store";
import { Badge, Button, Field, Input, Select, Textarea, cx } from "@/components/ui";
import type { Product, Snapshot } from "@/lib/types";
import { aiConfigured, askJson, askText, type ChatTurn } from "@/lib/ai/gemini";
import * as I from "@/lib/ai/insights";
import { DEPARTMENT_GUESSES, guessDepartment, matchDepartment } from "@/lib/ai/guess";
import { isRealDepartment } from "@/lib/departments";
import { sellFromMargin } from "@/lib/cart";
import { round2 } from "@/lib/money";
import { AiErrorLine, Choice, CopyButton, Empty, Note, PhotoPick, Row, WaButton, daysLabel, useAiCall } from "./kit";

type P = { v: Snapshot };
const LANG_NAME: Record<string, string> = { ar: "العربية الفصحى المبسطة", fr: "le français", en: "English" };
/** Gemini answers in plain text: the few Markdown marks it may still use are taken off. */
const plain = (s: string) => s.replace(/\*\*(.+?)\*\*/g, "$1").replace(/^#{1,6}\s*/gm, "").replace(/^\s*[-*]\s+/gm, "• ").trim();

function NeedSetup() {
  const { t } = useI18n();
  return (
    <div className="space-y-2 rounded-2xl bg-amber-50 p-3 text-[12.5px] font-bold text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
      <p>{t("ai.needSetup")}</p>
      <a href="/settings" className="inline-block rounded-lg bg-amber-500 px-3 py-1.5 text-[12px] font-extrabold text-white">{t("ai.openSettings")}</a>
    </div>
  );
}

/* ───────────────────────── 1. ask the shop ───────────────────────── */

export function AskTool({ v }: P) {
  const { t, lang } = useI18n();
  const f = useMemo(() => I.facts(v), [v]);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [q, setQ] = useState("");
  const { busy, error, run } = useAiCall();
  if (!aiConfigured()) return <NeedSetup />;
  const ask = async (question: string) => {
    const text = question.trim();
    if (!text || busy) return;
    setQ("");
    const history = turns.slice(-6);
    setTurns((x) => [...x, { role: "user", text }]);
    const answer = await run(() => askText({
      system: `You are the assistant of a shop in Morocco inside the "Tahiro" point of sale. Answer the owner from the shop's data only (JSON below).
Answer in the language of the question (${LANG_NAME[lang] ?? "Arabic"} by default), in short clear sentences for a beginner, with the figures and the currency ${f.currency}.
If the data does not say, say so plainly and tell where to look in the app (Sales, Stock, Debts ledger, Reports, AI center). Never invent figures. No Markdown.`,
      history,
      prompt: `${text}\n\n[SHOP DATA, last ${f.days} days]\n${JSON.stringify(f)}`,
      temperature: 0.3,
    }));
    if (answer) setTurns((x) => [...x, { role: "model", text: plain(answer) }]);
  };
  return (
    <div className="space-y-3">
      {turns.length ? (
        <div className="space-y-2">
          {turns.map((m, k) => (
            <div key={k} className={cx("max-w-[92%] whitespace-pre-line rounded-2xl px-3 py-2 text-[13px] font-bold leading-6",
              m.role === "user" ? "ms-auto bg-indigo-600 text-white" : "bg-ink-50 text-ink-800 dark:bg-white/[0.05] dark:text-ink-100")}>
              {m.text}
            </div>
          ))}
          {busy ? <div className="w-24 animate-pulse rounded-2xl bg-ink-100 px-3 py-2 text-[12px] dark:bg-white/10">…</div> : null}
        </div>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {["ai.ask.q1", "ai.ask.q2", "ai.ask.q3", "ai.ask.q4"].map((k) => (
            <button key={k} onClick={() => ask(t(k))} className="rounded-xl border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-start text-[11.5px] font-extrabold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-400/25 dark:bg-indigo-500/10 dark:text-indigo-300">
              {t(k)}
            </button>
          ))}
        </div>
      )}
      <AiErrorLine text={error} />
      <div className="flex items-end gap-1.5">
        <Textarea value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("ai.ask.ph")} rows={2}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); ask(q); } }} className="min-h-12 flex-1" />
        <Button icon="send" loading={busy} onClick={() => ask(q)}>{t("ai.ask.send")}</Button>
      </div>
      <div className="flex items-center justify-between gap-2">
        <Note icon="shield">{t("ai.privacy")}</Note>
        {turns.length ? <Button size="xs" variant="ghost" onClick={() => setTurns([])}>{t("ai.ask.new")}</Button> : null}
      </div>
    </div>
  );
}

/* ───────────────────────── 2. the written report ───────────────────────── */

/** The report written on the device, from the same figures Gemini would get. */
export function localReport(f: I.Facts, lang: string, money: (x: number) => string): string {
  const names = (a: { name: string }[], n = 3) => a.slice(0, n).map((x) => x.name).join("، ");
  const growth = f.growthPct === null ? "" : lang === "ar" ? ` (${f.growthPct > 0 ? "+" : ""}${f.growthPct}% عن الفترة السابقة)` : ` (${f.growthPct > 0 ? "+" : ""}${f.growthPct}%)`;
  const late = f.debtors.filter((d) => d.risk !== "low");
  if (lang === "fr" || lang === "en") {
    const fr = lang === "fr";
    const L = [
      `📊 ${fr ? `Les ${f.days} derniers jours à « ${f.shop} »` : `The last ${f.days} days at “${f.shop}”`}`,
      `• ${fr ? "Ventes" : "Sales"} ${money(f.revenue)}${growth}, ${fr ? "marge" : "profit"} ${money(f.profit)}, ${f.invoices} ${fr ? "factures" : "invoices"} (${fr ? "moyenne" : "average"} ${money(f.avgBasket)}).`,
      `• ${fr ? "Espèces" : "Cash"} ${money(f.cash)} · ${fr ? "carte" : "card"} ${money(f.card)} · ${fr ? "crédit" : "credit"} ${money(f.credit)}.`,
      `• ${fr ? "Achats" : "Purchases"} ${money(f.purchases)} · ${fr ? "dépenses" : "expenses"} ${money(f.expenses)}.`,
      f.topProducts.length ? `• ${fr ? "Meilleures ventes" : "Best sellers"} : ${names(f.topProducts).replace(/،/g, ",")}.` : "",
      `⚠️ ${fr ? "À surveiller" : "To watch"}`,
      f.runningOut.length ? `• ${fr ? "Bientôt épuisés" : "Running out"} : ${names(f.runningOut, 5).replace(/،/g, ",")}.` : "",
      f.customerDebt > 0 ? `• ${fr ? "Dettes clients" : "Customer debts"} ${money(f.customerDebt)}${late.length ? ` · ${late.length} ${fr ? "à relancer" : "to remind"}` : ""}.` : "",
      f.sleeping.length ? `• ${fr ? "Stock dormant" : "Sleeping stock"} : ${names(f.sleeping).replace(/،/g, ",")}.` : "",
      f.warnings ? `• ${f.warnings} ${fr ? "constats dans le détecteur d'erreurs" : "findings in the mistake finder"}.` : "",
      `✅ ${fr ? "Cette semaine" : "This week"}`,
      f.runningOut.length ? `1. ${fr ? "Achetez ce qui va manquer (Plan d'achat)." : "Buy what is running out (Buying plan)."}` : "",
      late.length ? `2. ${fr ? "Relancez les clients en retard (Rappels de dettes)." : "Remind late customers (Debt reminders)."}` : "",
      f.sleeping.length ? `3. ${fr ? "Faites bouger le stock dormant avec une petite remise." : "Move sleeping stock with a small discount."}` : "",
      `${fr ? "Santé de la boutique" : "Shop health"} : ${f.health}/100.`,
    ];
    return L.filter(Boolean).join("\n");
  }
  const L = [
    `📊 ${f.days === 1 ? "اليوم" : `آخر ${daysLabel(f.days, "ar")}`} في «${f.shop}»`,
    `• المبيعات ${money(f.revenue)}${growth}، والربح ${money(f.profit)}. الفواتير: ${f.invoices}، بمتوسط ${money(f.avgBasket)}.`,
    `• نقدًا ${money(f.cash)} · بالبطاقة ${money(f.card)} · بالدين ${money(f.credit)}.`,
    `• المشتريات ${money(f.purchases)} · المصاريف ${money(f.expenses)}.`,
    f.topProducts.length ? `• الأكثر بيعًا: ${names(f.topProducts)}.` : "",
    f.mostProfitable.length ? `• الأكثر ربحًا: ${names(f.mostProfitable)}.` : "",
    "⚠️ ما يحتاج انتباهك",
    f.runningOut.length ? `• يقترب من النفاد: ${names(f.runningOut, 5)}.` : "• لا شيء ينفد قريبًا.",
    f.customerDebt > 0 ? `• ديون الزبائن ${money(f.customerDebt)}${f.debtors[0] ? `، أكبرها عند ${f.debtors[0].name} (${money(f.debtors[0].balance)})` : ""}.` : "",
    f.sleeping.length ? `• مخزون راكد: ${names(f.sleeping)}.` : "",
    f.warnings ? `• ملاحظات في كاشف الأخطاء: ${f.warnings}.` : "",
    "✅ ماذا تفعل هذا الأسبوع",
    f.runningOut.length ? "1. اشترِ ما يقترب من النفاد (خطة الشراء)." : "",
    late.length ? `2. ذكّر الزبائن المتأخرين (رسائل التذكير): ${late.length}.` : "",
    f.sleeping.length ? "3. حرّك المخزون الراكد بتخفيض صغير." : "",
    `صحة المحل: ${f.health}/100.`,
  ];
  return L.filter(Boolean).join("\n");
}

export function ReportTool({ v }: P) {
  const { t, lang, money } = useI18n();
  const [days, setDays] = useState(7);
  const f = useMemo(() => I.facts(v, days), [v, days]);
  const [text, setText] = useState("");
  const { busy, error, run } = useAiCall();
  const ai = aiConfigured();
  const local = useMemo(() => localReport(f, lang, money), [f, lang, money]);
  const write = async () => {
    const out = await run(() => askText({
      prompt: `Write a short report (8 to 14 lines) for the owner of the shop "${f.shop}" in Morocco about the last ${f.days} days, in ${LANG_NAME[lang] ?? "Arabic"}.
Three parts with a short title each: what happened (main figures and the comparison), what needs attention (running out, debts, sleeping stock, findings), what to do this week (three practical steps).
Use the data only, currency ${f.currency}, plain text (no Markdown), short sentences for a beginner.
DATA: ${JSON.stringify(f)}`,
      temperature: 0.4,
    }));
    if (out) setText(plain(out));
  };
  const shown = text || (ai ? "" : local);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Choice value={days} onChange={(d) => { setDays(d); setText(""); }} options={[1, 7, 30].map((d) => ({ value: d, label: d === 1 ? t("common.today") : daysLabel(d, lang) }))} />
        {ai ? <Button size="sm" icon="sparkle" loading={busy} onClick={write} className="ms-auto">{t("ai.report.make")}</Button> : null}
      </div>
      <AiErrorLine text={error} />
      {shown ? (
        <>
          <div className="whitespace-pre-line rounded-2xl border border-ink-100 bg-white p-3 text-[13px] font-bold leading-7 dark:border-white/[0.07] dark:bg-ink-900">{shown}</div>
          <div className="flex gap-1.5"><CopyButton text={shown} size="sm" /><WaButton text={shown} size="sm" /></div>
        </>
      ) : ai ? <p className="text-[12px] font-bold text-ink-500">{t("ai.s.report")}</p> : null}
      {ai ? <Note icon="shield">{t("ai.privacy")}</Note> : <Note>{t("ai.localNote")}</Note>}
    </div>
  );
}

/* ───────────────────────── 3. debt reminders ───────────────────────── */

export function DebtTool({ v }: P) {
  const { t, money } = useI18n();
  const rows = useMemo(() => I.creditRisk(v), [v]);
  const [tone, setTone] = useState<I.Tone>("formal");
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState("");
  const { error, run } = useAiCall();
  if (!rows.length) return <Empty text={t("ai.debt.none")} />;
  const textOf = (id: string, name: string, balance: number) =>
    edits[`${tone}:${id}`] ?? I.debtText({ name, amount: money(balance), shop: v.shop.name, tone });
  const rewrite = async (id: string, name: string, balance: number) => {
    setBusyId(id);
    const out = await run(() => askText({
      prompt: `Rewrite this debt reminder from a shop in Morocco to its customer, ${tone === "darija" ? "in Moroccan Darija (Arabic letters)" : tone === "fr" ? "in French" : "in simple Modern Standard Arabic"}.
Polite, warm, two or three lines, no threat, keep the name, the amount and the shop. Return the message only.
Customer: ${name}. Amount: ${money(balance)}. Shop: ${v.shop.name}.
Message: ${textOf(id, name, balance)}`,
      temperature: 0.7,
    }));
    setBusyId("");
    if (out) setEdits((e) => ({ ...e, [`${tone}:${id}`]: plain(out) }));
  };
  return (
    <div className="space-y-3">
      <Choice value={tone} onChange={setTone} options={(["formal", "darija", "fr"] as const).map((x) => ({ value: x, label: t(`ai.tone.${x}`) }))} />
      <AiErrorLine text={error} />
      {rows.map((r) => {
        const msg = textOf(r.customer.id, r.customer.name, r.balance);
        return (
          <Row key={r.customer.id} tone={r.level === "high" ? "rose" : r.level === "mid" ? "amber" : "mint"} title={r.customer.name}
            end={<>{money(r.balance)}<span className="block"><Badge tone={r.level === "high" ? "rose" : r.level === "mid" ? "amber" : "mint"}>{t(`ai.risk.${r.level}`)}</Badge></span></>}>
            <Textarea value={msg} rows={3} className="mt-2 text-[12px]"
              onChange={(e) => setEdits((x) => ({ ...x, [`${tone}:${r.customer.id}`]: e.target.value }))} />
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              <WaButton phone={r.customer.phone} text={msg} needPhone />
              <CopyButton text={msg} />
              {aiConfigured() ? <Button size="xs" variant="outline" icon="sparkle" loading={busyId === r.customer.id} onClick={() => rewrite(r.customer.id, r.customer.name, r.balance)}>{t("ai.rewrite")}</Button> : null}
            </div>
          </Row>
        );
      })}
    </div>
  );
}

/* ───────────────────────── 4. the ad writer ───────────────────────── */

export function PromoTool({ v }: P) {
  const { t, money } = useI18n();
  const [kind, setKind] = useState<"offer" | "new" | "clearance">("offer");
  const [tone, setTone] = useState<I.Tone>("formal");
  const [text, setText] = useState("");
  const { busy, error, run } = useAiCall();
  const options = useMemo(() => {
    if (kind === "clearance") return I.deadStockRows(v, 45).rows.slice(0, 8).map((r) => r.product);
    if (kind === "new") return [...v.products].filter((p) => p.active && p.stock > 0).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)).slice(0, 8);
    return I.abc(v).rows.slice(0, 8).map((r) => r.product);
  }, [v, kind]);
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const chosen = options.filter((p, k) => picked[p.id] ?? k < 3);
  const items = chosen.map((p) => ({ name: p.name, price: money(p.sellPrice) }));
  const write = async () => {
    if (!items.length) return;
    if (!aiConfigured()) { setText(I.promoText({ shop: v.shop.name, items, tone, kind })); return; }
    const out = await run(() => askText({
      prompt: `Write a short WhatsApp/Facebook post for the shop "${v.shop.name}" in Morocco, ${tone === "darija" ? "in Moroccan Darija (Arabic letters)" : tone === "fr" ? "in French" : "in simple Modern Standard Arabic"}.
Kind: ${kind === "offer" ? "special offer" : kind === "new" ? "new goods arrived" : "clearance at small prices"}.
Products and prices: ${items.map((x) => `${x.name} — ${x.price}`).join("; ")}.
3 to 6 lines, a few emoji, an invitation to come. Never invent prices or discounts that are not given. Return the post only.`,
      temperature: 0.8,
    }));
    if (out) setText(plain(out));
  };
  return (
    <div className="space-y-3">
      <Choice value={kind} onChange={(k) => { setKind(k); setPicked({}); setText(""); }} options={(["offer", "new", "clearance"] as const).map((x) => ({ value: x, label: t(`ai.promo.${x}`) }))} />
      <Choice value={tone} onChange={setTone} options={(["formal", "darija", "fr"] as const).map((x) => ({ value: x, label: t(`ai.tone.${x}`) }))} />
      <div>
        <p className="mb-1 text-[11px] font-extrabold text-ink-400">{t("ai.promo.pick", { n: chosen.length })}</p>
        <div className="flex flex-wrap gap-1.5">
          {options.map((p, k) => {
            const on = picked[p.id] ?? k < 3;
            return (
              <button key={p.id} onClick={() => setPicked((x) => ({ ...x, [p.id]: !on }))}
                className={cx("rounded-lg border px-2 py-1 text-[11px] font-extrabold transition", on ? "border-mint-500 bg-mint-500 text-white" : "border-ink-200 bg-white text-ink-600 dark:border-white/10 dark:bg-ink-900 dark:text-ink-200")}>
                {p.name} · {money(p.sellPrice)}
              </button>
            );
          })}
        </div>
      </div>
      <Button icon="sparkle" loading={busy} onClick={write} disabled={!items.length}>{t("ai.write")}</Button>
      <AiErrorLine text={error} />
      {text ? (
        <>
          <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={6} className="text-[13px]" />
          <div className="flex gap-1.5"><CopyButton text={text} size="sm" /><WaButton text={text} size="sm" /></div>
        </>
      ) : null}
      {!aiConfigured() ? <Note>{t("ai.localNote")}</Note> : null}
    </div>
  );
}

/* ───────────────────────── 5. a product from a photo ───────────────────────── */

const PHOTO_UNITS = ["piece", "kg", "g", "l", "ml", "pack", "box", "carton", "bottle", "bag"];

export function PhotoProductTool({ v }: P) {
  const { t, unitName } = useI18n();
  const { upsert, notify, isOwner, can } = useStore();
  const [image, setImage] = useState<Blob | null>(null);
  const [form, setForm] = useState<{ name: string; unit: string; cat: string; newCat: string; sell: string; cost: string; barcode: string } | null>(null);
  const { busy, error, run } = useAiCall();
  if (!aiConfigured()) return <NeedSetup />;
  const departments = v.categories.filter((c) => isRealDepartment(c.id));
  const read = async () => {
    if (!image) return;
    const r = await run(() => askJson<{ name?: string; brand?: string; size?: string; unit?: string; category?: string; barcode?: string }>({
      prompt: `A photo of an item sold in a shop in Morocco. Identify it.
name = the item's name as a shopkeeper writes it (Arabic if usual, or as printed), with its brand and size ("حليب جودة 1 لتر").
unit = how it is usually sold, one of: ${PHOTO_UNITS.join(", ")}. category = its department in Arabic; choose among: ${departments.map((d) => d.name).join("، ") || "none yet"}, or give a short new one.
barcode = only if printed and readable. Never invent.`,
      images: [image],
      schema: (S) => S.object({
        properties: { name: S.string(), brand: S.string(), size: S.string(), unit: S.string(), category: S.string(), barcode: S.string() },
        optionalProperties: ["brand", "size", "unit", "category", "barcode"],
      }),
    }));
    if (!r) return;
    const dept = r.category ? matchDepartment(r.category, departments) : null;
    setForm({
      name: String(r.name ?? "").trim(), unit: PHOTO_UNITS.includes(String(r.unit)) ? String(r.unit) : "piece",
      cat: dept?.id ?? "", newCat: dept ? "" : String(r.category ?? "").trim(), sell: "", cost: "", barcode: /^\d{8,14}$/.test(String(r.barcode ?? "")) ? String(r.barcode) : "",
    });
  };
  const add = () => {
    if (!form?.name.trim()) return;
    const at = new Date().toISOString();
    let categoryId: string | null = form.cat || null;
    if (!categoryId && form.newCat) {
      const g = guessDepartment(form.newCat) ?? DEPARTMENT_GUESSES[0];
      categoryId = uid("cat");
      upsert("categories", { id: categoryId, name: form.newCat, emoji: g.emoji, color: g.color }, `قسم جديد: ${form.newCat}`);
    }
    const cost = Number(form.cost) || 0;
    const sell = Number(form.sell) || (cost > 0 ? sellFromMargin(cost, v.shop.defaultMargin || 15) : 0);
    upsert("products", {
      id: uid("prd"), name: form.name.trim(), code: null, barcode: form.barcode || null, sku: null, categoryId, baseUnit: form.unit, conversions: [],
      stock: 0, purchasedQty: 0, costPrice: cost, sellPrice: round2(sell), wholesalePrice: round2(sell * 0.9), minStock: 5,
      trackExpiry: false, expiryDate: null, trackSerial: false, serials: [], variants: [], emoji: "📦", color: "#0ea5a4", active: true, updatedAt: at,
    } as unknown as Record<string, unknown>, `منتج جديد من صورة: ${form.name}`);
    notify(t("ai.photo.added", { name: form.name }));
    setForm(null);
    setImage(null);
  };
  const mayEdit = isOwner || can("canManageStock");
  return (
    <div className="space-y-3">
      <PhotoPick image={image} onImage={(b) => { setImage(b); setForm(null); }} />
      {image && !form ? <Button block icon="sparkle" loading={busy} onClick={read}>{t("ai.photo.read")}</Button> : null}
      <AiErrorLine text={error} />
      {form ? (
        <div className="space-y-2 rounded-2xl border border-ink-100 p-3 dark:border-white/[0.07]">
          <Field label={t("inv.name")}><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label={t("ai.photo.unit")}>
              <Select value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })}>
                {PHOTO_UNITS.map((u) => <option key={u} value={u}>{unitName(u)}</option>)}
              </Select>
            </Field>
            <Field label={t("inv.category")}>
              <Select value={form.cat || (form.newCat ? "__new" : "")} onChange={(e) => setForm({ ...form, cat: e.target.value === "__new" ? "" : e.target.value, newCat: e.target.value === "__new" ? form.newCat : "" })}>
                <option value="">{t("common.none")}</option>
                {departments.map((d) => <option key={d.id} value={d.id}>{d.emoji} {d.name}</option>)}
                {form.newCat ? <option value="__new">＋ {t("ai.cat.new", { name: form.newCat })}</option> : null}
              </Select>
            </Field>
            <Field label={t("inv.cost")}><Input value={form.cost} inputMode="decimal" onChange={(e) => setForm({ ...form, cost: e.target.value.replace(/[^\d.]/g, "") })} className="tnum" /></Field>
            <Field label={t("inv.sell")}><Input value={form.sell} inputMode="decimal" onChange={(e) => setForm({ ...form, sell: e.target.value.replace(/[^\d.]/g, "") })} className="tnum" /></Field>
          </div>
          {form.barcode ? <p className="tnum text-[11px] font-bold text-ink-500">{t("inv.barcode")}: {form.barcode}</p> : null}
          <Button block icon="plus" onClick={add} disabled={!mayEdit || !form.name.trim()}>{t("ai.photo.add")}</Button>
        </div>
      ) : null}
      <Note icon="shield">{t("ai.s.photoProduct")}</Note>
    </div>
  );
}

/* ───────────────────────── 6. an expense from a photo ───────────────────────── */

const EXPENSE_KINDS = ["rent", "salary", "electricity", "transport", "maintenance", "other"] as const;

export function PhotoExpenseTool({ v }: P) {
  const { t, money } = useI18n();
  const { recordExpense, notify, isOwner, can } = useStore();
  const [image, setImage] = useState<Blob | null>(null);
  const [form, setForm] = useState<{ amount: string; category: string; method: "cash" | "bank"; note: string } | null>(null);
  const { busy, error, run } = useAiCall();
  if (!aiConfigured()) return <NeedSetup />;
  const read = async () => {
    if (!image) return;
    const r = await run(() => askJson<{ amount?: number; date?: string; vendor?: string; category?: string; note?: string }>({
      prompt: `A photo of a bill or receipt paid by a shop in Morocco (electricity, water, rent, transport, repairs…).
amount = the amount to pay (TTC, net à payer). date = YYYY-MM-DD. vendor = who issued it.
category = one of: ${EXPENSE_KINDS.join(", ")} (water and electricity = electricity). note = a few words. Never invent.`,
      images: [image],
      schema: (S) => S.object({
        properties: { amount: S.number(), date: S.string(), vendor: S.string(), category: S.string(), note: S.string() },
        optionalProperties: ["date", "vendor", "category", "note"],
      }),
    }));
    if (!r) return;
    setForm({
      amount: r.amount && r.amount > 0 ? String(round2(r.amount)) : "",
      category: EXPENSE_KINDS.includes(r.category as (typeof EXPENSE_KINDS)[number]) ? String(r.category) : "other",
      method: "cash",
      note: [r.vendor, r.note, r.date].filter(Boolean).join(" · "),
    });
  };
  const save = () => {
    const amount = Number(form?.amount);
    if (!form || !(amount > 0)) return;
    recordExpense({ category: form.category, amount, method: form.method, note: form.note || undefined });
    notify(t("ai.expense.saved", { x: money(amount) }));
    setForm(null);
    setImage(null);
  };
  const may = isOwner || can("canExpense");
  return (
    <div className="space-y-3">
      <PhotoPick image={image} onImage={(b) => { setImage(b); setForm(null); }} />
      {image && !form ? <Button block icon="sparkle" loading={busy} onClick={read}>{t("ai.photo.read")}</Button> : null}
      <AiErrorLine text={error} />
      {form ? (
        <div className="space-y-2 rounded-2xl border border-ink-100 p-3 dark:border-white/[0.07]">
          <div className="grid grid-cols-2 gap-2">
            <Field label={t("common.amount")}><Input value={form.amount} inputMode="decimal" onChange={(e) => setForm({ ...form, amount: e.target.value.replace(/[^\d.]/g, "") })} className="tnum text-lg font-extrabold" /></Field>
            <Field label={t("exp.category")}>
              <Select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                {EXPENSE_KINDS.map((k) => <option key={k} value={k}>{t(k === "maintenance" ? "exp.other" : `exp.${k}`)}{k === "maintenance" ? " 🔧" : ""}</option>)}
              </Select>
            </Field>
          </div>
          <Choice value={form.method} onChange={(m) => setForm({ ...form, method: m })} options={[{ value: "cash", label: t("pos.cash") }, { value: "bank", label: t("led.bank") }]} />
          <Field label={t("pos.note")}><Input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></Field>
          <Button block icon="check" onClick={save} disabled={!may || !(Number(form.amount) > 0)}>{t("ai.expense.save")}</Button>
        </div>
      ) : null}
      <Note icon="shield">{t("ai.s.photoExpense")}</Note>
    </div>
  );
}

/* ───────────────────────── 7. auto departments ───────────────────────── */

type Plan = { product: Product; choice: string };

export function CategorizeTool({ v }: P) {
  const { t } = useI18n();
  const { upsert, moveToCategory, notify, isOwner, can } = useStore();
  const departments = v.categories.filter((c) => isRealDepartment(c.id));
  const homeless = useMemo(() => v.products.filter((p) => p.active && (!p.categoryId || !v.categories.some((c) => c.id === p.categoryId))), [v]);
  // a choice is a department id, "new:<name>" for one to create, or "" to leave it
  const first = useMemo<Plan[]>(() => homeless.map((p) => {
    const g = guessDepartment(p.name);
    const mine = g ? matchDepartment(g.name, departments) : null;
    return { product: p, choice: mine ? mine.id : g ? `new:${g.name}` : "" };
  }), [homeless, departments]);
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const list = plans ?? first;
  const { busy, error, run } = useAiCall();
  const may = isOwner || can("canManageStock");
  if (!homeless.length) return <Empty text={t("ai.cat.none")} />;
  const improve = async () => {
    const r = await run(() => askJson<{ items: { id: string; department: string }[] }>({
      prompt: `Products of a shop in Morocco without a department. For each one choose a department among: ${departments.map((d) => d.name).join("، ") || "(none yet)"}.
If none fits, give a short new department name in Arabic (like "ألبان وأجبان", "مشروبات", "منظفات"). Keep the ids.
Products: ${JSON.stringify(list.slice(0, 120).map((x) => ({ id: x.product.id, name: x.product.name })))}`,
      schema: (S) => S.object({ properties: { items: S.array({ items: S.object({ properties: { id: S.string(), department: S.string() } }) }) } }),
    }));
    if (!r) return;
    const by = new Map(r.items.map((x) => [x.id, x.department]));
    setPlans(list.map((x) => {
      const d = by.get(x.product.id)?.trim();
      if (!d) return x;
      const mine = matchDepartment(d, departments);
      return { ...x, choice: mine ? mine.id : `new:${d}` };
    }));
  };
  const apply = () => {
    const made = new Map<string, string>();
    const groups = new Map<string, string[]>();
    for (const x of list) {
      if (!x.choice) continue;
      let id = x.choice;
      if (id.startsWith("new:")) {
        const name = id.slice(4);
        if (!made.has(name)) {
          const g = guessDepartment(name) ?? DEPARTMENT_GUESSES.find((d) => d.name === name);
          const nid = uid("cat");
          upsert("categories", { id: nid, name, emoji: g?.emoji ?? "📦", color: g?.color ?? "#0ea5a4" }, `قسم جديد بالتصنيف التلقائي: ${name}`);
          made.set(name, nid);
        }
        id = made.get(name)!;
      }
      groups.set(id, [...(groups.get(id) ?? []), x.product.id]);
    }
    let n = 0;
    for (const [id, ids] of groups) n += moveToCategory(ids, id, `التصنيف التلقائي: ${ids.length} منتج`);
    notify(t("ai.cat.done", { n }));
    setPlans([]);
  };
  const newNames = [...new Set(list.map((x) => x.choice).filter((c) => c.startsWith("new:")))];
  const ready = list.filter((x) => x.choice).length;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {aiConfigured() ? <Button size="sm" variant="outline" icon="sparkle" loading={busy} onClick={improve}>{t("ai.cat.ai")}</Button> : null}
        <Button size="sm" icon="check" className="ms-auto" disabled={!may || !ready} onClick={apply}>{t("ai.cat.applyAll", { n: ready })}</Button>
      </div>
      <AiErrorLine text={error} />
      <div className="space-y-1.5">
        {list.map((x, k) => (
          <div key={x.product.id} className="flex items-center gap-2 rounded-xl border border-ink-100 bg-white px-2.5 py-1.5 dark:border-white/[0.07] dark:bg-ink-900">
            <span className="min-w-0 flex-1 truncate text-[12.5px] font-extrabold">{x.product.emoji} {x.product.name}</span>
            <select value={x.choice} onChange={(e) => setPlans(list.map((y, j) => (j === k ? { ...y, choice: e.target.value } : y)))}
              className="h-8 max-w-48 rounded-lg border border-ink-200 bg-white px-1.5 text-[11.5px] font-extrabold outline-none dark:border-white/10 dark:bg-ink-900">
              <option value="">{t("ai.cat.skip")}</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.emoji} {d.name}</option>)}
              {newNames.map((c) => <option key={c} value={c}>＋ {c.slice(4)}</option>)}
              {DEPARTMENT_GUESSES.filter((g) => !newNames.includes(`new:${g.name}`) && !departments.some((d) => d.name === g.name)).map((g) => (
                <option key={g.name} value={`new:${g.name}`}>＋ {g.emoji} {g.name}</option>
              ))}
            </select>
          </div>
        ))}
      </div>
    </div>
  );
}
