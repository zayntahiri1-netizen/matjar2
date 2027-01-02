"use client";
/** Small pieces shared by the AI tools: rows, bars, copy and WhatsApp buttons, a photo picker, the AI call state. */
import React, { useCallback, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { Button, Icon, cx } from "@/components/ui";
import { AiError } from "@/lib/ai/gemini";
import { waLink, waNumber } from "@/lib/ai/insights";

/** "7 أيام", "14 يومًا", "يومان" — days said the way each language counts them. */
export function daysLabel(n: number, lang: string): string {
  const v = Math.round(n * 10) / 10;
  const int = Number.isInteger(v);
  if (lang === "ar") {
    if (!int) return `${v} يوم`;
    if (v === 1) return "يوم واحد";
    if (v === 2) return "يومان";
    if (v >= 3 && v <= 10) return `${v} أيام`;
    return `${v} يومًا`;
  }
  if (lang === "fr") return `${v} ${v <= 1 ? "jour" : "jours"}`;
  return `${v} ${v === 1 ? "day" : "days"}`;
}

export function Empty({ text }: { text: string }) {
  return <p className="rounded-2xl bg-mint-50 px-3 py-6 text-center text-[13px] font-extrabold text-mint-700 dark:bg-mint-500/10 dark:text-mint-300">{text}</p>;
}

/** A list row: a title, a line under it, and what stands at the end. */
export function Row({ title, sub, end, tone, children }: {
  title: React.ReactNode; sub?: React.ReactNode; end?: React.ReactNode; tone?: "rose" | "amber" | "mint" | "indigo"; children?: React.ReactNode;
}) {
  const bar = tone === "rose" ? "before:bg-rose-500" : tone === "amber" ? "before:bg-amber-400" : tone === "mint" ? "before:bg-mint-500" : tone === "indigo" ? "before:bg-indigo-500" : "before:bg-transparent";
  return (
    <div className={cx("relative overflow-hidden rounded-xl border border-ink-100 bg-white px-3 py-2 before:absolute before:inset-y-0 before:start-0 before:w-1 dark:border-white/[0.07] dark:bg-ink-900", bar)}>
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[12.5px] font-extrabold text-ink-900 dark:text-white">{title}</p>
          {sub ? <p className="tnum mt-0.5 text-[11px] font-bold text-ink-500 dark:text-ink-300">{sub}</p> : null}
        </div>
        {end ? <div className="tnum shrink-0 text-end text-[12.5px] font-extrabold">{end}</div> : null}
      </div>
      {children}
    </div>
  );
}

/** A horizontal bar 0…1. */
export function Bar({ value, tone = "indigo" }: { value: number; tone?: "indigo" | "mint" | "rose" | "amber" }) {
  const c = tone === "mint" ? "bg-mint-500" : tone === "rose" ? "bg-rose-500" : tone === "amber" ? "bg-amber-400" : "bg-indigo-500";
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-ink-100 dark:bg-white/10">
      <div className={cx("h-full rounded-full", c)} style={{ width: `${Math.max(2, Math.min(100, value * 100))}%` }} />
    </div>
  );
}

/** A small figure with its label. */
export function Figure({ label, value, sub, tone }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: "mint" | "rose" | "indigo" | "amber" }) {
  const c = tone === "mint" ? "text-mint-700 dark:text-mint-300" : tone === "rose" ? "text-rose-600" : tone === "amber" ? "text-amber-700 dark:text-amber-300" : tone === "indigo" ? "text-indigo-700 dark:text-indigo-300" : "text-ink-900 dark:text-white";
  return (
    <div className="rounded-2xl border border-ink-100 bg-white px-3 py-2.5 dark:border-white/[0.07] dark:bg-ink-900">
      <p className="text-[10.5px] font-extrabold text-ink-400">{label}</p>
      <p className={cx("tnum mt-0.5 text-[17px] font-extrabold", c)}>{value}</p>
      {sub ? <p className="tnum mt-0.5 text-[10.5px] font-bold text-ink-400">{sub}</p> : null}
    </div>
  );
}

