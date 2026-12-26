"use client";

/**
 * Photograph a supplier's invoice → its lines in the purchase form.
 *
 *  1. photo   — the camera inside the app, or a picture already on the device
 *  2. reading — Gemini (Firebase AI Logic: accurate, the photo goes to Google) or this device
 *               (Tesseract: private, less accurate)
 *  3. review  — every line is linked to a product of the shop (or becomes a new open item),
 *               quantity, unit and price can be corrected; the sum is checked against the total
 *               printed on the invoice. Nothing is saved until the purchase itself is saved.
 */
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { useStore } from "@/lib/store";
import { unitForPrice, unitOptions } from "@/lib/cart";
import { allocate, decimalInput, round2, round6, sum2 } from "@/lib/money";
import { matchProduct, matchSupplier, type ScannedInvoice } from "@/lib/invoice";
import { cachedAiConfig, loadAiConfig } from "@/lib/ai-config";
import { unitSymbol } from "@/lib/units";
import { Badge, Button, Field, Icon, IconButton, Input, Modal, Select, cx } from "./ui";

export type ScanApplied = {
  supplierId: string | null;
  supplierRef: string | null;
  invoiceDate: string | null;
  discount: number;
  lines: { productId: string | null; name: string; qty: number; unit: string | null; unitPrice: number }[];
};

type Row = { key: string; read: string; productId: string | null; qty: string; unit: string | null; price: string };
type Step = "photo" | "reading" | "review";

const UNIT_WORDS: [RegExp, string][] = [
  [/^(kg|kgs|kilo|kilos|kilogramme?s?|كلغ|كيلو|كغ)$/i, "kg"],
  [/^(g|gr|grs|gramme?s?|غرام|غ)$/i, "g"],
  [/^(l|lt|ltr|litre?s?|لتر|ل)$/i, "l"],
  [/^(ml|millilitre?s?|مل)$/i, "ml"],
  [/^(bo[iî]te?s?|bte|box|boxes|علبة|علب)$/i, "box"],
  [/^(cartons?|ctn|cart|كرتون|كرطونة|كرتونة)$/i, "carton"],
  [/^(paquets?|pack|pqt|رزمة)$/i, "pack"],
  [/^(douzaines?|dz|دزينة)$/i, "dozen"],
  [/^(u|un|unit[ée]s?|pc|pcs|pce|pi[eè]ces?|قطعة|قطع|وحدة)$/i, "piece"],
];
/** The invoice adds VAT under lines that are before VAT (HT): their sum is the total before VAT. */
export function linesBeforeTax(inv: ScannedInvoice): boolean {
  if (!inv.tax) return false;
  const sum = sum2(inv.lines.map((l) => l.total));
  const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.05, b * 0.005);
  const d = inv.discount ?? 0;
  if (inv.subtotal) return near(sum, inv.subtotal) || near(round2(sum - d), inv.subtotal);
  if (inv.total) return near(round2(sum - d + inv.tax), inv.total);
  return true;
}

export const unitFromInvoice = (raw: string | null | undefined) => {
  const w = String(raw ?? "").trim();
  for (const [re, id] of UNIT_WORDS) if (re.test(w)) return id;
  return null;
};

/** At most 1600 px, JPEG: enough for the model to read, small enough to send over a phone line. */
async function shrink(image: Blob): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(image);
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    if (scale >= 1 && image.type === "image/jpeg" && image.size < 1_500_000) { bmp.close?.(); return image; }
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d")?.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close?.();
    return await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b ?? image), "image/jpeg", 0.85));
  } catch {
    return image;
  }
}

