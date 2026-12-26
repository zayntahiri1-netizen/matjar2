"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useI18n } from "@/lib/i18n";
import { InstallButton } from "./PWA";
import { Badge, Button, Icon, Modal, cx } from "./ui";

/* ─────────────── CSS-only product previews (real UI, static data) ─────────────── */

export function PhoneMock() {
  const { t, money } = useI18n();
  return (
    <div className="relative mx-auto w-[268px] shrink-0">
      <div className="rounded-[34px] border-[9px] border-ink-950 bg-ink-950 shadow-[0_30px_70px_-25px_rgba(6,15,29,.75)]">
        <div className="relative overflow-hidden rounded-[26px] bg-[#f5f7fb] dark:bg-ink-900">
          <div className="absolute top-1.5 left-1/2 z-10 h-4 w-20 -translate-x-1/2 rounded-full bg-ink-950" />
          {/* status + tabs */}
          <div className="bg-white pt-5 dark:bg-ink-900">
            <div className="flex items-center gap-1 px-2 pb-1.5">
              {["فاتورة 1", "محمد", "+"].map((x, i) => (
                <span key={i} className={cx("rounded-lg px-1.5 py-1 text-[8px] font-extrabold", i === 0 ? "bg-brand-50 text-brand-700 ring-1 ring-brand-400 dark:bg-brand-500/15 dark:text-brand-300" : "bg-ink-100 text-ink-500 dark:bg-white/10")}>{x}</span>
              ))}
              <span className="ms-auto flex items-center gap-0.5 rounded-md bg-emerald-50 px-1 py-0.5 text-[7px] font-extrabold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                <span className="size-1 rounded-full bg-emerald-500" /> online
              </span>
            </div>
            <div className="px-2 pb-1.5">
              <div className="flex items-center gap-1 rounded-lg border border-ink-200 bg-white px-2 py-1.5 text-[8px] font-bold text-ink-400 dark:border-white/10 dark:bg-white/5">
                <Icon name="search" size={9} /> {t("pos.search").slice(0, 22)}…
              </div>
            </div>
            {/* open amount strip with margins */}
            <div className="mx-2 mb-1.5 rounded-lg border border-dashed border-gold-500/70 bg-gold-400/10 px-1.5 py-1">
              <div className="flex items-center gap-1">
                <span className="grid size-4 place-items-center rounded bg-gradient-to-br from-gold-500 to-amber-300 text-ink-900"><Icon name="cash" size={8} /></span>
                <span className="tnum flex-1 rounded bg-white px-1.5 py-0.5 text-[9px] font-extrabold dark:bg-ink-900">100</span>
                <span className="rounded bg-gold-500 px-1.5 py-0.5 text-[7px] font-extrabold text-white">+ Enter</span>
              </div>
              <div className="mt-1 flex gap-0.5">
                {["6.5%", "10%", "15%", "20%"].map((m, i) => (
                  <span key={m} className={cx("rounded px-1 py-0.5 text-[6.5px] font-extrabold", i === 2 ? "bg-mint-500 text-white" : "bg-white text-ink-500 dark:bg-ink-900 dark:text-ink-300")}>{m}</span>
                ))}
                <span className="rounded bg-white px-1 py-0.5 text-[6.5px] font-extrabold text-ink-500 dark:bg-ink-900">{t("free.manual")}</span>
              </div>
            </div>
          </div>
          {/* product grid */}
          <div className="grid grid-cols-3 gap-1 px-2 pb-2">
            {[
              ["🫒", "زيت زيتون", 78], ["🥛", "حليب 1ل", 8], ["👕", "قميص قطن", 129],
              ["🌸", "مسك أبيض", 1.8], ["📱", "Galaxy A15", 1749], ["🧱", "إسمنت 50ك", 78],
            ].map(([e, n, p], i) => (
              <div key={i} className="rounded-lg border border-ink-100 bg-white p-1 dark:border-white/[0.07] dark:bg-ink-900/70">
                <div className="grid h-7 place-items-center rounded bg-brand-50 text-[13px] dark:bg-white/5">{e as string}</div>
                <p className="mt-0.5 truncate text-[6.5px] font-extrabold">{n as string}</p>
                <p className="tnum text-[7px] font-extrabold text-brand-700 dark:text-brand-300">{money(Number(p))}</p>
              </div>
            ))}
          </div>
          {/* invoice + pinned payment bar */}
          <div className="border-t border-ink-100 bg-white px-2 py-1.5 dark:border-white/[0.07] dark:bg-ink-900">
            <div className="space-y-1">
              {[["🫒 زيت زيتون × 2", money(156)], ["💵 ثمن حرّ 100", money(100)]].map(([l, v], i) => (
                <div key={i} className="flex items-center justify-between text-[7.5px] font-bold">
                  <span className="truncate">{l}</span><span className="tnum">{v}</span>
                </div>
              ))}
            </div>
            <div className="mt-1 flex items-center justify-between rounded-lg bg-ink-950 px-2 py-1 text-white dark:bg-white dark:text-ink-950">
              <span className="text-[7px] font-extrabold uppercase opacity-75">{t("pos.total")}</span>
              <span className="tnum text-[11px] font-extrabold">{money(256)}</span>
            </div>
            <div className="mt-1 grid grid-cols-3 gap-1">
              <span className="rounded-md bg-mint-500 py-1 text-center text-[7px] font-extrabold text-white">{t("pos.payCash")}</span>
              <span className="rounded-md bg-gold-400 py-1 text-center text-[7px] font-extrabold text-ink-900">{t("pos.payCredit")}</span>
              <span className="rounded-md bg-ink-900 py-1 text-center text-[7px] font-extrabold text-white dark:bg-white dark:text-ink-950">{t("pos.paySplit")}</span>
            </div>
            <p className="mt-1 text-center text-[6px] font-bold text-ink-400">sticky bottom · {t("free.enterNext")}</p>
          </div>
        </div>
      </div>
      <span className="absolute -bottom-5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-ink-950/85 px-2.5 py-1 text-[9px] font-extrabold text-white dark:bg-white/90 dark:text-ink-950">
        📱 {t("store.mock.pos")}
      </span>
    </div>
  );
}

