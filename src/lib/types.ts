import type {
  shops,
  staff,
  categories,
  products,
  customers,
  suppliers,
  sales,
  saleItems,
  purchases,
  purchaseItems,
  payments,
  expenses,
  shifts,
  auditLogs,
  Perms,
} from "@/db/schema";

/**
 * Rows as stored in Firestore. The optional fields were added with multi-shop support and
 * worker accounts; rows written before that simply do not have them.
 *
 *  shopId   every row belongs to one shop (a shop row's shopId is its own id)
 *  by       Firebase uid of the account that created the row: a worker reads only his own rows
 */
export type Shop = typeof shops.$inferSelect & {
  shopId?: string;
  /** id of its public storefront document; the first shop keeps "main" */
  publicId?: string | null;
  /** shared catalogue: the shop whose products and prices this shop uses (its stock and sales stay its own) */
  catalogOf?: string | null;
  active?: boolean;
  createdAt?: string;
};
export type Staff = typeof staff.$inferSelect & {
  /** worker sign-in account (Firebase uid) and its user name */
  uid?: string | null;
  username?: string | null;
};
export type Category = typeof categories.$inferSelect & { catalogKey?: string | null; by?: string | null };
export type Product = typeof products.$inferSelect & {
  /** same value on the copies of one product in shops that share a catalogue */
  catalogKey?: string | null;
  by?: string | null;
};
export type Customer = typeof customers.$inferSelect & { by?: string | null };
export type Supplier = typeof suppliers.$inferSelect & { by?: string | null };
export type Sale = typeof sales.$inferSelect & {
  by?: string | null;
  /** cash the customer handed over, and the change given back (paidCash is what stays in the drawer) */
  tendered?: number | null;
  change?: number | null;
  /** a return points at the sale it returns */
  returnOf?: string | null;
};
export type SaleItem = typeof saleItems.$inferSelect & {
  by?: string | null;
  /** "sold by amount": the price the customer asked for (10 MAD of dates) — the line total */
  amount?: number | null;
  /** this line's share of what the customer paid, after the invoice discount (lines add up to the total) */
  net?: number | null;
  /** a returned line points at the line it returns */
  sourceItemId?: string | null;
};
export type Purchase = typeof purchases.$inferSelect & {
  by?: string | null;
  /** number and date printed on the supplier's invoice */
  supplierRef?: string | null;
  invoiceDate?: string | null;
};
export type PurchaseItem = typeof purchaseItems.$inferSelect & { by?: string | null };
export type Payment = typeof payments.$inferSelect & {
  by?: string | null;
  /** invoice this payment came with (e.g. the part paid above a purchase invoice) */
  ref?: string | null;
};
export type Expense = typeof expenses.$inferSelect & { by?: string | null };
export type Shift = typeof shifts.$inferSelect & { by?: string | null };
export type AuditLog = typeof auditLogs.$inferSelect & { by?: string | null };

export type { Perms };

/** Everything the sync engine keeps: every shop of the owner and all their rows. */
export type Lists = {
  shops: Shop[];
  staff: Staff[];
  categories: Category[];
  products: Product[];
  customers: Customer[];
  suppliers: Supplier[];
  sales: Sale[];
  saleItems: SaleItem[];
  purchases: Purchase[];
  purchaseItems: PurchaseItem[];
  payments: Payment[];
  expenses: Expense[];
  shifts: Shift[];
  audit: AuditLog[];
};

/**
 * What the screens see: ONE shop (`shop`) with only its own rows, plus the list of all
 * shops (for the shop switcher). Built from Lists by viewOf() in lib/shops.ts.
 */
export type Snapshot = Lists & { shop: Shop };

export const ENTITIES = [
  "shops",
  "staff",
  "categories",
  "products",
  "customers",
  "suppliers",
  "sales",
  "saleItems",
  "purchases",
  "purchaseItems",
  "payments",
  "expenses",
  "shifts",
  "audit",
] as const;

export type Entity = (typeof ENTITIES)[number];

/** A single offline mutation waiting to be pushed to the cloud. */
export type SyncOp = {
  id: string;
  entity: Entity;
  action: "upsert" | "delete";
  data: Record<string, unknown>;
  at: string;
  device: string;
  /**
   * `data` holds only some fields of the row (e.g. id + stock): they are merged into the
   * document instead of replacing it. Sales send stock changes this way, so they never
   * overwrite a price the owner changed on another device in the meantime.
   */
  merge?: boolean;
};

/**
 * A worker account (one per sales worker), kept in stores/{store}/members/{uid}.
 * Written by the owner only; firebase/firestore.rules read it to decide what the worker may do.
 */
export type Member = {
  uid: string;
  shopId: string;
  staffId: string;
  username: string;
  name: string;
  role: "manager" | "cashier";
  perms: Perms;
  active: boolean;
  createdAt: string;
  updatedAt: string;
};

/** Who is using this device right now. */
export type Session =
  | { kind: "owner"; uid: string; email: string | null }
  | { kind: "worker"; uid: string; member: Member };

/** An open sale window (multi-tab POS). Persisted locally so a tab survives reloads. */
export type CartLine = {
  id: string;
  productId: string;
  name: string;
  unit: string;
  factor: number;
  displayQty: number;
  /** price of ONE display unit (6 decimals: 0.045 MAD per gram stays exact) */
  price: number;
  /** cost of one BASE unit */
  cost: number;
  discount: number;
  variant?: string | null;
  serial?: string | null;
  emoji?: string;
  /** open-amount line: never merged, always a brand-new line on Enter */
  noMerge?: boolean;
  free?: boolean;
  /** sold by amount: the customer asked for this many MAD; displayQty = amount / price */
  amount?: number | null;
};

export type SaleTab = {
  id: string;
  label: string;
  customerId: string | null;
  customerName: string | null;
  lines: CartLine[];
  discount: number;
  discountIsPct: boolean;
  note: string;
  staffId: string | null;
  openedAt: string;
  hold?: boolean;
};