/** The camera inside the app (works in the browser, the Android app and the desktop program). */
function CameraShot({ onShot, onCancel }: { onShot: (b: Blob) => void; onCancel: () => void }) {
  const { t } = useI18n();
  const video = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let stopped = false;
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) { setError(t("scan.noCamera")); return; }
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 2560 }, height: { ideal: 1440 } }, audio: false });
        if (stopped) { s.getTracks().forEach((x) => x.stop()); return; }
        streamRef.current = s;
        if (video.current) { video.current.srcObject = s; await video.current.play().catch(() => undefined); }
        setReady(true);
      } catch {
        setError(t("scan.noCamera"));
      }
    })();
    return () => {
      stopped = true;
      streamRef.current?.getTracks().forEach((x) => x.stop());
    };
  }, [t]);
  const shoot = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    const IC = (window as unknown as { ImageCapture?: new (t: MediaStreamTrack) => { takePhoto: () => Promise<Blob> } }).ImageCapture;
    if (track && IC) {
      try { onShot(await new IC(track).takePhoto()); return; } catch { /* fall back to a video frame */ }
    }
    const v = video.current;
    if (!v || !v.videoWidth) return;
    const c = document.createElement("canvas");
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext("2d")?.drawImage(v, 0, 0);
    c.toBlob((b) => b && onShot(b), "image/jpeg", 0.92);
  };
  return (
    <div className="space-y-2">
      <div className="relative overflow-hidden rounded-2xl bg-ink-950">
        <video ref={video} playsInline muted className="aspect-[3/4] w-full object-cover sm:aspect-video" />
        {!ready && !error ? <span className="anim-spin absolute inset-0 m-auto block size-8 rounded-full border-2 border-mint-400 border-t-transparent" /> : null}
        <div className="pointer-events-none absolute inset-4 rounded-xl border-2 border-dashed border-white/40" />
      </div>
      {error ? <p className="rounded-xl bg-amber-50 p-2.5 text-[12px] font-extrabold text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">{error}</p> : null}
      <div className="flex gap-2">
        <Button variant="ghost" onClick={onCancel}>{t("common.cancel")}</Button>
        <Button className="flex-1" size="lg" icon="camera" disabled={!ready} onClick={() => void shoot()}>{t("scan.shoot")}</Button>
      </div>
      <p className="text-[11px] font-bold text-ink-400">{t("scan.tip")}</p>
    </div>
  );
}