export function TabletMock() {
  const { t, money, num } = useI18n();
  const bars = [38, 52, 44, 66, 58, 74, 62, 88, 70, 94, 80, 100];
  return (
    <div className="relative mx-auto w-[430px] max-w-full shrink-0">
      <div className="rounded-[26px] border-[10px] border-ink-950 bg-ink-950 shadow-[0_36px_80px_-28px_rgba(6,15,29,.8)]">
        <div className="overflow-hidden rounded-[18px] bg-[#f5f7fb] dark:bg-ink-950">
          <div className="flex items-center gap-2 border-b border-ink-100 bg-white px-3 py-2 dark:border-white/[0.07] dark:bg-ink-900">
            <span className="grid size-6 place-items-center rounded-lg bg-gradient-to-br from-brand-600 to-mint-500 text-[10px] font-black text-white">T</span>
            <span className="text-[9px] font-extrabold">{t("nav.dashboard")}</span>
            <span className="ms-auto flex items-center gap-1 rounded-md bg-emerald-50 px-1.5 py-0.5 text-[7px] font-extrabold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">☁ {t("status.online")}</span>
            <span className="rounded-md bg-ink-100 px-1.5 py-0.5 text-[7px] font-extrabold text-ink-500 dark:bg-white/10">MAD</span>
          </div>
          <div className="grid grid-cols-4 gap-1.5 p-2">
            {[
              [t("kpi.profitToday"), money(4218), "text-emerald-600"],
              [t("kpi.liquidity"), money(407729), ""],
              [t("kpi.capital"), money(448927), ""],
              [t("kpi.netDebt"), money(24880), "text-amber-600"],
            ].map(([l, v, c], i) => (
              <div key={i} className="rounded-lg border border-ink-100 bg-white p-1.5 dark:border-white/[0.07] dark:bg-ink-900/70">
                <p className="truncate text-[6px] font-extrabold text-ink-400">{l as string}</p>
                <p className={cx("tnum truncate text-[9.5px] font-extrabold", c as string)}>{v as string}</p>
              </div>
            ))}
          </div>
          <div className="mx-2 mb-2 rounded-lg border border-ink-100 bg-white p-1.5 dark:border-white/[0.07] dark:bg-ink-900/70">
            <p className="mb-1 text-[6.5px] font-extrabold text-ink-400">{t("dash.equation")}</p>
            <div className="flex items-center gap-1">
              {[["407.7K", "bg-brand-500/15 text-brand-700"], ["+ 41.2K", "bg-indigo-500/15 text-indigo-700"], ["+ 32.4K", "bg-amber-500/15 text-amber-700"], ["− 7.5K", "bg-rose-500/15 text-rose-700"], ["= 448.9K", "bg-gradient-to-br from-emerald-500 to-mint-400 text-white"]].map(([v, c], i) => (
                <span key={i} className={cx("tnum flex-1 rounded px-1 py-1 text-center text-[7px] font-extrabold", c as string)}>{v as string}</span>
              ))}
            </div>
          </div>
          <div className="mx-2 mb-2 rounded-lg border border-ink-100 bg-white p-1.5 dark:border-white/[0.07] dark:bg-ink-900/70">
            <div className="mb-1 flex items-center justify-between">
              <p className="text-[6.5px] font-extrabold text-ink-400">{t("dash.trend")}</p>
              <p className="tnum text-[6.5px] font-extrabold text-emerald-600">+{num(18, 0)}%</p>
            </div>
            <div className="flex h-14 items-end gap-[3px]">
              {bars.map((b, i) => (
                <span key={i} className="flex-1 rounded-t bg-gradient-to-t from-brand-600 to-mint-400" style={{ height: `${b}%`, opacity: 0.35 + (b / 100) * 0.65 }} />
              ))}
            </div>
          </div>
          <div className="mx-2 mb-2 rounded-lg border border-ink-100 bg-white p-1.5 dark:border-white/[0.07] dark:bg-ink-900/70">
            <p className="mb-1 text-[6.5px] font-extrabold text-ink-400">{t("dash.cashVsCredit")}</p>
            <div className="flex h-2 overflow-hidden rounded-full">
              <span className="bg-mint-500" style={{ width: "58%" }} />
              <span className="bg-sky-500" style={{ width: "12%" }} />
              <span className="bg-amber-400" style={{ width: "30%" }} />
            </div>
            <div className="mt-1 flex gap-2 text-[6px] font-extrabold text-ink-400">
              <span>● {t("pos.cash")} 58%</span><span className="text-sky-500">● {t("pos.card")} 12%</span><span className="text-amber-500">● {t("pos.credit")} 30%</span>
            </div>
          </div>
        </div>
      </div>
      <span className="absolute -bottom-5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-ink-950/85 px-2.5 py-1 text-[9px] font-extrabold text-white dark:bg-white/90 dark:text-ink-950">
        📲 {t("store.mock.dash")}
      </span>
    </div>
  );
}

