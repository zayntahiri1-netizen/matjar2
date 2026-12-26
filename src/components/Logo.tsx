"use client";

import { useI18n } from "@/lib/i18n";
import { LogoMark } from "./LogoMark";
import { cx } from "./ui";

/** The Tahiro mark: shield / smart till + geometric T + barcode + growth arrow (drawn in LogoMark). */
export function Logo(props: { size?: number; rounded?: number; className?: string }) {
  return <LogoMark {...props} />;
}

export function Wordmark({ compact = false, className }: { compact?: boolean; className?: string }) {
  const { lang, t } = useI18n();
  return (
    <div className={cx("flex items-center gap-2.5", className)}>
      <Logo size={compact ? 32 : 38} rounded={compact ? 9 : 11} />
      {!compact ? (
        <div className="min-w-0 leading-tight">
          <p className="truncate text-[15px] font-extrabold tracking-tight text-white">
            {lang === "ar" ? "طاهيرو" : "Tahiro"} <span className="text-brand-300">{lang === "ar" ? "تاجر" : "POS"}</span>
          </p>
          <p className="truncate text-[10px] font-semibold text-ink-300">{t("app.specialty")}</p>
        </div>
      ) : null}
    </div>
  );
}