/** Pills to choose one value. */
export function Choice<T extends string | number>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button key={String(o.value)} onClick={() => onChange(o.value)}
          className={cx("rounded-lg border px-2.5 py-1 text-[11.5px] font-extrabold transition",
            value === o.value ? "border-indigo-500 bg-indigo-500 text-white" : "border-ink-200 bg-white text-ink-600 hover:border-indigo-400 dark:border-white/10 dark:bg-ink-900 dark:text-ink-200")}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function CopyButton({ text, size = "xs" }: { text: string; size?: "xs" | "sm" }) {
  const { t } = useI18n();
  const [done, setDone] = useState(false);
  return (
    <Button size={size} variant="outline" icon={done ? "check" : "layers"} onClick={async () => {
      try { await navigator.clipboard.writeText(text); } catch { /* old browser: nothing */ }
      setDone(true);
      setTimeout(() => setDone(false), 1500);
    }}>{done ? t("ai.copied") : t("ai.copy")}</Button>
  );
}

/** Opens WhatsApp with the text, to this phone (or to a chat the user picks when there is none). */
export function WaButton({ phone, text, needPhone, size = "xs" }: { phone?: string | null; text: string; needPhone?: boolean; size?: "xs" | "sm" }) {
  const { t } = useI18n();
  const ok = !needPhone || Boolean(waNumber(phone));
  return (
    <Button size={size} variant="mint" icon="whatsapp" disabled={!ok}
      onClick={() => window.open(waLink(phone, text), "_blank", "noopener")}>
      {ok ? t("ai.whatsapp") : t("ai.noPhone")}
    </Button>
  );
}

/** busy / error / run for a call to Gemini; the error is said in words. */
export function useAiCall() {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | null> => {
    setBusy(true);
    setError("");
    try {
      return await fn();
    } catch (e) {
      setError(t(`ai.err.${e instanceof AiError ? e.kind : "other"}`));
      return null;
    } finally {
      setBusy(false);
    }
  }, [t]);
  return { busy, error, run, setError };
}

export function AiErrorLine({ text }: { text: string }) {
  return text ? <p className="rounded-xl bg-rose-50 px-3 py-2 text-[12px] font-extrabold text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">{text}</p> : null;
}

/** At most `max` px, JPEG: enough for the model, small enough for a phone line. */
export async function shrinkImage(image: Blob, max = 1600): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(image);
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d")?.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b ?? image), "image/jpeg", 0.85));
  } catch {
    return image;
  }
}

/** A photo from the camera (phones) or a file (computers), shown once picked. */
export function PhotoPick({ image, onImage }: { image: Blob | null; onImage: (b: Blob) => void }) {
  const { t } = useI18n();
  const ref = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      {url && image ? (
        <div className="overflow-hidden rounded-2xl border border-ink-100 bg-ink-50 dark:border-white/10 dark:bg-ink-950">
          {/* eslint-disable-next-line @next/next/no-img-element -- a local photo (blob URL), not a site image */}
          <img src={url} alt="" className="max-h-64 w-full object-contain" />
        </div>
      ) : null}
      <Button variant="outline" block icon="camera" onClick={() => ref.current?.click()}>{t("ai.photo.take")}</Button>
      <input ref={ref} type="file" accept="image/*" capture="environment" className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          const small = await shrinkImage(f);
          setUrl((old) => { if (old) URL.revokeObjectURL(old); return URL.createObjectURL(small); });
          onImage(small);
        }} />
    </div>
  );
}

export function Note({ children, icon = "sparkle" }: { children: React.ReactNode; icon?: "sparkle" | "shield" | "alert" }) {
  return (
    <p className="flex items-start gap-1.5 text-[10.5px] font-bold leading-5 text-ink-400">
      <Icon name={icon} size={12} className="mt-1 shrink-0" />
      <span>{children}</span>
    </p>
  );
}
