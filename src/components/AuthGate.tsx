"use client";

/**
 * Gate in front of the shop's private screens: sign-in, first set-up of an
 * empty cloud store, and the "no access" notice. The public marketing page
 * (/store) stays open to everyone.
 */
import { usePathname } from "next/navigation";
import React, { useEffect, useState } from "react";
import { authErrorKey, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { LANGS } from "@/lib/i18n/dict";
import { useStore } from "@/lib/store";
import { Logo } from "./Logo";
import { Button, Field, Icon, cx } from "./ui";

export function AuthGate({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const auth = useAuth();
  const store = useStore();

  if (path === "/store" || path === "/store/") return <>{children}</>;
  if (!auth.ready) return <GateLoading />;
  if (!auth.user) return <LoginScreen />;
  if (!auth.user.verified) return <VerifyScreen />;
  if (store.access === "denied") return <DeniedScreen />;
  if (store.setup === "choose") return <SetupScreen />;
  return <>{children}</>;
}

/* ─────────────────────────── frame ─────────────────────────── */

function GateFrame({ children }: { children: React.ReactNode }) {
  const { t, lang, setLang } = useI18n();
  return (
    <div className="fixed inset-0 z-[110] overflow-y-auto bg-ink-950 text-white">
      <div className="pointer-events-none absolute inset-0 grid-paper opacity-40" />
      <div className="pointer-events-none absolute -top-40 start-1/4 size-[520px] rounded-full bg-brand-600/25 blur-[120px]" />
      <div className="pointer-events-none absolute -bottom-52 end-1/4 size-[520px] rounded-full bg-mint-500/20 blur-[130px]" />
      <div className="relative mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 px-5 py-10">
        <div className="flex items-center gap-3">
          <Logo size={48} rounded={14} className="shadow-pop" />
          <div className="min-w-0">
            <p className="text-xl font-extrabold tracking-tight">
              {lang === "ar" ? "طاهيرو" : "Tahiro"} <span className="text-gradient">{lang === "ar" ? "تاجر" : "POS"}</span>
            </p>
            <p className="truncate text-[11px] font-bold tracking-wide text-ink-300 uppercase">{t("app.specialty")}</p>
          </div>
        </div>
        <div className="rounded-3xl border border-white/12 bg-white/[0.05] p-5 shadow-pop glass">{children}</div>
        <div className="flex flex-wrap justify-center gap-1.5">
          {LANGS.map((l) => (
            <button key={l.id} type="button" onClick={() => setLang(l.id)}
              className={cx("rounded-lg px-2.5 py-1 text-[11px] font-extrabold transition",
                lang === l.id ? "bg-white text-ink-900" : "bg-white/[0.06] text-ink-300 hover:bg-white/12 hover:text-white")}>
              {l.flag} {l.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function GateLoading() {
  const { t } = useI18n();
  return (
    <div className="fixed inset-0 z-[110] grid place-items-center bg-ink-950 text-white">
      <div className="flex flex-col items-center gap-4">
        <Logo size={56} rounded={16} className="shadow-pop" />
        <span className="anim-spin inline-block size-6 rounded-full border-2 border-mint-400 border-t-transparent" />
        <p className="text-[12px] font-bold text-ink-300">{t("auth.loading")}</p>
      </div>
    </div>
  );
}

/** Own field style for the dark gate (the shared Input is light and its classes would fight these). */
const GATE_FIELD =
  "h-12 w-full rounded-xl border border-white/15 bg-ink-950/60 px-3 text-[15px] text-white outline-none transition placeholder:text-ink-500 focus:border-mint-400 focus:ring-4 focus:ring-mint-400/15";
function GateInput({ className, ...rest }: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...rest} className={cx(GATE_FIELD, className)} />;
}

/* ─────────────────────────── sign in / create owner ─────────────────────────── */

function LoginScreen() {
  const { t } = useI18n();
  const auth = useAuth();
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const offline = typeof navigator !== "undefined" && navigator.onLine === false;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setBusy(true);
    try {
      if (mode === "in") await auth.signIn(email, password);
      else await auth.signUp(email, password);
    } catch (err) {
      setError(t(authErrorKey(err)));
    } finally {
      setBusy(false);
    }
  };

  const forgot = async () => {
    setError(null);
    setInfo(null);
    if (!email.trim()) { setError(t("auth.err.email")); return; }
    try {
      await auth.resetPassword(email);
      setInfo(t("auth.resetSent"));
    } catch (err) {
      setError(t(authErrorKey(err)));
    }
  };

  return (
    <GateFrame>
      <form onSubmit={submit} className="space-y-3.5">
        <div>
          <h1 className="text-lg font-extrabold">{mode === "in" ? t("auth.title") : t("auth.signUp")}</h1>
          <p className="mt-1 text-[12px] leading-relaxed font-bold text-ink-300">{t("auth.sub")}</p>
        </div>
        {offline ? (
          <p className="flex items-start gap-2 rounded-xl bg-amber-500/15 p-2.5 text-[11.5px] font-bold text-amber-200">
            <Icon name="wifiOff" size={14} className="mt-0.5 shrink-0" />{t("auth.offline")}
          </p>
        ) : null}
        <Field label={<span className="text-ink-200">{t("auth.email")}</span>}>
          <GateInput type="email" dir="ltr" autoComplete="email" inputMode="email" required value={email}
            onChange={(e) => setEmail(e.target.value)} placeholder="name@gmail.com" />
        </Field>
        <Field label={<span className="text-ink-200">{t("auth.password")}</span>} hint={mode === "up" ? t("auth.pwHint") : undefined}>
          <GateInput type="password" dir="ltr" autoComplete={mode === "in" ? "current-password" : "new-password"} required minLength={6}
            value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {error ? <p role="alert" className="rounded-xl bg-rose-500/15 p-2.5 text-[12px] font-extrabold text-rose-200">{error}</p> : null}
        {info ? <p className="rounded-xl bg-emerald-500/15 p-2.5 text-[12px] font-extrabold text-emerald-200">{info}</p> : null}
        <Button type="submit" size="lg" block loading={busy} icon={mode === "in" ? "lock" : "user"}>
          {mode === "in" ? t("auth.signIn") : t("auth.signUp")}
        </Button>
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[12px] font-bold">
          <button type="button" className="text-mint-300 hover:text-mint-200" onClick={() => { setMode(mode === "in" ? "up" : "in"); setError(null); setInfo(null); }}>
            {mode === "in" ? t("auth.toSignUp") : t("auth.toSignIn")}
          </button>
          {mode === "in" ? (
            <button type="button" className="text-ink-300 hover:text-white" onClick={() => void forgot()}>{t("auth.forgot")}</button>
          ) : null}
        </div>
      </form>
    </GateFrame>
  );
}

/* ─────────────────────────── confirm the owner's e-mail ─────────────────────────── */

function VerifyScreen() {
  const { t } = useI18n();
  const auth = useAuth();
  const [busy, setBusy] = useState<"check" | "send" | "out" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const { refresh } = auth;

  // coming back from the mail app: look again by itself, then every few seconds while visible
  useEffect(() => {
    const look = () => {
      if (document.visibilityState === "visible") void refresh().catch(() => undefined);
    };
    const iv = window.setInterval(look, 6000);
    document.addEventListener("visibilitychange", look);
    window.addEventListener("focus", look);
    return () => {
      clearInterval(iv);
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("focus", look);
    };
  }, [refresh]);

  const check = async () => {
    setBusy("check");
    setError(null);
    setInfo(null);
    try {
      if (!(await refresh())) setError(t("auth.verify.notYet"));
    } catch (err) {
      setError(t(authErrorKey(err)));
    } finally {
      setBusy(null);
    }
  };
  const resend = async () => {
    setBusy("send");
    setError(null);
    setInfo(null);
    try {
      await auth.resendConfirmation();
      setInfo(t("auth.verify.sent"));
    } catch (err) {
      setError(t(authErrorKey(err)));
    } finally {
      setBusy(null);
    }
  };

  return (
    <GateFrame>
      <div className="space-y-3.5">
        <span className="grid size-11 place-items-center rounded-2xl bg-mint-500/15 text-mint-300"><Icon name="check" size={20} /></span>
        <h1 className="text-lg font-extrabold">{t("auth.verify.title")}</h1>
        <p dir="ltr" className="rounded-xl bg-ink-950/60 px-3 py-2 text-center text-[13px] font-extrabold text-ink-100">{auth.user?.email ?? "—"}</p>
        <p className="text-[12px] leading-relaxed font-bold text-ink-300">{t("auth.verify.sub")}</p>
        {error ? <p role="alert" className="rounded-xl bg-rose-500/15 p-2.5 text-[12px] font-extrabold text-rose-200">{error}</p> : null}
        {info ? <p className="rounded-xl bg-emerald-500/15 p-2.5 text-[12px] font-extrabold text-emerald-200">{info}</p> : null}
        <Button size="lg" block loading={busy === "check"} icon="check" onClick={() => void check()}>{t("auth.verify.check")}</Button>
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[12px] font-bold">
          <button type="button" disabled={busy !== null} className="text-mint-300 hover:text-mint-200 disabled:opacity-50" onClick={() => void resend()}>
            {t("auth.verify.resend")}
          </button>
          <button type="button" disabled={busy !== null} className="text-ink-300 hover:text-white disabled:opacity-50"
            onClick={() => { setBusy("out"); void auth.signOut().finally(() => setBusy(null)); }}>
            {t("auth.signOut")}
          </button>
        </div>
      </div>
    </GateFrame>
  );
}

/* ─────────────────────────── first set-up of an empty cloud store ─────────────────────────── */

function SetupScreen() {
  const { t, currency, lang } = useI18n();
  const store = useStore();
  const [mode, setMode] = useState<"empty" | "demo">("empty");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      await store.startStore(mode, { name, currency, locale: lang });
    } catch {
      setError(t("auth.err.generic"));
      setBusy(false);
    }
  };

  return (
    <GateFrame>
      <div className="space-y-3.5">
        <div>
          <h1 className="text-lg font-extrabold">{t("setup.title")}</h1>
          <p className="mt-1 text-[12px] leading-relaxed font-bold text-ink-300">{t("setup.sub")}</p>
        </div>
        <SetupOption id="empty" mode={mode} onPick={setMode} icon="box" title={t("setup.empty")} sub={t("setup.emptySub")} />
        <SetupOption id="demo" mode={mode} onPick={setMode} icon="sparkle" title={t("setup.demo")} sub={t("setup.demoSub")} />
        {mode === "empty" ? (
          <Field label={<span className="text-ink-200">{t("setup.shopName")}</span>} hint={<span className="text-ink-400">{t("setup.pin")}</span>}>
            <GateInput value={name} onChange={(e) => setName(e.target.value)} placeholder={lang === "ar" ? "متجري" : "My shop"} />
          </Field>
        ) : null}
        {error ? <p role="alert" className="rounded-xl bg-rose-500/15 p-2.5 text-[12px] font-extrabold text-rose-200">{error}</p> : null}
        <Button size="lg" block loading={busy} icon="check" onClick={() => void start()}>{t("setup.start")}</Button>
      </div>
    </GateFrame>
  );
}

function SetupOption({ id, mode, onPick, icon, title, sub }: {
  id: "empty" | "demo"; mode: "empty" | "demo"; onPick: (m: "empty" | "demo") => void; icon: "box" | "sparkle"; title: string; sub: string;
}) {
  const on = mode === id;
  return (
    <button type="button" onClick={() => onPick(id)} aria-pressed={on}
      className={cx("flex w-full items-start gap-3 rounded-2xl border p-3 text-start transition",
        on ? "border-mint-400 bg-mint-500/10" : "border-white/12 bg-white/[0.03] hover:border-white/25")}>
      <span className={cx("grid size-10 shrink-0 place-items-center rounded-xl", on ? "bg-gradient-to-br from-brand-500 to-mint-500 text-white" : "bg-white/10 text-ink-200")}>
        <Icon name={icon} size={18} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13.5px] font-extrabold">{title}</span>
        <span className="mt-0.5 block text-[11.5px] leading-relaxed font-bold text-ink-300">{sub}</span>
      </span>
      {on ? <Icon name="check" size={18} className="mt-1 shrink-0 text-mint-300" /> : null}
    </button>
  );
}

/* ─────────────────────────── signed in with an account the rules do not allow ─────────────────────────── */

function DeniedScreen() {
  const { t } = useI18n();
  const store = useStore();
  const [busy, setBusy] = useState(false);
  return (
    <GateFrame>
      <div className="space-y-3.5">
        <span className="grid size-11 place-items-center rounded-2xl bg-rose-500/15 text-rose-300"><Icon name="shield" size={20} /></span>
        <h1 className="text-lg font-extrabold">{t("auth.denied.title")}</h1>
        <p className="text-[12px] leading-relaxed font-bold text-ink-300">{t("auth.denied.sub")}</p>
        <p dir="ltr" className="rounded-xl bg-ink-950/60 px-3 py-2 text-center text-[13px] font-extrabold text-ink-100">{store.account?.email ?? "—"}</p>
        <Button size="lg" block variant="outline" loading={busy} icon="lock"
          onClick={() => { setBusy(true); void store.signOut().finally(() => setBusy(false)); }}>
          {t("auth.signOut")}
        </Button>
      </div>
    </GateFrame>
  );
}
