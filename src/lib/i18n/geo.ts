/**
 * Geo-intelligence: country → currency → date/number conventions.
 * Runs both server-side (Accept-Language + CDN country headers) and client-side
 * (navigator.languages / navigator.language) with zero configuration.
 */

export type Currency = { code: string; symbol: string; ar: string; en: string; decimals: number };

export const CURRENCIES: Currency[] = [
  { code: "MAD", symbol: "د.م.", ar: "درهم مغربي", en: "Moroccan dirham", decimals: 2 },
  { code: "AED", symbol: "د.إ", ar: "درهم إماراتي", en: "UAE dirham", decimals: 2 },
  { code: "SAR", symbol: "ر.س", ar: "ريال سعودي", en: "Saudi riyal", decimals: 2 },
  { code: "EGP", symbol: "ج.م", ar: "جنيه مصري", en: "Egyptian pound", decimals: 2 },
  { code: "DZD", symbol: "د.ج", ar: "دينار جزائري", en: "Algerian dinar", decimals: 2 },
  { code: "TND", symbol: "د.ت", ar: "دينار تونسي", en: "Tunisian dinar", decimals: 3 },
  { code: "QAR", symbol: "ر.ق", ar: "ريال قطري", en: "Qatari riyal", decimals: 2 },
  { code: "KWD", symbol: "د.ك", ar: "دينار كويتي", en: "Kuwaiti dinar", decimals: 3 },
  { code: "JOD", symbol: "د.أ", ar: "دينار أردني", en: "Jordanian dinar", decimals: 2 },
  { code: "IQD", symbol: "د.ع", ar: "دينار عراقي", en: "Iraqi dinar", decimals: 0 },
  { code: "LBP", symbol: "ل.ل", ar: "ليرة لبنانية", en: "Lebanese pound", decimals: 0 },
  { code: "SYP", symbol: "ل.س", ar: "ليرة سورية", en: "Syrian pound", decimals: 0 },
  { code: "YER", symbol: "ر.ي", ar: "ريال يمني", en: "Yemeni rial", decimals: 0 },
  { code: "LYD", symbol: "د.ل", ar: "دينار ليبي", en: "Libyan dinar", decimals: 3 },
  { code: "MRU", symbol: "أوقية", ar: "أوقية موريتانية", en: "Mauritanian ouguiya", decimals: 2 },
  { code: "USD", symbol: "$", ar: "دولار أمريكي", en: "US dollar", decimals: 2 },
  { code: "EUR", symbol: "€", ar: "يورو", en: "Euro", decimals: 2 },
  { code: "GBP", symbol: "£", ar: "جنيه إسترليني", en: "British pound", decimals: 2 },
  { code: "TRY", symbol: "₺", ar: "ليرة تركية", en: "Turkish lira", decimals: 2 },
  { code: "BRL", symbol: "R$", ar: "ريال برازيلي", en: "Brazilian real", decimals: 2 },
  { code: "MXN", symbol: "MX$", ar: "بيزو مكسيكي", en: "Mexican peso", decimals: 2 },
  { code: "XOF", symbol: "CFA", ar: "فرنك غرب أفريقي", en: "West African CFA franc", decimals: 0 },
  { code: "NGN", symbol: "₦", ar: "نايرا نيجيرية", en: "Nigerian naira", decimals: 2 },
  { code: "INR", symbol: "₹", ar: "روبية هندية", en: "Indian rupee", decimals: 2 },
  { code: "PKR", symbol: "₨", ar: "روبية باكستانية", en: "Pakistani rupee", decimals: 2 },
  { code: "IDR", symbol: "Rp", ar: "روبية إندونيسية", en: "Indonesian rupiah", decimals: 0 },
  { code: "CNY", symbol: "¥", ar: "يوان صيني", en: "Chinese yuan", decimals: 2 },
  { code: "JPY", symbol: "¥", ar: "ين ياباني", en: "Japanese yen", decimals: 0 },
  { code: "CAD", symbol: "C$", ar: "دولار كندي", en: "Canadian dollar", decimals: 2 },
];

export const CURRENCY_MAP: Record<string, Currency> = Object.fromEntries(
  CURRENCIES.map((c) => [c.code, c]),
);

