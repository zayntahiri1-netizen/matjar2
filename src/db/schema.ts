import { pgTable, text, doublePrecision, boolean, jsonb, index } from "drizzle-orm/pg-core";

/**
 * Tahiro POS — Retail Operating System
 * Every row carries a client-generated text id (uuid) + an ISO `updatedAt`
 * so the offline-first sync engine can merge deterministically across
 * phone / tablet / web / desktop using Last-Write-Wins on timestamps.
 */

/**
 * A selling/buying unit of a product: `factor` base units in one of it (1 box = 5 kg).
 * `price` is that unit's own selling price when it is not simply factor × base price
 * (a 5 kg box of dates for 145 while 1 kg costs 45); `wholesale` likewise.
 */
export type UnitConversion = { unit: string; factor: number; barcode?: string; price?: number; wholesale?: number };
export type Variant = { size?: string; color?: string; sku?: string; stock?: number };
export type Perms = {
  seeCost: boolean;
  seeProfit: boolean;
  canDiscount: boolean;
  canDelete: boolean;
  canRefund: boolean;
  canManageStock: boolean;
  canManageDebt: boolean;
  /** receive goods from suppliers (purchases) and pay suppliers */
  canPurchase?: boolean;
  /** record shop expenses */
  canExpense?: boolean;
  /** delete the purchases he recorded himself (with "purchases"): their goods leave the stock again */
  canDeletePurchases?: boolean;
};

export const shops = pgTable("shops", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  type: text("type").notNull().default("grocery"), // grocery|clothing|perfume|electronics|hardware
  locale: text("locale").notNull().default("ar"),
  currency: text("currency").notNull().default("MAD"),
  secondaryCurrency: text("secondary_currency").$type<string | null>(),
  fxRate: doublePrecision("fx_rate").notNull().default(1),
  taxEnabled: boolean("tax_enabled").notNull().default(false),
  taxRate: doublePrecision("tax_rate").notNull().default(0),
  printWidth: text("print_width").notNull().default("80"), // 58 | 80 | share
  receiptFooter: text("receipt_footer").$type<string | null>(),
  receiptHeader: text("receipt_header").$type<string | null>(),
  address: text("address").$type<string | null>(),
  phone: text("phone").$type<string | null>(),
  openingCash: doublePrecision("opening_cash").notNull().default(0),
  bankCash: doublePrecision("bank_cash").notNull().default(0),
  debtSafetyRatio: doublePrecision("debt_safety_ratio").notNull().default(35),
  defaultMargin: doublePrecision("default_margin").notNull().default(15),
  numberingLatin: boolean("numbering_latin").notNull().default(true),
  updatedAt: text("updated_at").notNull(),
});

