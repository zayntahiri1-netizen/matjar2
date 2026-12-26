"use client";

/**
 * Who is signed in on this device, the shop it works in, and signing out — for the owner and
 * for every worker account (a shared shop tablet: one worker signs out, the next signs in).
 */
import Link from "next/link";
import React, { useState } from "react";
import { authErrorKey, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useStore } from "@/lib/store";
import { Badge, Button, Field, Icon, Input, Modal, Sheet, cx } from "./ui";
import { AddShopFlow } from "./SettingsShops";

/** Sign-out button with the "changes not sent yet" question. */
export function SignOutButton({ block = true, size = "md" }: { block?: boolean; size?: "sm" | "md" | "lg" }) {
  const { t } = useI18n();
  const { signOut, notify } = useStore();
  const [busy, setBusy] = useState(false);
  const [unsent, setUnsent] = useState<number | null>(null);
  const run = async (force: boolean) => {
    setBusy(true);
    try {
      const r = await signOut({ force });
      if (!r.signedOut) setUnsent(r.unsent);
    } catch {
      notify(t("auth.err.generic"), "err");
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button variant="outline" size={size} block={block} icon="logout" loading={busy} onClick={() => void run(false)}>
        {t("auth.signOut")}
      </Button>
      <Modal open={unsent !== null} onClose={() => setUnsent(null)} size="sm" icon="cloud" title={t("wk.unsentTitle")}
        footer={
          <>
            <Button variant="ghost" onClick={() => setUnsent(null)}>{t("wk.stay")}</Button>
            <Button variant="danger" icon="logout" loading={busy} onClick={() => { setUnsent(null); void run(true); }}>{t("wk.signOutAnyway")}</Button>
          </>
        }>
        <p className="text-[13px] leading-relaxed font-bold text-ink-600 dark:text-ink-200">{t("wk.unsentBody", { n: unsent ?? 0 })}</p>
      </Modal>
    </>
  );
}

function ChangePassword({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const auth = useAuth();
  const { notify } = useStore();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setError(null);
    if (next.length < 6) { setError(t("auth.err.weak")); return; }
    setBusy(true);
    try {
      await auth.changePassword(current, next);
      notify(t("wk.pwChanged"));
      setCurrent("");
      setNext("");
      onClose();
    } catch (e) {
      setError(t(authErrorKey(e)));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open={open} onClose={onClose} size="sm" icon="key" title={t("wk.changePw")}
      footer={<Button icon="check" loading={busy} disabled={!current || !next} onClick={() => void save()}>{t("common.save")}</Button>}>
      <div className="space-y-3">
        <Field label={t("wk.currentPw")}><Input type="password" dir="ltr" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} /></Field>
        <Field label={t("wk.newPw")} hint={t("auth.pwHint")}><Input type="password" dir="ltr" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} /></Field>
        {error ? <p role="alert" className="rounded-xl bg-rose-50 p-2.5 text-[12px] font-extrabold text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">{error}</p> : null}
      </div>
    </Modal>
  );
}

/** The account sheet: who is signed in, his shop, switching staff (owner), password and sign-out. */
export function AccountSheet({ open, onClose, onPickStaff }: { open: boolean; onClose: () => void; onPickStaff: () => void }) {
  const { t } = useI18n();
  const { session, account, snap, shops, isOwner, pending, currentStaffId } = useStore();
  const [pw, setPw] = useState(false);
  const staff = snap?.staff.find((s) => s.id === currentStaffId) ?? null;
  const worker = session?.kind === "worker" ? session.member : null;
  return (
    <Sheet open={open} onClose={onClose} title={t("wk.account")} sub={snap?.shop.name}>
      <div className="space-y-4">
        <div className="rounded-2xl border border-ink-100 p-3.5 dark:border-white/10">
          <div className="flex items-center gap-3">
            <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-ink-100 text-2xl dark:bg-white/10">{worker ? "🧑‍💼" : "👑"}</span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[15px] font-extrabold text-ink-900 dark:text-white">{worker ? worker.name : t("wk.owner")}</p>
              <p dir="ltr" className="truncate text-start text-[12px] font-bold text-ink-400">{worker ? `@${account?.username ?? worker.username}` : account?.email ?? "—"}</p>
            </div>
            <Badge tone={worker ? "teal" : "ink"}>{worker ? t(`staff.${worker.role}`) : t("staff.owner")}</Badge>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 text-[11.5px] font-bold">
            <div className="rounded-xl bg-ink-50 p-2 dark:bg-white/5">
              <p className="text-ink-400">{t("shops.current")}</p>
              <p className="truncate font-extrabold text-ink-800 dark:text-ink-100">{snap?.shop.name ?? "—"}</p>
            </div>
            <div className="rounded-xl bg-ink-50 p-2 dark:bg-white/5">
              <p className="text-ink-400">{isOwner ? t("pos.selectStaff") : t("wk.unsentShort")}</p>
              <p className="truncate font-extrabold text-ink-800 dark:text-ink-100">{isOwner ? staff?.name ?? "—" : pending.length}</p>
            </div>
          </div>
        </div>

        {isOwner ? (
          <div className="grid gap-2">
            <Button variant="outline" icon="users" onClick={() => { onClose(); onPickStaff(); }}>{t("wk.switchCashier")}</Button>
            <Link href="/shops" onClick={onClose} className="flex h-11 items-center justify-center gap-2 rounded-xl border border-ink-200 text-[13px] font-semibold text-ink-800 transition hover:border-brand-400 dark:border-white/15 dark:text-ink-100">
              <Icon name="store" size={16} /> {t("shops.title")}{shops.length > 1 ? ` · ${t("shops.count", { n: shops.length })}` : ""}
            </Link>
            <Link href="/staff" onClick={onClose} className="flex h-11 items-center justify-center gap-2 rounded-xl border border-ink-200 text-[13px] font-semibold text-ink-800 transition hover:border-brand-400 dark:border-white/15 dark:text-ink-100">
              <Icon name="key" size={16} /> {t("wk.manage")}
            </Link>
          </div>
        ) : null}

        <Button variant="outline" block icon="key" onClick={() => setPw(true)}>{t("wk.changePw")}</Button>
        <SignOutButton />
        <p className="text-[11px] leading-relaxed font-bold text-ink-400">{t("wk.signOutHint")}</p>
      </div>
      <ChangePassword open={pw} onClose={() => setPw(false)} />
    </Sheet>
  );
}

