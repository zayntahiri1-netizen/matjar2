/**
 * Several shops under one owner.
 *
 * All shops live in one cloud store: every row carries the `shopId` of its shop. The owner's
 * devices download every shop and the screens show one shop at a time (viewOf). A worker's
 * device only ever receives his own shop's catalogue and the rows he created himself
 * (see firebase/firestore.rules), so his screens are the same view with less in it.
 *
 * Two ways to run a second shop (chosen per shop):
 *  • independent      — its own products, prices, stock, customers, suppliers and sales
 *  • shared catalogue — `catalogOf` = another shop: the same products and selling prices
 *                       (an edit in one shop reaches the others), but its OWN stock, cost,
 *                       customers, suppliers and sales
 */
import type { Category, Lists, Product, Shop, Snapshot } from "@/lib/types";
import { isOpenCategory } from "@/lib/metrics";
import { homePublicId } from "@/lib/tenancy";

export const LIST_KEYS = [
  "shops", "staff", "categories", "products", "customers", "suppliers", "sales", "saleItems",
  "purchases", "purchaseItems", "payments", "expenses", "shifts", "audit", "coupons",
] as const satisfies readonly (keyof Lists)[];

export function emptyLists(): Lists {
  return {
    shops: [], staff: [], categories: [], products: [], customers: [], suppliers: [], sales: [], saleItems: [],
    purchases: [], purchaseItems: [], payments: [], expenses: [], shifts: [], audit: [], coupons: [],
  };
}

/** Shops that are not closed, oldest first (the first shop of a single-shop store comes first). */
export function activeShops(L: Pick<Lists, "shops">): Shop[] {
  return [...L.shops].filter((s) => s.active !== false).sort((a, b) => order(a) - order(b));
}
const order = (s: Shop) => (s.publicId === "main" || s.publicId === homePublicId() || !s.publicId ? 0 : 1) * 1e15 + (s.createdAt ? Date.parse(s.createdAt) || 0 : 0);

/** The original shop: rows written before multi-shop support (without shopId) belong to it. */
export function homeShopId(L: Pick<Lists, "shops">): string | null {
  const all = [...L.shops].sort((a, b) => order(a) - order(b));
  return all[0]?.id ?? null;
}

/** Id of the shop's public storefront document (storefront/{publicId}); the first shop keeps "main" (the store code in a subscriber's store). */
export const publicIdOf = (shop: Pick<Shop, "publicId">) => shop.publicId || homePublicId();

const rowShop = (row: { shopId?: string | null }, home: string | null) => row.shopId || home;

/** One shop as the screens see it. `shopId` null/unknown → the first open shop. */
/**
 * Product rows cut short are kept out of the screens: a stock change that reaches the cloud after
 * the product was deleted on another device leaves only {id, stock…} there, and a screen listing it
 * would stop. Without a name the row is hidden; missing lists are read as empty.
 */
function wholeProducts(rows: Product[]): Product[] {
  const whole = (p: Product) => Array.isArray(p.conversions) && Array.isArray(p.variants) && Array.isArray(p.serials) && Boolean(p.baseUnit);
  if (rows.every((p) => typeof p.name === "string" && whole(p))) return rows;
  return rows
    .filter((p) => typeof p.name === "string" && p.name.length > 0)
    .map((p) => (whole(p) ? p : { ...p, conversions: p.conversions ?? [], variants: p.variants ?? [], serials: p.serials ?? [], baseUnit: p.baseUnit || "piece" }));
}

export function viewOf(L: Lists, shopId: string | null): Snapshot | null {
  const shops = activeShops(L);
  const shop = (shopId ? L.shops.find((s) => s.id === shopId) : undefined) ?? shops[0] ?? L.shops[0];
  if (!shop) return null;
  if (L.shops.length <= 1) return { ...L, shop, products: wholeProducts(L.products) };
  const home = homeShopId(L);
  const mine = <T extends { shopId?: string | null }>(rows: T[]) => rows.filter((r) => rowShop(r, home) === shop.id);
  // the owner is the owner in every shop: his staff row stays visible wherever he works
  const staff = L.staff.filter((s) => rowShop(s, home) === shop.id || s.role === "owner");
  return {
    shops: L.shops, shop, staff,
    categories: mine(L.categories), products: wholeProducts(mine(L.products)), customers: mine(L.customers),
    suppliers: mine(L.suppliers), sales: mine(L.sales), saleItems: mine(L.saleItems),
    purchases: mine(L.purchases), purchaseItems: mine(L.purchaseItems), payments: mine(L.payments),
    expenses: mine(L.expenses), shifts: mine(L.shifts), audit: mine(L.audit), coupons: mine(L.coupons),
  };
}

/**
 * What the dashboard shows: one shop, several, or every open shop added up — and, with `staffId`,
 * only what one seller did (his sales and their lines, his purchases, payments, expenses, shifts).
 * Several shops become one snapshot whose shop record adds up their opening cash and bank, so the
 * capital equation is the sum of theirs. A seller's view keeps the shops' products, customers and
 * suppliers as they are (stock and debts belong to the shop, not to whoever sold).
 */
