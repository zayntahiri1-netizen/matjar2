/**
 * Where the refund and privacy pages are, and the names of the links to them. Kept apart from
 * their texts (lib/site-legal.ts) so the payment page links to them without loading the texts.
 */
import type { SiteLang } from "@/lib/site";

export type LegalDocId = "privacy" | "refund";
export const LEGAL_DOCS: LegalDocId[] = ["privacy", "refund"];

export type LegalLinks = { store: string; subscribe: string; privacy: string; refund: string };

export const LEGAL_LINKS: Record<SiteLang, LegalLinks> = {
  ar: { store: "طاهيرو تاجر", subscribe: "صفحة الاشتراك", privacy: "سياسة الخصوصية", refund: "سياسة الاسترداد" },
  fr: { store: "Tahiro POS", subscribe: "Page d'abonnement", privacy: "Politique de confidentialité", refund: "Politique de remboursement" },
  en: { store: "Tahiro POS", subscribe: "Subscription page", privacy: "Privacy policy", refund: "Refund policy" },
};

/** /privacy (Arabic), /privacy/fr, /privacy/en — the same for /refund */
export const legalPath = (doc: LegalDocId, lang: SiteLang) => (lang === "ar" ? `/${doc}` : `/${doc}/${lang}`);

/** the pages' language for the app's language (French, Arabic, else English) */
export const legalLang = (appLang: string): SiteLang => (appLang === "ar" ? "ar" : appLang === "fr" ? "fr" : "en");

/** the page in the app's language */
export const legalHref = (doc: LegalDocId, appLang: string) => legalPath(doc, legalLang(appLang));
