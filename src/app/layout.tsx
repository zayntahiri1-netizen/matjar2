import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "Tahiro POS · طاهيرو تاجر — نظام تشغيل التجارة",
  description:
    "طاهيرو تاجر | Tahiro POS — برنامج كاشير وتسيير المحل: البيع بالقطعة والوزن والمبلغ، المخزون، ديون الزبائن والموردين، الفواتير، عدة محلات وعمال. يعمل بدون إنترنت على الهاتف والحاسوب.",
  keywords: [
    "Tahiro POS", "طاهيرو تاجر", "نقاط بيع", "POS", "إدارة المحلات", "مخزون", "ديون الزبائن",
    "retail operating system", "offline first POS", "cash and credit ledger",
  ],
  authors: [{ name: "Tahiro" }],
  openGraph: {
    title: "Tahiro POS · طاهيرو تاجر",
    description: "نظام تشغيل التجارة: بيع، شراء، مخزون، ديون، سيولة وتقارير — على كل أجهزتك، مع أو بدون إنترنت.",
    type: "website",
  },
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/icons/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/icons/favicon-16.png", sizes: "16x16", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  other: {
    "mobile-web-app-capable": "yes",
    "apple-mobile-web-app-capable": "yes",
    "apple-mobile-web-app-status-bar-style": "black-translucent",
    "apple-mobile-web-app-title": "Tahiro POS",
    "application-name": "Tahiro POS · طاهيرو تاجر",
    "msapplication-TileColor": "#0e7490",
    "msapplication-TileImage": "/icons/icon-144.png",
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f8fc" },
    { media: "(prefers-color-scheme: dark)", color: "#060f1d" },
  ],
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  viewportFit: "cover",
};

/** Sets language, direction and theme before first paint (no flash, no setup). */
const bootScript = `(function(){try{
var q=location.pathname.split('/')[1];if(q==='store'||q==='privacy'||q==='refund')return;
var s={};try{s=JSON.parse(localStorage.getItem('tahiro.i18n.v1')||'{}')}catch(e){}
var nav=(navigator.languages&&navigator.languages[0])||navigator.language||'ar';
var lang=s.lang||nav.slice(0,2);
if(['ar','en','fr','es','pt','tr'].indexOf(lang)<0)lang='en';
var th=localStorage.getItem('tahiro.theme')||((window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches)?'dark':'light');
var e=document.documentElement;
e.lang=lang;e.dir=lang==='ar'?'rtl':'ltr';
e.classList.toggle('dark',th==='dark');
e.style.colorScheme=th;
}catch(e){}})();`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ar" dir="rtl" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&family=Cairo:wght@400;600;700;800;900&family=IBM+Plex+Mono:wght@400;600;700&display=swap"
          rel="stylesheet"
        />
        <script dangerouslySetInnerHTML={{ __html: bootScript }} />
      </head>
      <body className="bg-[#f5f7fb] text-ink-900 antialiased dark:bg-ink-950 dark:text-ink-50">{children}</body>
    </html>
  );
}
