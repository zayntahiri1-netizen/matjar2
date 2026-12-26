"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { isNative, isStandalone, nativePlatform, nativeVersion } from "@/lib/native";
import { watchPrinting } from "@/lib/print";
import { Button, cx } from "./ui";

type PWAState = {
  canInstall: boolean;
  install: () => Promise<void>;
  standalone: boolean;
  platform: string;
  swReady: boolean;
  updateReady: boolean;
  applyUpdate: () => void;
  online: boolean;
};

const Ctx = createContext<PWAState>({
  canInstall: false, install: async () => undefined, standalone: false, platform: "web",
  swReady: false, updateReady: false, applyUpdate: () => undefined, online: true,
});

type BIPEvent = Event & { prompt: () => Promise<{ outcome: string }>; userChoice: Promise<{ outcome: string }> };

/** Registers the service worker, tracks the install prompt and connectivity. */
export function PWA({ children }: { children?: React.ReactNode }) {
  const [deferred, setDeferred] = useState<BIPEvent | null>(null);
  const [standalone, setStandalone] = useState(false);
  const [platform, setPlatform] = useState("web");
  // Ctrl+P on an open receipt prints the receipt, not a blank page
  useEffect(() => watchPrinting(), []);
  const [swReady, setSwReady] = useState(false);
  const [updateReady, setUpdateReady] = useState(false);
  const [online, setOnline] = useState(true);

  useEffect(() => {
    setStandalone(isStandalone());
    setPlatform(nativePlatform());
    setOnline(typeof navigator === "undefined" ? true : navigator.onLine !== false);
    document.documentElement.dataset.appMode = isStandalone() ? "app" : "web";
    document.documentElement.dataset.platform = nativePlatform();

    const onBip = (e: Event) => { e.preventDefault(); setDeferred(e as BIPEvent); };
    const onInstalled = () => { setDeferred(null); setStandalone(true); };
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener("beforeinstallprompt", onBip);
    window.addEventListener("appinstalled", onInstalled);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    if ("serviceWorker" in navigator) {
      const register = () => {
        navigator.serviceWorker
          .register("/sw.js", { scope: "/" })
          .then((reg) => {
            setSwReady(Boolean(reg.active));
            reg.addEventListener("updatefound", () => {
              const nw = reg.installing;
              nw?.addEventListener("statechange", () => {
                if (nw.state === "installed" && navigator.serviceWorker.controller) setUpdateReady(true);
              });
            });
            // keep the offline shop snapshot warm
            navigator.serviceWorker.ready.then((r) => r.active?.postMessage("CACHE_BOOTSTRAP"));
          })
          .catch(() => setSwReady(false));
      };
      if (document.readyState === "complete") register();
      else window.addEventListener("load", register, { once: true });
    }

    return () => {
      window.removeEventListener("beforeinstallprompt", onBip);
      window.removeEventListener("appinstalled", onInstalled);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  const install = useCallback(async () => {
    if (!deferred) return;
    await deferred.prompt();
    const choice = await deferred.userChoice;
    if (choice?.outcome === "accepted") setStandalone(true);
    setDeferred(null);
  }, [deferred]);

  const applyUpdate = useCallback(() => {
    navigator.serviceWorker?.getRegistration?.().then((reg) => {
      reg?.waiting?.postMessage("SKIP_WAITING");
      setUpdateReady(false);
      setTimeout(() => window.location.reload(), 400);
    });
  }, []);

  const value: PWAState = {
    canInstall: Boolean(deferred), install, standalone, platform, swReady, updateReady, applyUpdate, online,
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const usePWA = () => useContext(Ctx);

/** Install button for Android / Huawei / desktop (browser install prompt). */
export function InstallButton({ className }: { className?: string }) {
  const { t } = useI18n();
  const { canInstall, install, standalone, platform, updateReady, applyUpdate } = usePWA();
  if (updateReady) {
    return (
      <Button size="sm" icon="refresh" onClick={applyUpdate} className={className}>
        {t("set.syncNow")} ↻
      </Button>
    );
  }
  if (standalone || isNative()) {
    return (
      <span className={cx("inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 px-2.5 py-1.5 text-[11px] font-extrabold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300", className)}>
        ✓ {platform === "huawei" ? "HUAWEI" : platform === "android" ? "Android" : platform} · v{nativeVersion()}
      </span>
    );
  }
  if (!canInstall) return null;
  return (
    <Button size="sm" icon="download" onClick={install} className={className}>
      {t("onb.continue")} ⤓
    </Button>
  );
}
