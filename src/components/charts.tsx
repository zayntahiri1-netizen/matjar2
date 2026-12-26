"use client";

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { cx } from "./ui";

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  const [w, setW] = useState(600);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const el = ref.current;
    const ro = new ResizeObserver((entries) => {
      for (const e of entries) setW(Math.max(240, e.contentRect.width));
    });
    ro.observe(el);
    setW(Math.max(240, el.clientWidth));
    return () => ro.disconnect();
  }, []);
  return { ref, w };
}

export type Series = { key: string; color: string; label: string; fill?: boolean; dashed?: boolean };

/** Sales / profit trend — area + line chart with hover read-out. */
export function TrendChart({
  points, series, height = 190, format, labels,
}: { points: { label: string; values: Record<string, number> }[]; series: Series[]; height?: number; format: (v: number) => string; labels?: boolean }) {
  const { ref, w } = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const pad = { l: 8, r: 8, t: 14, b: labels === false ? 8 : 24 };
  const max = Math.max(1, ...points.flatMap((p) => series.map((s) => p.values[s.key] ?? 0)));
  const iw = w - pad.l - pad.r;
  const ih = height - pad.t - pad.b;
  const x = (i: number) => pad.l + (points.length <= 1 ? iw / 2 : (i * iw) / (points.length - 1));
  const y = (v: number) => pad.t + ih - (v / max) * ih;

  const path = (key: string) => points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(p.values[key] ?? 0).toFixed(1)}`).join(" ");
  const area = (key: string) => `${path(key)} L${x(points.length - 1).toFixed(1)},${(pad.t + ih).toFixed(1)} L${x(0).toFixed(1)},${(pad.t + ih).toFixed(1)} Z`;

  return (
    <div ref={ref} className="relative w-full select-none" style={{ height }}>
      <svg width={w} height={height} className="overflow-visible">
        <defs>
          {series.map((s) => (
            <linearGradient key={s.key} id={`grad-${s.key}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={s.color} stopOpacity="0.35" />
              <stop offset="100%" stopColor={s.color} stopOpacity="0.02" />
            </linearGradient>
          ))}
        </defs>
        {[0, 0.25, 0.5, 0.75, 1].map((g) => (
          <line key={g} x1={pad.l} x2={w - pad.r} y1={pad.t + ih * g} y2={pad.t + ih * g} className="stroke-ink-100 dark:stroke-white/[0.07]" strokeWidth="1" strokeDasharray={g === 1 ? "" : "3 5"} />
        ))}
        {series.filter((s) => s.fill).map((s) => (
          <path key={`a-${s.key}`} d={area(s.key)} fill={`url(#grad-${s.key})`} />
        ))}
        {series.map((s) => (
          <path key={s.key} d={path(s.key)} fill="none" stroke={s.color} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" strokeDasharray={s.dashed ? "5 5" : undefined} />
        ))}
        {points.map((p, i) => (
          <g key={i}>
            <rect x={x(i) - iw / Math.max(2, points.length) / 2} y={pad.t} width={iw / Math.max(2, points.length)} height={ih} fill="transparent"
              onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onTouchStart={() => setHover(i)} />
            {hover === i ? <line x1={x(i)} x2={x(i)} y1={pad.t} y2={pad.t + ih} className="stroke-brand-500/50" strokeWidth="1.5" /> : null}
            {hover === i
              ? series.map((s) => <circle key={s.key} cx={x(i)} cy={y(p.values[s.key] ?? 0)} r="4" fill="#fff" stroke={s.color} strokeWidth="2.5" />)
              : null}
          </g>
        ))}
        {labels !== false &&
          points.map((p, i) =>
            i % Math.ceil(points.length / Math.max(4, Math.floor(w / 90))) === 0 ? (
              <text key={`t-${i}`} x={x(i)} y={height - 6} textAnchor="middle" className="fill-ink-400 text-[10px] font-bold">
                {p.label}
              </text>
            ) : null,
          )}
      </svg>
      {hover !== null ? (
        <div className="pointer-events-none absolute z-10 min-w-32 -translate-x-1/2 rounded-xl border border-ink-100 bg-white/95 p-2 text-[11px] shadow-pop dark:border-white/10 dark:bg-ink-900/95"
          style={{ left: Math.min(Math.max(x(hover), 64), w - 64), top: 0 }}>
          <p className="mb-1 font-extrabold text-ink-700 dark:text-ink-100">{points[hover].label}</p>
          {series.map((s) => (
            <p key={s.key} className="tnum flex items-center justify-between gap-3 font-bold">
              <span className="flex items-center gap-1.5 text-ink-500 dark:text-ink-300">
                <span className="size-2 rounded-full" style={{ background: s.color }} />
                {s.label}
              </span>
              <span className="text-ink-900 dark:text-white">{format(points[hover].values[s.key] ?? 0)}</span>
            </p>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Vertical bars (monthly report, staff comparison…). */
export function BarChart({
  items, height = 180, format, tone = "teal", compareLabel, compare,
}: { items: { label: string; value: number; tone?: string }[]; height?: number; format: (v: number) => string; tone?: string; compareLabel?: string; compare?: number[] }) {
  const { ref, w } = useWidth<HTMLDivElement>();
  const max = Math.max(1, ...items.map((i) => i.value), ...(compare ?? []));
  const colors: Record<string, string> = {
    teal: "from-brand-600 to-brand-400", mint: "from-emerald-600 to-emerald-400",
    gold: "from-amber-500 to-amber-300", rose: "from-rose-600 to-rose-400", indigo: "from-indigo-600 to-indigo-400",
  };
  const bw = Math.min(46, (w / Math.max(1, items.length)) * 0.55);
  return (
    <div ref={ref} className="w-full">
      <div className="flex items-end justify-between gap-1.5" style={{ height }}>
        {items.map((it, i) => (
          <div key={i} className="group flex h-full flex-1 flex-col items-center justify-end gap-1.5">
            <span className="tnum text-[10px] font-extrabold text-ink-500 opacity-0 transition group-hover:opacity-100 dark:text-ink-300">
              {format(it.value)}
            </span>
            <div className="relative flex w-full items-end justify-center gap-1" style={{ height: height - 26 }}>
              {compare ? (
                <div className="anim-grow rounded-t-lg bg-ink-200 dark:bg-white/15" style={{ height: `${(compare[i] / max) * 100}%`, width: bw * 0.42 }} title={compareLabel ? `${compareLabel}: ${format(compare[i])}` : undefined} />
              ) : null}
              <div
                className={cx("anim-grow rounded-t-lg bg-gradient-to-t shadow-sm transition group-hover:brightness-110", colors[it.tone ?? tone] ?? colors.teal)}
                style={{ height: `${Math.max(2, (it.value / max) * 100)}%`, width: bw * (compare ? 0.42 : 0.8) }}
              />
            </div>
            <span className="truncate text-[10px] font-bold text-ink-400">{it.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Stacked horizontal ratio bar — cash / card / credit, purchased / sold. */
export function RatioBar({
  segments, height = 14, showLegend = true, format, markerPct, markerLabel,
}: { segments: { label: string; value: number; color: string }[]; height?: number; showLegend?: boolean; format?: (v: number) => string; markerPct?: number; markerLabel?: string }) {
  const total = segments.reduce((a, s) => a + Math.max(0, s.value), 0) || 1;
  return (
    <div className="w-full">
      <div className="relative w-full overflow-hidden rounded-full bg-ink-100 dark:bg-white/10" style={{ height }}>
        <div className="flex h-full w-full">
          {segments.map((s, i) => (
            <div key={i} className="h-full transition-all duration-700" style={{ width: `${(Math.max(0, s.value) / total) * 100}%`, background: s.color }} title={`${s.label} ${Math.round((s.value / total) * 100)}%`} />
          ))}
        </div>
        {typeof markerPct === "number" ? (
          <div className="absolute inset-y-0 w-[2px] bg-rose-500" style={{ insetInlineStart: `${Math.min(100, Math.max(0, markerPct))}%` }} title={markerLabel} />
        ) : null}
      </div>
      {showLegend ? (
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
          {segments.map((s, i) => (
            <span key={i} className="flex items-center gap-1.5 text-[11px] font-bold text-ink-500 dark:text-ink-300">
              <span className="size-2.5 rounded-sm" style={{ background: s.color }} />
              {s.label}
              <span className="tnum text-ink-800 dark:text-ink-100">{Math.round((Math.max(0, s.value) / total) * 100)}%</span>
              {format ? <span className="tnum text-ink-400">({format(s.value)})</span> : null}
            </span>
          ))}
          {typeof markerPct === "number" && markerLabel ? (
            <span className="flex items-center gap-1.5 text-[11px] font-bold text-rose-600">
              <span className="h-3 w-[2px] rounded bg-rose-500" />
              {markerLabel}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** Donut used for stock composition / payment mix. */
export function Donut({
  segments, size = 150, thickness = 18, center,
}: { segments: { label: string; value: number; color: string }[]; size?: number; thickness?: number; center?: React.ReactNode }) {
  const total = segments.reduce((a, s) => a + Math.max(0, s.value), 0) || 1;
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  let acc = 0;
  return (
    <div className="flex flex-wrap items-center gap-4">
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90">
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={thickness} className="stroke-ink-100 dark:stroke-white/10" />
          {segments.map((s, i) => {
            const len = (Math.max(0, s.value) / total) * c;
            const el = (
              <circle key={i} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={s.color} strokeWidth={thickness}
                strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-acc} strokeLinecap="butt" className="transition-all duration-700" />
            );
            acc += len;
            return el;
          })}
        </svg>
        <div className="absolute inset-0 grid place-items-center text-center">{center}</div>
      </div>
      <div className="min-w-28 flex-1 space-y-1.5">
        {segments.map((s, i) => (
          <div key={i} className="flex items-center justify-between gap-2 text-[11px]">
            <span className="flex items-center gap-1.5 font-bold text-ink-500 dark:text-ink-300">
              <span className="size-2.5 rounded-sm" style={{ background: s.color }} />
              {s.label}
            </span>
            <span className="tnum font-extrabold text-ink-800 dark:text-ink-100">{Math.round((s.value / total) * 100)}%</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Tiny inline sparkline for KPI tiles. */
export function Sparkline({ values, color = "#06b6d4", width = 96, height = 28 }: { values: number[]; color?: string; width?: number; height?: number }) {
  const max = Math.max(1, ...values);
  const min = Math.min(...values, 0);
  const span = max - min || 1;
  const d = values
    .map((v, i) => `${i === 0 ? "M" : "L"}${((i / Math.max(1, values.length - 1)) * width).toFixed(1)},${(height - ((v - min) / span) * height).toFixed(1)}`)
    .join(" ");
  return (
    <svg width={width} height={height} className="overflow-visible">
      <path d={`${d} L${width},${height} L0,${height} Z`} fill={color} opacity="0.12" />
      <path d={d} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/** Keeps a chart fresh on window resize for browsers without ResizeObserver timing quirks. */
export function useResizeTick() {
  const [, set] = useState(0);
  useEffect(() => {
    const on = () => set((v) => v + 1);
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
}
