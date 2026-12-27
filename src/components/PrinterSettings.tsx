"use client";

/**
 * Settings → Printer on this device (lib/printer-settings.ts). In the Windows program: the print window,
 * one printer through its driver, or straight to a receipt printer in ESC/POS (through Windows over USB or
 * Bluetooth — even a "Generic / Text Only" printer — or over the network). The browser and the phones
 * print through the print window, so they only get a short explanation.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { useI18n } from "@/lib/i18n";
import { SectionCard } from "@/components/Page";
import { Button, Field, Icon, Input, Segmented, Select, Toggle, cx } from "@/components/ui";
import { PAPER_DOTS, type Darkness } from "@/lib/escpos";
import { isLocalPrinterHost, loadPrinter, savePrinter, type PrintMode, type PrinterSettings as Settings } from "@/lib/printer-settings";
import type { PrintResult, SystemPrinter } from "@/lib/printing";
import { preparePrint } from "@/lib/print";
import { DOWNLOADS } from "@/lib/site";

type Caps = { desktop: boolean; direct: boolean; android: boolean };
const NONE: Caps = { desktop: false, direct: false, android: false };
let caps: Caps | null = null;
/** what this device can do: read once (the wrappers do not change while the page is open) */
function readCaps(): Caps {
  if (caps) return caps;
  const w = window as unknown as { TahiroDesktop?: Record<string, unknown>; TahiroAndroid?: unknown };
  const d = w.TahiroDesktop;
  caps = { desktop: !!d, direct: typeof d?.printRaw === "function" && typeof d?.printSilent === "function", android: !!w.TahiroAndroid };
  return caps;
}
const noSubscribe = () => () => undefined;

