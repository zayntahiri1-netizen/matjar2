import type { MetadataRoute } from "next";

export const dynamic = "force-static";

const BASE = process.env.NEXT_PUBLIC_SITE_URL ?? "https://matjar1-a6721.web.app";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: "*", allow: "/", disallow: ["/api/", "/audit"] },
    ],
    sitemap: `${BASE}/sitemap.xml`,
    host: BASE,
  };
}
