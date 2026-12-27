"use client";

import React, { useEffect, useId, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "./Icon";

export { Icon };
export type { IconName };

export const cx = (...v: (string | false | null | undefined)[]) => v.filter(Boolean).join(" ");

/* ─────────────────────────── Button ─────────────────────────── */

type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "mint" | "gold" | "ink" | "outline" | "ghost" | "danger" | "card";
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  icon?: IconName;
  iconEnd?: IconName;
  block?: boolean;
  loading?: boolean;
};

const VARIANTS: Record<string, string> = {
  primary:
    "text-white bg-gradient-to-br from-brand-600 to-mint-500 hover:from-brand-500 hover:to-mint-400 shadow-[0_10px_24px_-12px_rgba(6,182,212,.9)]",
  mint: "text-ink-900 bg-mint-400 hover:bg-mint-500 hover:text-white",
  gold: "text-ink-900 bg-gold-400 hover:bg-gold-500 hover:text-white",
  ink: "text-white bg-ink-900 hover:bg-ink-800 dark:bg-white dark:text-ink-900 dark:hover:bg-ink-100",
  outline:
    "border border-ink-200 bg-white text-ink-800 hover:border-brand-400 hover:text-brand-700 dark:border-white/15 dark:bg-white/5 dark:text-ink-100 dark:hover:border-brand-400/60",
  ghost: "text-ink-600 hover:bg-ink-100/70 dark:text-ink-200 dark:hover:bg-white/10",
  danger: "text-white bg-rose-600 hover:bg-rose-500",
  card: "bg-white text-ink-800 border border-ink-200 hover:border-brand-400 dark:bg-ink-900 dark:text-ink-100 dark:border-white/10",
};

const SIZES: Record<string, string> = {
  xs: "h-7 px-2.5 text-[11px] gap-1 rounded-lg",
  sm: "h-9 px-3 text-[13px] gap-1.5 rounded-xl",
  md: "h-11 px-4 text-sm gap-2 rounded-xl",
  lg: "h-12 px-5 text-[15px] gap-2 rounded-2xl",
  xl: "h-16 px-6 text-base gap-2.5 rounded-2xl font-bold",
};

export function Button({
  variant = "primary", size = "md", icon, iconEnd, block, loading, className, children, disabled, ...rest
}: BtnProps) {
  return (
    <button
      className={cx(
        "inline-flex select-none items-center justify-center font-semibold transition-all duration-150 active:scale-[.97] disabled:pointer-events-none disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500",
        VARIANTS[variant], SIZES[size], block && "w-full", className,
      )}
      disabled={disabled || loading}
      {...rest}
    >
      {loading ? <span className="anim-spin inline-block size-4 rounded-full border-2 border-current border-t-transparent" /> : icon ? <Icon name={icon} size={size === "xs" ? 13 : size === "sm" ? 15 : 18} /> : null}
      {children}
      {iconEnd ? <Icon name={iconEnd} size={size === "xs" ? 13 : 16} /> : null}
    </button>
  );
}

export function IconButton({
  icon, label, variant = "ghost", size = 38, className, ...rest
}: { icon: IconName; label: string; variant?: keyof typeof VARIANTS; size?: number } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      title={label}
      aria-label={label}
      style={{ width: size, height: size }}
      className={cx("inline-flex items-center justify-center rounded-xl transition active:scale-95", VARIANTS[variant as string], className)}
      {...rest}
    >
      <Icon name={icon} size={Math.round(size * 0.5)} />
    </button>
  );
}

/* ─────────────────────────── Surfaces ─────────────────────────── */

