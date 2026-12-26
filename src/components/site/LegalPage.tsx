/**
 * The refund policy and the privacy policy (/refund, /privacy, with /fr and /en): plain HTML built
 * in advance, like the store page, readable without signing in. The contacts come from the
 * platform page (components/site/LivePrices.tsx fills them in).
 */
import { LogoMark as Logo } from "@/components/LogoMark";
import { SITE_LANGS, storePath, type SiteLang } from "@/lib/site";
import { CNDP_RECEIPT, LEGAL, legalPath, type LegalDocId } from "@/lib/site-legal";
import { LivePrices } from "./LivePrices";

export function LegalPage({ doc, lang }: { doc: LegalDocId; lang: SiteLang }) {
  const L = LEGAL[lang];
  const d = L.docs[doc];
  const other: LegalDocId = doc === "privacy" ? "refund" : "privacy";
  const dir = lang === "ar" ? "rtl" : "ltr";
  const arabic = lang === "ar";
  const lead = arabic ? "leading-[1.95]" : "leading-[1.8]";

  return (
    <div lang={lang} dir={dir} className={`site min-h-dvh bg-[#f5f7fb] text-[#0b1c31] ${arabic ? "site-body-ar" : ""}`}>
      {/* the html element follows this page's language and direction (search engines and screen readers) */}
      <script dangerouslySetInnerHTML={{ __html: `document.documentElement.lang=${JSON.stringify(lang)};document.documentElement.dir=${JSON.stringify(dir)};document.documentElement.classList.remove("dark");` }} />
      <LivePrices lang={lang} />

      <header className="bg-[#071a34]">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center gap-3 px-5">
          <a href={storePath(lang)} className="flex items-center gap-2.5">
            <Logo size={36} rounded={10} />
            <span className="site-display text-[16px] font-extrabold text-white">{arabic ? "طاهيرو تاجر" : "Tahiro POS"}</span>
          </a>
          <div className="ms-auto flex overflow-hidden rounded-lg border border-white/15 text-[12px] font-bold">
            {SITE_LANGS.map((l) => (
              <a key={l} href={legalPath(doc, l)} hrefLang={l} lang={l} aria-current={l === lang ? "page" : undefined}
                className={`px-2.5 py-1.5 transition ${l === lang ? "bg-white text-[#071a34]" : "text-[#c3d3e8] hover:bg-white/10"}`}>
                {l === "ar" ? "ع" : l.toUpperCase()}
              </a>
            ))}
          </div>
        </div>
      </header>

      <main>
        <section className="relative overflow-hidden bg-[#071a34] text-white">
          <div className="site-zellige pointer-events-none absolute inset-0 opacity-[0.07]" aria-hidden="true" />
          <div className="relative mx-auto w-full max-w-[46rem] px-5 pt-8 pb-12 sm:pt-12 sm:pb-16">
            <h1 className="site-display text-[2.1rem] leading-[1.25] font-black sm:text-[2.7rem]">{d.title}</h1>
            <p className="mt-3 text-[14px] text-[#93b0d3]">{L.updated}</p>
          </div>
        </section>

        <article className="mx-auto w-full max-w-[46rem] px-5 py-10 sm:py-14">
          <p className={`text-[17px] ${lead} text-[#1d3f64]`}>{d.intro}</p>

          {d.sections.map((s, i) => (
            <section key={s.title} className="mt-10" aria-labelledby={`${doc}-${i}`}>
              <h2 id={`${doc}-${i}`} className="site-display text-[1.3rem] leading-snug font-extrabold text-[#071a34]">{s.title}</h2>
              {s.list ? (
                <ul className="mt-3 space-y-3">
                  {s.list.map((x) => (
                    <li key={x} className={`flex gap-3 text-[16px] ${lead}`}>
                      <span className="mt-[0.8em] size-1.5 shrink-0 rounded-full bg-[#0e7490]" aria-hidden="true" />
                      <span>{x}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
              {s.p?.map((x) => <p key={x} className={`mt-3 text-[16px] ${lead}`}>{x}</p>)}
            </section>
          ))}

          {doc === "privacy" && CNDP_RECEIPT ? <p className={`mt-10 text-[15px] ${lead} text-[#1d3f64]`}>{L.cndp.replace("{n}", CNDP_RECEIPT)}</p> : null}

          {/* shown once the platform page has a WhatsApp number or a support e-mail */}
          <section id="contact" data-contact hidden className="mt-12 rounded-3xl border border-[#c3d3e8] bg-white p-6 sm:p-7" aria-labelledby={`${doc}-contact`}>
            <h2 id={`${doc}-contact`} className="site-display text-[1.3rem] font-extrabold text-[#071a34]">{L.contactTitle}</h2>
            <p className={`mt-2 text-[15.5px] ${lead} text-[#1d3f64]`}>{L.contactText}</p>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <a data-whatsapp hidden href="#" target="_blank" rel="noopener noreferrer"
                className="rounded-2xl bg-[#0e7490] px-5 py-3 text-[15px] font-extrabold text-white transition hover:bg-[#155e75]">{L.whatsapp}</a>
              <a data-support-email hidden href="#" dir="ltr"
                className="rounded-2xl border border-[#c3d3e8] px-5 py-3 text-[15px] font-bold text-[#0e7490] transition hover:border-[#0e7490]" />
            </div>
          </section>
        </article>
      </main>

      <footer className="bg-[#04101f] py-8 text-[#93b0d3]">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-6 gap-y-3 px-5 text-[13.5px]">
          <a href={storePath(lang)} className="flex items-center gap-2 font-bold text-white"><Logo size={26} rounded={8} /> {L.links.store}</a>
          <a href={legalPath(other, lang)} className="hover:text-white">{L.links[other]}</a>
          <a href="/subscribe" className="hover:text-white" rel="nofollow">{L.links.subscribe}</a>
          <span className="ms-auto">© {new Date().getFullYear()} Tahiro.</span>
        </div>
      </footer>
    </div>
  );
}
