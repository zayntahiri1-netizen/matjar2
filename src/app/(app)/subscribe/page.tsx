"use client";

/**
 * Payment page of the monthly subscription (PayPal or a bank card through PayPal).
 *
 * Opened three ways:
 *   • in a browser, signed in as the shop owner                 → pays for his own store
 *   • from the Android/Windows app: a 24-hour link (?c=…)      → no sign-in needed in the browser
 *   • signed out, no link                                       → asks for the owner's e-mail and password
 * Inside the Android/Windows app (a shared link to this page) it shows no PayPal buttons: PayPal does
 * not run in an app's web view, so it opens the same page in the phone's or computer's browser.
 * The server decides the amount (first month or a normal month) and checks the payment with PayPal;
 * every device of the shop opens again by itself a moment later.
 */
import Link from "next/link";
import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useI18n } from "@/lib/i18n";
import { authErrorKey, useAuth } from "@/lib/auth";
import { useTenant } from "@/lib/tenant";
import { billingCapture, billingConfig, billingStart, billingSync, type BillingServerConfig, type BillingStatus } from "@/lib/billing-api";
import { payErrorKey, renderPayPalButtons } from "@/lib/paypal";
import { daysLeft, type Plan } from "@/lib/billing";
import { ltr, useCount, useMad } from "@/components/Billing";
import { Logo } from "@/components/Logo";
import { storeHref } from "@/lib/site";
import { LEGAL_LINKS, legalHref, legalLang } from "@/lib/site-legal-links";
import { BROWSER_URL } from "@/lib/firebase";
import { isNative } from "@/lib/native";
import { Badge, Button, Icon, cx } from "@/components/ui";

const noSubscribe = () => () => {};

