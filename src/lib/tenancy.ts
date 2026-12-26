/**
 * Which store this device works in.
 *
 * Every subscriber (a shop owner who signed up) has his own private store in the cloud:
 *   stores/{storeId}/…   storeId = the owner's account id (uid)
 * The platform owner's store keeps the id "main" (it was the only store before subscriptions).
 *
 * Workers sign in with a user name, a password and their store's short code (6 letters/digits,
 * "main" for the platform owner's store): the code is part of their sign-in address
 * (ali.k7q39p@staff.…), so two shops may both have a worker called "ali".
 *
 * This module only holds the choice (no Firebase here): lib/tenant.tsx decides it at sign-in.
 */

export const MAIN_STORE = "main";

let current = { storeId: MAIN_STORE, code: MAIN_STORE };

export function setCurrentStore(storeId: string, code: string): void {
  current = { storeId, code };
}
export const currentStoreId = (): string => current.storeId;
export const currentStoreCode = (): string => current.code;

/** Storefront document id of the first shop: "main" in the platform owner's store, the store code elsewhere. */
export const homePublicId = (): string => (current.storeId === MAIN_STORE ? MAIN_STORE : current.code);

/** No 0/o, 1/l/i: easy to read out and to type. */
export const STORE_CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
export const STORE_CODE_LENGTH = 6;

export function newStoreCode(rnd: () => number = Math.random): string {
  let s = "";
  for (let i = 0; i < STORE_CODE_LENGTH; i++) s += STORE_CODE_ALPHABET[Math.floor(rnd() * STORE_CODE_ALPHABET.length) % STORE_CODE_ALPHABET.length];
  return s;
}

/** What a worker types → the code: lower case, no spaces or dashes. */
export const normalizeStoreCode = (raw: string): string => (raw || "").trim().toLowerCase().replace(/[\s_-]+/g, "");

/** A code the sign-in accepts: "main", or 6 letters/digits. */
export const isStoreCode = (code: string): boolean => code === MAIN_STORE || new RegExp(`^[a-z0-9]{${STORE_CODE_LENGTH}}$`).test(code);
