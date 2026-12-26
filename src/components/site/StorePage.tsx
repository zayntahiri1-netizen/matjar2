/**
 * The public store page of Tahiro POS (/store in Arabic, /store/fr, /store/en).
 * Built in advance as plain HTML (no sign-in, no app code), so it opens fast and search engines
 * read every word. The pictures and videos are the real app with its demo shop.
 */
/* eslint-disable @next/next/no-html-link-for-pages -- links into the app load the whole page, so the app starts with its own language, theme and sign-in */
/* eslint-disable @next/next/no-img-element -- static export: plain pictures with their size and lazy loading */
import Link from "next/link";
import type { ReactNode } from "react";
import { LogoMark as Logo } from "@/components/LogoMark";
import { DOWNLOADS, storePath, type SiteLang } from "@/lib/site";
import { SITE_COPY, type Feature } from "@/lib/site-copy";
import { LEGAL, legalPath } from "@/lib/site-legal";
import { PRICE_TOKEN, PRICES, priceNumber, priceUnit, usdBefore, type PriceKey } from "@/lib/site-prices";
import { LivePrices } from "./LivePrices";

const LANG_LABEL: Record<SiteLang, string> = { ar: "العربية", fr: "Français", en: "English" };

/* ─────────── small pieces ─────────── */

/** A price inside the words: a number and its unit that the page can update (LivePrices). */
function Price({ lang, k, unitClass = "" }: { lang: SiteLang; k: PriceKey; unitClass?: string }) {
  const n = PRICES[k];
  if (usdBefore(lang, k)) return <span className="whitespace-nowrap">$<span data-price={k}>{priceNumber(lang, n)}</span></span>;
  return (
    <span className="whitespace-nowrap">
      <span data-price={k}>{priceNumber(lang, n)}</span>{"\u00a0"}<span data-unit={k} className={unitClass}>{priceUnit(lang, k, n)}</span>
    </span>
  );
}

/** Words with {first}/{monthly}/{firstUsd}/{monthlyUsd} in them. */
function Priced({ lang, text }: { lang: SiteLang; text: string }) {
  const parts = text.split(new RegExp(PRICE_TOKEN.source));
  return <>{parts.map((part, i) => (i % 2 === 1 ? <Price key={i} lang={lang} k={part as PriceKey} /> : part))}</>;
}