export function Card({ className, children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cx(
        "rounded-2xl border border-ink-100 bg-white shadow-card dark:border-white/[0.07] dark:bg-ink-900/70",
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  );
}

export function CardHead({
  title, sub, icon, action, className,
}: { title: React.ReactNode; sub?: React.ReactNode; icon?: IconName; action?: React.ReactNode; className?: string }) {
  return (
    <div className={cx("flex items-start justify-between gap-3 border-b border-ink-100 px-4 py-3 dark:border-white/[0.07]", className)}>
      <div className="flex min-w-0 items-start gap-2.5">
        {icon ? (
          <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300">
            <Icon name={icon} size={17} />
          </span>
        ) : null}
        <div className="min-w-0">
          <h3 className="truncate text-[15px] font-bold text-ink-900 dark:text-white">{title}</h3>
          {sub ? <p className="mt-0.5 truncate text-xs text-ink-500 dark:text-ink-300">{sub}</p> : null}
        </div>
      </div>
      {action}
    </div>
  );
}

export function Badge({
  children, tone = "neutral", className, icon,
}: { children: React.ReactNode; tone?: "neutral" | "teal" | "mint" | "amber" | "rose" | "indigo" | "ink" | "slate"; className?: string; icon?: IconName }) {
  const tones: Record<string, string> = {
    neutral: "bg-ink-100 text-ink-700 dark:bg-white/10 dark:text-ink-100",
    teal: "bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-200",
    mint: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
    amber: "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
    rose: "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300",
    indigo: "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300",
    ink: "bg-ink-900 text-white dark:bg-white dark:text-ink-900",
    slate: "bg-slate-100 text-slate-600 dark:bg-slate-500/15 dark:text-slate-300",
  };
  return (
    <span className={cx("inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-bold whitespace-nowrap", tones[tone], className)}>
      {icon ? <Icon name={icon} size={11} /> : null}
      {children}
    </span>
  );
}

/* ─────────────────────────── Inputs ─────────────────────────── */

const FIELD =
  "w-full rounded-xl border border-ink-200 bg-white px-3 text-sm text-ink-900 outline-none transition placeholder:text-ink-400 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/12 disabled:opacity-50 dark:border-white/12 dark:bg-white/[0.04] dark:text-white dark:placeholder:text-ink-400";

/** A field fills its row unless the caller asks for w-auto (filter rows): the stylesheet prints w-full after
 *  w-auto, so with both classes such a dropdown always took a whole row. Fixed widths (w-24…) keep w-full,
 *  which lets them shrink to fit a phone. */
const field = (className?: string) => (/(^|\s)w-auto(\s|$)/.test(className ?? "") ? FIELD.replace(/^w-full /, "") : FIELD);

export function Field({
  label, hint, children, className, required,
}: { label?: React.ReactNode; hint?: React.ReactNode; children: React.ReactNode; className?: string; required?: boolean }) {
  return (
    <label className={cx("block", className)}>
      {label ? (
        <span className="mb-1.5 flex items-center gap-1 text-xs font-bold text-ink-600 dark:text-ink-200">
          {label}
          {required ? <span className="text-rose-500">*</span> : null}
        </span>
      ) : null}
      {children}
      {hint ? <span className="mt-1 block text-[11px] text-ink-400 dark:text-ink-400">{hint}</span> : null}
    </label>
  );
}

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement> & { big?: boolean }>(
  ({ className, big, ...rest }, ref) => (
    <input ref={ref} className={cx(field(className), big ? "h-14 text-lg font-bold" : "h-11", className)} {...rest} />
  ),
);
Input.displayName = "Input";

export function Select({ className, children, ...rest }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cx(field(className), "h-11 appearance-none bg-[length:14px] pe-8", className)} {...rest}>
      {children}
    </select>
  );
}

export function Textarea({ className, ...rest }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cx(field(className), "min-h-20 py-2.5", className)} {...rest} />;
}

export function Toggle({
  checked, onChange, label, hint,
}: { checked: boolean; onChange: (v: boolean) => void; label?: React.ReactNode; hint?: React.ReactNode }) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <div className="min-w-0">
        {label ? <label htmlFor={id} className="block cursor-pointer text-sm font-semibold text-ink-800 dark:text-ink-100">{label}</label> : null}
        {hint ? <p className="text-[11px] text-ink-400">{hint}</p> : null}
      </div>
      <button
        id={id}
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cx(
          "relative h-6 w-11 shrink-0 rounded-full transition-colors duration-200",
          checked ? "bg-mint-500" : "bg-ink-200 dark:bg-white/15",
        )}
      >
        <span className={cx("absolute top-0.5 size-5 rounded-full bg-white shadow transition-all duration-200", checked ? "start-[22px]" : "start-0.5")} />
      </button>
    </div>
  );
}