export function DesktopMock() {
  const { t, money, num } = useI18n();
  return (
    <div className="relative mx-auto w-full max-w-[560px]">
      <div className="overflow-hidden rounded-xl border border-ink-200 bg-white shadow-[0_30px_70px_-30px_rgba(6,15,29,.7)] dark:border-white/10 dark:bg-ink-900">
        <div className="flex items-center gap-1.5 border-b border-ink-100 bg-ink-50 px-2.5 py-1.5 dark:border-white/[0.07] dark:bg-white/[0.03]">
          <span className="size-2 rounded-full bg-rose-400" /><span className="size-2 rounded-full bg-amber-400" /><span className="size-2 rounded-full bg-emerald-400" />
          <span className="tnum mx-auto rounded bg-white px-2 py-0.5 text-[7px] font-bold text-ink-400 dark:bg-ink-900">https://pos.tahiro.app/reports</span>
        </div>
        <div className="flex">
          <div className="w-24 shrink-0 space-y-1 bg-ink-950 p-1.5">
            {[["dashboard", t("nav.dashboard")], ["cart", t("nav.pos")], ["box", t("nav.inventory")], ["truck", t("nav.purchases")], ["book", t("nav.ledger")], ["users", t("nav.staff")], ["chart", t("nav.reports")], ["tag", t("nav.recall")]].map(([i, l], k) => (
              <div key={k} className={cx("flex items-center gap-1 rounded px-1.5 py-1 text-[7px] font-extrabold", k === 6 ? "bg-brand-600/30 text-white" : "text-ink-300")}>
                <Icon name={i as "chart"} size={8} /> <span className="truncate">{l as string}</span>
              </div>
            ))}
          </div>
          <div className="min-w-0 flex-1 p-2">
            <div className="grid grid-cols-4 gap-1.5">
              {[[t("rep.netProfit"), money(38420)], [t("rep.revenue"), money(214880)], [t("pur.title"), money(96300)], [t("kpi.capital"), money(448927)]].map(([l, v], i) => (
                <div key={i} className="rounded-lg border border-ink-100 bg-white p-1.5 dark:border-white/[0.07] dark:bg-ink-900/70">
                  <p className="truncate text-[6px] font-extrabold text-ink-400">{l as string}</p>
                  <p className="tnum truncate text-[9px] font-extrabold">{v as string}</p>
                </div>
              ))}
            </div>
            <div className="mt-1.5 grid grid-cols-2 gap-1.5">
              <div className="rounded-lg border border-ink-100 bg-white p-1.5 dark:border-white/[0.07] dark:bg-ink-900/70">
                <p className="mb-1 text-[6.5px] font-extrabold text-ink-400">{t("bs.title")}</p>
                {[["cash+bank", "407.7K"], ["inventory", "41.2K"], ["receivables", "32.4K"], ["= assets", "481.3K"]].map(([a, b], i) => (
                  <div key={i} className="flex justify-between text-[6.5px] font-bold">
                    <span className="text-ink-400">{a}</span><span className="tnum">{b}</span>
                  </div>
                ))}
              </div>
              <div className="rounded-lg border border-ink-100 bg-white p-1.5 dark:border-white/[0.07] dark:bg-ink-900/70">
                <p className="mb-1 text-[6.5px] font-extrabold text-ink-400">{t("peak.title")}</p>
                <div className="flex h-10 items-end gap-[2px]">
                  {Array.from({ length: 18 }, (_, i) => 20 + Math.abs(Math.sin(i / 2)) * 80).map((h, i) => (
                    <span key={i} className="flex-1 rounded-t bg-gradient-to-t from-brand-600 to-mint-400" style={{ height: `${h}%`, opacity: 0.3 + (h / 100) * 0.7 }} />
                  ))}
                </div>
              </div>
            </div>
            <div className="mt-1.5 overflow-hidden rounded-lg border border-ink-100 bg-white dark:border-white/[0.07] dark:bg-ink-900/70">
              <div className="grid grid-cols-5 gap-1 bg-ink-50 px-1.5 py-1 text-[6px] font-extrabold text-ink-400 dark:bg-white/[0.04]">
                <span>{t("common.product")}</span><span className="text-end">{t("inv.sold")}</span><span className="text-end">{t("inv.purchased")}</span><span className="text-end">{t("kpi.sellThrough")}</span><span className="text-end">{t("rep.grossProfit")}</span>
              </div>
              {[["🫒 زيت زيتون بلدي", "128 L", "140 L", "91%", money(2048)], ["📱 Galaxy A15", "7", "9", "78%", money(2093)], ["👕 قميص قطني", "22", "30", "73%", money(1100)], ["🌸 مسك أبيض", "840 ml", "1000 ml", "84%", money(756)]].map((r, i) => (
                <div key={i} className="grid grid-cols-5 gap-1 border-t border-ink-100 px-1.5 py-1 text-[6.5px] font-bold dark:border-white/[0.06]">
                  <span className="truncate">{r[0]}</span><span className="tnum text-end">{r[1]}</span><span className="tnum text-end">{r[2]}</span><span className="tnum text-end text-emerald-600">{r[3]}</span><span className="tnum text-end">{r[4]}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      <span className="absolute -bottom-5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-ink-950/85 px-2.5 py-1 text-[9px] font-extrabold text-white dark:bg-white/90 dark:text-ink-950">
        🖥️ {t("store.mock.reports")} · {t("common.device")}
      </span>
    </div>
  );
}

/* ─────────────── platform / download cards ─────────────── */

type Target = { id: string; emoji: string; nameKey: string; subKey: string; status: "live" | "store"; steps: string[] };

const TARGETS: Target[] = [
  { id: "web", emoji: "🌐", nameKey: "store.p.web", subKey: "store.p.web.sub", status: "live", steps: ["open https://pos.tahiro.app", "browser menu → Install app / Add to home screen", "runs offline through the service worker"] },
  { id: "play", emoji: "🤖", nameKey: "store.p.play", subKey: "store.p.play.sub", status: "store", steps: ["cd wrappers/android-twa", "bubblewrap init --manifest https://pos.tahiro.app/manifest.webmanifest", "bubblewrap build  →  app-release-signed.aab", "upload the .aab to Play Console (assetlinks.json is already served)"] },
  { id: "huawei", emoji: "📲", nameKey: "store.p.huawei", subKey: "store.p.huawei.sub", status: "store", steps: ["bash wrappers/android-huawei/setup-icons.sh", "cd wrappers/android-huawei && ./gradlew assembleRelease", "sign with your AppGallery key", "upload app-release.apk — zero Google Play Services"] },
  { id: "win", emoji: "🪟", nameKey: "store.p.windows", subKey: "store.p.windows.sub", status: "store", steps: ["cd wrappers/desktop && npm i", "npm run dist:win  →  NSIS installer + portable exe"] },
  { id: "mac", emoji: "", nameKey: "store.p.mac", subKey: "store.p.mac.sub", status: "store", steps: ["cd wrappers/desktop && npm i", "npm run dist:mac  →  dmg (Intel + Apple Silicon)"] },
  { id: "linux", emoji: "🐧", nameKey: "store.p.linux", subKey: "store.p.linux.sub", status: "store", steps: ["cd wrappers/desktop && npm i", "npm run dist:linux  →  AppImage · deb · rpm"] },
];

export function PlatformCards() {
  const { t } = useI18n();
  const [how, setHow] = useState<Target | null>(null);
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {TARGETS.map((x) => (
          <div key={x.id} className="group relative flex flex-col overflow-hidden rounded-3xl border border-ink-100 bg-white p-4 shadow-card transition hover:-translate-y-1 hover:border-brand-300 hover:shadow-pop dark:border-white/[0.07] dark:bg-ink-900/70">
            <div className="pointer-events-none absolute -top-16 -end-16 size-40 rounded-full bg-brand-500/10 blur-2xl transition group-hover:bg-brand-500/20" />
            <div className="flex items-start gap-3">
              <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-ink-50 text-2xl dark:bg-white/[0.06]">{x.emoji}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-extrabold">{t(x.nameKey)}</p>
                <p className="mt-0.5 text-[11px] font-bold leading-relaxed text-ink-400">{t(x.subKey)}</p>
              </div>
            </div>
            <div className="mt-3">
              <Badge tone={x.status === "live" ? "mint" : "teal"} icon={x.status === "live" ? "check" : "clock"}>
                {t(x.status === "live" ? "store.p.available" : "store.p.soon")}
              </Badge>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {x.id === "web" ? (
                <>
                  <Link href="/" className="flex-1"><Button size="sm" block icon="cart">{t("store.p.openWeb")}</Button></Link>
                  <InstallButton />
                </>
              ) : (
                <Button size="sm" variant="outline" block icon="download" onClick={() => setHow(x)}>{t("store.p.how")}</Button>
              )}
            </div>
          </div>
        ))}
      </div>

      <Modal open={Boolean(how)} onClose={() => setHow(null)} size="md" icon="download"
        title={how ? `${t("store.p.how")} · ${t(how.nameKey)}` : ""} sub={how ? t(how.subKey) : ""}>
        <div className="space-y-3">
          <ol className="space-y-1.5">
            {(how?.steps ?? []).map((s, i) => (
              <li key={i} className="flex items-start gap-2 rounded-xl bg-ink-50 p-2.5 dark:bg-white/[0.04]">
                <span className="tnum grid size-5 shrink-0 place-items-center rounded-md bg-brand-600 text-[10px] font-extrabold text-white">{i + 1}</span>
                <code className="tnum min-w-0 flex-1 break-words font-mono text-[11.5px] font-bold text-ink-700 dark:text-ink-200">{s}</code>
              </li>
            ))}
          </ol>
          <p className="rounded-xl border border-ink-100 p-2.5 text-[11px] font-bold leading-relaxed text-ink-500 dark:border-white/10 dark:text-ink-300">
            docs/DEPLOY.md · wrappers/{how?.id === "play" ? "android-twa" : how?.id === "huawei" ? "android-huawei" : how?.id === "web" ? "—" : "desktop"}
          </p>
          <div className="flex flex-wrap gap-1.5">
            <Badge tone="mint" icon="wifiOff">offline-first</Badge>
            <Badge tone="teal" icon="cloud">auto sync</Badge>
            <Badge tone="indigo" icon="scan">barcode + thermal print</Badge>
            <Badge tone="amber" icon="globe">6 langs · 29 currencies</Badge>
          </div>
        </div>
      </Modal>
    </>
  );
}

/* ─────────────── FAQ accordion ─────────────── */

export function Faq() {
  const { t } = useI18n();
  const [open, setOpen] = useState(0);
  const qs = [1, 2, 3, 4, 5, 6, 7];
  return (
    <div className="mx-auto max-w-3xl space-y-2">
      {qs.map((i) => {
        const active = open === i;
        return (
          <div key={i} className={cx("overflow-hidden rounded-2xl border bg-white transition dark:bg-ink-900/70", active ? "border-brand-400 shadow-card" : "border-ink-100 dark:border-white/[0.07]")}>
            <button onClick={() => setOpen(active ? -1 : i)} className="flex w-full items-center gap-3 px-4 py-3 text-start">
              <span className={cx("grid size-7 shrink-0 place-items-center rounded-xl transition", active ? "bg-brand-600 text-white" : "bg-ink-100 text-ink-500 dark:bg-white/10 dark:text-ink-300")}>
                <Icon name={active ? "minus" : "plus"} size={14} />
              </span>
              <span className="min-w-0 flex-1 text-[13.5px] font-extrabold">{t(`store.q${i}`)}</span>
            </button>
            {active ? (
              <p className="anim-fade-up border-t border-ink-100 px-4 py-3 text-[12.5px] font-bold leading-relaxed text-ink-600 dark:border-white/[0.07] dark:text-ink-200">
                {t(`store.a${i}`)}
              </p>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
