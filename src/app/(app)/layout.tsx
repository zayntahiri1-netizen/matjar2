import type { Metadata } from "next";
import type { ReactNode } from "react";
import { I18nProvider } from "@/lib/i18n";
import { StoreProvider } from "@/lib/store";
import { AuthProvider } from "@/lib/auth";
import { TenantProvider } from "@/lib/tenant";
import { Shell } from "@/components/Shell";
import { AuthGate } from "@/components/AuthGate";
import { PWA } from "@/components/PWA";

/** The shop's private screens: behind the sign-in, never in search results. */
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <PWA>
      <I18nProvider>
        <AuthProvider>
          <TenantProvider>
            <StoreProvider>
              <AuthGate>
                <Shell>{children}</Shell>
              </AuthGate>
            </StoreProvider>
          </TenantProvider>
        </AuthProvider>
      </I18nProvider>
    </PWA>
  );
}