export function Segmented<T extends string>({
  value, onChange, options, size = "md", className,
}: { value: T; onChange: (v: T) => void; options: { value: T; label: React.ReactNode; icon?: IconName }[]; size?: "sm" | "md"; className?: string }) {
  return (
    <div className={cx("inline-flex rounded-xl border border-ink-200 bg-ink-50 p-0.5 dark:border-white/10 dark:bg-white/[0.04]", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={cx(
            "inline-flex items-center gap-1.5 rounded-[10px] font-bold transition",
            size === "sm" ? "h-7 px-2.5 text-[11px]" : "h-9 px-3 text-xs",
            value === o.value
              ? "bg-white text-brand-700 shadow-sm dark:bg-brand-500 dark:text-white"
              : "text-ink-500 hover:text-ink-800 dark:text-ink-300 dark:hover:text-white",
          )}
        >
          {o.icon ? <Icon name={o.icon} size={14} /> : null}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function SearchInput({
  value, onChange, placeholder, icon = "search", autoFocus, className, onEnter, right,
}: { value: string; onChange: (v: string) => void; placeholder?: string; icon?: IconName; autoFocus?: boolean; className?: string; onEnter?: () => void; right?: React.ReactNode }) {
  return (
    <div className={cx("relative flex items-center", className)}>
      <span className="pointer-events-none absolute start-3 text-ink-400"><Icon name={icon} size={17} /></span>
      <input
        value={value}
        autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && onEnter?.()}
        placeholder={placeholder}
        className={cx(FIELD, "h-11 ps-10 pe-10")}
      />
      {value ? (
        <button onClick={() => onChange("")} className="absolute end-2 grid size-7 place-items-center rounded-lg text-ink-400 hover:bg-ink-100 dark:hover:bg-white/10">
          <Icon name="x" size={14} />
        </button>
      ) : right ? (
        <span className="absolute end-2">{right}</span>
      ) : null}
    </div>
  );
}

/* ─────────────────────────── Overlays ─────────────────────────── */

/** Open overlays, the last one on top: Escape closes only that one (a window opened from a window). */
const overlays: number[] = [];
let overlaySeq = 0;
const noSubscribe = () => () => undefined;

/**
 * Escape and page scrolling for an open overlay. Overlays are drawn at the end of the page (a
 * portal): inside another window they would be clipped by it (its animation and blur make it
 * the frame of everything inside, even of "fixed" elements).
 */
function useOverlay(open: boolean, onClose: () => void, lockScroll: boolean): boolean {
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    if (!open) return;
    const id = ++overlaySeq;
    overlays.push(id);
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && overlays[overlays.length - 1] === id) close.current(); };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    if (lockScroll) document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      const i = overlays.indexOf(id);
      if (i >= 0) overlays.splice(i, 1);
      if (lockScroll) document.body.style.overflow = overlays.length ? "hidden" : prev;
    };
  }, [open, lockScroll]);
  // false while the page is rendered ahead of time (no document) and during hydration
  return useSyncExternalStore(noSubscribe, () => true, () => false);
}

