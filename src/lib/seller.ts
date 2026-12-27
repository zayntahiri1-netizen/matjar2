/**
 * The seller printed on an invoice ("Seller: Ahmed"). The owner's staff row starts with a word that only
 * means "the owner" (المالك, صاحب المحل, Owner…): such a name is never printed, so an owner who has not
 * written his own name gets invoices without a seller line rather than "Seller: Owner".
 */
import { DICT } from "@/lib/i18n/dict";

const PLACEHOLDER_NAMES = new Set(
  ["المالك", ...Object.values(DICT).map((d) => d["staff.owner"])].filter(Boolean).map((x) => x.trim().toLowerCase()),
);

/** A real name, or null when it is empty or only the word "owner". */
export function sellerLine(name: string | null | undefined): string | null {
  const n = (name ?? "").trim();
  return n && !PLACEHOLDER_NAMES.has(n.toLowerCase()) ? n : null;
}

/**
 * A seller's name on screens. Stores made before this version call the owner "المالك", and his old sales keep
 * that word: it reads as the screen's own word for him (ownerWord), while real names stay as they are.
 */
export function staffLabel(name: string | null | undefined, ownerWord: string): string {
  const n = (name ?? "").trim();
  return n && PLACEHOLDER_NAMES.has(n.toLowerCase()) ? ownerWord : n;
}
