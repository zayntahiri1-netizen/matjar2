/** Turning a basket into a WhatsApp message to the shop. Pure functions (tested in tests/storefront.test.ts). */
import type { PublicItem } from "../../src/lib/sync/core";
import { money, strings, type Lang } from "./strings";

/** wa.me wants the full international number, digits only. Moroccan local numbers (06…, 05…) get +212. */
export function waNumber(phone: string | null | undefined, currency = "MAD"): string | null {
  if (!phone) return null;
  let d = phone.replace(/[^\d+]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  else if (d.startsWith("00")) d = d.slice(2);
  else if (d.startsWith("0") && d.length === 10 && currency === "MAD") d = `212${d.slice(1)}`;
  d = d.replace(/\D/g, "");
  return d.length >= 8 ? d : null;
}

export type Line = { id: string; qty: number; item: PublicItem };

export function orderTotal(lines: Line[]): number {
  return Math.round(lines.filter((l) => l.item.inStock).reduce((a, l) => a + l.qty * l.item.price, 0) * 100) / 100;
}

export function orderMessage(
  lines: Line[],
  form: { name?: string; phone?: string; address?: string; note?: string },
  currency: string,
  lang: Lang,
): string {
  const s = strings(lang);
  const rows = lines
    .filter((l) => l.item.inStock && l.qty > 0)
    .map((l) => `• ${l.qty} × ${l.item.name} — ${money(l.qty * l.item.price, currency, lang)}`);
  const out = [s.hello, ...rows, "", `${s.msgTotal}: ${money(orderTotal(lines), currency, lang)}`];
  const add = (label: string, v?: string) => { if (v && v.trim()) out.push(`${label}: ${v.trim()}`); };
  add(s.msgName, form.name);
  add(s.msgPhone, form.phone);
  add(s.msgAddress, form.address);
  add(s.msgNote, form.note);
  return out.join("\n");
}

export function waLink(number: string, message: string): string {
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}
