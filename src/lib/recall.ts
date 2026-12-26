import type { Customer, Product, Snapshot, Supplier } from "@/lib/types";

/**
 * Universal "recall by code" engine.
 * One input resolves products, customers (with their debt) and suppliers (with
 * what we owe them). Code series are memorable and keypad friendly:
 *   products  → 1xx   customers → 2xx   suppliers → 3xx
 * Barcode, SKU, phone and name are matched as fallbacks.
 */

export const CODE_SERIES = { product: 1, customer: 2, supplier: 3 } as const;

export type RecallMatch =
  | { kind: "product"; score: number; product: Product; why: "code" | "barcode" | "sku" | "name" }
  | { kind: "customer"; score: number; customer: Customer; why: "code" | "phone" | "name" }
  | { kind: "supplier"; score: number; supplier: Supplier; why: "code" | "phone" | "name" };

const norm = (v: string) => v.trim().toLowerCase().replace(/[\s-]/g, "");

export function recall(snap: Snapshot, raw: string, limit = 24): RecallMatch[] {
  const q = norm(raw ?? "");
  if (!q) return [];
  const out: RecallMatch[] = [];

  for (const p of snap.products) {
    if (p.code && norm(p.code) === q) out.push({ kind: "product", score: 0, product: p, why: "code" });
    else if (p.barcode && norm(p.barcode) === q) out.push({ kind: "product", score: 1, product: p, why: "barcode" });
    else if (p.sku && norm(p.sku) === q) out.push({ kind: "product", score: 2, product: p, why: "sku" });
    else if (p.name.toLowerCase().includes(raw.trim().toLowerCase())) out.push({ kind: "product", score: 5, product: p, why: "name" });
    else if (p.code && norm(p.code).startsWith(q)) out.push({ kind: "product", score: 6, product: p, why: "code" });
  }

  for (const c of snap.customers) {
    const phone = c.phone ? norm(c.phone) : "";
    if (c.code && norm(c.code) === q) out.push({ kind: "customer", score: 0, customer: c, why: "code" });
    else if (phone && (phone === q || phone.endsWith(q))) out.push({ kind: "customer", score: 2, customer: c, why: "phone" });
    else if (c.name.toLowerCase().includes(raw.trim().toLowerCase())) out.push({ kind: "customer", score: 5, customer: c, why: "name" });
    else if (c.code && norm(c.code).startsWith(q)) out.push({ kind: "customer", score: 6, customer: c, why: "code" });
  }

  for (const s of snap.suppliers) {
    const phone = s.phone ? norm(s.phone) : "";
    if (s.code && norm(s.code) === q) out.push({ kind: "supplier", score: 0, supplier: s, why: "code" });
    else if (phone && (phone === q || phone.endsWith(q))) out.push({ kind: "supplier", score: 2, supplier: s, why: "phone" });
    else if (s.name.toLowerCase().includes(raw.trim().toLowerCase())) out.push({ kind: "supplier", score: 5, supplier: s, why: "name" });
    else if (s.code && norm(s.code).startsWith(q)) out.push({ kind: "supplier", score: 6, supplier: s, why: "code" });
  }

  return out.sort((a, b) => a.score - b.score).slice(0, limit);
}

/** Free code in a series: products 1xx, customers 2xx, suppliers 3xx. */
export function nextCode(taken: (string | null | undefined)[], series: keyof typeof CODE_SERIES): string {
  const used = new Set(taken.filter(Boolean).map((c) => norm(String(c))));
  const base = CODE_SERIES[series] * 100;
  for (let i = 1; i < 900; i++) {
    const code = String(base + i);
    if (!used.has(code)) return code;
  }
  return String(base + Math.floor(Math.random() * 9000) + 1000);
}

export function codeLabel(match: RecallMatch): string {
  if (match.kind === "product") return match.product.code ?? match.product.sku ?? match.product.barcode ?? "—";
  if (match.kind === "customer") return match.customer.code ?? match.customer.phone ?? "—";
  return match.supplier.code ?? match.supplier.phone ?? "—";
}

export function codeOf(row: { code?: string | null; barcode?: string | null; sku?: string | null; phone?: string | null }): string {
  return row.code ?? row.sku ?? row.barcode ?? row.phone ?? "—";
}

/** Which series a typed code most likely belongs to (instant visual feedback). */
export function guessSeries(code: string): keyof typeof CODE_SERIES | null {
  const c = norm(code);
  if (!/^\d+$/.test(c)) return null;
  if (c.startsWith("1")) return "product";
  if (c.startsWith("2")) return "customer";
  if (c.startsWith("3")) return "supplier";
  return null;
}
