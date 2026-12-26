/**
 * A refusal the app understands: a code (the same words as Firebase's callable functions) and one
 * word (src/lib/paypal.ts → payErrorKey shows the matching message).
 */
export class BillingError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "BillingError";
    this.code = code;
  }
}

const STATUS = {
  "invalid-argument": 400,
  "failed-precondition": 400,
  unauthenticated: 401,
  "permission-denied": 403,
  "not-found": 404,
  unavailable: 503,
  internal: 500,
};

export const httpStatus = (code) => STATUS[code] ?? 500;
