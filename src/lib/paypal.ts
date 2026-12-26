/**
 * PayPal's buttons on the payment page (JavaScript SDK v5: one "PayPal" button and one
 * "Debit or Credit Card" button where PayPal offers it to the buyer). The order is created and
 * captured by the payment server (lib/billing-api.ts): the page never decides an amount.
 */

type ButtonsOptions = {
  style?: Record<string, unknown>;
  createOrder: (data: { paymentSource?: string }) => Promise<string>;
  onApprove: (data: { orderID: string }) => Promise<void>;
  onCancel?: () => void;
  onError?: (err: unknown) => void;
};
type PayPalButtons = { render: (el: HTMLElement) => Promise<void>; close: () => Promise<void>; isEligible: () => boolean };
export type PayPalNamespace = { Buttons: (o: ButtonsOptions) => PayPalButtons };

declare global {
  interface Window {
    paypal?: PayPalNamespace;
  }
}

let loading: Promise<PayPalNamespace> | null = null;
let loadedKey = "";

/** Loads https://www.paypal.com/sdk/js once for this client id and currency. */
export function loadPayPal(clientId: string, currency: string): Promise<PayPalNamespace> {
  const key = `${clientId}|${currency}`;
  if (loading && loadedKey === key) return loading;
  loadedKey = key;
  loading = new Promise<PayPalNamespace>((resolve, reject) => {
    const old = document.getElementById("paypal-sdk");
    if (old) old.remove();
    const s = document.createElement("script");
    s.id = "paypal-sdk";
    const q = new URLSearchParams({
      "client-id": clientId,
      currency,
      intent: "capture",
      components: "buttons",
      "disable-funding": "paylater,venmo,credit",
    });
    s.src = `https://www.paypal.com/sdk/js?${q.toString()}`;
    s.async = true;
    s.onload = () => (window.paypal ? resolve(window.paypal) : reject(new Error("paypal-missing")));
    s.onerror = () => { loading = null; reject(new Error("paypal-blocked")); };
    document.head.appendChild(s);
  });
  return loading;
}

/** Puts the buttons in `el`; returns a function that removes them. */
export async function renderPayPalButtons(
  el: HTMLElement,
  opts: {
    clientId: string;
    currency: string;
    createOrder: (source: string) => Promise<string>;
    onApprove: (orderId: string) => Promise<void>;
    onCancel?: () => void;
    onError: (err: unknown) => void;
  },
): Promise<() => void> {
  const paypal = await loadPayPal(opts.clientId, opts.currency);
  const buttons = paypal.Buttons({
    style: { layout: "vertical", shape: "pill", height: 48, label: "pay", tagline: false },
    createOrder: (data) => opts.createOrder(data?.paymentSource ?? "paypal"),
    onApprove: (data) => opts.onApprove(data.orderID),
    onCancel: opts.onCancel,
    onError: opts.onError,
  });
  el.innerHTML = "";
  await buttons.render(el);
  return () => { void buttons.close().catch(() => undefined); };
}

/** The server's answer of a failed call → dictionary key (dict-billing.ts). */
export function payErrorKey(e: unknown): string {
  const msg = typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : String(e ?? "");
  // the server's HttpsError message is exactly one of these words
  for (const k of ["declined", "pending", "mismatch", "not-ready", "link-expired", "free", "blocked", "no-account", "sign-in", "owner-only", "not-approved", "paypal-blocked"]) {
    if (msg === k) return `sub.err.${k}`;
  }
  const code = typeof e === "object" && e && "code" in e ? String((e as { code: unknown }).code) : "";
  if (code.includes("unavailable") || code.includes("deadline") || code.includes("internal")) return "sub.err.unavailable";
  if (code.includes("not-found")) return "sub.err.notReadyServer";
  return "sub.err.generic";
}
