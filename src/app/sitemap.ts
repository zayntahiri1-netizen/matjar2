import type { MetadataRoute } from "next";
import { SITE_LANGS, SITE_URL, storePath } from "@/lib/site";
import { SITE_COPY } from "@/lib/site-copy";
import { HREFLANG, MEDIA_DATE, VIDEO_SECONDS } from "@/lib/site-seo";

export const dynamic = "force-static";

/** When the words or pictures of the store page last changed (change it with them). */
const PAGE_UPDATED = "2026-12-26";

/**
 * Only the public store page, in its three languages, with its pictures and videos.
 * The app's own pages need a sign-in and are marked noindex.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const languages: Record<string, string> = { "x-default": `${SITE_URL}${storePath("ar")}` };
  for (const l of SITE_LANGS) languages[HREFLANG[l]] = `${SITE_URL}${storePath(l)}`;
  return SITE_LANGS.map((lang) => {
    const c = SITE_COPY[lang];
    const shots = [...new Set([...c.features.items.flatMap((f) => [f.phone, f.desk]), ...c.more.items.map((m) => m.src)].filter((x): x is string => Boolean(x)))];
    return {
      url: `${SITE_URL}${storePath(lang)}`,
      lastModified: PAGE_UPDATED,
      changeFrequency: "weekly" as const,
      priority: lang === "ar" ? 1 : 0.9,
      alternates: { languages },
      images: [`${SITE_URL}/media/og-${lang}.jpg`, ...shots.map((s) => `${SITE_URL}/media/${s}.webp`)],
      videos: c.video.items.map((v) => ({
        title: v.title,
        description: v.text,
        thumbnail_loc: `${SITE_URL}/media/poster-${v.id}.webp`,
        content_loc: `${SITE_URL}/media/video-${v.id}.mp4`,
        duration: VIDEO_SECONDS[v.id],
        publication_date: MEDIA_DATE,
        family_friendly: "yes" as const,
      })),
    };
  });
}
