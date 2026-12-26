/** Public addresses of the product (the store page, downloads, structured data). */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://matjar1-a6721.web.app").replace(/\/+$/, "");

/** The apps, published by GitHub Actions with every release (.github/workflows/build.yml → release job). */
const RELEASES = "https://github.com/zayntahiri1-netizen/matjar2/releases/latest/download";
export const DOWNLOADS = {
  android: `${RELEASES}/Tahiro-POS.apk`,
  windows: `${RELEASES}/Tahiro-POS-Setup.exe`,
  windowsPortable: `${RELEASES}/Tahiro-POS-Portable.exe`,
};

export const SITE_LANGS = ["ar", "fr", "en"] as const;
export type SiteLang = (typeof SITE_LANGS)[number];

/** /store (Arabic), /store/fr, /store/en */
export const storePath = (lang: SiteLang) => (lang === "ar" ? "/store" : `/store/${lang}`);

/** the store page in the app's language (French, Arabic, else English) */
export const storeHref = (appLang: string) => storePath(appLang === "ar" ? "ar" : appLang === "fr" ? "fr" : "en");
