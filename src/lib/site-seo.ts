/**
 * What search engines and link previews read about the store page: titles, descriptions, language
 * alternates, share pictures and structured data (schema.org). Prices are the platform defaults;
 * components/site/LivePrices.tsx updates the page and this data when the owner changes them.
 */
import type { Metadata } from "next";
import { DOWNLOADS, SITE_LANGS, SITE_URL, storePath, type SiteLang } from "@/lib/site";
import { SITE_COPY } from "@/lib/site-copy";
import { PRICES, fillPrices } from "@/lib/site-prices";

/** hreflang codes: the page is written for shops in Morocco */
export const HREFLANG: Record<SiteLang, string> = { ar: "ar-MA", fr: "fr-MA", en: "en" };
const OG_LOCALE: Record<SiteLang, string> = { ar: "ar_MA", fr: "fr_MA", en: "en_US" };

/** the date the videos and screenshots were recorded (structured data needs one) */
export const MEDIA_DATE = "2026-12-26T12:00:00+01:00";

/** real lengths of public/media/video-*.mp4, in seconds */
export const VIDEO_SECONDS: Record<string, number> = { sale: 17, dates: 15, coupon: 12, debts: 12 };

const abs = (p: string) => `${SITE_URL}${p}`;

export function storeMetadata(lang: SiteLang): Metadata {
  const c = SITE_COPY[lang];
  const description = fillPrices(c.meta.description, lang);
  const languages: Record<string, string> = { "x-default": storePath("ar") };
  for (const l of SITE_LANGS) languages[HREFLANG[l]] = storePath(l);
  const image = { url: `/media/og-${lang}.jpg`, width: 1200, height: 630, alt: c.meta.title, type: "image/jpeg" };
  return {
    title: { absolute: c.meta.title },
    description,
    keywords: c.meta.keywords,
    applicationName: lang === "ar" ? "طاهيرو تاجر" : "Tahiro POS",
    creator: "Tahiro",
    publisher: "Tahiro",
    category: "business",
    alternates: { canonical: storePath(lang), languages },
    openGraph: {
      type: "website",
      url: storePath(lang),
      siteName: lang === "ar" ? "طاهيرو تاجر" : "Tahiro POS",
      title: c.meta.title,
      description,
      locale: OG_LOCALE[lang],
      alternateLocale: SITE_LANGS.filter((l) => l !== lang).map((l) => OG_LOCALE[l]),
      images: [image],
      videos: [{ url: "/media/video-dates.mp4", width: 412, height: 900, type: "video/mp4" }],
    },
    twitter: { card: "summary_large_image", title: c.meta.title, description, images: [image.url] },
    robots: {
      index: true,
      follow: true,
      googleBot: { index: true, follow: true, "max-image-preview": "large", "max-video-preview": -1, "max-snippet": -1 },
    },
    formatDetection: { telephone: false, address: false, email: false },
  };
}

/** One JSON-LD graph per page: the publisher, the site, the page, the product, its questions and videos. */
export function storeJsonLd(lang: SiteLang) {
  const c = SITE_COPY[lang];
  const description = fillPrices(c.meta.description, lang);
  const url = abs(storePath(lang));
  const org = { "@id": `${SITE_URL}/#org` };
  const app = { "@id": `${SITE_URL}/#app` };
  const shots = [...c.features.items.flatMap((f) => [f.phone, f.desk]), ...c.more.items.map((m) => m.src)].filter((x): x is string => Boolean(x));
  const name = lang === "ar" ? "طاهيرو تاجر" : "Tahiro POS";
  const offer = (amount: number, label: string, months?: number) => ({
    "@type": "Offer",
    name: label,
    price: amount.toFixed(2),
    priceCurrency: "MAD",
    availability: "https://schema.org/InStock",
    url,
    priceSpecification: {
      "@type": "UnitPriceSpecification",
      price: amount.toFixed(2),
      priceCurrency: "MAD",
      referenceQuantity: { "@type": "QuantitativeValue", value: 1, unitCode: "MON" },
      ...(months ? { billingDuration: `P${months}M` } : {}),
    },
  });
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": org["@id"],
        name: "Tahiro",
        alternateName: "طاهيرو",
        url: abs(storePath("ar")),
        logo: { "@type": "ImageObject", url: abs("/icons/icon-512.png"), width: 512, height: 512 },
        address: { "@type": "PostalAddress", addressLocality: "Tétouan", addressCountry: "MA" },
      },
      {
        "@type": "WebSite",
        "@id": `${SITE_URL}/#site`,
        url: abs(storePath("ar")),
        name: "Tahiro POS · طاهيرو تاجر",
        inLanguage: SITE_LANGS.map((l) => HREFLANG[l]),
        publisher: org,
      },
      {
        "@type": "WebPage",
        "@id": `${url}#page`,
        url,
        name: c.meta.title,
        description,
        inLanguage: HREFLANG[lang],
        isPartOf: { "@id": `${SITE_URL}/#site` },
        about: app,
        primaryImageOfPage: { "@type": "ImageObject", url: abs(`/media/og-${lang}.jpg`), width: 1200, height: 630 },
      },
      {
        "@type": "SoftwareApplication",
        "@id": app["@id"],
        name,
        alternateName: lang === "ar" ? "Tahiro POS" : "طاهيرو تاجر",
        description,
        applicationCategory: "BusinessApplication",
        applicationSubCategory: lang === "ar" ? "برنامج نقاط البيع وتسيير المحل" : lang === "fr" ? "Logiciel de caisse et de gestion" : "Point of sale and shop management",
        operatingSystem: "Android, Windows, Web",
        url,
        image: abs(`/media/og-${lang}.jpg`),
        screenshot: shots.map((s) => abs(`/media/${s}.webp`)),
        downloadUrl: [DOWNLOADS.android, DOWNLOADS.windows],
        installUrl: abs("/"),
        inLanguage: ["ar", "fr", "en", "es", "pt", "tr"],
        featureList: c.features.items.map((f) => f.title),
        publisher: org,
        offers: [offer(PRICES.first, c.pricing.firstLabel, 1), offer(PRICES.monthly, c.pricing.thenLabel)],
      },
      {
        "@type": "FAQPage",
        "@id": `${url}#faq`,
        inLanguage: HREFLANG[lang],
        mainEntity: c.faq.items.map((x) => ({
          "@type": "Question",
          name: x.q,
          acceptedAnswer: { "@type": "Answer", text: fillPrices(x.a, lang) },
        })),
      },
      ...c.video.items.map((v) => ({
        "@type": "VideoObject",
        "@id": `${url}#video-${v.id}`,
        name: v.title,
        description: v.text,
        thumbnailUrl: [abs(`/media/poster-${v.id}.webp`)],
        contentUrl: abs(`/media/video-${v.id}.mp4`),
        embedUrl: `${url}#video`,
        uploadDate: MEDIA_DATE,
        duration: `PT${VIDEO_SECONDS[v.id] ?? 15}S`,
        inLanguage: "ar",
        width: 412,
        height: 900,
        publisher: org,
      })),
    ],
  };
}

/** JSON for a <script type="application/ld+json">, safe inside HTML */
export const jsonLdText = (data: unknown) => JSON.stringify(data).replace(/</g, "\\u003c");
