"use client";

/**
 * The store page is plain HTML built in advance (fast, and readable by search engines). When the
 * platform owner changes the prices or adds a WhatsApp number or a support e-mail in his panel, this
 * small piece reads platform/config (public) once and updates the page, without the Firebase library:
 * one request. The refund and privacy pages use it for their contacts.
 */
import { useEffect } from "react";
import type { SiteLang } from "@/lib/site";
import { PRICE_FIELD, priceNumber, priceUnit, type PriceKey } from "@/lib/site-prices";

const CONFIG_URL = "https://firestore.googleapis.com/v1/projects/matjar1-a6721/databases/(default)/documents/platform/config";

type FsValue = { integerValue?: string; doubleValue?: number; stringValue?: string; booleanValue?: boolean };

export function LivePrices({ lang }: { lang: SiteLang }) {
  useEffect(() => {
    let alive = true;
    fetch(CONFIG_URL, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((doc: { fields?: Record<string, FsValue> } | null) => {
        if (!alive || !doc?.fields) return;
        const f = doc.fields;
        const value = (field: string) => {
          const v = f[field];
          const x = v ? Number(v.integerValue ?? v.doubleValue) : NaN;
          return Number.isFinite(x) && x > 0 ? x : null;
        };
        const prices: Partial<Record<PriceKey, number>> = {};
        for (const k of Object.keys(PRICE_FIELD) as PriceKey[]) {
          const n = value(PRICE_FIELD[k]);
          if (n === null) continue;
          prices[k] = n;
          document.querySelectorAll<HTMLElement>(`[data-price="${k}"]`).forEach((el) => { el.textContent = priceNumber(lang, n); });
          document.querySelectorAll<HTMLElement>(`[data-unit="${k}"]`).forEach((el) => { el.textContent = priceUnit(lang, k, n); });
        }
        // the structured data shows the same prices as the page
        const ld = document.getElementById("ld-store");
        if (ld?.textContent && (prices.first || prices.monthly)) {
          try {
            type Offer = { price?: string; priceSpecification?: { price?: string } };
            const data = JSON.parse(ld.textContent) as { "@graph"?: { "@type"?: string; offers?: Offer[] }[] };
            const list = [prices.first, prices.monthly];
            for (const node of data["@graph"] ?? []) {
              if (node["@type"] !== "SoftwareApplication" || !Array.isArray(node.offers)) continue;
              node.offers.forEach((o, i) => {
                const n = list[i];
                if (!n) return;
                o.price = n.toFixed(2);
                if (o.priceSpecification) o.priceSpecification.price = n.toFixed(2);
              });
            }
            ld.textContent = JSON.stringify(data).replace(/</g, "\\u003c");
          } catch {
            /* keep the data the page was built with */
          }
        }
        const wa = f.whatsapp?.stringValue?.replace(/[^\d]/g, "");
        if (wa) {
          document.querySelectorAll<HTMLAnchorElement>("[data-whatsapp]").forEach((a) => {
            a.href = `https://wa.me/${wa}`;
            a.hidden = false;
          });
        }
        // the refund and privacy pages: the support e-mail, and their contact box once there is a contact
        const mail = f.supportEmail?.stringValue?.trim() ?? "";
        const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail) ? mail : "";
        if (email) {
          document.querySelectorAll<HTMLAnchorElement>("[data-support-email]").forEach((a) => {
            a.href = `mailto:${email}`;
            a.textContent = email;
            a.hidden = false;
          });
        }
        if (wa || email) document.querySelectorAll<HTMLElement>("[data-contact]").forEach((el) => { el.hidden = false; });
      })
      .catch(() => undefined);
    return () => { alive = false; };
  }, [lang]);
  return null;
}