/** Owner: which shop this device works in. */
export function ShopSwitcher({ compact }: { compact?: boolean }) {
  const { t } = useI18n();
  const { shops, snap, setShopId, isOwner, notify } = useStore();
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  if (!snap) return null;
  if (!isOwner) {
    return compact ? null : (
      <span className="inline-flex h-9 max-w-40 items-center gap-1.5 rounded-xl border border-ink-200 bg-white px-2.5 text-[11px] font-extrabold text-ink-600 dark:border-white/12 dark:bg-white/5 dark:text-ink-200">
        <Icon name="store" size={14} /><span className="truncate">{snap.shop.name}</span>
      </span>
    );
  }
  return (
    <>
      <button onClick={() => setOpen(true)} title={t("shops.switch")} aria-label={t("shops.switch")}
        className={cx("inline-flex h-9 items-center gap-1.5 rounded-xl border border-ink-200 bg-white text-[11px] font-extrabold text-ink-700 transition hover:border-brand-400 dark:border-white/12 dark:bg-white/5 dark:text-ink-100",
          compact ? "max-w-32 px-2" : "max-w-44 px-2.5")}>
        <Icon name="store" size={15} />
        <span className={cx("truncate", compact && "hidden sm:inline")}>{snap.shop.name}</span>
        {shops.length > 1 ? <span className="tnum rounded-md bg-brand-50 px-1 text-[10px] text-brand-700 dark:bg-brand-500/15 dark:text-brand-200">{shops.length}</span> : null}
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={t("shops.switch")} sub={t("shops.switchSub")}>
        <div className="space-y-2">
          {shops.map((s) => (
            <button key={s.id} onClick={() => { setShopId(s.id); setOpen(false); notify(s.name); }}
              className={cx("flex w-full items-center gap-3 rounded-2xl border p-3 text-start transition hover:border-brand-400",
                s.id === snap.shop.id ? "border-brand-500 bg-brand-50 dark:bg-brand-500/10" : "border-ink-200 dark:border-white/10")}>
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-ink-100 text-ink-600 dark:bg-white/10 dark:text-ink-200"><Icon name="store" size={18} /></span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-extrabold text-ink-900 dark:text-white">{s.name}</span>
                <span className="block truncate text-[11px] font-bold text-ink-400">
                  {s.catalogOf ? `${t("shops.shared")} · ${shops.find((x) => x.id === s.catalogOf)?.name ?? ""}` : t("shops.independent")}
                </span>
              </span>
              {s.id === snap.shop.id ? <Icon name="check" size={16} className="text-brand-600" /> : null}
            </button>
          ))}
          <Button block icon="plus" onClick={() => { setOpen(false); setAdding(true); }}>{t("shops.add")}</Button>
          <Link href="/shops" onClick={() => setOpen(false)}
            className="flex h-11 items-center justify-center gap-2 rounded-xl border border-ink-200 text-[13px] font-extrabold text-ink-600 transition hover:border-brand-400 dark:border-white/15 dark:text-ink-200">
            <Icon name="store" size={16} /> {t("shops.manage")}
          </Link>
        </div>
      </Sheet>
      <AddShopFlow open={adding} onClose={() => setAdding(false)} />
    </>
  );
}
