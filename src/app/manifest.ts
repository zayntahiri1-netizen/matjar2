import type { MetadataRoute } from "next";

export const dynamic = "force-static";

/**
 * Installable-app manifest — the same file feeds:
 *  • Chrome/Edge "Install app" on desktop (Windows/macOS/Linux)
 *  • Android "Add to home screen" and the Play Store TWA (Bubblewrap)
 *  • Huawei devices (AppGallery wrapper / browser install) — no Google services needed
 *  • iOS/iPadOS home screen (icons + apple-touch-icon in the layout)
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Tahiro POS · طاهيرو تاجر",
    short_name: "Tahiro",
    description:
      "Retail Operating System — نقط بيع متعددة النوافذ، ثمن حرّ بهوامش ربح، مخزون بكل وحدات القياس، ديون الزبائن والموردين، رأس المال والسيولة، تقارير وميزانية. يعمل بدون إنترنت ويتزامن تلقائياً على الهاتف والتابلت والحاسوب.",
    lang: "ar",
    dir: "rtl",
    start_url: "/?source=pwa",
    scope: "/",
    display: "standalone",
    display_override: ["window-controls-overlay", "standalone", "minimal-ui", "browser"],
    orientation: "any",
    background_color: "#060f1d",
    theme_color: "#0e7490",
    categories: ["business", "finance", "productivity"],
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/icons/icon-72.png", sizes: "72x72", type: "image/png", purpose: "any" },
      { src: "/icons/icon-96.png", sizes: "96x96", type: "image/png", purpose: "any" },
      { src: "/icons/icon-128.png", sizes: "128x128", type: "image/png", purpose: "any" },
      { src: "/icons/icon-144.png", sizes: "144x144", type: "image/png", purpose: "any" },
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-384.png", sizes: "384x384", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/icons/monochrome-512.png", sizes: "512x512", type: "image/png", purpose: "monochrome" },
    ],
    screenshots: [
      { src: "/icons/store-feature-1024x500.png", sizes: "1024x500", type: "image/png", label: "Tahiro POS · طاهيرو تاجر" },
    ],
    shortcuts: [
      { name: "بيع · Sell", short_name: "بيع", url: "/pos", description: "نقطة البيع متعددة النوافذ", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "ثمن حرّ · Open amount", short_name: "ثمن حرّ", url: "/pos?free=1", description: "بيع بثمن فقط بهامش ربح", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "استدعاء بالرمز · Recall", short_name: "رمز", url: "/recall", description: "منتج أو زبون بدينه أو مورد بدينه", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "الديون · Debts", short_name: "الديون", url: "/ledger", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "التقارير · Reports", short_name: "التقارير", url: "/reports", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
    ],
    related_applications: [
      { platform: "play", url: "https://play.google.com/store/apps/details?id=com.matjar1.app", id: "com.matjar1.app" },
      { platform: "webapp", url: "/manifest.webmanifest" },
    ],
    prefer_related_applications: false,
  };
}
