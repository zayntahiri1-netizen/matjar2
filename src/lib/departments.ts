/**
 * Departments (the products' categories) in purchases.
 *
 * A purchase invoice is for one department, or "mixed": each of its lines then has its own.
 * A line remembers the department it was bought for, so the purchases of a period can be split
 * by department even when the invoice was mixed. A catalogue product given another department on
 * a purchase line moves to it; an open item ("صنف حرّ": an amount typed without a product) stays
 * with the open items, and only its line says which department the money went to.
 */
import { allocate, round2 } from "@/lib/money";
import { inRange, isOpenCategory, type Range } from "@/lib/metrics";
import { MIXED_DEPARTMENTS, type CartLine, type Category, type Product, type Purchase, type PurchaseItem } from "@/lib/types";

/** A department a product can belong to: not "mixed", not the open items. */
export const isRealDepartment = (id: string | null | undefined): id is string => !!id && id !== MIXED_DEPARTMENTS && !isOpenCategory(id);

/**
 * The department a purchase line is recorded in, and whether its product moves to it.
 * `line.categoryId` unset = the product's own department.
 */
export function lineDepartment(
  line: Pick<CartLine, "categoryId">,
  product: Pick<Product, "categoryId"> | undefined,
): { dept: string | null; move: boolean } {
  const own = product?.categoryId ?? null;
  const dept = line.categoryId === undefined ? own : line.categoryId ?? null;
  const move = !!product && !isOpenCategory(own) && isRealDepartment(dept) && dept !== own;
  return { dept, move };
}

/** The department of a whole invoice: the one all its lines share, "mixed" when they differ, null when none has one. */
export function invoiceDepartment(depts: (string | null | undefined)[]): string | null {
  const set = new Set(depts.filter((d): d is string => !!d));
  if (!set.size) return null;
  return set.size === 1 ? [...set][0] : MIXED_DEPARTMENTS;
}

/**
 * The department a line of the purchase form starts with: its product's own one, or — for an open
 * item or a product without one — the invoice's department when the invoice is for one department.
 */
export function startDepartment(product: Pick<Product, "categoryId"> | undefined, invoiceDept: string): string | null | undefined {
  const own = product?.categoryId ?? null;
  if (isRealDepartment(own)) return undefined;
  return isRealDepartment(invoiceDept) ? invoiceDept : undefined;
}

/** Key of the lines bought without any department (and of open items without one). */
export const NO_DEPARTMENT = "";

/**
 * What was bought in a period, per department, after each invoice's discount (the parts of an
 * invoice add up to its total). Older lines, saved before lines had a department, count in their
 * product's department.
 */
export function purchasesByDepartment(
  snap: { purchases: Purchase[]; purchaseItems: PurchaseItem[]; products: Pick<Product, "id" | "categoryId">[] },
  r: Range,
): Map<string, number> {
  const purs = snap.purchases.filter((p) => inRange(p, r));
  const byPurchase = new Map<string, PurchaseItem[]>();
  const ids = new Set(purs.map((p) => p.id));
  for (const it of snap.purchaseItems) {
    if (!ids.has(it.purchaseId)) continue;
    const l = byPurchase.get(it.purchaseId);
    if (l) l.push(it); else byPurchase.set(it.purchaseId, [it]);
  }
  const productDept = new Map(snap.products.map((p) => [p.id, p.categoryId ?? NO_DEPARTMENT]));
  const out = new Map<string, number>();
  for (const p of purs) {
    const items = byPurchase.get(p.id);
    if (!items?.length) continue;
    const parts = allocate(p.total, items.map((i) => i.total));
    items.forEach((it, k) => {
      const key = it.categoryId ?? productDept.get(it.productId) ?? NO_DEPARTMENT;
      out.set(key, round2((out.get(key) ?? 0) + parts[k]));
    });
  }
  return out;
}

/** Departments in the order people look for them: by name, the open items last. */
export function sortedDepartments(cats: Category[], lang = "ar"): Category[] {
  return [...cats].sort((a, b) => {
    const oa = isOpenCategory(a.id) ? 1 : 0;
    const ob = isOpenCategory(b.id) ? 1 : 0;
    return oa - ob || a.name.localeCompare(b.name, lang === "ar" ? "ar" : lang);
  });
}

/** Problem with a department name, or "" when it can be saved (names are unique in a shop, case ignored). */
export function departmentNameProblem(name: string, cats: Pick<Category, "id" | "name">[], selfId?: string): "" | "dept.err.empty" | "dept.err.taken" {
  const n = name.trim().toLowerCase();
  if (!n) return "dept.err.empty";
  if (cats.some((c) => c.id !== selfId && c.name.trim().toLowerCase() === n)) return "dept.err.taken";
  return "";
}
