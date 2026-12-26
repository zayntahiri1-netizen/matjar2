import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

export const dynamic = "force-static";

/**
 * Everything may be crawled: the app's pages carry noindex themselves (a page hidden from crawlers
 * here could still be listed from links, without its noindex being seen).
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/__/"] }],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
