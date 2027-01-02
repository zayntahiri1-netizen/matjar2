"use client";
/**
 * The AI center: 21 tools for the shown shop. Fourteen think on this device (no internet, nothing
 * leaves it); seven use Gemini (questions, writing, photos) once it is set up in Settings. Each card
 * shows what its tool found right now; tapping it opens the tool.
 */
import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useI18n } from "@/lib/i18n";
import { useStore } from "@/lib/store";
import { PageBody, PageHead } from "@/components/Page";
import { Badge, Button, Icon, Modal, cx } from "@/components/ui";
import type { IconName } from "@/components/Icon";
import type { Snapshot } from "@/lib/types";
import { aiConfigured } from "@/lib/ai/gemini";
import * as I from "@/lib/ai/insights";
import { isRealDepartment } from "@/lib/departments";
import {
  AbcTool, AnomaliesTool, BasketTool, DeadTool, DupsTool, ForecastTool, HealthTool, PeakTool, PricesTool, ReorderTool, RiskTool, SegmentsTool, SellersTool, StockoutTool,
} from "@/components/ai/LocalTools";
import { AskTool, CategorizeTool, DebtTool, PhotoExpenseTool, PhotoProductTool, PromoTool, ReportTool } from "@/components/ai/GeminiTools";
import { daysLabel } from "@/components/ai/kit";

type Group = "assistant" | "stock" | "sales" | "watch";
type Tone = "rose" | "amber" | "mint" | "indigo" | "ink";
type Head = { text: string; tone: Tone };
type Tool = { id: string; group: Group; icon: IconName; cloud: boolean; Comp: React.FC<{ v: Snapshot }> };

const TOOLS: Tool[] = [
  { id: "ask", group: "assistant", icon: "sparkle", cloud: true, Comp: AskTool },
  { id: "report", group: "assistant", icon: "receipt", cloud: true, Comp: ReportTool },
  { id: "debt", group: "assistant", icon: "whatsapp", cloud: true, Comp: DebtTool },
  { id: "promo", group: "assistant", icon: "send", cloud: true, Comp: PromoTool },
  { id: "photoProduct", group: "assistant", icon: "camera", cloud: true, Comp: PhotoProductTool },
  { id: "photoExpense", group: "assistant", icon: "wallet", cloud: true, Comp: PhotoExpenseTool },
  { id: "categorize", group: "assistant", icon: "layers", cloud: true, Comp: CategorizeTool },
  { id: "stockout", group: "stock", icon: "clock", cloud: false, Comp: StockoutTool },
  { id: "reorder", group: "stock", icon: "truck", cloud: false, Comp: ReorderTool },
  { id: "dead", group: "stock", icon: "box", cloud: false, Comp: DeadTool },
  { id: "abc", group: "stock", icon: "star", cloud: false, Comp: AbcTool },
  { id: "prices", group: "stock", icon: "tag", cloud: false, Comp: PricesTool },
  { id: "dups", group: "stock", icon: "grid", cloud: false, Comp: DupsTool },
  { id: "forecast", group: "sales", icon: "trend", cloud: false, Comp: ForecastTool },
  { id: "peak", group: "sales", icon: "flame", cloud: false, Comp: PeakTool },
  { id: "basket", group: "sales", icon: "cart", cloud: false, Comp: BasketTool },
  { id: "segments", group: "sales", icon: "users", cloud: false, Comp: SegmentsTool },
  { id: "risk", group: "sales", icon: "book", cloud: false, Comp: RiskTool },
  { id: "anomalies", group: "watch", icon: "alert", cloud: false, Comp: AnomaliesTool },
  { id: "sellers", group: "watch", icon: "eye", cloud: false, Comp: SellersTool },
  { id: "health", group: "watch", icon: "shield", cloud: false, Comp: HealthTool },
];
const GROUPS: Group[] = ["assistant", "stock", "sales", "watch"];

