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
import { sellerLine, staffLabel } from "@/lib/seller";

/**
 * The owner's own name on his invoices ("Seller: Ahmed"): his staff row, saved when the field is left.
 * Left empty, his invoices print no seller line (never the word "owner").
 */
export function OwnerNameField({ className }: { className?: string }) {
  const { t } = useI18n();
  const { snap, lists, currentStaffId, upsert, notify, isOwner } = useStore();
  const row = (lists?.staff ?? snap?.staff ?? []).find((x) => x.id === currentStaffId);
  const [name, setName] = useState(() => sellerLine(row?.name) ?? "");
  if (!isOwner || !row) return null;
  const save = () => {
    const v = name.trim();
    if (v === (sellerLine(row.name) ?? "")) return;
    upsert("staff", { ...row, name: v || t("staff.owner") } as unknown as Record<string, unknown>, `اسم صاحب المحل على الفواتير: ${v || "—"}`);
    notify(t("set.saved"));
  };
  return (
    <Field className={className} label={t("rcp.myName")} hint={t("rcp.myNameHint")}>
      <Input value={name} placeholder={t("rcp.myNamePh")} onChange={(e) => setName(e.target.value)} onBlur={save}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
    </Field>
  );
}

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

/**
 * Another account takes over this device, the way it signs in on the sign-in screen: a seller with
 * his user name and password, or the owner with his e-mail and password. Checked before anything
 * changes; what the current account did stays saved on the device.
 */
export function SwitchAccount({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const { switchAccount, session, lists, snap, notify } = useStore();
  const [kind, setKind] = useState<"worker" | "owner">("worker");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // the owner sees his sellers' names: a tap fills the user name (the password is still asked)
  const sellers = (lists?.staff ?? snap?.staff ?? []).filter((s) => s.uid && s.username && s.active !== false && s.uid !== session?.uid);
  const shopName = (id: string) => (lists?.shops ?? []).find((x) => x.id === id)?.name ?? "";
  const close = () => { setPassword(""); setError(null); onClose(); };
  const ready = kind === "worker" ? username.trim().length >= 2 : email.includes("@");
  const submit = async () => {
    if (!ready || !password || busy) return;
    setBusy(true);
    setError(null);
    const r = await switchAccount(kind === "worker" ? { kind, username, password } : { kind, email, password });
    setBusy(false);
    if (!r.ok) { setError(t(r.error)); return; }
    setPassword("");
    setUsername("");
    onClose();
    notify(r.unsent ? t("wk.switchedUnsent", { n: r.unsent }) : t("wk.switched"));
  };
  return (
    <Modal open={open} onClose={close} size="sm" icon="users" title={t("wk.switchTitle")} sub={t("wk.switchSub")}
      footer={<Button block icon="key" loading={busy} disabled={!ready || !password} onClick={() => void submit()}>{t("auth.signIn")}</Button>}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-ink-200 bg-ink-50 p-1 dark:border-white/10 dark:bg-white/[0.04]">
          {(["worker", "owner"] as const).map((k) => (
            <button key={k} type="button" onClick={() => { setKind(k); setError(null); }}
              className={cx("flex h-9 items-center justify-center gap-1.5 rounded-lg text-[12px] font-extrabold transition",
                kind === k ? "bg-white text-ink-900 shadow-sm dark:bg-ink-800 dark:text-white" : "text-ink-500 dark:text-ink-300")}>
              <Icon name={k === "worker" ? "user" : "crown"} size={14} />{t(k === "worker" ? "wk.asWorker" : "wk.asOwner")}
            </button>
          ))}
        </div>
        {kind === "worker" ? (
          <>
            {sellers.length ? (
              <div className="flex flex-wrap gap-1.5">
                {sellers.map((s) => (
                  <button key={s.id} type="button" onClick={() => setUsername(s.username ?? "")}
                    className={cx("inline-flex max-w-full items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11.5px] font-extrabold transition",
                      username === s.username ? "border-brand-500 bg-brand-50 text-brand-800 dark:bg-brand-500/10 dark:text-brand-200" : "border-ink-200 text-ink-700 hover:border-brand-400 dark:border-white/10 dark:text-ink-200")}>
                    <span>{s.emoji ?? "🧑"}</span><span className="truncate">{staffLabel(s.name, t("wk.owner"))}</span>
                    {lists && lists.shops.length > 1 ? <span className="truncate text-[10px] font-bold text-ink-400">· {shopName(s.shopId)}</span> : null}
                  </button>
                ))}
              </div>
            ) : null}
            <Field label={t("wk.username")}>
              <Input dir="ltr" autoComplete="username" autoCapitalize="off" spellCheck={false} value={username} placeholder="ali"
                onChange={(e) => setUsername(e.target.value)} autoFocus={!sellers.length} />
            </Field>
          </>
        ) : (
          <Field label={t("auth.email")}>
            <Input dir="ltr" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" />
          </Field>
        )}
        <Field label={t("auth.password")}>
          <Input dir="ltr" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus={kind === "worker" && sellers.length > 0} />
        </Field>
        {error ? <p role="alert" className="rounded-xl bg-rose-50 p-2.5 text-[12px] font-extrabold text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">{error}</p> : null}
        <p className="flex items-start gap-1.5 text-[11px] font-bold leading-relaxed text-ink-400"><Icon name="cloud" size={13} className="mt-0.5 shrink-0" />{t("wk.switchNote")}</p>
        <button type="submit" hidden aria-hidden tabIndex={-1} />
      </form>
    </Modal>
  );
}

/** The account sheet: who is signed in, his shop, switching to another account, password and sign-out. */
export function AccountSheet({ open, onClose, onSwitch }: { open: boolean; onClose: () => void; onSwitch: () => void }) {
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
              <p className="truncate text-[15px] font-extrabold text-ink-900 dark:text-white">{worker ? worker.name : sellerLine(staff?.name) ?? t("wk.owner")}</p>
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
              <p className="text-ink-400">{isOwner ? t("pos.seller") : t("wk.unsentShort")}</p>
              <p className="truncate font-extrabold text-ink-800 dark:text-ink-100">{isOwner ? sellerLine(staff?.name) ?? "—" : pending.length}</p>
            </div>
          </div>
          {isOwner ? <OwnerNameField key={staff?.id ?? "none"} className="mt-3" /> : null}
        </div>

        <Button variant="outline" block icon="users" onClick={() => { onClose(); onSwitch(); }}>{t("wk.switchTitle")}</Button>
        {isOwner ? (
          <div className="grid gap-2">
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
