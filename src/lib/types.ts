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
} from "@/db/schema";

export type Shop = typeof shops.$inferSelect;
export type Staff = typeof staff.$inferSelect;
export type Category = typeof categories.$inferSelect;
export type Product = typeof products.$inferSelect;
export type Customer = typeof customers.$inferSelect;
export type Supplier = typeof suppliers.$inferSelect;
export type Sale = typeof sales.$inferSelect;
export type SaleItem = typeof saleItems.$inferSelect;
export type Purchase = typeof purchases.$inferSelect;
export type PurchaseItem = typeof purchaseItems.$inferSelect;
export type Payment = typeof payments.$inferSelect;
export type Expense = typeof expenses.$inferSelect;
export type Shift = typeof shifts.$inferSelect;
export type AuditLog = typeof auditLogs.$inferSelect;

export type Snapshot = {
  shop: Shop;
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
};

/** An open sale window (multi-tab POS). Persisted locally so a tab survives reloads. */
export type CartLine = {
  id: string;
  productId: string;
  name: string;
  unit: string;
  factor: number;
  displayQty: number;
  price: number;
  cost: number;
  discount: number;
  variant?: string | null;
  serial?: string | null;
  emoji?: string;
  /** open-amount line: never merged, always a brand-new line on Enter */
  noMerge?: boolean;
  free?: boolean;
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
