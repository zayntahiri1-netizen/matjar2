/** Storefront wording — Arabic first, French and English for visitors who prefer them. */
import { shopTypeName, unitName } from "../../src/lib/units";

export type Lang = "ar" | "fr" | "en";

const T = {
  ar: {
    search: "ابحث عن منتج",
    all: "الكل",
    add: "أضف",
    addTo: (n: string) => `أضف ${n} إلى الطلب`,
    less: (n: string) => `أنقص ${n}`,
    more: (n: string) => `زد ${n}`,
    soldOut: "غير متوفر حالياً",
    call: "اتصل بالمتجر",
    order: "طلبك",
    items: (n: number) => (n === 1 ? "منتج واحد" : n === 2 ? "منتجان" : n <= 10 ? `${n} منتجات` : `${n} منتجاً`),
    review: "راجع الطلب",
    total: "المجموع",
    name: "الاسم",
    phone: "الهاتف",
    address: "العنوان للتوصيل",
    note: "ملاحظة",
    optional: "اختياري",
    send: "أرسل الطلب عبر واتساب",
    noPhone: "لم يضف المتجر رقم هاتف بعد، فلا يمكن إرسال الطلب من هنا.",
    clear: "أفرغ الطلب",
    close: "أغلق",
    nowUnavailable: "لم يعد متوفراً — لن يُضاف إلى الرسالة",
    loading: "جارٍ تحميل المنتجات…",
    error: "تعذّر تحميل المنتجات. تحقّق من الاتصال ثم أعد المحاولة.",
    retry: "أعد المحاولة",
    empty: "لا توجد منتجات معروضة بعد. عُد لاحقاً.",
    noResults: (q: string) => `لا يوجد منتج باسم «${q}».`,
    live: "الأسعار والتوفر تتحدث تلقائياً من المتجر",
    hello: "السلام عليكم، أريد طلب:",
    msgTotal: "المجموع",
    msgName: "الاسم",
    msgPhone: "الهاتف",
    msgAddress: "العنوان",
    msgNote: "ملاحظة",
    variants: "الخيارات",
  },
  fr: {
    search: "Rechercher un produit",
    all: "Tout",
    add: "Ajouter",
    addTo: (n: string) => `Ajouter ${n} à la commande`,
    less: (n: string) => `Retirer un ${n}`,
    more: (n: string) => `Ajouter un ${n}`,
    soldOut: "Indisponible pour le moment",
    call: "Appeler la boutique",
    order: "Votre commande",
    items: (n: number) => (n === 1 ? "1 article" : `${n} articles`),
    review: "Voir la commande",
    total: "Total",
    name: "Nom",
    phone: "Téléphone",
    address: "Adresse de livraison",
    note: "Remarque",
    optional: "facultatif",
    send: "Envoyer la commande sur WhatsApp",
    noPhone: "La boutique n'a pas encore ajouté de numéro : la commande ne peut pas être envoyée d'ici.",
    clear: "Vider la commande",
    close: "Fermer",
    nowUnavailable: "Plus disponible — ne sera pas ajouté au message",
    loading: "Chargement des produits…",
    error: "Impossible de charger les produits. Vérifiez la connexion puis réessayez.",
    retry: "Réessayer",
    empty: "Aucun produit pour le moment. Revenez bientôt.",
    noResults: (q: string) => `Aucun produit ne correspond à « ${q} ».`,
    live: "Prix et disponibilité mis à jour en direct par la boutique",
    hello: "Bonjour, je souhaite commander :",
    msgTotal: "Total",
    msgName: "Nom",
    msgPhone: "Téléphone",
    msgAddress: "Adresse",
    msgNote: "Remarque",
    variants: "Options",
  },
  en: {
    search: "Search products",
    all: "All",
    add: "Add",
    addTo: (n: string) => `Add ${n} to the order`,
    less: (n: string) => `Remove one ${n}`,
    more: (n: string) => `Add one more ${n}`,
    soldOut: "Out of stock",
    call: "Call the shop",
    order: "Your order",
    items: (n: number) => (n === 1 ? "1 item" : `${n} items`),
    review: "Review order",
    total: "Total",
    name: "Name",
    phone: "Phone",
    address: "Delivery address",
    note: "Note",
    optional: "optional",
    send: "Send the order on WhatsApp",
    noPhone: "The shop has not added a phone number yet, so the order can't be sent from here.",
    clear: "Empty the order",
    close: "Close",
    nowUnavailable: "No longer available — left out of the message",
    loading: "Loading products…",
    error: "Couldn't load the products. Check the connection and try again.",
    retry: "Try again",
    empty: "No products on display yet. Come back soon.",
    noResults: (q: string) => `No product matches “${q}”.`,
    live: "Prices and availability update live from the shop",
    hello: "Hello, I would like to order:",
    msgTotal: "Total",
    msgName: "Name",
    msgPhone: "Phone",
    msgAddress: "Address",
    msgNote: "Note",
    variants: "Options",
  },
};

export type Strings = (typeof T)["ar"];
export const strings = (lang: Lang): Strings => T[lang] as Strings;

export const LANGS: { id: Lang; label: string; name: string }[] = [
  { id: "ar", label: "عربي", name: "العربية" },
  { id: "fr", label: "FR", name: "Français" },
  { id: "en", label: "EN", name: "English" },
];

export function pickLang(saved: string | null, browser: readonly string[]): Lang {
  if (saved === "ar" || saved === "fr" || saved === "en") return saved;
  for (const tag of browser) {
    const l = tag.toLowerCase().slice(0, 2);
    if (l === "ar" || l === "fr" || l === "en") return l;
  }
  return "ar";
}

const LOCALE: Record<Lang, string> = { ar: "ar-MA-u-nu-latn", fr: "fr-MA", en: "en-GB" };

export function money(v: number, currency: string, lang: Lang): string {
  try {
    return new Intl.NumberFormat(LOCALE[lang], { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);
  } catch {
    return `${v.toFixed(2)} ${currency}`;
  }
}

export const unitLabel = (id: string, lang: Lang) => unitName(id, lang);
export const shopType = (id: string, lang: Lang) => shopTypeName(id, lang);
