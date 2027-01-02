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
  /** printed under the shop name ("فاتورة بيع"); none when empty */
  receiptTitle?: string | null;
  /** offers printed in a box on every invoice (one per line) */
  receiptOffers?: string | null;
  /** next-visit discounts printed on invoices (kept invoice = discount next time) */
  coupons?: CouponRule | null;
  /** how thick and how big the invoice text prints (Settings → Invoice); bold and medium when not set */
  receiptWeight?: ReceiptWeight | null;
  receiptSize?: ReceiptSize | null;
  /** print "Seller: …" on invoices (on when not set) */
  receiptSeller?: boolean | null;
};
export type ReceiptWeight = "normal" | "bold" | "heavy";
export type ReceiptSize = "s" | "m" | "l";

/**
 * One level of the next-visit discount: an invoice that reaches `minSpend` prints a coupon
 * worth `value` % (at most `maxDiscount`) or `value` dirhams off a later purchase of at least
 * `minNext`. Several levels give several discounts: the invoice prints the highest one it reached.
 */
export type CouponTier = {
  minSpend: number;
  kind: "pct" | "amount";
  value: number;
  /** a percentage never takes more than this (0 / null: no limit) */
  maxDiscount?: number | null;
  /** the later purchase must reach this amount (0: any purchase) */
  minNext?: number | null;
};
export type CouponRule = {
  enabled: boolean;
  tiers: CouponTier[];
  /** valid this many days after the invoice (the last day included) */
  days: number;
  /** an invoice that used a coupon earns a new one too */
  chain?: boolean;
};

/**
 * A next-visit discount printed on an invoice. Shown again (its code or barcode), it takes its
 * discount off ONE later sale of the same shop, before its last day. Every seller of the shop
 * can see and use it; the invoice that earned it, voided or returned below its level, cancels it.
 */
export type Coupon = {
  id: string;
  shopId: string;
  /** printed code: CP-K7Q39P */
  code: string;
  /** the invoice that earned it */
  saleId: string;
  invoiceNo: string;
  kind: "pct" | "amount";
  value: number;
  maxDiscount: number | null;
  minNext: number;
  /** the level reached (the invoice total it needed) */
  earnedOn: number;
  /** last valid day, YYYY-MM-DD (local date of the shop) */
  expiresOn: string;
  customerId: string | null;
  customerName: string | null;
  /** the later sale that used it */
  usedBy: string | null;
  usedInvoice: string | null;
  usedAt: string | null;
  usedByUid: string | null;
  /** cancelled: its invoice was voided, or returned below its level */
  voided: boolean;
  by?: string | null;
  createdAt: string;
  updatedAt: string;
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
  /** the next-visit coupon this sale used (its discount is `discount`) */
  couponId?: string | null;
  couponCode?: string | null;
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
  /** the department (category) of what was bought, "mixed" when its lines are in several (null: older invoices) */
  categoryId?: string | null;
};
export type PurchaseItem = typeof purchaseItems.$inferSelect & {
  by?: string | null;
  /** the department this line was bought for (older lines: their product's department) */
  categoryId?: string | null;
};
/** Purchase.categoryId of an invoice whose lines are in several departments. */
export const MIXED_DEPARTMENTS = "mixed";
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
  coupons: Coupon[];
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
  "coupons",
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
  /**
   * sold by amount: the customer asked for this many MAD; displayQty = amount / price.
   * Purchases: the money paid for the line (by amount, or a typed line total) — the line is worth exactly it.
   */
  amount?: number | null;
  /** purchases: the line was entered as an amount of money (100 MAD of dates at 32/kg = 3.125 kg) */
  byAmount?: boolean;
  /**
   * purchases: the department this line goes to. Unset = its product's own department. A catalogue
   * product given another department here moves to it; an open item keeps its place (only the line says).
   */
  categoryId?: string | null;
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
  /** a next-visit coupon applied to this sale (it replaces the manual discount) */
  couponId?: string | null;
};
