"use client";

/**
 * Gate in front of the shop's private screens: sign-in, first set-up of an
 * empty cloud store, and the "no access" notice. The public marketing page
 * (/store) stays open to everyone.
 */
import { usePathname } from "next/navigation";
import React, { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { authErrorKey, parseEmailAction, useAuth, type EmailAction } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { LANGS } from "@/lib/i18n/dict";
import { useStore } from "@/lib/store";
import { Logo } from "./Logo";
import { Button, Field, Icon, cx } from "./ui";

const noSubscribe = () => () => {};

export function AuthGate({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const auth = useAuth();
  const store = useStore();
  // a link from one of Firebase's e-mails opens the app with ?mode=…&oobCode=… (read after hydration)
  const search = useSyncExternalStore(noSubscribe, () => window.location.search, () => "");
  const action = useMemo(() => parseEmailAction(search), [search]);
  const [actionDone, setActionDone] = useState(false);
  // …or the owner pastes the link (when Firebase's own page for it shows an error)
  const [pasted, setPasted] = useState<EmailAction | null>(null);
  const current = pasted ?? (actionDone ? null : action);

  if (path === "/store" || path === "/store/") return <>{children}</>;
  if (current) {
    return (
      <EmailActionScreen
        key={current.oobCode}
        action={current}
        onDone={() => {
          if (action) window.history.replaceState(null, "", window.location.pathname);
          setPasted(null);
          setActionDone(true);
        }}
      />
    );
  }
  if (!auth.ready) return <GateLoading />;
  if (!auth.user) return <LoginScreen onLink={setPasted} />;
  if (auth.user.worker) {
    // a worker account: no e-mail to confirm; the owner's member document decides
    if (store.memberState === "loading") return <GateLoading />;
    if (store.memberState === "missing" || store.memberState === "inactive") return <WorkerBlockedScreen state={store.memberState} />;
    if (store.access === "denied") return <WorkerBlockedScreen state="denied" />;
    if (store.setup === "choose") return <WorkerBlockedScreen state="missing" />;
    return <>{children}</>;
  }
  if (!auth.user.verified) return <VerifyScreen onLink={setPasted} />;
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

function LoginScreen({ onLink }: { onLink: (a: EmailAction) => void }) {
  const { t } = useI18n();
  const auth = useAuth();
  const [who, setWho] = useState<"owner" | "worker">(() => {
    try { return localStorage.getItem("tahiro.loginAs") === "worker" ? "worker" : "owner"; } catch { return "owner"; }
  });
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const offline = typeof navigator !== "undefined" && navigator.onLine === false;

  const pickWho = (w: "owner" | "worker") => {
    setWho(w);
    setError(null);
    setInfo(null);
    setMode("in");
    try { localStorage.setItem("tahiro.loginAs", w); } catch { /* ignore */ }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setBusy(true);
    try {
      if (who === "worker") await auth.signInWorker(username, password);
      else if (mode === "in") await auth.signIn(email, password);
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
        <div role="tablist" aria-label={t("wk.loginAs")} className="grid grid-cols-2 gap-1 rounded-2xl bg-ink-950/60 p-1">
          {(["owner", "worker"] as const).map((w) => (
            <button key={w} type="button" role="tab" aria-selected={who === w} onClick={() => pickWho(w)}
              className={cx("flex h-10 items-center justify-center gap-1.5 rounded-xl text-[12.5px] font-extrabold transition",
                who === w ? "bg-white text-ink-900 shadow-sm" : "text-ink-300 hover:text-white")}>
              <Icon name={w === "owner" ? "shield" : "user"} size={15} />
              {t(w === "owner" ? "wk.asOwner" : "wk.asWorker")}
            </button>
          ))}
        </div>
        <div>
          <h1 className="text-lg font-extrabold">{who === "worker" ? t("wk.loginTitle") : mode === "in" ? t("auth.title") : t("auth.signUp")}</h1>
          <p className="mt-1 text-[12px] leading-relaxed font-bold text-ink-300">{who === "worker" ? t("wk.loginSub") : t("auth.sub")}</p>
        </div>
        {offline ? (
          <p className="flex items-start gap-2 rounded-xl bg-amber-500/15 p-2.5 text-[11.5px] font-bold text-amber-200">
            <Icon name="wifiOff" size={14} className="mt-0.5 shrink-0" />{t("auth.offline")}
          </p>
        ) : null}
        {who === "worker" ? (
          <Field label={<span className="text-ink-200">{t("wk.username")}</span>}>
            <GateInput dir="ltr" autoComplete="username" autoCapitalize="off" spellCheck={false} required value={username}
              onChange={(e) => setUsername(e.target.value)} placeholder="ali" />
          </Field>
        ) : (
          <Field label={<span className="text-ink-200">{t("auth.email")}</span>}>
            <GateInput type="email" dir="ltr" autoComplete="email" inputMode="email" required value={email}
              onChange={(e) => setEmail(e.target.value)} placeholder="name@gmail.com" />
          </Field>
        )}
        <Field label={<span className="text-ink-200">{t("auth.password")}</span>} hint={who === "owner" && mode === "up" ? t("auth.pwHint") : undefined}>
          <GateInput type="password" dir="ltr" autoComplete={who === "owner" && mode === "up" ? "new-password" : "current-password"} required minLength={6}
            value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {error ? <p role="alert" className="rounded-xl bg-rose-500/15 p-2.5 text-[12px] font-extrabold text-rose-200">{error}</p> : null}
        {info ? <p className="rounded-xl bg-emerald-500/15 p-2.5 text-[12px] font-extrabold text-emerald-200">{info}</p> : null}
        {info ? <PasteLink hint={t("link.resetPaste")} onLink={onLink} /> : null}
        <Button type="submit" size="lg" block loading={busy} icon={who === "worker" || mode === "in" ? "lock" : "user"}>
          {who === "worker" || mode === "in" ? t("auth.signIn") : t("auth.signUp")}
        </Button>
        {who === "owner" ? (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[12px] font-bold">
            <button type="button" className="text-mint-300 hover:text-mint-200" onClick={() => { setMode(mode === "in" ? "up" : "in"); setError(null); setInfo(null); }}>
              {mode === "in" ? t("auth.toSignUp") : t("auth.toSignIn")}
            </button>
            {mode === "in" ? (
              <button type="button" className="text-ink-300 hover:text-white" onClick={() => void forgot()}>{t("auth.forgot")}</button>
            ) : null}
          </div>
        ) : (
          <p className="pt-1 text-[11.5px] leading-relaxed font-bold text-ink-400">{t("wk.forgot")}</p>
        )}
      </form>
    </GateFrame>
  );
}

/* ─────────────────────────── confirm the owner's e-mail ─────────────────────────── */

function VerifyScreen({ onLink }: { onLink: (a: EmailAction) => void }) {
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
        <PasteLink hint={t("link.paste")} onLink={onLink} />
      </div>
    </GateFrame>
  );
}

/* ─────────────────────────── a link from one of Firebase's e-mails ─────────────────────────── */

/** Takes the link the owner copied (from the e-mail or from Firebase's error page) and opens it in the app. */
function PasteLink({ hint, onLink }: { hint: string; onLink: (a: EmailAction) => void }) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const use = (e: React.FormEvent) => {
    e.preventDefault();
    const a = parseEmailAction(text);
    if (!a) { setError(t("link.bad")); return; }
    onLink(a);
  };
  return (
    <form onSubmit={use} className="space-y-2 border-t border-white/10 pt-3.5">
      <p className="text-[11.5px] leading-relaxed font-bold text-ink-300">{hint}</p>
      <Field label={<span className="text-ink-200">{t("link.label")}</span>}>
        <GateInput dir="ltr" inputMode="url" autoComplete="off" autoCapitalize="off" spellCheck={false} value={text}
          onChange={(e) => { setText(e.target.value); setError(null); }} placeholder="https://…/__/auth/action?mode=…" />
      </Field>
      {error ? <p role="alert" className="rounded-xl bg-rose-500/15 p-2.5 text-[12px] font-extrabold text-rose-200">{error}</p> : null}
      <Button type="submit" size="md" block variant="outline" icon="check" disabled={!text.trim()}>{t("link.use")}</Button>
    </form>
  );
}

type ActionState =
  | { step: "checking" }
  | { step: "verified" }
  | { step: "recovered" }
  | { step: "reset"; email: string | null }
  | { step: "resetDone" }
  | { step: "bad"; message: string };

/** Confirms the e-mail, sets a new password or undoes an e-mail change, without Firebase's own page. */
function EmailActionScreen({ action, onDone }: { action: EmailAction; onDone: () => void }) {
  const { t } = useI18n();
  const auth = useAuth();
  const [state, setState] = useState<ActionState>({ step: "checking" });
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { inspectEmailCode, applyEmailCode } = auth;

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const info = await inspectEmailCode(action.oobCode);
        let next: ActionState;
        if (info.operation === "VERIFY_EMAIL" || info.operation === "VERIFY_AND_CHANGE_EMAIL") {
          await applyEmailCode(action.oobCode);
          next = { step: "verified" };
        } else if (info.operation === "RECOVER_EMAIL") {
          await applyEmailCode(action.oobCode);
          next = { step: "recovered" };
        } else if (info.operation === "PASSWORD_RESET") {
          next = { step: "reset", email: info.email };
        } else {
          next = { step: "bad", message: t("action.other") };
        }
        if (alive) setState(next);
      } catch (err) {
        if (alive) setState({ step: "bad", message: t(authErrorKey(err)) });
      }
    })();
    return () => { alive = false; };
  }, [action.oobCode, inspectEmailCode, applyEmailCode, t]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await auth.setNewPassword(action.oobCode, password);
      setState({ step: "resetDone" });
    } catch (err) {
      setError(t(authErrorKey(err)));
    } finally {
      setBusy(false);
    }
  };

  if (state.step === "checking") {
    return (
      <GateFrame>
        <div className="flex items-center gap-3">
          <span className="anim-spin inline-block size-5 shrink-0 rounded-full border-2 border-mint-400 border-t-transparent" />
          <p className="text-[13px] font-extrabold">{t("action.checking")}</p>
        </div>
      </GateFrame>
    );
  }

  if (state.step === "reset") {
    return (
      <GateFrame>
        <form onSubmit={save} className="space-y-3.5">
          <h1 className="text-lg font-extrabold">{t("action.resetTitle")}</h1>
          {state.email ? (
            <p dir="ltr" className="rounded-xl bg-ink-950/60 px-3 py-2 text-center text-[13px] font-extrabold text-ink-100">{state.email}</p>
          ) : null}
          <Field label={<span className="text-ink-200">{t("auth.password")}</span>} hint={t("auth.pwHint")}>
            <GateInput type="password" dir="ltr" autoComplete="new-password" required minLength={6} value={password}
              onChange={(e) => setPassword(e.target.value)} />
          </Field>
          {error ? <p role="alert" className="rounded-xl bg-rose-500/15 p-2.5 text-[12px] font-extrabold text-rose-200">{error}</p> : null}
          <Button type="submit" size="lg" block loading={busy} icon="lock">{t("action.resetSave")}</Button>
        </form>
      </GateFrame>
    );
  }

  const ok = state.step !== "bad";
  const title = state.step === "verified" ? t("action.verified")
    : state.step === "recovered" ? t("action.recovered")
    : state.step === "resetDone" ? t("action.resetDone")
    : state.message;
  return (
    <GateFrame>
      <div className="space-y-3.5">
        <span className={cx("grid size-11 place-items-center rounded-2xl", ok ? "bg-mint-500/15 text-mint-300" : "bg-rose-500/15 text-rose-300")}>
          <Icon name={ok ? "check" : "shield"} size={20} />
        </span>
        <h1 className="text-lg font-extrabold">{title}</h1>
        {state.step === "verified" ? <p className="text-[12px] leading-relaxed font-bold text-ink-300">{t("action.verifiedSub")}</p> : null}
        <Button size="lg" block icon={state.step === "resetDone" ? "lock" : "check"} onClick={onDone}>
          {state.step === "resetDone" ? t("auth.signIn") : t("action.continue")}
        </Button>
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

/* ─────────────────────────── a worker account that cannot open the shop ─────────────────────────── */

function WorkerBlockedScreen({ state }: { state: "missing" | "inactive" | "denied" }) {
  const { t } = useI18n();
  const store = useStore();
  const [busy, setBusy] = useState(false);
  return (
    <GateFrame>
      <div className="space-y-3.5">
        <span className="grid size-11 place-items-center rounded-2xl bg-amber-500/15 text-amber-300"><Icon name="lock" size={20} /></span>
        <h1 className="text-lg font-extrabold">{t(state === "inactive" ? "wk.blocked.inactive" : "wk.blocked.title")}</h1>
        <p className="text-[12px] leading-relaxed font-bold text-ink-300">{t(state === "denied" ? "wk.blocked.denied" : "wk.blocked.sub")}</p>
        {store.pending.length ? (
          <p className="rounded-xl bg-amber-500/15 p-2.5 text-[11.5px] font-bold text-amber-200">{t("wk.blocked.pending", { n: store.pending.length })}</p>
        ) : null}
        <Button size="lg" block variant="outline" loading={busy} icon="lock"
          onClick={() => { setBusy(true); void store.signOut({ force: true }).finally(() => setBusy(false)); }}>
          {t("auth.signOut")}
        </Button>
      </div>
    </GateFrame>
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
          onClick={() => { setBusy(true); void store.signOut({ force: true }).finally(() => setBusy(false)); }}>
          {t("auth.signOut")}
        </Button>
      </div>
    </GateFrame>
  );
}