export default function SubscribePage() {
  const { t, date, lang, num, setLang } = useI18n();
  const auth = useAuth();
  const tenant = useTenant();
  const mad = useMad();
  const count = useCount();
  const search = useSyncExternalStore(noSubscribe, () => window.location.search, () => "");
  const token = new URLSearchParams(search).get("c");
  const inApp = useSyncExternalStore(noSubscribe, isNative, () => false);
  const [cfg, setCfg] = useState<BillingServerConfig | null>(null);
  const [cfgFailed, setCfgFailed] = useState(false);
  const [status, setStatus] = useState<BillingStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [plan, setPlan] = useState<Plan>("monthly");
  const [done, setDone] = useState<BillingStatus | null>(null);
  const [paying, setPaying] = useState(false);
  // until the app's checked clock is ready, the time the page opened
  const [openedAt] = useState(() => Date.now());
  const buttons = useRef<HTMLDivElement>(null);
  const owner = Boolean(auth.user && !auth.user.worker && auth.user.verified);
  const who = token ? "link" : owner ? "owner" : null;

  // prices + PayPal client id
  useEffect(() => {
    let alive = true;
    billingConfig()
      .then((c) => { if (alive) setCfg(c); })
      .catch(() => { if (alive) setCfgFailed(true); });
    return () => { alive = false; };
  }, []);

  // the account's subscription (also finishes a payment approved while this page was closed)
  const load = useCallback(async () => {
    if (!who) return;
    setError(null);
    try {
      setStatus(await billingSync(token));
    } catch (e) {
      setError(payErrorKey(e));
    }
  }, [who, token]);
  useEffect(() => { queueMicrotask(() => void load()); }, [load]);

  // PayPal's buttons
  const showButtons = Boolean(!inApp && cfg?.ready && status && !status.free && !status.blocked && !done);
  useEffect(() => {
    const el = buttons.current;
    if (!showButtons || !el || !cfg) return;
    let off: () => void = () => undefined;
    let alive = true;
    renderPayPalButtons(el, {
      clientId: cfg.clientId,
      currency: cfg.currency,
      createOrder: async (source) => {
        setError(null);
        return (await billingStart(plan, token, source)).orderId;
      },
      onApprove: async (orderId) => {
        setPaying(true);
        try {
          const st = await billingCapture(orderId, token);
          setStatus(st);
          setDone(st);
        } catch (e) {
          setError(payErrorKey(e));
        } finally {
          setPaying(false);
        }
      },
      onCancel: () => setError(null),
      onError: (e) => setError(payErrorKey(e)),
    }).then((f) => { if (alive) off = f; else f(); }).catch((e) => setError(payErrorKey(e)));
    return () => { alive = false; off(); };
  }, [showButtons, cfg, plan, token]);

  const yearly = Boolean(cfg?.yearlyEnabled);
  const price = (p: Plan) => {
    if (!cfg) return null;
    if (p === "yearly") return { usd: cfg.yearly, mad: cfg.yearlyMad, months: 12 };
    const first = !status || !status.paidCount;
    return { usd: first ? cfg.first : cfg.monthly, mad: first ? cfg.firstMad : cfg.monthlyMad, months: 1 };
  };
  const chosen = price(plan);
  const now = tenant.now || openedAt;
  const paidUntil = status?.paidUntil ?? null;
  const left = paidUntil ? daysLeft(paidUntil, now) : 0;
  const firstTime = !status?.paidCount;
  const siteLang = legalLang(lang);

  return (
    <div dir={lang === "ar" ? "rtl" : "ltr"} className="relative min-h-dvh overflow-x-hidden bg-ink-950 text-white">
      <div className="pointer-events-none absolute inset-0 grid-paper opacity-30" />
      <div className="pointer-events-none absolute -top-48 start-1/4 size-[560px] rounded-full bg-brand-600/25 blur-[130px]" />
      <div className="pointer-events-none absolute -bottom-56 end-1/5 size-[520px] rounded-full bg-mint-500/20 blur-[130px]" />
      <div className="relative mx-auto w-full max-w-xl px-4 py-8 sm:py-12">
        <header className="flex items-center justify-between gap-3">
          <a href={storeHref(lang)} className="flex items-center gap-2.5">
            <Logo size={40} rounded={12} />
            <span className="text-[15px] font-extrabold">{lang === "ar" ? "طاهيرو" : "Tahiro"} <span className="text-mint-300">{lang === "ar" ? "تاجر" : "POS"}</span></span>
          </a>
          <div className="flex gap-1">
            {(["ar", "fr", "en"] as const).map((l) => (
              <button key={l} type="button" onClick={() => setLang(l)}
                className={cx("rounded-lg px-2 py-1 text-[11px] font-extrabold uppercase transition", lang === l ? "bg-white text-ink-900" : "bg-white/[0.07] text-ink-300 hover:text-white")}>
                {l}
              </button>
            ))}
          </div>
        </header>

        <h1 className="mt-8 text-3xl font-black tracking-tight sm:text-4xl">{done ? t("sub.doneTitle") : t("sub.title")}</h1>
        <p className="mt-2 text-[13.5px] leading-relaxed font-bold text-ink-300">{done ? t("sub.doneSub") : t("sub.sub")}</p>

        {inApp ? <InAppPayment token={token} /> : (<>
        {/* who pays */}
        {!who ? <SignInPanel /> : null}

        {who && !status && !error ? (
          <div className="mt-6 flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-4">
            <span className="anim-spin inline-block size-5 rounded-full border-2 border-mint-400 border-t-transparent" />
            <p className="text-[13px] font-bold text-ink-200">{t("sub.loading")}</p>
          </div>
        ) : null}

        {status ? (
          <section className="mt-6 rounded-3xl border border-white/12 bg-white/[0.05] p-5 glass">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[12px] font-extrabold text-ink-300">{t("sub.account")}</p>
              {status.free ? <Badge tone="mint" icon="crown">{t("bill.state.free")}</Badge>
                : status.blocked ? <Badge tone="rose" icon="lock">{t("bill.state.blocked")}</Badge>
                : paidUntil && paidUntil > now ? <Badge tone="mint" icon="check">{t("bill.state.active")}</Badge>
                : paidUntil ? <Badge tone="rose" icon="clock">{t("bill.state.expired")}</Badge>
                : <Badge tone="amber" icon="eye">{t("bill.state.preview")}</Badge>}
            </div>
            <p dir="ltr" className="mt-1 text-[15px] font-extrabold">{status.email ?? "—"}</p>
            {paidUntil ? (
              <p className="mt-2 text-[12.5px] font-bold text-ink-200">
                {paidUntil > now ? t("sub.until", { date: date(new Date(paidUntil).toISOString(), "full"), days: count("days", left) }) : t("sub.ended", { date: date(new Date(paidUntil).toISOString(), "full") })}
              </p>
            ) : null}
          </section>
        ) : null}

        {done ? (
          <section className="mt-5 space-y-3 rounded-3xl border border-mint-400/40 bg-mint-500/10 p-5">
            <span className="grid size-12 place-items-center rounded-2xl bg-mint-500 text-ink-950"><Icon name="check" size={24} /></span>
            <p className="text-[15px] font-extrabold">{t("sub.doneUntil", { date: done.paidUntil ? date(new Date(done.paidUntil).toISOString(), "full") : "—" })}</p>
            <p className="text-[12.5px] font-bold leading-relaxed text-mint-100">{token ? t("sub.backToApp") : t("sub.backHere")}</p>
            {!token ? <Link href="/"><Button size="lg" icon="cart" block>{t("sub.open")}</Button></Link> : null}
          </section>
        ) : null}

        {status?.free ? (
          <p className="mt-5 rounded-2xl bg-mint-500/10 p-4 text-[13px] font-bold text-mint-100">{t("sub.freeNote")}</p>
        ) : null}
        {status?.blocked ? (
          <p className="mt-5 rounded-2xl bg-rose-500/15 p-4 text-[13px] font-bold text-rose-100">{t("bill.lock.blockedSub")}</p>
        ) : null}

        {/* plans + PayPal */}
        {status && !status.free && !status.blocked && !done ? (
          <section className="mt-5 space-y-4">
            <div className={cx("grid gap-2.5", yearly ? "sm:grid-cols-2" : "")}>
              {(["monthly", ...(yearly ? ["yearly"] : [])] as Plan[]).map((p) => {
                const pr = price(p);
                const on = plan === p;
                return (
                  <button key={p} type="button" onClick={() => setPlan(p)} aria-pressed={on}
                    className={cx("rounded-3xl border p-4 text-start transition", on ? "border-mint-400 bg-mint-500/10" : "border-white/12 bg-white/[0.03] hover:border-white/25")}>
                    <p className="text-[12px] font-extrabold text-mint-200">
                      {p === "yearly" ? t("sub.plan.yearly") : firstTime ? t("sub.plan.first") : t("sub.plan.monthly")}
                    </p>
                    <p className="tnum mt-1 text-3xl font-black">{pr ? mad(pr.mad) : "…"}</p>
                    <p className="tnum mt-0.5 text-[12px] font-bold text-ink-300">
                      {pr ? t("sub.charged", { usd: ltr(`${num(pr.usd, 2)} ${cfg?.currency ?? "USD"}`), months: count("months", pr.months) }) : ""}
                    </p>
                    {p === "monthly" && firstTime && cfg ? (
                      <p className="mt-2 text-[11.5px] font-bold text-ink-300">{t("sub.thenMonthly", { price: mad(cfg.monthlyMad) })}</p>
                    ) : null}
                    {p === "yearly" && cfg && cfg.yearly < 12 * cfg.monthly ? (
                      <p className="mt-2 text-[11.5px] font-bold text-amber-200">{t("sub.yearlySave", { months: count("months", Math.max(1, Math.round(12 - cfg.yearly / Math.max(0.01, cfg.monthly)))) })}</p>
                    ) : null}
                  </button>
                );
              })}
            </div>

            <ul className="grid gap-1.5 sm:grid-cols-2">
              {["sub.i1", "sub.i2", "sub.i3", "sub.i4", "sub.i5", "sub.i6"].map((k) => (
                <li key={k} className="flex items-start gap-2 text-[12px] font-bold text-ink-200"><Icon name="check" size={14} className="mt-0.5 shrink-0 text-mint-400" />{t(k)}</li>
              ))}
            </ul>

            {cfg && !cfg.ready ? <ManualPayment /> : null}
            {cfgFailed ? <ManualPayment /> : null}

            {showButtons ? (
              <div className="rounded-3xl bg-white p-4 text-ink-900 shadow-pop">
                <p className="mb-3 flex items-center gap-2 text-[12.5px] font-extrabold text-ink-700">
                  <Icon name="shield" size={15} className="text-emerald-600" />
                  {t("sub.payWith", { price: chosen ? ltr(`${num(chosen.usd, 2)} ${cfg?.currency ?? "USD"}`) : "" })}
                </p>
                <div ref={buttons} className={cx("min-h-[110px]", paying && "pointer-events-none opacity-50")} />
                {paying ? <p className="mt-2 text-center text-[12px] font-bold text-ink-500">{t("sub.capturing")}</p> : null}
                <p className="mt-2 text-[10.5px] font-bold leading-relaxed text-ink-400">{t("sub.secure")}</p>
                <p className="mt-1.5 text-[10.5px] font-bold leading-relaxed text-ink-500">
                  {t("sub.policies").split(/\{(refund|privacy)\}/).map((part, i) => (i % 2 === 1
                    ? <a key={i} href={legalHref(part as "refund" | "privacy", lang)} target="_blank" rel="noopener" className="text-brand-700 underline underline-offset-2">{t(part === "refund" ? "sub.refundPolicy" : "sub.privacyPolicy")}</a>
                    : part))}
                </p>
              </div>
            ) : null}
          </section>
        ) : null}

        {error ? (
          <p role="alert" className="mt-4 rounded-2xl bg-rose-500/15 p-3 text-[12.5px] font-extrabold text-rose-100">
            {t(error)}{" "}
            {error === "sub.err.pending" || error === "sub.err.unavailable" ? (
              <button type="button" className="underline" onClick={() => void load()}>{t("sub.retry")}</button>
            ) : null}
          </p>
        ) : null}

        {/* history */}
        {status?.charges?.length ? (
          <section className="mt-6">
            <h2 className="text-[13px] font-extrabold text-ink-200">{t("sub.history")}</h2>
            <ul className="mt-2 divide-y divide-white/10 overflow-hidden rounded-2xl border border-white/10 bg-white/[0.03]">
              {status.charges.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-[12px] font-bold">
                  <span className="text-ink-200">{c.at ? date(new Date(c.at).toISOString(), "short") : "—"} · {c.months === 12 ? t("sub.plan.yearly") : t("sub.oneMonth")}</span>
                  <span className="tnum flex items-center gap-2">
                    <span dir="ltr">{num(c.amount, 2)} {c.currency}</span>
                    {c.status === "refunded" ? <Badge tone="rose">{t("sub.refunded")}</Badge> : c.method === "manual" ? <Badge tone="slate">{t("sub.manual")}</Badge> : <Badge tone="indigo">PayPal</Badge>}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        </>)}

        <p className="mt-8 text-center text-[11px] font-bold text-ink-400">{t("sub.footer")}</p>
        <p className="mt-2 flex justify-center gap-4 text-[11px] font-bold text-ink-400">
          <a href={legalHref("refund", lang)} className="underline-offset-2 hover:text-white hover:underline">{LEGAL_LINKS[siteLang].refund}</a>
          <a href={legalHref("privacy", lang)} className="underline-offset-2 hover:text-white hover:underline">{LEGAL_LINKS[siteLang].privacy}</a>
        </p>
      </div>
    </div>
  );
}

/**
 * Inside the Android/Windows app: the payment opens in the device's browser, as the app's own "Pay"
 * button does (a 24-hour link signs the owner in there). Opened once by itself, then on demand.
 */
function InAppPayment({ token }: { token: string | null }) {
  const { t } = useI18n();
  const tenant = useTenant();
  const { openPayment } = tenant;
  const opened = useRef(false);
  const open = useCallback(() => {
    // the site's second address: the app hands it to the device's browser
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- another host, not an internal page
    if (token) window.location.href = `${BROWSER_URL}/subscribe?c=${encodeURIComponent(token)}`;
    else void openPayment();
  }, [token, openPayment]);
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    open();
  }, [open]);
  return (
    <section className="mt-6 space-y-3 rounded-3xl border border-white/12 bg-white/[0.05] p-5 glass">
      <span className="grid size-12 place-items-center rounded-2xl bg-mint-500/15 text-mint-300"><Icon name="globe" size={22} /></span>
      <p className="text-[15px] font-extrabold">{t("sub.inApp")}</p>
      <p className="text-[12.5px] font-bold leading-relaxed text-ink-300">{t("sub.inAppSub")}</p>
      <div className="flex flex-wrap gap-2 pt-1">
        <Button size="lg" icon="globe" onClick={open}>{t("sub.inAppOpen")}</Button>
        <Link href="/" className="inline-flex h-12 items-center rounded-2xl border border-white/15 px-5 text-[14px] font-extrabold text-ink-100 transition hover:bg-white/10">
          {t("sub.inAppBack")}
        </Link>
      </div>
    </section>
  );
}

/** Signed out and no link: the owner signs in here (the same account as in the app). */
function SignInPanel() {
  const { t } = useI18n();
  const auth = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const unverified = Boolean(auth.user && !auth.user.worker && !auth.user.verified);
  const worker = Boolean(auth.user?.worker);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await auth.signIn(email, password);
    } catch (err) {
      setError(t(authErrorKey(err)));
    } finally {
      setBusy(false);
    }
  };
  if (worker) return <p className="mt-6 rounded-2xl bg-amber-500/15 p-4 text-[13px] font-bold text-amber-100">{t("sub.workerNote")}</p>;
  if (unverified) {
    return (
      <div className="mt-6 space-y-2 rounded-2xl bg-amber-500/15 p-4 text-[13px] font-bold text-amber-100">
        <p>{t("sub.verifyFirst")}</p>
        <Link href="/" className="inline-flex items-center gap-1 underline">{t("sub.openApp")}</Link>
      </div>
    );
  }
  return (
    <form onSubmit={submit} className="mt-6 space-y-3 rounded-3xl border border-white/12 bg-white/[0.05] p-5 glass">
      <p className="text-[13px] font-extrabold">{t("sub.signIn")}</p>
      <input type="email" dir="ltr" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@gmail.com"
        className="h-12 w-full rounded-xl border border-white/15 bg-ink-950/60 px-3 text-[15px] text-white outline-none placeholder:text-ink-500 focus:border-mint-400" />
      <input type="password" dir="ltr" autoComplete="current-password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)}
        placeholder="••••••" className="h-12 w-full rounded-xl border border-white/15 bg-ink-950/60 px-3 text-[15px] text-white outline-none placeholder:text-ink-500 focus:border-mint-400" />
      {error ? <p role="alert" className="rounded-xl bg-rose-500/15 p-2.5 text-[12px] font-extrabold text-rose-200">{error}</p> : null}
      <Button type="submit" size="lg" block loading={busy} icon="lock">{t("auth.signIn")}</Button>
      <p className="text-[11.5px] font-bold text-ink-400">
        {t("sub.noAccount")} <Link href="/" className="text-mint-300 underline">{t("sub.createAccount")}</Link>
      </p>
    </form>
  );
}

/** Before the PayPal keys are set: pay the platform owner directly (cash, transfer), he activates the month. */
function ManualPayment() {
  const { t } = useI18n();
  const tenant = useTenant();
  const n = tenant.config.whatsapp;
  return (
    <div className="space-y-2 rounded-2xl border border-amber-300/30 bg-amber-500/10 p-4">
      <p className="text-[13px] font-extrabold text-amber-100">{t("sub.notReady")}</p>
      <p className="text-[12px] font-bold text-amber-100/90">{t("sub.notReadySub")}</p>
      {n ? (
        <a href={`https://wa.me/${n}`} target="_blank" rel="noopener noreferrer"
          className="inline-flex h-11 items-center gap-2 rounded-xl bg-emerald-500 px-4 text-[13px] font-extrabold text-ink-950 transition hover:bg-emerald-400">
          <Icon name="whatsapp" size={17} /> {t("bill.support")}
        </a>
      ) : tenant.config.supportEmail ? (
        <a href={`mailto:${tenant.config.supportEmail}`} className="inline-flex items-center gap-1.5 text-[12.5px] font-extrabold text-amber-100 underline">
          <Icon name="send" size={14} /> {tenant.config.supportEmail}
        </a>
      ) : null}
    </div>
  );
}