/** Country (ISO-2) → default currency */
const COUNTRY_CURRENCY: Record<string, string> = {
  MA: "MAD", AE: "AED", SA: "SAR", EG: "EGP", DZ: "DZD", TN: "TND", QA: "QAR", KW: "KWD",
  JO: "JOD", IQ: "IQD", LB: "LBP", SY: "SYP", YE: "YER", LY: "LYD", MR: "MRU", OM: "OMR",
  BH: "BHD", US: "USD", GB: "GBP", FR: "EUR", DE: "EUR", IT: "EUR", ES: "EUR", NL: "EUR",
  BE: "EUR", PT: "EUR", TR: "TRY", BR: "BRL", MX: "MXN", SN: "XOF", CI: "XOF", ML: "XOF",
  BF: "XOF", NE: "XOF", TG: "XOF", BJ: "XOF", NG: "NGN", IN: "INR", PK: "PKR", ID: "IDR",
  CN: "CNY", JP: "JPY", CA: "CAD",
};

/** Language(-region) → default currency when the country is unknown */
const LANG_CURRENCY: Record<string, string> = {
  ar: "MAD", "ar-SA": "SAR", "ar-AE": "AED", "ar-EG": "EGP", "ar-DZ": "DZD", "ar-TN": "TND",
  "ar-QA": "QAR", "ar-KW": "KWD", "ar-JO": "JOD", "ar-IQ": "IQD", "ar-LB": "LBP", "ar-SY": "SYP",
  "ar-YE": "YER", "ar-LY": "LYD",
  en: "USD", "en-GB": "GBP", "en-CA": "CAD", "en-IN": "INR", "en-AE": "AED", "en-SA": "SAR",
  fr: "EUR", "fr-FR": "EUR", "fr-CA": "CAD", "fr-BE": "EUR", "fr-MA": "MAD", "fr-DZ": "DZD",
  "fr-TN": "TND", "fr-SN": "XOF", "fr-CI": "XOF",
  es: "EUR", "es-ES": "EUR", "es-MX": "MXN", "es-AR": "ARS", "es-CO": "COP", "es-US": "USD",
  pt: "BRL", "pt-BR": "BRL", "pt-PT": "EUR",
  tr: "TRY", zh: "CNY", ja: "JPY",
};

export const SUPPORTED_LANGS = ["ar", "en", "fr", "es", "pt", "tr"];

/** Pick the best supported language out of a BCP-47 list. */
export function pickLang(tags: string[]): string | null {
  if (!tags?.length) return null;
  const lower = tags.map((t) => t.toLowerCase());
  for (const t of lower) if (SUPPORTED_LANGS.includes(t.split("-")[0])) return t.split("-")[0];
  return null;
}

export function currencyFor(langTag: string, country?: string | null): string {
  if (country && COUNTRY_CURRENCY[country.toUpperCase()]) return COUNTRY_CURRENCY[country.toUpperCase()];
  if (LANG_CURRENCY[langTag]) return LANG_CURRENCY[langTag];
  const base = langTag.split("-")[0];
  if (LANG_CURRENCY[base]) return LANG_CURRENCY[base];
  // last resort: region subtag
  const region = langTag.split("-")[1];
  if (region && COUNTRY_CURRENCY[region.toUpperCase()]) return COUNTRY_CURRENCY[region.toUpperCase()];
  return "USD";
}

export function currencyInfo(code: string): Currency {
  return CURRENCY_MAP[code] ?? { code, symbol: code, ar: code, en: code, decimals: 2 };
}

/**
 * Static demo FX table (rate = how many `code` per 1 unit of the shop currency).
 * Editable live in Settings so a shop can sell in two currencies.
 */
export const FX: Record<string, number> = {
  MAD: 1, USD: 0.0993, EUR: 0.0921, GBP: 0.0788, AED: 0.3647, SAR: 0.3724, EGP: 4.94,
  DZD: 13.42, TND: 0.311, TRY: 3.57, BRL: 0.55, MXN: 1.83, XOF: 60.4, NGN: 152.4, INR: 8.36,
  PKR: 27.8, IDR: 1610, CNY: 0.72, JPY: 15.6, CAD: 0.14, QAR: 0.361, KWD: 0.0305, JOD: 0.0704,
  IQD: 129.9, LBP: 8900, SYP: 1290, YER: 24.8, LYD: 0.481, MRU: 3.96,
};

