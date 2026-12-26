"use client";

import { decimalInput } from "@/lib/money";
import React, { useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { LANGS } from "@/lib/i18n/dict";
import { CURRENCIES, FX } from "@/lib/i18n/geo";
import { useStore, DEVICE_ICON } from "@/lib/store";
import { STOREFRONT_URL } from "@/lib/firebase";
import { PageBody, PageHead, SectionCard } from "@/components/Page";
import { Badge, Button, Card, Field, Icon, Input, Select, TD, TH, TableWrap, Textarea, Toggle, cx } from "@/components/ui";
import { SHOP_TYPES, shopTypeName, unitSymbol } from "@/lib/units";
import { MARGIN_PRESETS } from "@/lib/cart";
import { download } from "@/lib/download";
import { capital } from "@/lib/metrics";
import { InstallButton, usePWA } from "@/components/PWA";
import { bridge, isStandalone, nativePlatform, nativeVersion } from "@/lib/native";
import { listsFromBackup } from "@/lib/shops";
import { SignOutButton } from "@/components/AccountMenu";
import { AiSection, ShopsSection, storefrontUrl } from "@/components/SettingsShops";
import { printNow } from "@/lib/print";
import { OwnerConfirm } from "@/components/OwnerConfirm";
import type { Lists } from "@/lib/types";

export default function SettingsPage() {
  const {
    t, lang, setLang, currency, setCurrency, secondaryCurrency, setSecondaryCurrency, fxRate, setFxRate,
    numbering, setNumbering, money, num, date, detected, currencyName, locale,
  } = useI18n();
  const { snap, lists, upsert, status, pending, lastSync, syncNow, resetDemo, resetEmpty, replaceSnapshot, device, setDevice, notify, account } = useStore();
  const fileRef = useRef<HTMLInputElement>(null);
  // wipe, demo data and restore replace everything on every device: the owner's password first
  const [ask, setAsk] = useState<{ kind: "wipe" | "demo" | "restore"; next?: Lists } | null>(null);
  const pwa = usePWA();
  const [theme, setThemeState] = useState(() => (typeof document !== "undefined" && document.documentElement.classList.contains("dark") ? "dark" : "light"));

  if (!snap) return <div className="grid h-full place-items-center text-sm font-bold text-ink-400">{t("common.loading")}</div>;

  const shop = snap.shop;
  const cap = capital(snap);
  const setShop = (patch: Partial<typeof shop>, summary: string) => {
    upsert("shops", { ...shop, ...patch } as unknown as Record<string, unknown>, summary);
    notify(t("set.saved"));
  };
  const setTheme = (v: "light" | "dark") => {
    setThemeState(v);
    document.documentElement.classList.toggle("dark", v === "dark");
    document.documentElement.style.colorScheme = v;
    try { localStorage.setItem("tahiro.theme", v); } catch { /* ignore */ }
  };

  // every shop goes into the backup (the one-shop files of earlier versions can still be restored)
  const backup = () => {
    download(`tahiro-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ exportedAt: new Date().toISOString(), device, format: 2, snapshot: lists ?? snap }, null, 2), "application/json");
    notify(t("set.backupNow"));
  };

  const restore = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as { snapshot?: unknown };
      const next = listsFromBackup(parsed?.snapshot ?? parsed);
      if (!next || !Array.isArray(next.products)) throw new Error("bad file");
      setAsk({ kind: "restore", next });
    } catch {
      notify("restore failed", "err");
    }
  };

  return (
    <div className="flex h-full flex-col">
      <PageHead icon="settings" title={t("set.title")} sub={`${t("app.name")} · ${t("app.specialty")} · ${t("app.free")}`}
        actions={<Badge tone={status === "online" ? "mint" : status === "syncing" ? "teal" : "amber"} icon={status === "offline" ? "wifiOff" : "wifi"}>{status === "online" ? t("status.online") : status === "offline" ? t("status.offline") : t("status.syncing")}</Badge>} />
      <PageBody>
        <div className="grid gap-3 xl:grid-cols-2">
          <ShopsSection />
          {/* language & region */}
          <SectionCard icon="globe" title={t("set.language")} sub={detected ? `${t("onb.country")}: ${detected.country ?? detected.lang} · ${t("onb.auto")}` : t("onb.sub")}>
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
                {LANGS.map((l) => (
                  <button key={l.id} onClick={() => { setLang(l.id as typeof lang); notify(l.label); }}
                    className={cx("flex flex-col items-center gap-1 rounded-xl border p-2 transition", lang === l.id ? "border-brand-500 bg-brand-50 dark:bg-brand-500/10" : "border-ink-200 hover:border-brand-300 dark:border-white/10")}>
                    <span className="text-xl">{l.flag}</span>
                    <span className="truncate text-[10.5px] font-extrabold">{l.label}</span>
                    <span className="text-[9px] font-bold uppercase text-ink-400">{l.dir}</span>
                  </button>
                ))}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t("onb.currency")}>
                  <Select value={currency} onChange={(e) => setCurrency(e.target.value)}>
                    {CURRENCIES.map((c) => <option key={c.code} value={c.code}>{lang === "ar" ? c.ar : c.en} — {c.code} {c.symbol}</option>)}
                  </Select>
                </Field>
                <Field label={t("set.secondary")} hint={`${t("set.fxRate")}: ${num(fxRate, 4)}`}>
                  <Select value={secondaryCurrency ?? ""} onChange={(e) => { const v = e.target.value; setSecondaryCurrency(v || null); if (v) { setShop({ secondaryCurrency: v, fxRate: FX[v] ?? fxRate }, "تغيير عملة العرض الثانية"); setFxRate(FX[v] ?? fxRate); } }}>
                    <option value="">{t("common.none")}</option>
                    {CURRENCIES.map((c) => <option key={c.code} value={c.code}>{c.code} {c.symbol}</option>)}
                  </Select>
                </Field>
              </div>
              {secondaryCurrency ? (
                <Field label={`${t("set.fxRate")} — 1 ${currency} = ? ${secondaryCurrency}`} hint={`${money(1000)} ≈ ${(1000 * fxRate).toFixed(2)} ${secondaryCurrency}`}>
                  <Input value={String(fxRate)} inputMode="decimal" onChange={(e) => { const v = Number(decimalInput(e.target.value) || 0); setFxRate(v); setShop({ fxRate: v }, "تحديث سعر الصرف"); }} className="tnum font-extrabold" />
                </Field>
              ) : null}
              <Field label={t("set.numbers")}>
                <div className="flex gap-1.5">
                  {(["latin", "arabic"] as const).map((n) => (
                    <button key={n} onClick={() => setNumbering(n)}
                      className={cx("flex-1 rounded-xl border py-2 text-[12px] font-extrabold transition", numbering === n ? "border-brand-500 bg-brand-50 text-brand-800 dark:bg-brand-500/10 dark:text-brand-200" : "border-ink-200 text-ink-500 dark:border-white/10")}>
                      {t(n === "latin" ? "set.numbersLatin" : "set.numbersArabic")}
                    </button>
                  ))}
                </div>
              </Field>
              <Field label={t("set.theme")}>
                <div className="flex gap-1.5">
                  {(["light", "dark"] as const).map((v) => (
                    <button key={v} onClick={() => setTheme(v)}
                      className={cx("flex flex-1 items-center justify-center gap-1.5 rounded-xl border py-2 text-[12px] font-extrabold transition", theme === v ? "border-brand-500 bg-brand-50 text-brand-800 dark:bg-brand-500/10 dark:text-brand-200" : "border-ink-200 text-ink-500 dark:border-white/10")}>
                      <Icon name={v === "light" ? "sun" : "moon"} size={14} />{t(v === "light" ? "set.light" : "set.dark")}
                    </button>
                  ))}
                </div>
              </Field>
              <p className="rounded-xl bg-ink-50 p-2.5 text-[11px] font-bold text-ink-500 dark:bg-white/[0.04] dark:text-ink-300">
                <Icon name="pin" size={12} className="me-1 inline" />
                locale: <span className="tnum">{locale}</span> · {t("onb.currency")}: {currencyName(currency)} · {t("status.device")}: {DEVICE_ICON[device]} {device}
              </p>
            </div>
          </SectionCard>

          {/* shop profile */}
          <SectionCard icon="bank" title={t("set.shopProfile")} sub={`${shopTypeName(shop.type, lang)} · ${shop.name}`}>
            <div className="space-y-3">
              <Field label={t("set.shopName")} required>
                <Input defaultValue={shop.name} onBlur={(e) => e.target.value !== shop.name && setShop({ name: e.target.value }, "تعديل اسم المحل")} />
              </Field>
              <Field label={t("inv.shopType")}>
                <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
                  {SHOP_TYPES.map((s) => (
                    <button key={s.id} onClick={() => setShop({ type: s.id }, `تغيير نوع المحل: ${s.id}`)}
                      className={cx("flex flex-col items-center gap-1 rounded-xl border p-2 transition", shop.type === s.id ? "border-brand-500 bg-brand-50 dark:bg-brand-500/10" : "border-ink-200 hover:border-brand-300 dark:border-white/10")}>
                      <span className="text-lg">{s.emoji}</span>
                      <span className="text-[9.5px] font-extrabold">{s.n[lang] ?? s.n.en}</span>
                    </button>
                  ))}
                </div>
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t("led.phone")}><Input defaultValue={shop.phone ?? ""} className="tnum" onBlur={(e) => setShop({ phone: e.target.value }, "تعديل هاتف المحل")} /></Field>
                <Field label={t("set.printWidth")}>
                  <Select value={shop.printWidth} onChange={(e) => setShop({ printWidth: e.target.value }, `تغيير عرض الطابعة: ${e.target.value}mm`)}>
                    <option value="58">58 mm</option><option value="80">80 mm</option><option value="share">share / PDF</option>
                  </Select>
                </Field>
              </div>
              <Field label={t("inv.name")} hint={t("set.receipt")}>
                <Textarea defaultValue={shop.receiptHeader ?? ""} onBlur={(e) => setShop({ receiptHeader: e.target.value }, "تعديل ترويسة الإيصال")} />
              </Field>
              <Field label={t("pos.note")} hint={t("pos.receipt")}>
                <Textarea defaultValue={shop.receiptFooter ?? ""} onBlur={(e) => setShop({ receiptFooter: e.target.value }, "تعديل تذييل الإيصال")} />
              </Field>
              <Field label="address"><Input defaultValue={shop.address ?? ""} onBlur={(e) => setShop({ address: e.target.value }, "تعديل العنوان")} /></Field>
            </div>
          </SectionCard>

          {/* finance */}
          <SectionCard icon="wallet" title={t("dash.equation")} sub={`${t("kpi.capital")} ${money(cap.capital)}`}>
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                {[
                  [t("kpi.drawer"), cap.drawer, "mint"], [t("led.bank"), cap.bank, "indigo"],
                  [t("kpi.stockValue"), cap.stockValue, "teal"], [t("kpi.receivables"), cap.receivables, "gold"],
                  [t("kpi.payables"), cap.payables, "rose"], [t("kpi.capital"), cap.capital, "ink"],
                ].map(([label, value, tone]) => (
                  <div key={label as string} className="rounded-xl bg-ink-50 p-2.5 dark:bg-white/[0.04]">
                    <p className="truncate text-[10px] font-extrabold text-ink-400">{label as string}</p>
                    <p className={cx("tnum amount text-[15px] font-extrabold leading-tight", tone === "mint" ? "text-emerald-600" : tone === "rose" ? "text-rose-600" : tone === "gold" ? "text-amber-600" : "")}>{money(value as number)}</p>
                  </div>
                ))}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t("set.drawer")} hint={t("led.opening")}>
                  <Input value={String(shop.openingCash)} inputMode="decimal" className="tnum font-extrabold"
                    onChange={(e) => setShop({ openingCash: Number(e.target.value.replace(/[^\d.-]/g, "") || 0) }, "تعديل رصيد الصندوق")} />
                </Field>
                <Field label={t("set.bank")}>
                  <Input value={String(shop.bankCash)} inputMode="decimal" className="tnum font-extrabold"
                    onChange={(e) => setShop({ bankCash: Number(e.target.value.replace(/[^\d.-]/g, "") || 0) }, "تعديل رصيد البنك")} />
                </Field>
              </div>
              <div className="rounded-2xl border border-ink-100 p-3 dark:border-white/10">
                <Toggle checked={shop.taxEnabled} onChange={(v) => setShop({ taxEnabled: v }, `ضريبة: ${v}`)} label={t("set.taxEnabled")} hint={`${t("set.tax")} · ${t("set.taxIncludedHint")}`} />
                {shop.taxEnabled ? (
                  <Field className="mt-2" label={t("set.taxRate")}>
                    <Input value={String(shop.taxRate)} inputMode="decimal" className="tnum font-extrabold"
                      onChange={(e) => setShop({ taxRate: Number(decimalInput(e.target.value) || 0) }, "تعديل نسبة الضريبة")} />
                  </Field>
                ) : null}
              </div>
              <Field label={t("set.defaultMargin")} hint={t("free.sub")}>
                <div className="flex flex-wrap items-center gap-1.5">
                  {MARGIN_PRESETS.map((m) => (
                    <button key={m} onClick={() => setShop({ defaultMargin: m }, `${t("set.defaultMargin")}: ${m}%`)}
                      className={cx("tnum rounded-xl border px-3 py-2 text-[12px] font-extrabold transition",
                        (shop.defaultMargin ?? 15) === m ? "border-mint-500 bg-mint-500 text-white shadow-sm" : "border-ink-200 text-ink-600 hover:border-mint-400 dark:border-white/10 dark:text-ink-200")}>
                      {num(m, 1)}%
                    </button>
                  ))}
                  <span className="tnum ms-auto text-[11.5px] font-extrabold text-ink-500 dark:text-ink-300">
                    {money(100)} → {t("free.costNow")} {money(100 * (1 - (shop.defaultMargin ?? 15) / 100))} · {t("free.profitNow")} {money(100 * ((shop.defaultMargin ?? 15) / 100))}
                  </span>
                </div>
              </Field>
              <Field label={t("set.debtSafety")} hint={`${t("dash.safety")} · ${t("dash.safetyWarn")}`}>
                <div className="flex items-center gap-2">
                  <input type="range" min={0} max={80} step={5} value={shop.debtSafetyRatio}
                    onChange={(e) => setShop({ debtSafetyRatio: Number(e.target.value) }, `خط أمان الديون: ${e.target.value}%`)}
                    className="h-2 flex-1 cursor-pointer appearance-none rounded-full bg-ink-200 accent-brand-600 dark:bg-white/15" />
                  <span className="tnum w-14 text-end text-sm font-extrabold">{num(shop.debtSafetyRatio, 0)}%</span>
                </div>
              </Field>
            </div>
          </SectionCard>

          {/* runtime targets: web · PWA · Android (Play) · Huawei (AppGallery) · desktop */}
          <SectionCard icon="layers" title={t("app.targets")} sub={`${t("app.platform")}: ${nativePlatform()} · ${t("app.version")} ${nativeVersion()}`}>
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <InstallButton />
                {pwa.standalone || bridge() ? (
                  <Badge tone="mint" icon="check">{t("app.installed")}</Badge>
                ) : (
                  <Badge tone="teal" icon="globe">Web / PWA</Badge>
                )}
                <Badge tone={pwa.swReady ? "mint" : "amber"} icon="cloud">
                  {pwa.swReady ? t("app.offlineReady") : t("status.offline")}
                </Badge>
                {pwa.updateReady ? <Badge tone="rose" icon="refresh">{t("app.updateReady")}</Badge> : null}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {([
                  ["🌐", "Website", "next start · any browser"],
                  ["📱", "Android · Play Store", "TWA (Bubblewrap) → .aab"],
                  ["📲", "Huawei · AppGallery", "WebView wrapper (no GMS) → .apk"],
                  ["🖥️", "Desktop", "Electron → exe / dmg / AppImage"],
                ] as const).map(([emoji, name, how]) => (
                  <div key={name} className="rounded-xl border border-ink-100 p-2.5 dark:border-white/10">
                    <p className="flex items-center gap-1.5 text-[12px] font-extrabold"><span>{emoji}</span>{name}</p>
                    <p className="tnum mt-0.5 text-[10px] font-bold text-ink-400">{how}</p>
                  </div>
                ))}
              </div>
              <p className="rounded-xl bg-brand-50 p-2.5 text-[11px] font-bold leading-relaxed text-brand-900 dark:bg-brand-500/10 dark:text-brand-200">
                {t("set.offlineInfo")} · service worker: <span className="tnum">{pwa.swReady ? "active" : "registering"}</span> · {t("status.device")}: {DEVICE_ICON[device]} {device}
              </p>
            </div>
          </SectionCard>

          {/* live receipt preview */}
          <SectionCard icon="receipt" title={t("rcp.preview")} sub={t("rcp.live")}
            action={<Button size="xs" variant="outline" icon="printer" onClick={() => printNow()}>{t("pos.print")}</Button>}>
            <div className="flex flex-col items-center gap-3">
              <div className={cx("w-full rounded-2xl bg-ink-100/70 p-3 dark:bg-black/30", shop.printWidth === "58" ? "receipt-58" : "receipt-80")}>
                <div className="print-area mx-auto rounded-lg border border-dashed border-ink-300 bg-white p-3 font-mono text-[11px] leading-relaxed text-ink-900"
                  style={{ maxWidth: shop.printWidth === "58" ? "58mm" : shop.printWidth === "80" ? "80mm" : "100%" }}>
                  <p className="text-center text-[12px] font-extrabold">{shop.name}</p>
                  {shop.receiptHeader ? <p className="whitespace-pre-wrap text-center">{shop.receiptHeader}</p> : null}
                  <p className="my-1 text-center">--------------------------------</p>
                  <p>{t("common.ref")}: INV-00593</p>
                  <p>{date(new Date().toISOString(), "datetime")}</p>
                  <p>{t("pos.customer")}: {t("pos.walkIn")}</p>
                  <p className="my-1">--------------------------------</p>
                  {snap.products.slice(0, 3).map((p) => (
                    <div key={p.id} className="mb-0.5">
                      <p>{p.name}</p>
                      <p className="flex justify-between">
                        <span>1 {unitSymbol(p.baseUnit)} × {money(p.sellPrice)}</span>
                        <span>{money(p.sellPrice)}</span>
                      </p>
                    </div>
                  ))}
                  <p className="my-1">--------------------------------</p>
                  <p className="flex justify-between font-extrabold"><span>{t("pos.total")}</span><span>{money(snap.products.slice(0, 3).reduce((a, p) => a + p.sellPrice, 0))}</span></p>
                  <p className="flex justify-between"><span>{t("pos.paid")}</span><span>{money(snap.products.slice(0, 3).reduce((a, p) => a + p.sellPrice, 0))}</span></p>
                  <p className="my-1 text-center">--------------------------------</p>
                  {shop.receiptFooter ? <p className="whitespace-pre-wrap text-center">{shop.receiptFooter}</p> : <p className="text-center">{t("pos.thanks")}</p>}
                  <p className="mt-1 text-center text-[9px]">Tahiro POS · {shop.printWidth}mm · {t("app.free")}</p>
                </div>
              </div>
              <div className="flex w-full gap-1.5">
                {(["58", "80", "share"] as const).map((w) => (
                  <button key={w} onClick={() => setShop({ printWidth: w }, `عرض الطباعة: ${w}`)}
                    className={cx("flex-1 rounded-xl border py-2 text-[11px] font-extrabold transition", shop.printWidth === w ? "border-brand-500 bg-brand-50 text-brand-800 dark:bg-brand-500/10 dark:text-brand-200" : "border-ink-200 text-ink-500 dark:border-white/10")}>
                    {w === "share" ? "share / PDF" : `${w} mm`}
                  </button>
                ))}
              </div>
            </div>
          </SectionCard>

          {/* sync & devices */}
          <AiSection />

          <SectionCard icon="cloud" title={t("set.sync")} sub={`${t("set.devices")} · ${t("common.device")}`}>
            <div className="space-y-3">
              <div className="flex items-center gap-2.5 rounded-2xl border border-ink-100 p-3 dark:border-white/10">
                <span className={cx("grid size-11 shrink-0 place-items-center rounded-2xl text-white", status === "online" ? "bg-emerald-500" : status === "syncing" ? "bg-brand-500" : "bg-amber-500")}>
                  <Icon name={status === "offline" ? "wifiOff" : status === "syncing" ? "refresh" : "cloud"} size={20} className={status === "syncing" ? "anim-spin" : ""} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-extrabold">{status === "online" ? t("status.online") : status === "offline" ? t("status.offline") : t("status.syncing")}</p>
                  <p className="tnum truncate text-[11px] font-bold text-ink-400">
                    {pending.length ? t("status.pending", { n: pending.length }) : `${t("set.syncNow")}: ${lastSync ? date(lastSync, "time") : "—"}`}
                  </p>
                </div>
                <Button size="sm" icon="refresh" onClick={() => { void syncNow(); notify(t("set.syncNow")); }}>{t("set.syncNow")}</Button>
              </div>

              <p className="rounded-xl bg-brand-50 p-2.5 text-[11px] font-bold leading-relaxed text-brand-900 dark:bg-brand-500/10 dark:text-brand-200">{t("set.offlineInfo")}</p>

              {/* cloud account + public storefront */}
              <div className="flex items-center gap-2.5 rounded-2xl border border-ink-100 p-3 dark:border-white/10">
                <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-ink-900 text-white dark:bg-white/10"><Icon name="user" size={20} /></span>
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-extrabold text-ink-400">{t("auth.account")}</p>
                  <p dir="ltr" className="truncate text-start text-[13px] font-extrabold">{account?.email ?? "—"}</p>
                </div>
                <div className="shrink-0"><SignOutButton block={false} size="sm" /></div>
              </div>
              <a href={storefrontUrl(shop)} target="_blank" rel="noopener noreferrer"
                className="flex items-center gap-2.5 rounded-2xl border border-mint-200 bg-mint-50/60 p-3 transition hover:border-mint-400 dark:border-mint-500/25 dark:bg-mint-500/[0.07]">
                <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-brand-600 to-mint-500 text-white"><Icon name="globe" size={20} /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-extrabold">{t("set.storefrontOpen")}</span>
                  <span className="block text-[11px] leading-relaxed font-bold text-ink-500 dark:text-ink-300">{t("set.storefrontSub")}</span>
                  <span dir="ltr" className="tnum block truncate text-start text-[11px] font-bold text-brand-700 dark:text-brand-300">{storefrontUrl(shop).replace("https://", "")}</span>
                </span>
              </a>

              <div>
                <p className="mb-1.5 text-[11px] font-extrabold text-ink-500 dark:text-ink-300">{t("status.device")}</p>
                <div className="grid grid-cols-4 gap-1.5">
                  {["phone", "tablet", "desktop", "web"].map((d) => (
                    <button key={d} onClick={() => { setDevice(d); notify(`${DEVICE_ICON[d]} ${d}`); }}
                      className={cx("flex flex-col items-center gap-1 rounded-xl border p-2.5 text-[10.5px] font-extrabold transition", device === d ? "border-brand-500 bg-brand-50 text-brand-800 dark:bg-brand-500/10 dark:text-brand-200" : "border-ink-200 text-ink-500 dark:border-white/10")}>
                      <span className="text-lg">{DEVICE_ICON[d]}</span>{d}
                    </button>
                  ))}
                </div>
              </div>

              {pending.length ? (
                <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-2.5 dark:border-amber-500/25 dark:bg-amber-500/[0.07]">
                  <p className="mb-1.5 text-[11px] font-extrabold text-amber-800 dark:text-amber-200">{t("status.pending", { n: pending.length })}</p>
                  <div className="thin-scroll max-h-32 space-y-1 overflow-y-auto">
                    {pending.slice(0, 40).map((o, i) => (
                      <div key={`${o.entity}:${o.id}:${i}`} className="flex items-center gap-2 rounded-lg bg-white px-2 py-1 text-[10.5px] font-bold dark:bg-ink-900">
                        <Badge tone={o.action === "delete" ? "rose" : "teal"}>{o.action}</Badge>
                        <span className="min-w-0 flex-1 truncate">{o.entity}</span>
                        <span className="tnum text-ink-400">{date(o.at, "time")}</span>
                        <span>{DEVICE_ICON[o.device] ?? "🖥️"}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              <div className="grid gap-2 sm:grid-cols-2">
                <Button variant="outline" icon="download" onClick={backup}>{t("set.backupNow")}</Button>
                <Button variant="outline" icon="upload" onClick={() => fileRef.current?.click()}>{t("set.restoreNow")}</Button>
                <input ref={fileRef} type="file" accept="application/json" className="hidden"
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) void restore(f); e.target.value = ""; }} />
                {/* emptying the shop is what an owner leaving the demo needs; bringing the demo back is the rare one */}
                <Button variant="danger" icon="trash" className="sm:col-span-2" onClick={() => setAsk({ kind: "wipe" })}>{t("set.resetEmpty")}</Button>
                <Button variant="outline" icon="refresh" className="sm:col-span-2" onClick={() => setAsk({ kind: "demo" })}>{t("set.resetDemo")}</Button>
                <p className="flex items-start gap-1.5 text-[11px] font-bold text-ink-500 sm:col-span-2 dark:text-ink-300">
                  <Icon name="lock" size={13} className="mt-0.5 shrink-0" /> {t("own.hint")}
                </p>
              </div>
              <OwnerConfirm open={Boolean(ask)} email={account?.email ?? null}
                title={ask?.kind === "wipe" ? t("set.resetEmpty") : ask?.kind === "demo" ? t("set.resetDemo") : t("set.restoreNow")}
                body={ask?.kind === "wipe" ? t("set.resetEmptyConfirm") : ask?.kind === "demo" ? t("set.resetDemoConfirm") : t("set.restoreConfirm", { n: ask?.next?.shops.length ?? 0 })}
                action={ask?.kind === "wipe" ? t("own.wipe") : ask?.kind === "demo" ? t("own.demo") : t("own.restore")}
                onClose={() => setAsk(null)}
                onConfirm={async (password) => {
                  if (!ask) return;
                  if (ask.kind === "wipe") await resetEmpty(password);
                  else if (ask.kind === "demo") await resetDemo(password);
                  else if (ask.next) { await replaceSnapshot(ask.next, password); notify(t("set.restoreNow")); }
                }} />
            </div>
          </SectionCard>
        </div>

        {/* data volume */}
        <SectionCard className="mt-3" icon="layers" title={t("set.devices")} sub={`${t("audit.title")} · ${t("set.sync")}`}>
          <TableWrap>
            <thead>
              <tr><TH>{t("audit.entity")}</TH><TH align="end">rows</TH><TH align="end">{t("kpi.capital")}</TH><TH>{t("audit.summary")}</TH></tr>
            </thead>
            <tbody>
              {([
                ["products", snap.products.length, `${t("inv.count", { n: snap.products.length })}`],
                ["sales", snap.sales.length, `${snap.saleItems.length} ${t("pur.items")}`],
                ["purchases", snap.purchases.length, `${snap.purchaseItems.length} ${t("pur.items")}`],
                ["customers", snap.customers.length, `${t("led.totalOwed")} ${money(cap.receivables)}`],
                ["suppliers", snap.suppliers.length, `${t("led.totalWeOwe")} ${money(cap.payables)}`],
                ["payments", snap.payments.length, t("led.title")],
                ["expenses", snap.expenses.length, t("exp.title")],
                ["shifts", snap.shifts.length, t("staff.shifts")],
                ["staff", snap.staff.length, t("staff.perms")],
                ["audit", snap.audit.length, t("audit.title")],
              ] as [string, number, string][]).map(([e, n, s]) => (
                <tr key={e}>
                  <TD className="text-[12px] font-extrabold">{e}</TD>
                  <TD align="end" className="tnum text-[12px] font-bold">{num(n, 0)}</TD>
                  <TD align="end" className="tnum text-[11px] text-ink-400">—</TD>
                  <TD className="text-[11.5px] font-bold text-ink-500">{s}</TD>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        </SectionCard>

        <Card className="mt-3 flex flex-wrap items-center gap-3 p-4">
          <div className="flex items-center gap-2.5">
            <span className="grid size-11 place-items-center rounded-2xl bg-gradient-to-br from-ink-900 to-brand-700 text-white"><Icon name="sparkle" size={20} /></span>
            <div>
              <p className="text-[13.5px] font-extrabold">{t("app.name")} · {lang === "ar" ? "طاهيرو تاجر" : "Tahiro POS"}</p>
              <p className="text-[11px] font-bold text-ink-400">{t("app.specialty")} · v1.0 · {t("app.free")}</p>
            </div>
          </div>
          <div className="ms-auto flex flex-wrap gap-1.5">
            <Badge tone="mint" icon="wifiOff">Offline-first</Badge>
            <Badge tone="teal" icon="cloud">Auto sync</Badge>
            <Badge tone="indigo" icon="layers">{t("common.device")}</Badge>
            <Badge tone="amber" icon="globe">{LANGS.length} langs</Badge>
          </div>
        </Card>
      </PageBody>
    </div>
  );
}
