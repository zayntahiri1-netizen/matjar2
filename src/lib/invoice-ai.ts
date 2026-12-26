/**
 * Reads an invoice photo with Gemini through Firebase AI Logic (Gemini Developer API, free tier
 * on the Spark plan). The photo is sent to Google for this one request; the answer is a JSON
 * description of the invoice that the owner reviews before anything is saved.
 *
 * One-time set-up in the Firebase console (docs/DEPLOY.md, "قراءة الفواتير"):
 *  1. AI Services → AI Logic → Get started → Gemini Developer API
 *  2. a reCAPTCHA Enterprise key (Google Cloud console) registered in Security → App Check
 *  3. that key pasted in the app: Settings → Invoice reading
 */
import { fb } from "@/lib/firebase";
import { normalizeScan, type ScannedInvoice } from "@/lib/invoice";

/** Billing-free, image-capable models listed by Firebase AI Logic (Dec 2026); the second is the fallback. */
export const AI_MODELS = ["gemini-3.8-flash", "gemini-3.5-flash-lite"] as const;

export type AiErrorKind = "setup" | "appcheck" | "quota" | "offline" | "unreadable" | "other";
export class InvoiceAiError extends Error {
  constructor(public kind: AiErrorKind, message: string) {
    super(message);
  }
}

let appCheckKey: string | null = null;

/** App Check proves to AI Logic that the request comes from this app (once per page load). */
async function startAppCheck(key: string) {
  if (appCheckKey) {
    if (appCheckKey !== key) throw new InvoiceAiError("appcheck", "reload the app to use the new key");
    return;
  }
  const { initializeAppCheck, ReCaptchaEnterpriseProvider } = await import("firebase/app-check");
  initializeAppCheck(fb().app, { provider: new ReCaptchaEnterpriseProvider(key), isTokenAutoRefreshEnabled: true });
  appCheckKey = key;
}

const PROMPT = `You read a supplier's invoice or delivery note for a retail shop in Morocco (French, Arabic or Spanish).
Return ONLY the JSON described by the schema:
- supplier: the company that issued the invoice (not the customer)
- invoiceNo: the invoice number as printed; date: the invoice date as YYYY-MM-DD
- currency: ISO code (MAD when it says DH, Dhs, درهم)
- lines: one entry per product line, in order. name = the product designation as printed (keep the language).
  qty = quantity, unit = unit as printed (kg, g, l, piece, box, carton, pack…) or empty,
  unitPrice = price of ONE unit, total = line amount. Use the numbers printed on the invoice.
  If the line amounts are before VAT (HT) and the invoice adds VAT, keep the printed line amounts.
- discount: invoice-level discount amount if any, else 0
- subtotal: the total before VAT (Total HT) if printed; tax: the VAT amount added (TVA), else 0
- total: the amount to pay (TTC / net à payer)
Never invent lines or numbers that are not on the invoice. Skip subtotal, VAT and total rows in lines.`;

async function toBase64(b: Blob): Promise<string> {
  const buf = new Uint8Array(await b.arrayBuffer());
  let s = "";
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}

function kindOf(e: unknown): AiErrorKind {
  const code = typeof e === "object" && e && "code" in e ? String((e as { code: unknown }).code) : "";
  const status = (e as { customErrorData?: { status?: number } })?.customErrorData?.status;
  const msg = String((e as { message?: unknown })?.message ?? e);
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "offline";
  if (code.includes("api-not-enabled") || /not been used|is disabled|API_NOT_ENABLED|SERVICE_DISABLED/i.test(msg)) return "setup";
  if (code.includes("appCheck") || /app ?check|attestation|unverified/i.test(msg) || status === 401) return "appcheck";
  if (status === 403) return /app ?check/i.test(msg) ? "appcheck" : "setup";
  if (status === 429 || /quota|exhausted|rate/i.test(msg)) return "quota";
  if (code.includes("fetch-error") && !status) return "offline";
  return "other";
}

/** Reads the invoice. `key` = the reCAPTCHA Enterprise key from Settings (App Check). */
export async function readInvoiceAI(image: Blob, key: string | null): Promise<ScannedInvoice> {
  if (!key) throw new InvoiceAiError("appcheck", "no App Check key in Settings");
  await startAppCheck(key);
  const { getAI, getGenerativeModel, GoogleAIBackend, Schema } = await import("firebase/ai");
  const ai = getAI(fb().app, { backend: new GoogleAIBackend() });
  const line = Schema.object({
    properties: {
      name: Schema.string(), qty: Schema.number(), unit: Schema.string(), unitPrice: Schema.number(), total: Schema.number(), code: Schema.string(),
    },
    optionalProperties: ["unit", "code"],
  });
  const schema = Schema.object({
    properties: {
      supplier: Schema.string(), invoiceNo: Schema.string(), date: Schema.string(), currency: Schema.string(),
      lines: Schema.array({ items: line }), discount: Schema.number(), subtotal: Schema.number(), tax: Schema.number(), total: Schema.number(),
    },
    optionalProperties: ["supplier", "invoiceNo", "date", "currency", "discount", "subtotal", "tax", "total"],
  });
  const data = await toBase64(image);
  let last: unknown = null;
  for (const model of AI_MODELS) {
    try {
      const m = getGenerativeModel(ai, { model, generationConfig: { responseMimeType: "application/json", responseSchema: schema, temperature: 0 } });
      const res = await m.generateContent([{ type: "text", text: PROMPT }, { type: "inlineData", inlineData: { mimeType: image.type || "image/jpeg", data } }]);
      const text = res.response.text();
      let parsed: unknown;
      try { parsed = JSON.parse(text); } catch { throw new InvoiceAiError("unreadable", "the answer is not JSON"); }
      const inv = normalizeScan(parsed);
      if (!inv.lines.length) throw new InvoiceAiError("unreadable", "no lines found");
      return inv;
    } catch (e) {
      last = e;
      if (e instanceof InvoiceAiError) throw e;
      const k = kindOf(e);
      // a model that is not available (or busy) for this project: try the next one
      const status = (e as { customErrorData?: { status?: number } })?.customErrorData?.status;
      if (k === "quota" || status === 404 || status === 400 || status === 503) continue;
      throw new InvoiceAiError(k, String((e as { message?: unknown })?.message ?? e));
    }
  }
  throw new InvoiceAiError(kindOf(last), String((last as { message?: unknown })?.message ?? last));
}