/** Detect locale + country + currency from request headers (server) or navigator (client). */
export function detectFromHeaders(acceptLanguage: string | null, countryHeader?: string | null) {
  const tags = (acceptLanguage ?? "")
    .split(",")
    .map((p) => p.split(";")[0].trim())
    .filter(Boolean);
  const lang = pickLang(tags) ?? "en";
  const fullTag = tags.find((t) => t.toLowerCase().startsWith(lang)) ?? lang;
  const countryFromTag = fullTag.includes("-") ? fullTag.split("-")[1]?.toUpperCase() ?? null : null;
  const country = (countryHeader ?? countryFromTag ?? null)?.toUpperCase() ?? null;
  return { lang, fullTag, country, currency: currencyFor(fullTag, country) };
}

/**
 * Static hosting has no CDN country header, so the browser's time zone stands in
 * for it (Africa/Casablanca → MA …). Region subtags of the language still win.
 */
const TZ_COUNTRY: Record<string, string> = {
  "Africa/Casablanca": "MA", "Africa/El_Aaiun": "MA", "Africa/Algiers": "DZ", "Africa/Tunis": "TN",
  "Africa/Cairo": "EG", "Africa/Tripoli": "LY", "Africa/Nouakchott": "MR", "Africa/Dakar": "SN",
  "Africa/Abidjan": "CI", "Africa/Bamako": "ML", "Africa/Ouagadougou": "BF", "Africa/Niamey": "NE",
  "Africa/Lome": "TG", "Africa/Porto-Novo": "BJ", "Africa/Lagos": "NG",
  "Asia/Riyadh": "SA", "Asia/Dubai": "AE", "Asia/Qatar": "QA", "Asia/Kuwait": "KW", "Asia/Amman": "JO",
  "Asia/Baghdad": "IQ", "Asia/Beirut": "LB", "Asia/Damascus": "SY", "Asia/Aden": "YE", "Asia/Muscat": "OM",
  "Asia/Bahrain": "BH", "Asia/Kolkata": "IN", "Asia/Calcutta": "IN", "Asia/Karachi": "PK",
  "Asia/Jakarta": "ID", "Asia/Shanghai": "CN", "Asia/Tokyo": "JP",
  "Europe/Paris": "FR", "Europe/Madrid": "ES", "Africa/Ceuta": "ES", "Atlantic/Canary": "ES",
  "Europe/Lisbon": "PT", "Europe/Berlin": "DE", "Europe/Rome": "IT", "Europe/Amsterdam": "NL",
  "Europe/Brussels": "BE", "Europe/London": "GB", "Europe/Istanbul": "TR",
  "America/Sao_Paulo": "BR", "America/Mexico_City": "MX", "America/Toronto": "CA",
  "America/New_York": "US", "America/Chicago": "US", "America/Denver": "US", "America/Los_Angeles": "US",
};

export function countryFromTimeZone(tz?: string | null): string | null {
  if (!tz) return null;
  return TZ_COUNTRY[tz] ?? null;
}

/** Client-side replacement of the former /api/detect endpoint. */
export function detectInBrowser() {
  const langs = typeof navigator !== "undefined" ? (navigator.languages?.length ? navigator.languages : [navigator.language]) : [];
  let tz: string | null = null;
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone ?? null; } catch { tz = null; }
  const fromLang = detectFromHeaders(langs.filter(Boolean).join(","), null);
  const country = fromLang.country ?? countryFromTimeZone(tz);
  return { ...fromLang, country, currency: currencyFor(fromLang.fullTag, country) };
}

export const COUNTRY_NAMES: Record<string, Record<string, string>> = {
  MA: { ar: "المغرب", en: "Morocco" }, AE: { ar: "الإمارات", en: "UAE" }, SA: { ar: "السعودية", en: "Saudi Arabia" },
  EG: { ar: "مصر", en: "Egypt" }, DZ: { ar: "الجزائر", en: "Algeria" }, TN: { ar: "تونس", en: "Tunisia" },
  FR: { ar: "فرنسا", en: "France" }, ES: { ar: "إسبانيا", en: "Spain" }, US: { ar: "الولايات المتحدة", en: "USA" },
  GB: { ar: "بريطانيا", en: "UK" }, TR: { ar: "تركيا", en: "Türkiye" }, BR: { ar: "البرازيل", en: "Brazil" },
  MX: { ar: "المكسيك", en: "Mexico" }, PT: { ar: "البرتغال", en: "Portugal" }, DE: { ar: "ألمانيا", en: "Germany" },
};