function Check({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" className={`size-[18px] shrink-0 ${className}`}>
      <path d="M4.5 10.5 8.2 14 15.5 6.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Saw-tooth edge of a receipt torn off the printer. */
function Teeth({ flip = false }: { flip?: boolean }) {
  const n = 28;
  let d = "M0 8";
  for (let i = 0; i < n; i++) d += ` L${(i + 0.5) * (120 / n)} 0 L${(i + 1) * (120 / n)} 8`;
  d += " Z";
  return (
    <svg viewBox="0 0 120 8" preserveAspectRatio="none" aria-hidden="true" className={`block h-2.5 w-full ${flip ? "rotate-180" : ""}`}>
      <path d={d} fill="#fdfcf8" />
    </svg>
  );
}

/** A printed barcode (decoration: the same bar widths every time). */
function Bars() {
  const widths = [3, 1, 2, 1, 1, 3, 1, 2, 2, 1, 3, 1, 1, 2, 1, 3, 2, 1, 1, 2, 3, 1, 2, 1, 1, 3, 1, 2, 1, 2, 3, 1, 1, 2];
  let x = 0;
  const rects = widths.map((w, i) => {
    const r = i % 2 === 0 ? <rect key={i} x={x} y={0} width={w} height={28} fill="#0b1c31" /> : null;
    x += w;
    return r;
  });
  return (
    <svg viewBox={`0 0 ${x} 28`} preserveAspectRatio="none" aria-hidden="true" className="mx-auto block h-9 w-[70%]">{rects}</svg>
  );
}

/** The subscription as a till receipt: the page's one loud element. */
function Ticket({ lang, large = false }: { lang: SiteLang; large?: boolean }) {
  const c = SITE_COPY[lang];
  return (
    <div className={`site-mono drop-shadow-[0_24px_40px_rgba(2,12,27,.45)] ${large ? "w-full max-w-sm" : "w-[min(280px,82vw)]"}`}>
      <Teeth />
      <div className="bg-[#fdfcf8] px-5 pt-3 pb-5 text-[#0b1c31]">
        <p className={`text-center font-extrabold ${large ? "text-[15px]" : "text-[13px]"}`}>TAHIRO POS</p>
        <p className="text-center text-[11px] text-[#37679c]">{c.ticket.head}</p>
        <p className="my-2 overflow-hidden text-[11px] tracking-[0.3em] whitespace-nowrap text-[#93b0d3]" aria-hidden="true">------------------------------------</p>
        <dl className="space-y-1.5">
          {c.ticket.rows.map(([k, v], i) => (
            <div key={k} className={`flex items-baseline gap-2 ${large ? "text-[14px]" : "text-[12.5px]"}`}>
              <dt className="min-w-0">{k}</dt>
              <span className="min-w-4 flex-1 translate-y-[-3px] border-b-2 border-dotted border-[#c3d3e8]" aria-hidden="true" />
              <dd className={`shrink-0 font-extrabold ${i < 2 ? "text-[#0e7490]" : ""}`}><Priced lang={lang} text={v} /></dd>
            </div>
          ))}
        </dl>
        <p className="my-2 overflow-hidden text-[11px] tracking-[0.3em] whitespace-nowrap text-[#93b0d3]" aria-hidden="true">------------------------------------</p>
        <p className="text-center text-[11px] leading-relaxed text-[#37679c]">{c.ticket.foot}</p>
        <div className="mt-3"><Bars /></div>
      </div>
      <Teeth flip />
    </div>
  );
}

function PhoneShot({ src, alt, priority = false, className = "" }: { src: string; alt: string; priority?: boolean; className?: string }) {
  return (
    <div className={`overflow-hidden rounded-[2.1rem] border-[7px] border-[#0b1c31] bg-[#0b1c31] shadow-[0_30px_60px_-24px_rgba(6,15,29,.55)] ${className}`}>
      <img src={`/media/${src}.webp`} alt={alt} width={600} height={1311} loading={priority ? "eager" : "lazy"} decoding="async"
        {...(priority ? { fetchPriority: "high" as const } : {})} className="block h-auto w-full rounded-[1.6rem]" />
    </div>
  );
}

function DeskShot({ src, alt }: { src: string; alt: string }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-[#c3d3e8] bg-white shadow-[0_30px_60px_-30px_rgba(6,15,29,.45)]">
      <div className="flex h-7 items-center gap-1.5 border-b border-[#e2eaf5] bg-[#f2f6fb] px-3" aria-hidden="true">
        <span className="size-2.5 rounded-full bg-[#fb7185]" /><span className="size-2.5 rounded-full bg-[#fbbf24]" /><span className="size-2.5 rounded-full bg-[#34d399]" />
      </div>
      <img src={`/media/${src}.webp`} alt={alt} width={1600} height={1000} loading="lazy" decoding="async" className="block h-auto w-full" />
    </div>
  );
}

function Section({ id, children, className = "", label }: { id?: string; children: ReactNode; className?: string; label?: string }) {
  return (
    <section id={id} aria-label={label} className={`scroll-mt-20 ${className}`}>
      <div className="mx-auto w-full max-w-6xl px-5">{children}</div>
    </section>
  );
}

function FeatureRow({ f, i }: { f: Feature; i: number }) {
  const flip = i % 2 === 1;
  return (
    <article id={`f-${f.id}`} className="grid grid-cols-1 items-center gap-8 py-12 md:grid-cols-2 md:gap-14">
      <div className={flip ? "md:order-2" : ""}>
        <h3 className="text-[1.6rem] leading-tight font-black text-[#0b1c31] sm:text-[2rem]">{f.title}</h3>
        <p className="mt-3 max-w-xl text-[16px] leading-[1.9] text-[#1d3f64]">{f.text}</p>
        <ul className="mt-5 space-y-2.5">
          {f.points.map((p) => (
            <li key={p} className="flex items-start gap-2.5 text-[15px] leading-relaxed text-[#132a45]">
              <Check className="mt-1 text-[#0d9488]" /> <span>{p}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className={`relative ${flip ? "md:order-1" : ""}`}>
        {f.desk ? (
          <div className="relative">
            <div className="hidden md:block"><DeskShot src={f.desk} alt={f.alt} /></div>
            {f.phone ? <PhoneShot src={f.phone} alt={f.alt} className="mx-auto w-[min(270px,78vw)] md:absolute md:-bottom-10 md:w-[34%] md:end-[-4%]" /> : null}
          </div>
        ) : f.phone ? (
          <PhoneShot src={f.phone} alt={f.alt} className="mx-auto w-[min(290px,80vw)]" />
        ) : null}
      </div>
    </article>
  );
}

/* ─────────── the page ─────────── */

export function StorePage({ lang }: { lang: SiteLang }) {
  const c = SITE_COPY[lang];
  const dir = lang === "ar" ? "rtl" : "ltr";
  const arabic = lang === "ar";
  const display = "site-display";
  const nav: [string, string][] = [["#features", c.nav.features], ["#video", c.nav.video], ["#pricing", c.nav.pricing], ["#download", c.nav.download], ["#faq", c.nav.faq]];

  return (
    <div lang={lang} dir={dir} className={`site min-h-dvh bg-[#f5f7fb] text-[#0b1c31] ${arabic ? "site-body-ar" : ""}`}>
      {/* the html element follows this page's language and direction (search engines and screen readers) */}
      <script dangerouslySetInnerHTML={{ __html: `document.documentElement.lang=${JSON.stringify(lang)};document.documentElement.dir=${JSON.stringify(dir)};document.documentElement.classList.remove("dark");` }} />
      <LivePrices lang={lang} />

      {/* ── header ── */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#071a34]/95 backdrop-blur">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center gap-3 px-5">
          <Link href={storePath(lang)} className="flex items-center gap-2.5" aria-label={c.footer.product}>
            <Logo size={36} rounded={10} />
            <span className={`text-[16px] font-extrabold text-white ${display}`}>{arabic ? "طاهيرو تاجر" : "Tahiro POS"}</span>
          </Link>
          <nav aria-label={c.nav.menu} className="mx-3 hidden flex-1 items-center gap-1 lg:flex">
            {nav.map(([href, label]) => (
              <a key={href} href={href} className="rounded-lg px-3 py-2 text-[14px] font-bold text-[#c3d3e8] transition hover:bg-white/10 hover:text-white">{label}</a>
            ))}
          </nav>
          <div className="ms-auto flex items-center gap-2">
            <div className="flex overflow-hidden rounded-lg border border-white/15 text-[12px] font-bold">
              {(["ar", "fr", "en"] as SiteLang[]).map((l) => (
                <a key={l} href={storePath(l)} hrefLang={l} lang={l} aria-current={l === lang ? "page" : undefined}
                  className={`px-2.5 py-1.5 transition ${l === lang ? "bg-white text-[#071a34]" : "text-[#c3d3e8] hover:bg-white/10"}`}>
                  {l === "ar" ? "ع" : l.toUpperCase()}
                </a>
              ))}
            </div>
            <a href="/" className="hidden rounded-xl bg-[#2dd4bf] px-4 py-2 text-[14px] font-extrabold text-[#071a34] transition hover:bg-[#5eead4] sm:block">{c.nav.open}</a>
          </div>
        </div>
      </header>

      <main>
        {/* ── hero ── */}
        <section className="relative overflow-hidden bg-[#071a34] text-white">
          <div className="site-zellige pointer-events-none absolute inset-0 opacity-[0.07]" aria-hidden="true" />
          <div className="relative mx-auto grid grid-cols-1 w-full max-w-6xl items-center gap-12 px-5 pt-14 pb-20 lg:grid-cols-[1.15fr_1fr] lg:pt-20 lg:pb-28">
            <div>
              <h1 className={`text-[2.4rem] leading-[1.15] font-black sm:text-[3.4rem] ${display}`}>{c.hero.title}</h1>
              <p className="mt-5 max-w-[40rem] text-[17px] leading-[1.95] text-[#c3d3e8] sm:text-[18px]">{c.hero.sub}</p>
              <div className="mt-8 flex flex-wrap gap-3">
                <a href="/" className="rounded-2xl bg-[#2dd4bf] px-6 py-3.5 text-[16px] font-extrabold text-[#071a34] shadow-[0_12px_30px_-12px_rgba(45,212,191,.8)] transition hover:bg-[#5eead4]">{c.hero.cta}</a>
                <a href="#video" className="flex items-center gap-2 rounded-2xl border border-white/20 px-6 py-3.5 text-[16px] font-bold text-white transition hover:bg-white/10">
                  <svg viewBox="0 0 20 20" className="size-4" aria-hidden="true"><path d="M6 4v12l10-6z" fill="currentColor" /></svg>{c.hero.cta2}
                </a>
              </div>
              <p className="mt-4 text-[14px] text-[#93b0d3]"><Priced lang={lang} text={c.hero.note} /></p>
              <ul className="mt-9 grid grid-cols-1 gap-3 sm:grid-cols-3">
                {c.hero.facts.map((f) => (
                  <li key={f} className="flex items-start gap-2 border-s-2 border-[#2dd4bf] ps-3 text-[14px] leading-relaxed font-bold text-[#e2eaf5]">{f}</li>
                ))}
              </ul>
            </div>
            {/* the phone and the subscription receipt side by side; on small screens the receipt sits under the phone */}
            <div className="relative mx-auto flex w-full max-w-[520px] flex-col items-center lg:block lg:h-[650px]">
              <PhoneShot src="phone-cart" alt={c.features.items[0].alt} priority className="w-[min(280px,72vw)] lg:absolute lg:top-0 lg:left-0 lg:w-[296px]" />
              <div className="relative z-10 -mt-6 rotate-[-3deg] lg:absolute lg:top-[205px] lg:right-[-28px] lg:mt-0 lg:rotate-[-4deg]"><Ticket lang={lang} /></div>
            </div>
          </div>
        </section>

        {/* ── videos ── */}
        <Section id="video" className="py-20" label={c.video.title}>
          <h2 className={`text-[2rem] leading-tight font-black sm:text-[2.6rem] ${display}`}>{c.video.title}</h2>
          <p className="mt-3 max-w-2xl text-[16px] leading-[1.9] text-[#1d3f64]">{c.video.sub}</p>
          <div className="-mx-5 mt-8 flex snap-x snap-mandatory gap-5 overflow-x-auto px-5 pb-4 lg:mx-0 lg:grid lg:grid-cols-4 lg:overflow-visible lg:px-0">
            {c.video.items.map((v) => (
              <figure key={v.id} className="w-[260px] shrink-0 snap-start lg:w-auto">
                <div className="overflow-hidden rounded-[1.8rem] border-[6px] border-[#0b1c31] bg-[#0b1c31]">
                  <video controls muted playsInline preload="none" poster={`/media/poster-${v.id}.webp`} width={412} height={900}
                    className="block h-auto w-full rounded-[1.4rem]" aria-label={v.title}>
                    <source src={`/media/video-${v.id}.mp4`} type="video/mp4" />
                  </video>
                </div>
                <figcaption className="mt-3">
                  <p className="text-[16px] font-extrabold">{v.title}</p>
                  <p className="mt-1 text-[14px] leading-relaxed text-[#265180]">{v.text}</p>
                </figcaption>
              </figure>
            ))}
          </div>
        </Section>

        {/* ── features ── */}
        <section id="features" className="scroll-mt-20 bg-white py-16" aria-label={c.features.title}>
          <div className="mx-auto w-full max-w-6xl px-5">
            <h2 className={`text-[2rem] leading-tight font-black sm:text-[2.6rem] ${display}`}>{c.features.title}</h2>
            <p className="mt-3 max-w-2xl text-[16px] leading-[1.9] text-[#1d3f64]">{c.features.sub}</p>
            <div className="divide-y divide-[#e2eaf5]">
              {c.features.items.map((f, i) => <FeatureRow key={f.id} f={f} i={i} />)}
            </div>
          </div>
        </section>

        {/* ── more screens ── */}
        <Section className="pt-20" label={c.more.title}>
          <h2 className={`text-[1.8rem] leading-tight font-black sm:text-[2.2rem] ${display}`}>{c.more.title}</h2>
          <div className="-mx-5 mt-8 flex snap-x snap-mandatory gap-5 overflow-x-auto px-5 pb-4 lg:mx-0 lg:grid lg:grid-cols-5 lg:overflow-visible lg:px-0">
            {c.more.items.map((m) => (
              <figure key={m.src} className="w-[210px] shrink-0 snap-start lg:w-auto">
                <PhoneShot src={m.src} alt={m.text} className="w-full" />
                <figcaption className="mt-3 text-[14px] leading-relaxed font-bold text-[#1d3f64]">{m.text}</figcaption>
              </figure>
            ))}
          </div>
        </Section>

        {/* ── who it is for ── */}
        <Section className="py-20" label={c.segments.title}>
          <h2 className={`text-[2rem] leading-tight font-black sm:text-[2.4rem] ${display}`}>{c.segments.title}</h2>
          <p className="mt-3 max-w-2xl text-[16px] leading-[1.9] text-[#1d3f64]">{c.segments.sub}</p>
          <ul className="mt-8 grid grid-cols-1 gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-4">
            {c.segments.items.map((s) => (
              <li key={s.name} className="flex gap-3">
                <span className="text-[28px] leading-none" aria-hidden="true">{s.emoji}</span>
                <div>
                  <p className="text-[16px] font-extrabold">{s.name}</p>
                  <p className="mt-1 text-[14px] leading-relaxed text-[#265180]">{s.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </Section>

        {/* ── three steps (a real sequence) ── */}
        <Section className="pb-20" label={c.steps.title}>
          <div className="rounded-[2rem] bg-[#e2f4f2] p-7 sm:p-10">
            <h2 className={`text-[1.8rem] leading-tight font-black sm:text-[2.2rem] ${display}`}>{c.steps.title}</h2>
            <ol className="mt-7 grid grid-cols-1 gap-6 md:grid-cols-3">
              {c.steps.items.map((s, i) => (
                <li key={s.title} className="flex gap-4">
                  <span className="grid grid-cols-1 size-11 shrink-0 place-items-center rounded-full bg-[#0e7490] text-[18px] font-black text-white">{i + 1}</span>
                  <div>
                    <p className="text-[17px] font-extrabold"><Priced lang={lang} text={s.title} /></p>
                    <p className="mt-1 text-[14.5px] leading-relaxed text-[#1d3f64]">{s.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </Section>

        {/* ── price ── */}
        <section id="pricing" className="scroll-mt-20 bg-[#071a34] py-20 text-white" aria-label={c.pricing.title}>
          <div className="mx-auto grid grid-cols-1 w-full max-w-6xl items-center gap-12 px-5 lg:grid-cols-[1fr_1.1fr]">
            <div className="order-2 flex justify-center lg:order-1"><Ticket lang={lang} large /></div>
            <div className="order-1 lg:order-2">
              <h2 className={`text-[2rem] leading-tight font-black sm:text-[2.6rem] ${display}`}>{c.pricing.title}</h2>
              <p className="mt-3 text-[16px] leading-[1.9] text-[#c3d3e8]">{c.pricing.sub}</p>
              <div className="mt-7 flex flex-wrap gap-8">
                <div>
                  <p className="text-[14px] font-bold text-[#93b0d3]">{c.pricing.firstLabel}</p>
                  <p className="tnum mt-1 text-[3rem] leading-none font-black text-[#2dd4bf]"><Price lang={lang} k="first" unitClass="text-[1.3rem]" /></p>
                </div>
                <div>
                  <p className="text-[14px] font-bold text-[#93b0d3]">{c.pricing.thenLabel}</p>
                  <p className="tnum mt-1 text-[3rem] leading-none font-black"><Price lang={lang} k="monthly" unitClass="text-[1.3rem]" /></p>
                </div>
              </div>
              <div className="mt-8 grid grid-cols-1 gap-8 sm:grid-cols-2">
                <div>
                  <h3 className="text-[15px] font-extrabold text-[#5eead4]">{c.pricing.includesTitle}</h3>
                  <ul className="mt-3 space-y-2">
                    {c.pricing.includes.map((x) => <li key={x} className="flex items-start gap-2 text-[14.5px] leading-relaxed text-[#e2eaf5]"><Check className="mt-0.5 text-[#2dd4bf]" />{x}</li>)}
                  </ul>
                </div>
                <div>
                  <h3 className="text-[15px] font-extrabold text-[#5eead4]">{c.pricing.howTitle}</h3>
                  <ul className="mt-3 space-y-2">
                    {c.pricing.how.map((x) => <li key={x} className="flex items-start gap-2 text-[14.5px] leading-relaxed text-[#e2eaf5]"><Check className="mt-0.5 text-[#2dd4bf]" />{x}</li>)}
                  </ul>
                </div>
              </div>
              <p className="mt-7 text-[13px] leading-relaxed text-[#93b0d3]"><Priced lang={lang} text={c.pricing.usd} /></p>
              <a href="/" className="mt-6 inline-block rounded-2xl bg-[#2dd4bf] px-7 py-3.5 text-[16px] font-extrabold text-[#071a34] transition hover:bg-[#5eead4]">{c.pricing.cta}</a>
            </div>
          </div>
        </section>

        {/* ── downloads ── */}
        <Section id="download" className="py-20" label={c.download.title}>
          <h2 className={`text-[2rem] leading-tight font-black sm:text-[2.4rem] ${display}`}>{c.download.title}</h2>
          <p className="mt-3 max-w-2xl text-[16px] leading-[1.9] text-[#1d3f64]">{c.download.sub}</p>
          <div className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-3">
            <a href={DOWNLOADS.android} className="group rounded-3xl border border-[#c3d3e8] bg-white p-6 transition hover:border-[#0e7490]" rel="nofollow">
              <p className="text-[18px] font-extrabold group-hover:text-[#0e7490]">{c.download.android}</p>
              <p className="mt-1 text-[14px] text-[#37679c]">{c.download.androidNote}</p>
            </a>
            <div className="rounded-3xl border border-[#c3d3e8] bg-white p-6">
              <a href={DOWNLOADS.windows} className="block text-[18px] font-extrabold hover:text-[#0e7490]" rel="nofollow">{c.download.windows}</a>
              <p className="mt-1 text-[14px] text-[#37679c]">{c.download.windowsNote}</p>
              <a href={DOWNLOADS.windowsPortable} className="mt-3 inline-block text-[13.5px] font-bold text-[#0e7490] underline-offset-4 hover:underline" rel="nofollow">{c.download.portable}</a>
            </div>
            <a href="/" className="group rounded-3xl border border-[#c3d3e8] bg-white p-6 transition hover:border-[#0e7490]">
              <p className="text-[18px] font-extrabold group-hover:text-[#0e7490]">{c.download.web}</p>
              <p className="mt-1 text-[14px] text-[#37679c]">{c.download.webNote}</p>
            </a>
          </div>
          <p className="mt-4 text-[13.5px] text-[#37679c]">{c.download.tip}</p>
        </Section>

        {/* ── questions ── */}
        <section id="faq" className="scroll-mt-20 bg-white py-20" aria-label={c.faq.title}>
          <div className="mx-auto w-full max-w-3xl px-5">
            <h2 className={`text-[2rem] leading-tight font-black sm:text-[2.4rem] ${display}`}>{c.faq.title}</h2>
            <div className="mt-8 divide-y divide-[#e2eaf5] border-y border-[#e2eaf5]">
              {c.faq.items.map((x, i) => (
                <details key={x.q} className="group py-4" open={i === 0}>
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[16.5px] font-extrabold marker:hidden">
                    {x.q}
                    <span className="grid grid-cols-1 size-7 shrink-0 place-items-center rounded-full bg-[#f2f6fb] text-[#0e7490] transition group-open:rotate-45" aria-hidden="true">+</span>
                  </summary>
                  <p className="mt-3 text-[15px] leading-[1.9] text-[#1d3f64]"><Priced lang={lang} text={x.a} /></p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* ── last call ── */}
        <section className="relative overflow-hidden bg-[#071a34] py-20 text-white">
          <div className="site-zellige pointer-events-none absolute inset-0 opacity-[0.06]" aria-hidden="true" />
          <div className="relative mx-auto w-full max-w-3xl px-5 text-center">
            <h2 className={`text-[2rem] leading-tight font-black sm:text-[2.6rem] ${display}`}>{c.final.title}</h2>
            <p className="mx-auto mt-4 max-w-xl text-[16.5px] leading-[1.9] text-[#c3d3e8]"><Priced lang={lang} text={c.final.sub} /></p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <a href="/" className="rounded-2xl bg-[#2dd4bf] px-7 py-3.5 text-[16px] font-extrabold text-[#071a34] transition hover:bg-[#5eead4]">{c.final.cta}</a>
              <a data-whatsapp hidden href="#" target="_blank" rel="noopener noreferrer"
                className="rounded-2xl border border-white/20 px-7 py-3.5 text-[16px] font-bold text-white transition hover:bg-white/10">WhatsApp</a>
            </div>
          </div>
        </section>
      </main>

      <footer className="bg-[#04101f] py-8 text-[#93b0d3]">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-6 gap-y-3 px-5 text-[13.5px]">
          <span className="flex items-center gap-2 font-bold text-white"><Logo size={26} rounded={8} /> {c.footer.product}</span>
          <span>{c.footer.made}</span>
          <a href="/subscribe" className="hover:text-white" rel="nofollow">{c.footer.pay}</a>
          <a href={legalPath("refund", lang)} className="hover:text-white">{LEGAL[lang].links.refund}</a>
          <a href={legalPath("privacy", lang)} className="hover:text-white">{LEGAL[lang].links.privacy}</a>
          <span className="flex gap-3">
            {(["ar", "fr", "en"] as SiteLang[]).filter((l) => l !== lang).map((l) => (
              <a key={l} href={storePath(l)} hrefLang={l} lang={l} className="hover:text-white">{LANG_LABEL[l]}</a>
            ))}
          </span>
          <span className="ms-auto">© {new Date().getFullYear()} Tahiro. {c.footer.rights}</span>
        </div>
      </footer>
    </div>
  );
}
