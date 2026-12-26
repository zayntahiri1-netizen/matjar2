"use client";

/**
 * Settings → shops (add a shop, independent or with a shared catalogue; close one) and the
 * invoice reader (Gemini needs a reCAPTCHA Enterprise key for Firebase App Check).
 */
import React, { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { useStore } from "@/lib/store";
import { STOREFRONT_URL } from "@/lib/firebase";
import { publicIdOf } from "@/lib/shops";
import { loadAiConfig, saveAiConfig } from "@/lib/ai-config";
import { periodSummary, calendarRange } from "@/lib/metrics";
import { viewOf } from "@/lib/shops";
import { SectionCard } from "./Page";
import { Badge, Button, Field, Icon, Input, Modal, Select, cx } from "./ui";

export const storefrontUrl = (shop: { publicId?: string | null }) => {
  const id = publicIdOf(shop);
  return id === "main" ? STOREFRONT_URL : `${STOREFRONT_URL}/?s=${encodeURIComponent(id)}`;
};

/** "Add a shop": the window, then the new shop opens on this device. */
export function AddShopFlow({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const { setShopId, addShop, notify } = useStore();
  if (!open) return null;
  return (
    <AddShop onClose={onClose} onAdd={(input) => {
      const id = addShop(input);
      if (id) { setShopId(id); notify(t("shops.added")); }
      onClose();
    }} />
  );
}

export function ShopsSection({ className }: { className?: string }) {
  const { t, money } = useI18n();
  const { lists, shops, snap, setShopId, upsert, notify } = useStore();
  const [adding, setAdding] = useState(false);
  if (!lists || !snap) return null;
  const today = calendarRange("today");
  return (
    <SectionCard icon="store" title={t("shops.title")} sub={t("shops.sub")} className={className ?? "xl:col-span-2"}
      action={<Button size="xs" icon="plus" onClick={() => setAdding(true)}>{t("shops.add")}</Button>}>
      <div id="shops" className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {shops.map((s) => {
          const v = viewOf(lists, s.id);
          const sum = v ? periodSummary(v, today) : null;
          const source = s.catalogOf ? shops.find((x) => x.id === s.catalogOf) : null;
          const here = s.id === snap.shop.id;
          return (
            <div key={s.id} className={cx("rounded-2xl border p-3", here ? "border-brand-500 bg-brand-50/60 dark:bg-brand-500/10" : "border-ink-200 dark:border-white/10")}>
              <div className="flex items-start gap-2.5">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-ink-100 text-ink-600 dark:bg-white/10 dark:text-ink-200"><Icon name="store" size={18} /></span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13.5px] font-extrabold text-ink-900 dark:text-white">{s.name}</p>
                  <p className="truncate text-[11px] font-bold text-ink-400">{source ? `${t("shops.shared")} · ${source.name}` : t("shops.independent")}</p>
                </div>
                {here ? <Badge tone="mint" icon="check">{t("shops.current")}</Badge> : null}
              </div>
              <p className="tnum mt-2 text-[11.5px] font-bold text-ink-500 dark:text-ink-300">
                {t("sum.todaySales")}: <span className="font-extrabold text-ink-900 dark:text-white">{money(sum?.sales.total ?? 0)}</span>
                {" · "}{t("staff.title")}: {lists.staff.filter((x) => x.uid && x.shopId === s.id && x.active !== false).length}
              </p>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {!here ? <Button size="xs" variant="outline" icon="check" onClick={() => { setShopId(s.id); notify(s.name); }}>{t("shops.open")}</Button> : null}
                <a href={storefrontUrl(s)} target="_blank" rel="noopener noreferrer"
                  className="inline-flex h-7 items-center gap-1 rounded-lg border border-ink-200 px-2.5 text-[11px] font-semibold text-ink-700 hover:border-brand-400 dark:border-white/15 dark:text-ink-100">
                  <Icon name="globe" size={13} /> {t("shops.storefront")}
                </a>
                {shops.length > 1 && !here ? (
                  <Button size="xs" variant="ghost" icon="x" onClick={() => {
                    if (confirm(t("shops.closeConfirm", { name: s.name }))) { upsert("shops", { ...s, active: false }, `إغلاق محل: ${s.name}`); notify(t("shops.closed")); }
                  }}>{t("shops.close")}</Button>
                ) : null}
              </div>
            </div>
          );
        })}
        <button type="button" onClick={() => setAdding(true)}
          className="flex min-h-28 flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-ink-200 p-3 text-center text-ink-500 transition hover:border-brand-400 hover:text-brand-700 dark:border-white/15 dark:text-ink-300">
          <Icon name="plus" size={22} />
          <span className="text-[13px] font-extrabold">{t("shops.add")}</span>
          <span className="text-[11px] font-bold text-ink-400">{t("shops.addHint")}</span>
        </button>
      </div>
      <p className="mt-3 text-[11px] leading-relaxed font-bold text-ink-400">{t("shops.note")}</p>
      <AddShopFlow open={adding} onClose={() => setAdding(false)} />
    </SectionCard>
  );
}

function AddShop({ onClose, onAdd }: { onClose: () => void; onAdd: (s: { name: string; catalogOf: string | null }) => void }) {
  const { t } = useI18n();
  const { shops, snap } = useStore();
  const [name, setName] = useState("");
  const [mode, setMode] = useState<"own" | "shared">("own");
  const [source, setSource] = useState(snap?.shop.id ?? shops[0]?.id ?? "");
  return (
    <Modal open onClose={onClose} size="sm" icon="store" title={t("shops.add")} sub={t("shops.addSub")}
      footer={<Button block icon="check" disabled={!name.trim()} onClick={() => onAdd({ name: name.trim(), catalogOf: mode === "shared" ? source : null })}>{t("shops.add")}</Button>}>
      <div className="space-y-3">
        <Field label={t("shops.name")} required><Input value={name} onChange={(e) => setName(e.target.value)} autoFocus placeholder={t("shops.namePh")} /></Field>
        {(["own", "shared"] as const).map((m) => (
          <button key={m} type="button" onClick={() => setMode(m)}
            className={cx("flex w-full items-start gap-3 rounded-2xl border p-3 text-start transition", mode === m ? "border-brand-500 bg-brand-50 dark:bg-brand-500/10" : "border-ink-200 dark:border-white/10")}>
            <span className={cx("mt-0.5 size-4 shrink-0 rounded-full border-2", mode === m ? "border-brand-500 bg-brand-500" : "border-ink-300 dark:border-white/30")} />
            <span className="min-w-0">
              <span className="block text-[13px] font-extrabold text-ink-900 dark:text-white">{t(m === "own" ? "shops.independent" : "shops.shared")}</span>
              <span className="mt-0.5 block text-[11.5px] leading-relaxed font-bold text-ink-500 dark:text-ink-300">{t(m === "own" ? "shops.independentSub" : "shops.sharedSub")}</span>
            </span>
          </button>
        ))}
        {mode === "shared" ? (
          <Field label={t("shops.catalogFrom")}>
            <Select value={source} onChange={(e) => setSource(e.target.value)}>
              {shops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </Field>
        ) : null}
      </div>
    </Modal>
  );
}

/** Invoice reading: Gemini through Firebase AI Logic needs an App Check (reCAPTCHA Enterprise) key. */
export function AiSection() {
  const { t } = useI18n();
  const { notify, isOwner } = useStore();
  const [key, setKey] = useState("");
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    void loadAiConfig().then((c) => { if (alive) { setSaved(c.appCheckKey); setKey(c.appCheckKey ?? ""); } });
    return () => { alive = false; };
  }, []);
  const save = async () => {
    setBusy(true);
    try {
      await saveAiConfig({ appCheckKey: key.trim() || null });
      setSaved(key.trim() || null);
      notify(t("set.saved"));
    } catch {
      notify(t("wk.err.offline"), "err");
    } finally {
      setBusy(false);
    }
  };
  return (
    <SectionCard icon="camera" title={t("scan.settingsTitle")} sub={t("scan.settingsSub")}>
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          {saved ? <Badge tone="mint" icon="check">{t("scan.ready")}</Badge> : <Badge tone="amber">{t("scan.needsSetup")}</Badge>}
          <span className="text-[11.5px] font-bold text-ink-500 dark:text-ink-300">{t("scan.deviceAlways")}</span>
        </div>
        <Field label={t("scan.keyLabel")} hint={t("scan.keyHint")}>
          <Input dir="ltr" value={key} onChange={(e) => setKey(e.target.value.trim())} placeholder="6Lc…" disabled={!isOwner} spellCheck={false} autoCapitalize="off" />
        </Field>
        <Button size="sm" icon="check" loading={busy} disabled={!isOwner || key === (saved ?? "")} onClick={() => void save()}>{t("common.save")}</Button>
        <ol className="list-decimal space-y-1 ps-5 text-[11.5px] leading-relaxed font-bold text-ink-500 dark:text-ink-300">
          <li>{t("scan.step1")}</li>
          <li>{t("scan.step2")}</li>
          <li>{t("scan.step3")}</li>
          <li>{t("scan.step4")}</li>
        </ol>
        <p className="rounded-xl bg-brand-50 p-2.5 text-[11px] font-bold leading-relaxed text-brand-900 dark:bg-brand-500/10 dark:text-brand-200">{t("scan.privacy")}</p>
      </div>
    </SectionCard>
  );
}
