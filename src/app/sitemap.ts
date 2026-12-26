import type { MetadataRoute } from "next";

export const dynamic = "force-static";

const BASE = process.env.NEXT_PUBLIC_SITE_URL ?? "https://matjar1-a6721.web.app";

/** Public sitemap — the storefront is the entry point for everyone. */
export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  const appRoutes = ["/", "/pos", "/recall", "/inventory", "/purchases", "/sales", "/ledger", "/staff", "/shops", "/invoice", "/reports", "/expenses", "/settings", "/audit"];
  return [
    { url: `${BASE}/store`, lastModified: now, changeFrequency: "weekly", priority: 1 },
    ...appRoutes.map((r) => ({
      url: `${BASE}${r}`,
      lastModified: now,
      changeFrequency: "daily" as const,
      priority: r === "/" ? 0.9 : 0.6,
    })),
  ];
}