export const staff = pgTable(
  "staff",
  {
    id: text("id").primaryKey(),
    shopId: text("shop_id").notNull(),
    name: text("name").notNull(),
    pin: text("pin").notNull().default("0000"),
    role: text("role").notNull().default("cashier"), // owner|manager|cashier
    color: text("color").notNull().default("#0ea5a4"),
    emoji: text("emoji").$type<string | null>(),
    active: boolean("active").notNull().default(true),
    commissionPct: doublePrecision("commission_pct").notNull().default(0),
    perms: jsonb("perms").$type<Perms>().notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [index("staff_shop_idx").on(t.shopId)],
);

export const categories = pgTable(
  "categories",
  {
    id: text("id").primaryKey(),
    shopId: text("shop_id").notNull(),
    name: text("name").notNull(),
    emoji: text("emoji").notNull().default("📦"),
    color: text("color").notNull().default("#0ea5a4"),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [index("cat_shop_idx").on(t.shopId)],
);

export const products = pgTable(
  "products",
  {
    id: text("id").primaryKey(),
    shopId: text("shop_id").notNull(),
    name: text("name").notNull(),
    code: text("code").$type<string | null>(),
    barcode: text("barcode").$type<string | null>(),
    sku: text("sku").$type<string | null>(),
    categoryId: text("category_id").$type<string | null>(),
    baseUnit: text("base_unit").notNull().default("piece"),
    conversions: jsonb("conversions").$type<UnitConversion[]>().notNull().default([]),
    stock: doublePrecision("stock").notNull().default(0), // always in base unit
    purchasedQty: doublePrecision("purchased_qty").notNull().default(0),
    costPrice: doublePrecision("cost_price").notNull().default(0), // per base unit
    sellPrice: doublePrecision("sell_price").notNull().default(0),
    wholesalePrice: doublePrecision("wholesale_price").notNull().default(0),
    minStock: doublePrecision("min_stock").notNull().default(5),
    trackExpiry: boolean("track_expiry").notNull().default(false),
    expiryDate: text("expiry_date").$type<string | null>(),
    trackSerial: boolean("track_serial").notNull().default(false),
    serials: jsonb("serials").$type<{ serial: string; warrantyMonths: number; sold: boolean }[]>()
      .notNull()
      .default([]),
    variants: jsonb("variants").$type<Variant[]>().notNull().default([]),
    emoji: text("emoji").notNull().default("📦"),
    color: text("color").notNull().default("#0ea5a4"),
    active: boolean("active").notNull().default(true),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [index("prod_shop_idx").on(t.shopId)],
);

export const customers = pgTable(
  "customers",
  {
    id: text("id").primaryKey(),
    shopId: text("shop_id").notNull(),
    name: text("name").notNull(),
    code: text("code").$type<string | null>(),
    phone: text("phone").$type<string | null>(),
    creditLimit: doublePrecision("credit_limit").notNull().default(0),
    balance: doublePrecision("balance").notNull().default(0), // positive = they owe us
    note: text("note").$type<string | null>(),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [index("cust_shop_idx").on(t.shopId)],
);

export const suppliers = pgTable(
  "suppliers",
  {
    id: text("id").primaryKey(),
    shopId: text("shop_id").notNull(),
    name: text("name").notNull(),
    code: text("code").$type<string | null>(),
    phone: text("phone").$type<string | null>(),
    balance: doublePrecision("balance").notNull().default(0), // positive = we owe them
    note: text("note").$type<string | null>(),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [index("supp_shop_idx").on(t.shopId)],
);

export const sales = pgTable(
  "sales",
  {
    id: text("id").primaryKey(),
    shopId: text("shop_id").notNull(),
    ref: text("ref").notNull(),
    customerId: text("customer_id").$type<string | null>(),
    customerName: text("customer_name").$type<string | null>(),
    staffId: text("staff_id").$type<string | null>(),
    staffName: text("staff_name").$type<string | null>(),
    subtotal: doublePrecision("subtotal").notNull().default(0),
    discount: doublePrecision("discount").notNull().default(0),
    tax: doublePrecision("tax").notNull().default(0),
    total: doublePrecision("total").notNull().default(0),
    paidCash: doublePrecision("paid_cash").notNull().default(0),
    paidCard: doublePrecision("paid_card").notNull().default(0),
    paidCredit: doublePrecision("paid_credit").notNull().default(0),
    currency: text("currency").notNull().default("MAD"),
    status: text("status").notNull().default("paid"), // paid|partial|credit|void
    note: text("note").$type<string | null>(),
    device: text("device").$type<string | null>(),
    tabLabel: text("tab_label").$type<string | null>(),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [index("sale_shop_idx").on(t.shopId), index("sale_date_idx").on(t.createdAt)],
);

export const saleItems = pgTable(
  "sale_items",
  {
    id: text("id").primaryKey(),
    shopId: text("shop_id").notNull(),
    saleId: text("sale_id").notNull(),
    productId: text("product_id").notNull(),
    name: text("name").notNull(),
    qty: doublePrecision("qty").notNull().default(0), // in base unit
    displayQty: doublePrecision("display_qty").notNull().default(0),
    unit: text("unit").notNull().default("piece"),
    factor: doublePrecision("factor").notNull().default(1),
    price: doublePrecision("price").notNull().default(0), // per display unit
    cost: doublePrecision("cost").notNull().default(0),
    discount: doublePrecision("discount").notNull().default(0),
    total: doublePrecision("total").notNull().default(0),
    variant: text("variant").$type<string | null>(),
    serial: text("serial").$type<string | null>(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [index("sitem_sale_idx").on(t.saleId)],
);

export const purchases = pgTable(
  "purchases",
  {
    id: text("id").primaryKey(),
    shopId: text("shop_id").notNull(),
    ref: text("ref").notNull(),
    supplierId: text("supplier_id").$type<string | null>(),
    supplierName: text("supplier_name").$type<string | null>(),
    staffId: text("staff_id").$type<string | null>(),
    staffName: text("staff_name").$type<string | null>(),
    subtotal: doublePrecision("subtotal").notNull().default(0),
    discount: doublePrecision("discount").notNull().default(0),
    total: doublePrecision("total").notNull().default(0),
    paidCash: doublePrecision("paid_cash").notNull().default(0),
    paidBank: doublePrecision("paid_bank").notNull().default(0),
    paidCredit: doublePrecision("paid_credit").notNull().default(0),
    status: text("status").notNull().default("paid"),
    note: text("note").$type<string | null>(),
    device: text("device").$type<string | null>(),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [index("pur_shop_idx").on(t.shopId)],
);

export const purchaseItems = pgTable(
  "purchase_items",
  {
    id: text("id").primaryKey(),
    shopId: text("shop_id").notNull(),
    purchaseId: text("purchase_id").notNull(),
    productId: text("product_id").notNull(),
    name: text("name").notNull(),
    qty: doublePrecision("qty").notNull().default(0),
    displayQty: doublePrecision("display_qty").notNull().default(0),
    unit: text("unit").notNull().default("piece"),
    factor: doublePrecision("factor").notNull().default(1),
    price: doublePrecision("price").notNull().default(0),
    total: doublePrecision("total").notNull().default(0),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [index("pitem_pur_idx").on(t.purchaseId)],
);

export const payments = pgTable(
  "payments",
  {
    id: text("id").primaryKey(),
    shopId: text("shop_id").notNull(),
    partyType: text("party_type").notNull(), // customer|supplier
    partyId: text("party_id").notNull(),
    partyName: text("party_name").notNull(),
    direction: text("direction").notNull(), // in|out
    amount: doublePrecision("amount").notNull().default(0),
    method: text("method").notNull().default("cash"), // cash|bank|outside
    staffId: text("staff_id").$type<string | null>(),
    staffName: text("staff_name").$type<string | null>(),
    note: text("note").$type<string | null>(),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [index("pay_shop_idx").on(t.shopId)],
);

export const expenses = pgTable(
  "expenses",
  {
    id: text("id").primaryKey(),
    shopId: text("shop_id").notNull(),
    category: text("category").notNull().default("other"),
    amount: doublePrecision("amount").notNull().default(0),
    method: text("method").notNull().default("cash"),
    staffId: text("staff_id").$type<string | null>(),
    note: text("note").$type<string | null>(),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [index("exp_shop_idx").on(t.shopId)],
);

export const shifts = pgTable(
  "shifts",
  {
    id: text("id").primaryKey(),
    shopId: text("shop_id").notNull(),
    staffId: text("staff_id").notNull(),
    staffName: text("staff_name").notNull(),
    openedAt: text("opened_at").notNull(),
    closedAt: text("closed_at").$type<string | null>(),
    openingCash: doublePrecision("opening_cash").notNull().default(0),
    expectedCash: doublePrecision("expected_cash").notNull().default(0),
    actualCash: doublePrecision("actual_cash").$type<number | null>(),
    variance: doublePrecision("variance").$type<number | null>(),
    invoices: doublePrecision("invoices").notNull().default(0),
    note: text("note").$type<string | null>(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [index("shift_shop_idx").on(t.shopId)],
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: text("id").primaryKey(),
    shopId: text("shop_id").notNull(),
    staffId: text("staff_id").$type<string | null>(),
    staffName: text("staff_name").$type<string | null>(),
    action: text("action").notNull(), // create|update|delete|void|login|sync
    entity: text("entity").notNull(),
    entityId: text("entity_id").$type<string | null>(),
    summary: text("summary").$type<string | null>(),
    device: text("device").$type<string | null>(),
    at: text("at").notNull(),
  },
  (t) => [index("audit_shop_idx").on(t.shopId)],
);

export const allTables = {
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
};
