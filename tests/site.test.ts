/**
 * The public store page: prices in the words (Arabic counted nouns), the search-engine data and the
 * sitemap of the three languages; the refund and privacy pages.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { PRICES, fillPrices, priceText, priceUnit } from "../src/lib/site-prices";
import { SITE_COPY } from "../src/lib/site-copy";
import { storeJsonLd, storeMetadata } from "../src/lib/site-seo";
import sitemap from "../src/app/sitemap";
import { SITE_LANGS } from "../src/lib/site";
import { LEGAL, LEGAL_DOCS, legalHref, legalMetadata, legalPath } from "../src/lib/site-legal";

test("Arabic price words agree with the number", () => {
  assert.equal(priceUnit("ar", "first", 1), "درهم");
  assert.equal(priceUnit("ar", "first", 2), "درهمان");
  assert.equal(priceUnit("ar", "first", 10), "دراهم");
  assert.equal(priceUnit("ar", "monthly", 15), "درهمًا");
  assert.equal(priceUnit("ar", "monthly", 200), "درهم");
  assert.equal(priceUnit("ar", "monthlyUsd", 20), "دولارًا");
  assert.equal(priceUnit("ar", "firstUsd", 1), "دولار");
  assert.equal(priceUnit("fr", "monthly", 200), "DH");
  assert.equal(priceUnit("en", "monthly", 200), "MAD");
});

test("prices fill the words in every language", () => {
  assert.deepEqual(PRICES, { first: 10, monthly: 200, firstUsd: 1, monthlyUsd: 20 });
  assert.equal(fillPrices("الشهر الأول {first}، ثم {monthly} شهريًا", "ar"), "الشهر الأول 10\u00a0دراهم، ثم 200\u00a0درهم شهريًا");
  assert.equal(priceText("en", "monthlyUsd"), "$20");
  assert.equal(priceText("fr", "firstUsd"), "1\u00a0$");
  assert.equal(fillPrices("{first} / {monthly}", "fr", { first: 15, monthly: 250, firstUsd: 2, monthlyUsd: 25 }), "15\u00a0DH / 250\u00a0DH");
  for (const lang of SITE_LANGS) {
    const all = JSON.stringify(SITE_COPY[lang]);
    // every price in the words is a placeholder, so a new price reaches every sentence
    assert.ok(!/(^|[^\d.,])(10|200)[\s\u00a0]?(DH|MAD|دراهم|درهم)/.test(all), `${lang}: a price is written as a number`);
    assert.ok(!/\{(?!first\}|monthly\}|firstUsd\}|monthlyUsd\})[a-zA-Z]+\}/.test(all), `${lang}: unknown placeholder`);
  }
});

test("search data: one canonical address per language, the others as alternates", () => {
  for (const lang of SITE_LANGS) {
    const m = storeMetadata(lang);
    const canonical = String(m.alternates?.canonical);
    assert.equal(canonical, lang === "ar" ? "/store" : `/store/${lang}`);
    const langs = m.alternates?.languages as Record<string, string>;
    assert.deepEqual(Object.keys(langs).sort(), ["ar-MA", "en", "fr-MA", "x-default"]);
    assert.ok(!String(m.description).includes("{"), "description has its prices filled");
    const graph = (storeJsonLd(lang)["@graph"] as { "@type": string; offers?: { price: string }[]; mainEntity?: { acceptedAnswer: { text: string } }[] }[]);
    const app = graph.find((n) => n["@type"] === "SoftwareApplication");
    assert.deepEqual(app?.offers?.map((o) => o.price), ["10.00", "200.00"]);
    const faq = graph.find((n) => n["@type"] === "FAQPage");
    assert.equal(faq?.mainEntity?.length, SITE_COPY[lang].faq.items.length);
    assert.ok(faq?.mainEntity?.every((q) => !q.acceptedAnswer.text.includes("{")));
    assert.equal(graph.filter((n) => n["@type"] === "VideoObject").length, 4);
    // no fake ratings
    assert.ok(!JSON.stringify(graph).includes("aggregateRating"));
  }
});

test("the sitemap lists only the store page, in its three languages", () => {
  const map = sitemap();
  assert.deepEqual(map.map((u) => new URL(u.url).pathname), ["/store", "/store/fr", "/store/en"]);
  for (const u of map) {
    assert.equal(u.videos?.length, 4);
    assert.ok((u.images?.length ?? 0) >= 10);
    assert.equal(Object.keys(u.alternates?.languages ?? {}).length, 4);
  }
});

test("every picture and video the page shows is in public/media", async () => {
  const fs = await import("node:fs");
  const need = new Set<string>();
  for (const lang of SITE_LANGS) {
    const c = SITE_COPY[lang];
    for (const f of c.features.items) for (const x of [f.phone, f.desk]) if (x) need.add(`${x}.webp`);
    for (const m of c.more.items) need.add(`${m.src}.webp`);
    for (const v of c.video.items) { need.add(`video-${v.id}.mp4`); need.add(`poster-${v.id}.webp`); }
    need.add(`og-${lang}.jpg`);
  }
  need.add("phone-cart.webp");
  const missing = [...need].filter((f) => !fs.existsSync(`public/media/${f}`));
  assert.deepEqual(missing, []);
});

test("the refund and privacy pages say the same things in the three languages", () => {
  for (const doc of LEGAL_DOCS) {
    const shape = (lang: (typeof SITE_LANGS)[number]) =>
      LEGAL[lang].docs[doc].sections.map((x) => [x.p?.length ?? 0, x.list?.length ?? 0].join("/")).join(" ");
    for (const lang of SITE_LANGS) {
      const d = LEGAL[lang].docs[doc];
      assert.ok(d.title && d.description && d.intro, `${doc} ${lang}: title, description and intro`);
      assert.equal(shape(lang), shape("ar"), `${doc} ${lang}: same sections and paragraphs as Arabic`);
      const all = JSON.stringify(d);
      assert.ok(!/@|wa\.me|\+?212\d/.test(all), `${doc} ${lang}: no address written in the repository`);
    }
  }
  // the refund terms are the same numbers everywhere
  for (const lang of SITE_LANGS) {
    const text = JSON.stringify(LEGAL[lang].docs.refund);
    for (const n of ["14", "7"]) assert.ok(text.includes(n), `refund ${lang}: ${n} days`);
  }
});

test("each policy page has one address per language, the others as alternates", () => {
  assert.equal(legalPath("privacy", "ar"), "/privacy");
  assert.equal(legalPath("refund", "fr"), "/refund/fr");
  assert.equal(legalHref("refund", "es"), "/refund/en");
  for (const doc of LEGAL_DOCS) {
    for (const lang of SITE_LANGS) {
      const m = legalMetadata(doc, lang);
      assert.equal(m.alternates?.canonical, legalPath(doc, lang));
      assert.equal(Object.keys(m.alternates?.languages ?? {}).length, 4);
    }
  }
});
