"use client";

import React from "react";
import { cx } from "./ui";
import type { IconName } from "./Icon";
import { Icon } from "./Icon";

export function PageHead({
  title, sub, icon, actions, className,
}: { title: React.ReactNode; sub?: React.ReactNode; icon?: IconName; actions?: React.ReactNode; className?: string }) {
  return (
    <div className={cx("no-print flex flex-wrap items-center gap-3 border-b border-ink-100 bg-white/70 px-3 py-3 glass sm:px-5 dark:border-white/[0.07] dark:bg-ink-900/40", className)}>
      {icon ? (
        <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-ink-900 to-brand-700 text-white shadow-card dark:from-brand-600 dark:to-mint-500">
          <Icon name={icon} size={19} />
        </span>
      ) : null}
      <div className="min-w-0 flex-1">
        <h2 className="truncate text-base font-extrabold text-ink-900 sm:text-lg dark:text-white">{title}</h2>
        {sub ? <p className="truncate text-[11px] font-bold text-ink-400 sm:text-xs">{sub}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-1.5">{actions}</div> : null}
    </div>
  );
}

export function PageBody({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cx("thin-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3 sm:px-5 sm:py-4", className)}>{children}</div>;
}

export function SectionCard({
  title, sub, icon, action, children, className,
}: { title: React.ReactNode; sub?: React.ReactNode; icon?: IconName; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cx("overflow-hidden rounded-2xl border border-ink-100 bg-white shadow-card dark:border-white/[0.07] dark:bg-ink-900/70", className)}>
      <header className="flex items-center gap-2.5 border-b border-ink-100 px-3.5 py-2.5 dark:border-white/[0.07]">
        {icon ? (
          <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300">
            <Icon name={icon} size={16} />
          </span>
        ) : null}
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[13.5px] font-extrabold text-ink-900 dark:text-white">{title}</h3>
          {sub ? <p className="truncate text-[11px] font-semibold text-ink-400">{sub}</p> : null}
        </div>
        {action}
      </header>
      <div className="p-3.5">{children}</div>
    </section>
  );
}
