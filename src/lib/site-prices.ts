/**
 * Prices on the store page. The words of the page hold {first}, {monthly}, {firstUsd} and
 * {monthlyUsd}; they are filled with the prices of the platform when the page is built
 * (scripts/termux-deploy.sh reads platform/config and passes them in), and the page brings them up
 * to date in the browser (components/site/LivePrices.tsx) when the platform owner changes them.
 */
import type { SiteLang } from "@/lib/site";

export type PriceKey = "first" | "monthly" | "firstUsd" | "monthlyUsd";

const num = (v: string | undefined, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

/** the subscription prices: dirhams shown, dollars charged by PayPal */
export const PRICES: Record<PriceKey, number> = {
  first: num(process.env.NEXT_PUBLIC_PRICE_FIRST_MAD, 10),
  monthly: num(process.env.NEXT_PUBLIC_PRICE_MONTHLY_MAD, 200),
  firstUsd: num(process.env.NEXT_PUBLIC_PRICE_FIRST_USD, 1),
  monthlyUsd: num(process.env.NEXT_PUBLIC_PRICE_MONTHLY_USD, 20),
};

/** platform/config field behind each price */
export const PRICE_FIELD: Record<PriceKey, string> = { first: "firstMad", monthly: "monthlyMad", firstUsd: "first", monthlyUsd: "monthly" };

export const PRICE_TOKEN = /\{(first|monthly|firstUsd|monthlyUsd)\}/g;

const isUsd = (k: PriceKey) => k === "firstUsd" || k === "monthlyUsd";

/* Arabic counted nouns: 1 درهم, 2 درهمان, 3–10 دراهم, 11–99 درهمًا, 100… درهم */
const AR_MAD: Record<string, string> = { zero: "درهم", one: "درهم", two: "درهمان", few: "دراهم", many: "درهمًا", other: "درهم" };
const AR_USD: Record<string, string> = { zero: "دولار", one: "دولار", two: "دولاران", few: "دولارات", many: "دولارًا", other: "دولار" };

export function priceNumber(lang: SiteLang, n: number) {
  return new Intl.NumberFormat(lang === "fr" ? "fr-FR" : "en-US", { maximumFractionDigits: 2 }).format(n);
}

/** the word after the number ("$" goes before it in English) */
export function priceUnit(lang: SiteLang, k: PriceKey, n: number) {
  if (lang === "ar") return (isUsd(k) ? AR_USD : AR_MAD)[new Intl.PluralRules("ar").select(n)] ?? (isUsd(k) ? "دولار" : "درهم");
  if (isUsd(k)) return "$";
  return lang === "fr" ? "DH" : "MAD";
}

export const usdBefore = (lang: SiteLang, k: PriceKey) => lang === "en" && isUsd(k);

/** a price as text: "10 دراهم", "10 DH", "$20" */
export function priceText(lang: SiteLang, k: PriceKey, prices: Record<PriceKey, number> = PRICES) {
  const n = prices[k];
  const v = priceNumber(lang, n);
  if (usdBefore(lang, k)) return `$${v}`;
  return `${v}\u00a0${priceUnit(lang, k, n)}`;
}

/** words with their prices filled in (titles, descriptions, structured data) */
export const fillPrices = (text: string, lang: SiteLang, prices: Record<PriceKey, number> = PRICES) =>
  text.replace(PRICE_TOKEN, (_, k: PriceKey) => priceText(lang, k, prices));