export function InvoiceScan({ onClose, onApply }: { onClose: () => void; onApply: (r: ScanApplied) => void }) {
  const { t, money, num } = useI18n();
  const { snap, isOwner } = useStore();
  const [step, setStep] = useState<Step>("photo");
  const [camera, setCamera] = useState(false);
  const [image, setImage] = useState<Blob | null>(null);
  const preview = useMemo(() => (image ? URL.createObjectURL(image) : null), [image]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  const [method, setMethod] = useState<"ai" | "device">(() => (cachedAiConfig().appCheckKey ? "ai" : "device"));
  const [aiKey, setAiKey] = useState<string | null>(() => cachedAiConfig().appCheckKey);
  const [progress, setProgress] = useState<{ share: number; step: "load" | "read" | "ai" } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [inv, setInv] = useState<ScannedInvoice | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [supplierId, setSupplierId] = useState<string>("");
  const [invoiceNo, setInvoiceNo] = useState("");
  const [date, setDate] = useState("");
  const [discount, setDiscount] = useState("0");
  // VAT printed under lines that are before VAT (HT): added to the purchase prices when ticked
  const [tax, setTax] = useState("0");
  const [addTax, setAddTax] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let alive = true;
    void loadAiConfig().then((c) => { if (alive) { setAiKey(c.appCheckKey); if (!c.appCheckKey) setMethod("device"); } });
    return () => { alive = false; };
  }, []);

  if (!snap) return null;
  const products = snap.products.filter((p) => p.active);

  const toReview = (found: ScannedInvoice) => {
    setInv(found);
    const sup = matchSupplier(found.supplier, snap.suppliers);
    setSupplierId(sup?.id ?? "");
    setInvoiceNo(found.invoiceNo ?? "");
    setDate(found.date ?? "");
    setDiscount(found.discount ? String(found.discount) : "0");
    setTax(found.tax ? String(found.tax) : "0");
    setAddTax(Boolean(found.tax) && linesBeforeTax(found));
    setRows(found.lines.map((l, i) => {
      const p = matchProduct(l, products);
      const unit = p ? unitForPrice(p, l.unitPrice, unitFromInvoice(l.unit)) : null;
      return { key: `r${i}`, read: l.name, productId: p?.id ?? null, qty: String(l.qty), unit, price: String(round6(l.unitPrice)) };
    }));
    setStep("review");
  };

  const read = async () => {
    if (!image) return;
    setError(null);
    setStep("reading");
    try {
      if (method === "ai") {
        setProgress({ share: 0.3, step: "ai" });
        const { readInvoiceAI, InvoiceAiError } = await import("@/lib/invoice-ai");
        try {
          toReview(await readInvoiceAI(await shrink(image), aiKey));
        } catch (e) {
          const kind = e instanceof InvoiceAiError ? e.kind : "other";
          setError(t(`scan.err.${kind}`));
          setStep("photo");
        }
      } else {
        setProgress({ share: 0, step: "load" });
        const { readInvoiceOCR } = await import("@/lib/invoice-ocr");
        const r = await readInvoiceOCR(image, (share, s) => setProgress({ share, step: s }));
        if (!r.invoice.lines.length) { setError(t("scan.err.unreadable")); setStep("photo"); return; }
        toReview(r.invoice);
      }
    } catch {
      setError(t(navigator.onLine === false ? "scan.err.offline" : "scan.err.other"));
      setStep("photo");
    } finally {
      setProgress(null);
    }
  };

  const linesSum = sum2(rows.map((r) => round2(Number(r.qty || 0) * Number(r.price || 0))));
  const taxValue = addTax ? round2(Number(tax || 0)) : 0;
  const payable = round2(linesSum - Number(discount || 0) + taxValue);
  const printed = inv?.total ?? null;
  const diff = printed !== null ? round2(printed - payable) : null;
  const apply = () => {
    const kept = rows.filter((r) => Number(r.qty) > 0 && Number(r.price) >= 0);
    const totals = kept.map((r) => round2(Number(r.qty) * Number(r.price)));
    // the VAT is shared out over the lines in proportion to their amounts, to the cent
    const shares = taxValue > 0 && sum2(totals) > 0 ? allocate(taxValue, totals) : totals.map(() => 0);
    onApply({
      supplierId: supplierId || null, supplierRef: invoiceNo.trim() || null, invoiceDate: date || null, discount: round2(Number(discount || 0)),
      lines: kept.map((r, i) => ({
        productId: r.productId, name: r.read, qty: Number(r.qty), unit: r.unit,
        unitPrice: shares[i] ? round6((totals[i] + shares[i]) / Number(r.qty)) : round6(Number(r.price || 0)),
      })),
    });
  };

  return (
    <Modal open onClose={onClose} size="lg" icon="camera" title={t("scan.title")} sub={t("scan.sub")}
      footer={step === "review" ? (
        <>
          <Button variant="ghost" onClick={() => setStep("photo")}>{t("scan.again")}</Button>
          <Button icon="check" disabled={!rows.length} onClick={apply}>{t("scan.apply", { n: rows.length })} · {money(payable)}</Button>
        </>
      ) : undefined}>
      {step === "photo" ? (
        <div className="space-y-3">
          {camera ? (
            <CameraShot onShot={(b) => { setImage(b); setCamera(false); }} onCancel={() => setCamera(false)} />
          ) : (
            <>
              {preview ? (
                <div className="relative overflow-hidden rounded-2xl border border-ink-100 bg-ink-50 dark:border-white/10 dark:bg-white/5">
                  {/* eslint-disable-next-line @next/next/no-img-element -- a local photo (blob URL), not a site image */}
                  <img src={preview} alt={t("scan.photo")} className="max-h-72 w-full object-contain" />
                </div>
              ) : null}
              <div className="grid grid-cols-2 gap-2">
                <Button variant="outline" size="lg" icon="camera" onClick={() => setCamera(true)}>{preview ? t("scan.retake") : t("scan.camera")}</Button>
                <Button variant="outline" size="lg" icon="image" onClick={() => fileRef.current?.click()}>{t("scan.file")}</Button>
                <input ref={fileRef} type="file" accept="image/*" className="hidden"
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) setImage(f); e.target.value = ""; }} />
              </div>
            </>
          )}

          {!camera ? (
            <div className="space-y-2">
              <p className="text-xs font-extrabold text-ink-700 dark:text-ink-100">{t("scan.how")}</p>
              <MethodCard active={method === "ai"} onPick={() => setMethod("ai")} icon="sparkle" title={t("scan.ai")} sub={t("scan.aiSub")}
                badge={aiKey ? <Badge tone="mint" icon="check">{t("scan.ready")}</Badge> : <Badge tone="amber">{t("scan.needsSetup")}</Badge>} />
              <MethodCard active={method === "device"} onPick={() => setMethod("device")} icon="lock" title={t("scan.device")} sub={t("scan.deviceSub")} />
              {method === "ai" && !aiKey ? (
                <p className="rounded-xl bg-amber-50 p-2.5 text-[11.5px] font-bold text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
                  {isOwner ? t("scan.setupOwner") : t("scan.setupWorker")}
                </p>
              ) : null}
            </div>
          ) : null}
          {error ? <p role="alert" className="rounded-xl bg-rose-50 p-2.5 text-[12px] font-extrabold text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">{error}</p> : null}
          {!camera ? <Button block size="lg" icon="sparkle" disabled={!image || (method === "ai" && !aiKey)} onClick={() => void read()}>{t("scan.read")}</Button> : null}
        </div>
      ) : null}

      {step === "reading" ? (
        <div className="grid place-items-center gap-3 py-10 text-center">
          <span className="anim-spin block size-10 rounded-full border-[3px] border-brand-500 border-t-transparent" />
          <p className="text-sm font-extrabold">{t(progress?.step === "load" ? "scan.loading" : progress?.step === "ai" ? "scan.readingAi" : "scan.reading")}</p>
          {progress && progress.step !== "ai" ? <p className="tnum text-xs font-bold text-ink-400">{num(Math.round(progress.share * 100), 0)}%</p> : null}
        </div>
      ) : null}

      {step === "review" ? (
        <div className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-3">
            <Field label={t("pur.supplier")} hint={inv?.supplier ? `${t("scan.readAs")}: ${inv.supplier}` : undefined}>
              <Select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                <option value="">{t("common.none")}</option>
                {snap.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            </Field>
            <Field label={t("scan.invoiceNo")}><Input value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} /></Field>
            <Field label={t("scan.invoiceDate")}><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          </div>
          <ul className="divide-y divide-ink-100 rounded-2xl border border-ink-100 dark:divide-white/[0.06] dark:border-white/10">
            {rows.map((r) => {
              const p = r.productId ? snap.products.find((x) => x.id === r.productId) : undefined;
              const lineTotal = round2(Number(r.qty || 0) * Number(r.price || 0));
              const set = (patch: Partial<Row>) => setRows((rs) => rs.map((x) => (x.key === r.key ? { ...x, ...patch } : x)));
              return (
                <li key={r.key} className="space-y-1.5 p-2.5">
                  <div className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-[12px] font-bold text-ink-500 dark:text-ink-300" title={r.read}>{r.read}</span>
                    {p ? <Badge tone="mint" icon="check">{t("scan.matched")}</Badge> : <Badge tone="amber">{t("scan.newItem")}</Badge>}
                    <IconButton icon="x" label={t("common.delete")} variant="ghost" size={26} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))} />
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-[2fr_1fr_1fr_1fr_auto]">
                    <Select className="col-span-2 h-9 text-[12px] sm:col-span-1" value={r.productId ?? ""} aria-label={t("common.product")}
                      onChange={(e) => {
                        const id = e.target.value || null;
                        const np = id ? snap.products.find((x) => x.id === id) : undefined;
                        set({ productId: id, unit: np ? (r.unit && unitOptions(np).includes(r.unit) ? r.unit : np.baseUnit) : null });
                      }}>
                      <option value="">➕ {t("scan.newItemAs", { name: r.read.slice(0, 30) })}</option>
                      {products.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                    </Select>
                    <Input className="tnum h-9 text-[12px] font-extrabold" value={r.qty} inputMode="decimal" aria-label={t("pos.qty")} onChange={(e) => set({ qty: decimalInput(e.target.value) })} />
                    <Select className="h-9 text-[12px]" value={r.unit ?? ""} disabled={!p} aria-label={t("pos.unit")} onChange={(e) => set({ unit: e.target.value })}>
                      {p ? unitOptions(p).map((u) => <option key={u} value={u}>{unitSymbol(u)}</option>) : <option value="">{unitSymbol("piece")}</option>}
                    </Select>
                    <Input className="tnum h-9 text-[12px] font-extrabold" value={r.price} inputMode="decimal" aria-label={t("pos.price")} onChange={(e) => set({ price: decimalInput(e.target.value) })} />
                    <span className="tnum self-center text-end text-[12.5px] font-extrabold">{money(lineTotal)}</span>
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="grid grid-cols-2 gap-2">
            <Field label={t("pos.discount")}><Input value={discount} inputMode="decimal" onChange={(e) => setDiscount(decimalInput(e.target.value))} className="tnum font-extrabold" /></Field>
            <Field label={t("scan.tax")}><Input value={tax} inputMode="decimal" onChange={(e) => { const v = decimalInput(e.target.value); setTax(v); if (!Number(v)) setAddTax(false); }} className="tnum font-extrabold" /></Field>
          </div>
          {Number(tax || 0) > 0 ? (
            <label className="flex cursor-pointer items-start gap-2.5 rounded-2xl border border-ink-100 p-3 dark:border-white/10">
              <input type="checkbox" className="mt-0.5 size-4 accent-brand-600" checked={addTax} onChange={(e) => setAddTax(e.target.checked)} />
              <span className="min-w-0">
                <span className="block text-[12.5px] font-extrabold text-ink-900 dark:text-white">{t("scan.addTax", { x: money(round2(Number(tax || 0))) })}</span>
                <span className="mt-0.5 block text-[11px] leading-relaxed font-bold text-ink-500 dark:text-ink-300">{t("scan.addTaxHint")}</span>
              </span>
            </label>
          ) : null}
          <div className={cx("rounded-2xl p-3 text-[12px] font-extrabold", diff ? "bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-200" : "bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200")}>
            <p>{t(taxValue ? "scan.sumLinesTax" : "scan.sumLines")}: {money(payable)}</p>
            {printed !== null ? <p>{t("scan.printed")}: {money(printed)}{diff ? ` · ${t("scan.diff")} ${money(diff)}` : " ✓"}</p> : <p className="opacity-70">{t("scan.noPrinted")}</p>}
          </div>
          {diff ? <p className="flex items-start gap-1.5 text-[11px] font-bold text-ink-500 dark:text-ink-300"><Icon name="alert" size={13} className="mt-0.5 shrink-0" />{t("scan.diffHint")}</p> : null}
        </div>
      ) : null}
    </Modal>
  );
}

function MethodCard({ active, onPick, icon, title, sub, badge }: { active: boolean; onPick: () => void; icon: "sparkle" | "lock"; title: string; sub: string; badge?: React.ReactNode }) {
  return (
    <button type="button" onClick={onPick}
      className={cx("flex w-full items-start gap-3 rounded-2xl border p-3 text-start transition", active ? "border-brand-500 bg-brand-50 dark:bg-brand-500/10" : "border-ink-200 hover:border-brand-300 dark:border-white/10")}>
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-ink-100 text-ink-600 dark:bg-white/10 dark:text-ink-200"><Icon name={icon} size={17} /></span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2"><span className="text-[13px] font-extrabold text-ink-900 dark:text-white">{title}</span>{badge}</span>
        <span className="mt-0.5 block text-[11.5px] leading-relaxed font-bold text-ink-500 dark:text-ink-300">{sub}</span>
      </span>
      <span className={cx("mt-1 size-4 shrink-0 rounded-full border-2", active ? "border-brand-500 bg-brand-500" : "border-ink-300 dark:border-white/30")} />
    </button>
  );
}
