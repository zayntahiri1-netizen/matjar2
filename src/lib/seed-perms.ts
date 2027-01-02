import type { Perms } from "@/db/schema";

/** Permission presets: the owner can do everything; a manager everything but deleting; a cashier sells. */
export const OWNER_PERMS: Perms = {
  seeCost: true, seeProfit: true, canDiscount: true, canDelete: true, canRefund: true,
  canManageStock: true, canManageDebt: true, canPurchase: true, canExpense: true, canDeletePurchases: true,
};
export const MANAGER_PERMS: Perms = { ...OWNER_PERMS, canDelete: false, canDeletePurchases: false };
export const CASHIER_PERMS: Perms = {
  seeCost: false, seeProfit: false, canDiscount: true, canDelete: false, canRefund: true,
  canManageStock: false, canManageDebt: false, canPurchase: false, canExpense: false, canDeletePurchases: false,
};
