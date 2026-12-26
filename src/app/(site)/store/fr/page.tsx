import type { Metadata } from "next";
import { StorePage } from "@/components/site/StorePage";
import { jsonLdText, storeJsonLd, storeMetadata } from "@/lib/site-seo";

export const dynamic = "force-static";
export const metadata: Metadata = storeMetadata("fr");

export default function Page() {
  return (
    <>
      <script id="ld-store" type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdText(storeJsonLd("fr")) }} />
      <StorePage lang="fr" />
    </>
  );
}