export function Modal({
  open, onClose, title, sub, children, footer, size = "md", icon,
}: { open: boolean; onClose: () => void; title: React.ReactNode; sub?: React.ReactNode; children: React.ReactNode; footer?: React.ReactNode; size?: "sm" | "md" | "lg" | "xl" | "full"; icon?: IconName }) {
  const client = useOverlay(open, onClose, true);
  if (!open || !client) return null;
  const widths = { sm: "max-w-md", md: "max-w-2xl", lg: "max-w-4xl", xl: "max-w-6xl", full: "max-w-[96rem]" };
  return createPortal(
    <div className="fixed inset-0 z-[85] flex items-end justify-center overflow-hidden bg-ink-950/55 p-0 glass sm:items-center sm:p-4" onClick={onClose}>
      <div
        role="dialog" aria-modal="true"
        className={cx("anim-pop no-print relative flex max-h-[94dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-white/40 bg-white shadow-pop dark:border-white/10 dark:bg-ink-900 sm:max-h-[90dvh] sm:rounded-3xl", widths[size])}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-ink-100 px-4 py-3.5 dark:border-white/[0.07] sm:px-5">
          <div className="flex min-w-0 items-start gap-2.5">
            {icon ? (
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-600 to-mint-500 text-white">
                <Icon name={icon} size={18} />
              </span>
            ) : null}
            <div className="min-w-0">
              <h2 className="truncate text-base font-extrabold text-ink-900 dark:text-white">{title}</h2>
              {sub ? <p className="mt-0.5 text-xs text-ink-500 dark:text-ink-300">{sub}</p> : null}
            </div>
          </div>
          <IconButton icon="x" label="close" onClick={onClose} size={34} />
        </div>
        <div className="thin-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">{children}</div>
        {footer ? <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-ink-100 bg-white/95 px-4 py-3 glass dark:border-white/[0.07] dark:bg-ink-900/95 sm:px-5">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  );
}

export function Sheet({
  open, onClose, title, sub, children, footer, wide, flush,
}: { open: boolean; onClose: () => void; title: React.ReactNode; sub?: React.ReactNode; children: React.ReactNode; footer?: React.ReactNode; wide?: boolean; flush?: boolean }) {
  const client = useOverlay(open, onClose, false);
  if (!open || !client) return null;
  return createPortal(
    <div className="fixed inset-0 z-[85] bg-ink-950/55 glass" onClick={onClose}>
      <div
        role="dialog" aria-modal="true"
        className={cx("anim-slide-in absolute inset-y-0 end-0 flex w-full flex-col border-s border-white/40 bg-white shadow-pop dark:border-white/10 dark:bg-ink-900", wide ? "sm:max-w-3xl" : "sm:max-w-md")}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-ink-100 px-4 py-3.5 dark:border-white/[0.07]">
          <div className="min-w-0">
            <h2 className="truncate text-base font-extrabold text-ink-900 dark:text-white">{title}</h2>
            {sub ? <p className="mt-0.5 text-xs text-ink-500 dark:text-ink-300">{sub}</p> : null}
          </div>
          <IconButton icon="x" label="close" onClick={onClose} size={34} />
        </div>
        <div className={cx("min-h-0 flex-1", flush ? "flex flex-col overflow-hidden" : "thin-scroll overflow-y-auto px-4 py-4")}>{children}</div>
        {footer ? <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-ink-100 px-4 py-3 dark:border-white/[0.07]">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  );
}

/* ─────────────────────────── Data display ─────────────────────────── */

export function StatTile({
  label, value, sub, icon, tone = "teal", onClick, trend, className, big,
}: { label: string; value: React.ReactNode; sub?: React.ReactNode; icon: IconName; tone?: "teal" | "mint" | "gold" | "rose" | "indigo" | "ink"; onClick?: () => void; trend?: number; className?: string; big?: boolean }) {
  const tones: Record<string, string> = {
    teal: "from-brand-500/15 to-brand-500/5 text-brand-700 dark:text-brand-300",
    mint: "from-emerald-500/15 to-emerald-500/5 text-emerald-700 dark:text-emerald-300",
    gold: "from-amber-500/18 to-amber-500/5 text-amber-700 dark:text-amber-300",
    rose: "from-rose-500/15 to-rose-500/5 text-rose-700 dark:text-rose-300",
    indigo: "from-indigo-500/15 to-indigo-500/5 text-indigo-700 dark:text-indigo-300",
    ink: "from-ink-900/12 to-ink-900/3 text-ink-800 dark:text-ink-100",
  };
  const Comp = onClick ? "button" : "div";
  return (
    <Comp
      onClick={onClick}
      className={cx(
        "group relative overflow-hidden rounded-2xl border border-ink-100 bg-white p-3.5 text-start shadow-card transition hover:-translate-y-0.5 hover:shadow-pop dark:border-white/[0.07] dark:bg-ink-900/70",
        onClick && "cursor-pointer", className,
      )}
    >
      <div className={cx("absolute inset-x-0 top-0 h-16 bg-gradient-to-b opacity-70", tones[tone])} />
      <div className="relative flex items-start justify-between gap-2">
        <span className={cx("grid place-items-center rounded-xl bg-white/80 shadow-sm dark:bg-ink-900/80", tones[tone], big ? "size-11" : "size-9")}>
          <Icon name={icon} size={big ? 22 : 18} />
        </span>
        {typeof trend === "number" ? (
          <span className={cx("inline-flex items-center gap-0.5 rounded-lg px-1.5 py-0.5 text-[11px] font-bold", trend >= 0 ? "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15" : "bg-rose-50 text-rose-600 dark:bg-rose-500/15")}>
            <Icon name={trend >= 0 ? "arrowUp" : "arrowDown"} size={11} />
            {Math.abs(Math.round(trend))}%
          </span>
        ) : null}
      </div>
      <p className="relative mt-2.5 truncate text-[11px] font-bold tracking-wide text-ink-500 uppercase dark:text-ink-300">{label}</p>
      <p className={cx("relative tnum mt-0.5 font-extrabold text-ink-900 dark:text-white", big ? "text-2xl sm:text-3xl" : "text-lg sm:text-xl")}>{value}</p>
      {sub ? <p className="relative mt-1 truncate text-[11px] text-ink-400">{sub}</p> : null}
    </Comp>
  );
}

export function Progress({ value, tone = "teal", className, height = 8 }: { value: number; tone?: "teal" | "mint" | "gold" | "rose" | "indigo"; className?: string; height?: number }) {
  const tones: Record<string, string> = {
    teal: "bg-gradient-to-r from-brand-600 to-brand-400",
    mint: "bg-gradient-to-r from-mint-600 to-mint-400",
    gold: "bg-gradient-to-r from-amber-500 to-amber-300",
    rose: "bg-gradient-to-r from-rose-600 to-rose-400",
    indigo: "bg-gradient-to-r from-indigo-600 to-indigo-400",
  };
  return (
    <div className={cx("w-full overflow-hidden rounded-full bg-ink-100 dark:bg-white/10", className)} style={{ height }}>
      <div className={cx("h-full rounded-full transition-all duration-500", tones[tone])} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}

export function EmptyState({ icon = "box", title, hint, action }: { icon?: IconName; title: string; hint?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
      <span className="grid size-14 place-items-center rounded-2xl bg-ink-50 text-ink-300 dark:bg-white/5 dark:text-ink-500">
        <Icon name={icon} size={26} />
      </span>
      <p className="text-sm font-bold text-ink-700 dark:text-ink-200">{title}</p>
      {hint ? <p className="max-w-sm text-xs text-ink-400">{hint}</p> : null}
      {action}
    </div>
  );
}

export function TableWrap({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cx("thin-scroll w-full overflow-x-auto", className)}>
      <table className="w-full min-w-[640px] border-separate border-spacing-0 text-sm">{children}</table>
    </div>
  );
}

export function TH({ children, className, align = "start" }: { children?: React.ReactNode; className?: string; align?: "start" | "end" | "center" }) {
  return (
    <th className={cx("sticky top-0 z-[1] whitespace-nowrap bg-ink-50/95 px-3 py-2.5 text-[11px] font-extrabold tracking-wide text-ink-500 uppercase dark:bg-ink-900/95 dark:text-ink-300", align === "end" ? "text-end" : align === "center" ? "text-center" : "text-start", className)}>
      {children}
    </th>
  );
}

export function TD({ children, className, align = "start" }: { children?: React.ReactNode; className?: string; align?: "start" | "end" | "center" }) {
  return (
    <td className={cx("border-b border-ink-100/80 px-3 py-2.5 align-middle dark:border-white/[0.06]", align === "end" ? "text-end" : align === "center" ? "text-center" : "text-start", className)}>
      {children}
    </td>
  );
}

/* ─────────────────────────── Numeric keypad ─────────────────────────── */

/** Keypads on screen, newest last: only the top one (a window over a page) takes the keyboard. */
const keypadStack: number[] = [];
let keypadSeq = 0;

/** A key of the computer keyboard → the keypad key it stands for (digits of the top row and the number pad). */
export function keypadKeyOf(e: Pick<KeyboardEvent, "key" | "code">): string | null {
  if (/^[0-9]$/.test(e.key)) return e.key;
  // the number pad types digits even with Num Lock off (it then sends arrows, Home, Clear…)
  const pad = /^Numpad([0-9])$/.exec(e.code ?? "");
  if (pad) return pad[1];
  // Arabic-Indic and Persian digits from an Arabic keyboard layout
  const ar = "٠١٢٣٤٥٦٧٨٩".indexOf(e.key);
  if (ar >= 0) return String(ar);
  const fa = "۰۱۲۳۴۵۶۷۸۹".indexOf(e.key);
  if (fa >= 0) return String(fa);
  if (e.key === "." || e.key === "," || e.key === "٫" || e.code === "NumpadDecimal") return ".";
  if (e.key === "Backspace") return "back";
  if (e.key === "Enter" || e.code === "NumpadEnter") return "enter";
  return null;
}

export function Keypad({
  onKey, onEnter, onBack, enterLabel, className, onEnterKey,
}: {
  onKey: (k: string) => void; onEnter?: () => void; onBack?: () => void; enterLabel?: string; className?: string;
  /** Enter on the computer keyboard when the keypad has no OK button of its own (the window's button confirms) */
  onEnterKey?: () => void;
}) {
  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "back"];
  const ref = useRef<HTMLDivElement>(null);
  const [pressed, setPressed] = React.useState<string | null>(null);
  const live = useRef({ onKey, onEnter, onBack, onEnterKey });
  useEffect(() => { live.current = { onKey, onEnter, onBack, onEnterKey }; });

  // the computer keyboard types into the keypad too (digits, point, Backspace, Enter)
  useEffect(() => {
    const id = ++keypadSeq;
    keypadStack.push(id);
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onKeyDown = (e: KeyboardEvent) => {
      if (keypadStack[keypadStack.length - 1] !== id) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      const el = e.target as HTMLElement | null;
      // a focused field types for itself
      if (el && (/^(input|textarea|select)$/i.test(el.tagName) || el.isContentEditable)) return;
      const k = keypadKeyOf(e);
      if (!k) return;
      const h = live.current;
      if (k === "enter") {
        const run = h.onEnter ?? h.onEnterKey;
        if (!run) return;
        // a button the cashier moved to with Tab, in the same window, answers Enter itself;
        // the button behind the window that opened it does not
        const frame = ref.current?.closest('[role="dialog"]') ?? document.body;
        if (el && el.tagName === "BUTTON" && !ref.current?.contains(el) && frame.contains(el)) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        run();
        return;
      }
      e.preventDefault();
      // the barcode-scanner listener must not read these digits as a scan
      e.stopImmediatePropagation();
      if (k === "back") h.onBack?.(); else h.onKey(k);
      setPressed(k);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setPressed(null), 140);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      if (timer) clearTimeout(timer);
      const i = keypadStack.indexOf(id);
      if (i >= 0) keypadStack.splice(i, 1);
    };
  }, []);

  return (
    <div ref={ref} className={cx("grid grid-cols-3 gap-2", className)}>
      {keys.map((k) => (
        <button
          key={k}
          type="button"
          aria-label={k === "back" ? "Backspace" : k}
          onClick={() => (k === "back" ? onBack?.() : onKey(k))}
          className={cx(
            "h-14 rounded-2xl border border-ink-200 bg-white text-xl font-extrabold text-ink-800 shadow-sm transition active:scale-95 active:bg-brand-50 dark:border-white/10 dark:bg-white/[0.05] dark:text-white",
            pressed === k && "scale-95 border-brand-400 bg-brand-50 dark:bg-brand-500/15",
          )}
        >
          {k === "back" ? <Icon name="chevronLeft" size={20} className="mx-auto rtl:rotate-180" /> : k}
        </button>
      ))}
      {onEnter ? (
        <button type="button" onClick={onEnter} className="col-span-3 h-14 rounded-2xl bg-gradient-to-br from-brand-600 to-mint-500 text-base font-extrabold text-white shadow-lg transition active:scale-[.98]">
          {enterLabel ?? "OK"}
        </button>
      ) : null}
      <p className="col-span-3 hidden items-center justify-center gap-1.5 text-[10.5px] font-bold text-ink-400 [@media(pointer:fine)]:flex">
        <Icon name="keyboard" size={12} /> 0–9 · . · ⌫{onEnter || onEnterKey ? " · Enter ↵" : ""}
      </p>
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx("animate-pulse rounded-xl bg-ink-100 dark:bg-white/10", className)} />;
}