export function scopeOf(L: Lists, shopIds: string[] | null, staffId?: string | null): Snapshot | null {
  const known = (shopIds ?? []).filter((id) => L.shops.some((x) => x.id === id));
  const ids = known.length ? known : activeShops(L).map((x) => x.id);
  let snap: Snapshot | null;
  if (ids.length <= 1) snap = viewOf(L, ids[0] ?? null);
  else {
    const views = ids.map((id) => viewOf(L, id)).filter((v): v is Snapshot => Boolean(v));
    if (!views.length) return null;
    const all = <K extends Exclude<keyof Lists, "shops">>(k: K) => views.flatMap((v) => v[k] as unknown as unknown[]) as unknown as Lists[K];
    const add = (f: (x: Shop) => number) => Math.round(views.reduce((a, v) => a + (f(v.shop) || 0), 0) * 100) / 100;
    const seen = new Set<string>();
    snap = {
      shops: L.shops,
      shop: { ...views[0].shop, openingCash: add((x) => x.openingCash), bankCash: add((x) => x.bankCash) },
      // the owner's staff row is in every shop's view: once is enough
      staff: all("staff").filter((x) => (seen.has(x.id) ? false : (seen.add(x.id), true))),
      categories: all("categories"), products: all("products"), customers: all("customers"), suppliers: all("suppliers"),
      sales: all("sales"), saleItems: all("saleItems"), purchases: all("purchases"), purchaseItems: all("purchaseItems"),
      payments: all("payments"), expenses: all("expenses"), shifts: all("shifts"), audit: all("audit"), coupons: all("coupons"),
    };
  }
  if (!snap || !staffId) return snap;
  const sales = snap.sales.filter((x) => x.staffId === staffId);
  const saleIds = new Set(sales.map((x) => x.id));
  const purchases = snap.purchases.filter((x) => x.staffId === staffId);
  const purchaseIds = new Set(purchases.map((x) => x.id));
  return {
    ...snap,
    sales, saleItems: snap.saleItems.filter((x) => saleIds.has(x.saleId)),
    purchases, purchaseItems: snap.purchaseItems.filter((x) => purchaseIds.has(x.purchaseId)),
    payments: snap.payments.filter((x) => x.staffId === staffId),
    expenses: snap.expenses.filter((x) => x.staffId === staffId),
    shifts: snap.shifts.filter((x) => x.staffId === staffId),
    audit: snap.audit.filter((x) => x.staffId === staffId),
  };
}

/** The shop whose catalogue a shop uses (itself when independent). */
export function catalogSource(L: Pick<Lists, "shops">, shopId: string): string {
  const s = L.shops.find((x) => x.id === shopId);
  const src = s?.catalogOf && L.shops.some((x) => x.id === s.catalogOf) ? s.catalogOf : shopId;
  return src;
}

/** Every shop that shares a catalogue with `shopId` (including it); just [shopId] when independent. */
export function catalogGroup(L: Pick<Lists, "shops">, shopId: string): string[] {
  const src = catalogSource(L, shopId);
  const ids = L.shops.filter((s) => s.active !== false && (s.id === src || catalogSource(L, s.id) === src)).map((s) => s.id);
  if (!ids.includes(shopId)) ids.push(shopId);
  return ids;
}

/** Fields each shop keeps for itself even when the catalogue is shared. */
const OWN_PRODUCT_FIELDS = new Set(["id", "shopId", "stock", "purchasedQty", "costPrice", "serials", "expiryDate", "updatedAt", "by", "catalogKey"]);

export const catalogKeyOf = (row: { id: string; catalogKey?: string | null }) => row.catalogKey || row.id;

/** The copy of `src` for another shop of the same catalogue (keeps that shop's stock and cost). */
export function mirrorProduct(src: Product, peer: Product | undefined, peerShopId: string, categoryId: string | null, newId: () => string, at: string): Product {
  const def: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(src)) if (!OWN_PRODUCT_FIELDS.has(k)) def[k] = v;
  const variants = (src.variants ?? []).map((v) => {
    // variant stock (sizes/colours) is per shop too
    const mine = peer?.variants?.find((x) => (x.size ?? "") === (v.size ?? "") && (x.color ?? "") === (v.color ?? ""));
    return { ...v, stock: mine?.stock ?? 0 };
  });
  return {
    ...(peer ?? { stock: 0, purchasedQty: 0, costPrice: src.costPrice, serials: [], expiryDate: null }),
    ...def,
    id: peer?.id ?? newId(),
    shopId: peerShopId,
    categoryId,
    variants,
    catalogKey: catalogKeyOf(src),
    updatedAt: at,
  } as Product;
}

export function mirrorCategory(src: Category, peer: Category | undefined, peerShopId: string, newId: () => string, at: string): Category {
  return {
    ...(peer ?? {}),
    name: src.name, emoji: src.emoji, color: src.color,
    id: peer?.id ?? newId(), shopId: peerShopId, catalogKey: catalogKeyOf(src), updatedAt: at,
  } as Category;
}

/** Products that are never shared between shops (open amounts are per shop). */
export const isShareable = (p: Pick<Product, "categoryId">) => !isOpenCategory(p.categoryId);

/**
 * A backup file (Settings → export) in either format: the one-shop format ({ shop, … }) of
 * earlier versions, or the multi-shop format ({ shops, … }).
 */
export function listsFromBackup(raw: unknown): Lists | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const out = emptyLists();
  for (const k of LIST_KEYS) if (Array.isArray(o[k])) (out as unknown as Record<string, unknown[]>)[k] = o[k] as unknown[];
  if (!out.shops.length && o.shop && typeof o.shop === "object") out.shops = [o.shop as Shop];
  if (!out.shops.length || !out.shops.every((s) => s && typeof s.id === "string")) return null;
  return out;
}

/** The engine's full data, minus the `shop` a view adds (for backups and resets). */
export function toLists(s: Lists | Snapshot): Lists {
  const out = emptyLists();
  for (const k of LIST_KEYS) (out as unknown as Record<string, unknown>)[k] = (s as unknown as Record<string, unknown>)[k] ?? [];
  return out;
}