export function PrinterSettings({ shopWidth }: { shopWidth?: string }) {
  const { t } = useI18n();
  const c = useSyncExternalStore(noSubscribe, readCaps, () => NONE);
  const [s, setS] = useState<Settings>(() => loadPrinter(shopWidth));
  const [printers, setPrinters] = useState<SystemPrinter[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<PrintResult | null>(null);
  /** saves the change (made valid: lib/printer-settings.ts) and returns what was saved */
  const set = (patch: Partial<Settings>): Settings => {
    setResult(null);
    const next = savePrinter({ ...s, ...patch });
    setS(next);
    return next;
  };

  useEffect(() => {
    if (!c.direct) return;
    let live = true;
    void import("@/lib/printing").then((p) => p.systemPrinters()).then((list) => { if (live) setPrinters(list); });
    return () => { live = false; };
  }, [c.direct]);

  const test = async () => {
    setBusy(true);
    setResult(null);
    try {
      const p = await import("@/lib/printing");
      const page = p.testReceipt(s);
      if (s.mode === "escpos") {
        setResult(await p.printEscPos(page, s));
      } else {
        // the test page as if it were the receipt window on screen, for the driver's print copy
        const frame = document.createElement("div");
        frame.setAttribute("role", "dialog");
        frame.style.cssText = "position:fixed;left:-20000px;top:0";
        const wrap = document.createElement("div");
        wrap.className = s.paper === "58" ? "receipt-58" : "receipt-80";
        wrap.appendChild(page);
        frame.appendChild(wrap);
        document.body.appendChild(frame);
        try {
          preparePrint();
          setResult(await p.printDriver(s));
        } finally {
          frame.remove();
        }
      }
    } catch (e) {
      setResult({ ok: false, error: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };

  if (!c.desktop || !c.direct) {
    return (
      <SectionCard icon="printer" title={t("prn.title")} sub={t("prn.sub")}>
        <div className="space-y-2.5 text-[12px] font-bold leading-relaxed text-ink-600 dark:text-ink-200">
          <p>{c.desktop ? t("prn.updateApp") : c.android ? t("prn.androidInfo") : t("prn.webInfo")}</p>
          {!c.android ? (
            <a href={DOWNLOADS.windows} className="inline-flex items-center gap-1.5 text-brand-700 underline dark:text-brand-300">
              <Icon name="download" size={14} /> {t("prn.download")} · Windows
            </a>
          ) : null}
        </div>
      </SectionCard>
    );
  }

  const modes: { id: PrintMode; title: string; hint: string }[] = [
    { id: "escpos", title: t("prn.escpos"), hint: t("prn.escposHint") },
    { id: "driver", title: t("prn.driver"), hint: t("prn.driverHint") },
    { id: "dialog", title: t("prn.dialog"), hint: t("prn.dialogHint") },
  ];
  const printerSelect = (
    <Select value={s.printer} onChange={(e) => set({ printer: e.target.value })}>
      <option value="">{t("prn.default")}</option>
      {(printers ?? []).map((p) => (
        <option key={p.name} value={p.name}>{p.displayName || p.name}{p.isDefault ? " ✓" : ""}</option>
      ))}
      {s.printer && printers && !printers.some((p) => p.name === s.printer) ? <option value={s.printer}>{s.printer} (?)</option> : null}
    </Select>
  );
  const hostBad = s.via === "network" && s.host !== "" && !isLocalPrinterHost(s.host);

  return (
    <SectionCard icon="printer" title={t("prn.title")} sub={t("prn.sub")}>
      <div className="space-y-3">
        <Field label={t("prn.mode")}>
          <div className="grid gap-2">
            {modes.map((m) => (
              <button key={m.id} type="button" onClick={() => set({ mode: m.id })}
                className={cx("rounded-xl border p-2.5 text-start transition", s.mode === m.id ? "border-brand-500 bg-brand-50 dark:bg-brand-500/10" : "border-ink-200 hover:border-brand-300 dark:border-white/10")}>
                <span className="flex items-center gap-1.5 text-[13px] font-extrabold text-ink-900 dark:text-white">
                  <span className={cx("grid size-4 place-items-center rounded-full border-2", s.mode === m.id ? "border-brand-600 bg-brand-600" : "border-ink-300")}>
                    {s.mode === m.id ? <span className="size-1.5 rounded-full bg-white" /> : null}
                  </span>
                  {m.title}
                </span>
                <span className="mt-0.5 block text-[11px] font-semibold leading-relaxed text-ink-500 dark:text-ink-300">{m.hint}</span>
              </button>
            ))}
          </div>
        </Field>

        {s.mode === "driver" ? <Field label={t("prn.printer")}>{printerSelect}</Field> : null}

        {s.mode === "escpos" ? (
          <>
            <Field label={t("prn.via")}>
              <Segmented value={s.via} onChange={(via) => set({ via })} size="sm"
                options={[{ value: "windows", label: t("prn.viaWindows") }, { value: "network", label: t("prn.viaNetwork") }]} />
            </Field>
            {s.via === "windows" ? (
              <Field label={t("prn.printer")} hint={printers && !printers.length ? t("prn.noPrinters") : t("prn.genericHint")}>{printerSelect}</Field>
            ) : (
              <div className="grid gap-3 sm:grid-cols-[1fr_7rem]">
                <Field label={t("prn.host")} hint={hostBad ? t("prn.hostBad") : t("prn.hostHint")}>
                  <Input dir="ltr" inputMode="decimal" placeholder="192.168.1.100" defaultValue={s.host} className={cx("tnum", hostBad && "border-rose-400")}
                    onBlur={(e) => set({ host: e.target.value.trim() })} />
                </Field>
                <Field label={t("prn.port")}>
                  <Input dir="ltr" inputMode="numeric" defaultValue={String(s.port)} className="tnum" onBlur={(e) => { e.target.value = String(set({ port: Number(e.target.value) }).port); }} />
                </Field>
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t("prn.paper")}>
                <Segmented value={s.paper} onChange={(paper) => set({ paper, dots: PAPER_DOTS[paper] })} size="sm"
                  options={[{ value: "58", label: "58 mm" }, { value: "80", label: "80 mm" }]} />
              </Field>
              <Field label={t("prn.dots")} hint={t("prn.dotsHint")}>
                <Input key={s.paper} dir="ltr" inputMode="numeric" defaultValue={String(s.dots)} className="tnum" onBlur={(e) => { e.target.value = String(set({ dots: Number(e.target.value) }).dots); }} />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t("prn.command")} hint={t("prn.commandHint")}>
                <Select value={s.command} onChange={(e) => set({ command: e.target.value === "column" ? "column" : "raster" })}>
                  <option value="raster">{t("prn.raster")}</option>
                  <option value="column">{t("prn.column")}</option>
                </Select>
              </Field>
              <Field label={t("prn.darkness")}>
                <Segmented value={s.darkness} onChange={(darkness: Darkness) => set({ darkness })} size="sm"
                  options={[{ value: "light", label: t("prn.light") }, { value: "normal", label: t("prn.normal") }, { value: "dark", label: t("prn.dark") }]} />
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t("prn.copies")}>
                <Select value={String(s.copies)} onChange={(e) => set({ copies: Number(e.target.value) })}>
                  {[1, 2, 3].map((n) => <option key={n} value={n}>{n}</option>)}
                </Select>
              </Field>
              <Field label={t("prn.feed")}>
                <Select value={String(s.feed)} onChange={(e) => set({ feed: Number(e.target.value) })}>
                  {[0, 2, 3, 4, 5, 6, 8].map((n) => <option key={n} value={n}>{n}</option>)}
                </Select>
              </Field>
            </div>
            <div className="rounded-xl border border-ink-100 px-3 dark:border-white/10">
              <Toggle checked={s.cut} onChange={(cut) => set({ cut })} label={t("prn.cut")} />
              <Toggle checked={s.drawer} onChange={(drawer) => set({ drawer })} label={t("prn.drawer")} />
            </div>
          </>
        ) : null}

        {s.mode !== "dialog" ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" icon="printer" onClick={() => void test()} disabled={busy}>{busy ? t("prn.testing") : t("prn.test")}</Button>
            {result ? (
              <span role="status" className={cx("text-[12px] font-extrabold", result.ok ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400")}>
                {result.ok ? `✓ ${t("prn.sent")}` : t("prn.failed", { e: result.error })}
              </span>
            ) : null}
          </div>
        ) : null}
      </div>
    </SectionCard>
  );
}
