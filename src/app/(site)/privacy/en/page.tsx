import type { Metadata } from "next";
import { LegalPage } from "@/components/site/LegalPage";
import { legalMetadata } from "@/lib/site-legal";

export const dynamic = "force-static";
export const metadata: Metadata = legalMetadata("privacy", "en");

export default function Page() {
  return <LegalPage doc="privacy" lang="en" />;
}
