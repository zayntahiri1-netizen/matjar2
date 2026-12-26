import type { Metadata } from "next";
import { LegalPage } from "@/components/site/LegalPage";
import { legalMetadata } from "@/lib/site-legal";

export const dynamic = "force-static";
export const metadata: Metadata = legalMetadata("refund", "ar");

export default function Page() {
  return <LegalPage doc="refund" lang="ar" />;
}