export default function AiCenterPage() {
  const { t, money, lang } = useI18n();
  const { snap } = useStore();
  const [open, setOpen] = useState<string | null>(null);
  const gemini = aiConfigured();

  // what each tool finds right now (on this device; a few tenths of a second for a big shop)
  const heads = useMemo<Record<string, Head> | null>(() => {
    if (!snap) return null;
    const ok = (text?: string): Head => ({ text: text ?? t("ai.h.ok"), tone: "mint" });
    const n = (count: number, key: string, tone: Tone, params: Record<string, string | number> = {}): Head =>
      count ? { text: t(key, { n: count, ...params }), tone } : ok();
    const so = I.stockouts(snap).filter((r) => r.daysLeft <= 7);
    const ro = I.reorderPlan(snap, 14);
    const dead = I.deadStockRows(snap, 60);
    const abc = I.abc(snap);
    const fc = I.forecast(snap);
    const pk = I.peakMap(snap);
    const risk = I.creditRisk(snap);
    const seg = I.segments(snap).rows.filter((r) => r.segment === "atRisk" || r.segment === "sleeping");
    const hl = I.health(snap);
    const wd = (d: number) => new Intl.DateTimeFormat(lang, { weekday: "long" }).format(new Date(2024, 0, 7 + d));
    const top = pk.top[0];
    const homeless = snap.products.filter((p) => p.active && (!p.categoryId || !snap.categories.some((c) => c.id === p.categoryId)) && !isRealDepartment(p.categoryId)).length;
    return {
      ask: { text: t("ai.ask.q1"), tone: "indigo" },
      report: { text: `${daysLabel(7, lang)}: ${money(I.facts(snap, 7).revenue)}`, tone: "indigo" },
      debt: n(risk.length, "ai.h.debt", "amber"),
      promo: { text: t("ai.promo.offer"), tone: "indigo" },
      photoProduct: { text: t("ai.photo.take"), tone: "indigo" },
      photoExpense: { text: t("ai.photo.take"), tone: "indigo" },
      categorize: n(homeless, "ai.h.categorize", "amber"),
      stockout: n(so.length, "ai.h.stockout", so.some((r) => r.daysLeft <= 2) ? "rose" : "amber"),
      reorder: n(ro.reduce((a, g) => a + g.lines.length, 0), "ai.h.reorder", "indigo", { x: money(ro.reduce((a, g) => a + g.total, 0)) }),
      dead: n(dead.rows.length, "ai.h.dead", "amber", { x: money(dead.value) }),
      abc: abc.counts.A ? { text: t("ai.h.abc", { n: abc.counts.A }), tone: "indigo" } : ok(t("ai.empty")),
      prices: n(I.priceReview(snap).length, "ai.h.prices", "rose"),
      dups: n(I.duplicates(snap).length, "ai.h.dups", "amber"),
      forecast: { text: t("ai.h.forecast", { x: money(fc.total) }), tone: fc.change >= 0 ? "mint" : "amber" },
      peak: top ? { text: t("ai.h.peak", { d: wd(top.day), h: `${String(top.hour).padStart(2, "0")}:00` }), tone: "indigo" } : ok(t("ai.empty")),
      basket: n(I.basketPairs(snap).pairs.length, "ai.h.basket", "indigo"),
      segments: n(seg.length, "ai.h.segments", "amber"),
      risk: n(risk.filter((r) => r.level === "high").length, "ai.h.risk", "rose"),
      anomalies: n(I.anomalies(snap).length, "ai.h.anomalies", "amber"),
      sellers: n(I.sellerWatch(snap).filter((r) => r.flags.length).length, "ai.h.sellers", "amber"),
      health: { text: t("ai.h.health", { n: hl.score }), tone: hl.score >= 75 ? "mint" : hl.score >= 50 ? "amber" : "rose" },
    };
  }, [snap, t, money, lang]);

  if (!snap || !heads) return <div className="grid h-full place-items-center text-sm font-bold text-ink-400">{t("common.loading")}</div>;
  const tool = TOOLS.find((x) => x.id === open);
  const localCount = TOOLS.filter((x) => !x.cloud).length;
  const score = Number(heads.health.text.match(/\d+/)?.[0] ?? 0);

  return (
    <div className="flex h-full flex-col">
      <PageHead icon="sparkle" title={t("ai.title")}
        sub={t("ai.sub", { n: TOOLS.length, shop: snap.shop.name, local: localCount, cloud: TOOLS.length - localCount })} />
      <PageBody>
        {/* the shop at a glance: its health, and the three things that need it most */}
        <div className="mb-4 grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
          <button onClick={() => setOpen("health")}
            className="flex items-center gap-4 rounded-3xl border border-ink-100 bg-white p-4 text-start transition hover:border-indigo-300 dark:border-white/[0.07] dark:bg-ink-900">
            <div className="relative grid size-20 shrink-0 place-items-center rounded-full"
              style={{ background: `conic-gradient(${score >= 75 ? "#10b981" : score >= 50 ? "#f59e0b" : "#e11d48"} ${score * 3.6}deg, rgba(148,163,184,.18) 0)` }}>
              <span className="grid size-16 place-items-center rounded-full bg-white text-xl font-extrabold tnum dark:bg-ink-900">{score}</span>
            </div>
            <span>
              <span className="block text-[15px] font-extrabold">{t("ai.t.health")}</span>
              <span className="block text-[11.5px] font-bold text-ink-500">{t("ai.s.health")}</span>
            </span>
          </button>
          <div className="grid gap-2 sm:grid-cols-3">
            {(["stockout", "risk", "anomalies"] as const).map((id) => (
              <button key={id} onClick={() => setOpen(id)}
                className="rounded-3xl border border-ink-100 bg-white p-3 text-start transition hover:border-indigo-300 dark:border-white/[0.07] dark:bg-ink-900">
                <span className="text-[11px] font-extrabold text-ink-400">{t(`ai.t.${id}`)}</span>
                <span className={cx("mt-1 block text-[14px] font-extrabold leading-6", toneText(heads[id].tone))}>{heads[id].text}</span>
              </button>
            ))}
          </div>
        </div>

        <div className={cx("mb-4 flex flex-wrap items-center gap-2 rounded-2xl px-3 py-2.5 text-[12px] font-bold",
          gemini ? "bg-mint-50 text-mint-800 dark:bg-mint-500/10 dark:text-mint-300" : "bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300")}>
          <Icon name={gemini ? "check" : "sparkle"} size={15} />
          <span className="min-w-0 flex-1">{t(gemini ? "ai.geminiOn" : "ai.geminiOff")}</span>
          {!gemini ? <Link href="/settings"><Button size="xs" variant="gold">{t("ai.openSettings")}</Button></Link> : null}
        </div>

        {GROUPS.map((g) => (
          <section key={g} className="mb-5">
            <h2 className="mb-2 text-[13px] font-extrabold text-ink-700 dark:text-ink-100">{t(`ai.group.${g}`)}</h2>
            <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
              {TOOLS.filter((x) => x.group === g).map((x) => (
                <button key={x.id} onClick={() => setOpen(x.id)}
                  className="group flex gap-3 rounded-2xl border border-ink-100 bg-white p-3 text-start transition hover:-translate-y-0.5 hover:border-indigo-300 hover:shadow-sm dark:border-white/[0.07] dark:bg-ink-900">
                  <span className={cx("grid size-10 shrink-0 place-items-center rounded-xl text-white",
                    x.cloud ? "bg-gradient-to-br from-indigo-600 to-mint-500" : "bg-ink-900 dark:bg-white dark:text-ink-950")}>
                    <Icon name={x.icon} size={18} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-[13px] font-extrabold text-ink-900 dark:text-white">{t(`ai.t.${x.id}`)}</span>
                      <Badge tone={x.cloud ? "indigo" : "slate"}>{x.cloud ? t("ai.cloud") : t("ai.local")}</Badge>
                    </span>
                    <span className="mt-0.5 line-clamp-2 block text-[11px] font-bold leading-5 text-ink-500 dark:text-ink-300">{t(`ai.s.${x.id}`)}</span>
                    <span className={cx("mt-1 block truncate text-[12px] font-extrabold", toneText(heads[x.id].tone))}>{heads[x.id].text}</span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        ))}
      </PageBody>

      {tool ? (
        <Modal open onClose={() => setOpen(null)} size="lg" icon={tool.icon} title={t(`ai.t.${tool.id}`)} sub={t(`ai.s.${tool.id}`)}>
          <tool.Comp v={snap} />
        </Modal>
      ) : null}
    </div>
  );
}

function toneText(tone: Tone) {
  return tone === "rose" ? "text-rose-600" : tone === "amber" ? "text-amber-700 dark:text-amber-300" : tone === "mint" ? "text-mint-700 dark:text-mint-300" : tone === "indigo" ? "text-indigo-700 dark:text-indigo-300" : "text-ink-800 dark:text-ink-100";
}
