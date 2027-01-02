/**
 * Gemini through Firebase AI Logic (Gemini Developer API, free tier on the Spark plan), shared by
 * every AI tool of the app: the invoice reader, the smart line, the assistant, the writers…
 *
 * Set up once (docs/DEPLOY.md, "قراءة الفواتير"): AI Logic → Gemini Developer API, a reCAPTCHA
 * Enterprise key registered in App Check, and that key pasted in Settings → Invoice reading.
 * App Check starts once per page load; the models are tried in order; errors are sorted into kinds
 * that the screens explain in words (set-up, App Check, quota, offline).
 */
import { fb } from "@/lib/firebase";
import { cachedAiConfig, loadAiConfig } from "@/lib/ai-config";

/** Billing-free, image-capable models listed by Firebase AI Logic (Dec 2026); the second is the fallback. */
export const AI_MODELS = ["gemini-3.8-flash", "gemini-3.5-flash-lite"] as const;

export type AiErrorKind = "setup" | "appcheck" | "quota" | "offline" | "unreadable" | "other";
export class AiError extends Error {
  constructor(public kind: AiErrorKind, message: string) {
    super(message);
  }
}

let appCheckKey: string | null = null;

/** App Check proves to AI Logic that the request comes from this app (once per page load). */
export async function startAppCheck(key: string) {
  if (appCheckKey) {
    if (appCheckKey !== key) throw new AiError("appcheck", "reload the app to use the new key");
    return;
  }
  const { initializeAppCheck, ReCaptchaEnterpriseProvider } = await import("firebase/app-check");
  initializeAppCheck(fb().app, { provider: new ReCaptchaEnterpriseProvider(key), isTokenAutoRefreshEnabled: true });
  appCheckKey = key;
}

export function kindOf(e: unknown): AiErrorKind {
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

/** The store's App Check key: the copy on this device first, then the cloud. */
export async function aiKey(): Promise<string | null> {
  const c = cachedAiConfig();
  if (c.appCheckKey) return c.appCheckKey;
  return (await loadAiConfig()).appCheckKey;
}

/** True when this device knows the key (the AI tools can be tried). */
export const aiConfigured = () => Boolean(cachedAiConfig().appCheckKey);

export async function toBase64(b: Blob): Promise<string> {
  const buf = new Uint8Array(await b.arrayBuffer());
  let s = "";
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}

export type ChatTurn = { role: "user" | "model"; text: string };
export type SchemaApi = typeof import("firebase/ai").Schema;

type Ask = {
  prompt: string;
  /** earlier turns of a conversation, oldest first */
  history?: ChatTurn[];
  images?: Blob[];
  /** builds the JSON schema of the answer; without it the answer is text */
  schema?: (S: SchemaApi) => unknown;
  temperature?: number;
  system?: string;
};

async function run(a: Ask): Promise<string> {
  const key = await aiKey();
  if (!key) throw new AiError("appcheck", "no App Check key in Settings");
  await startAppCheck(key);
  const { getAI, getGenerativeModel, GoogleAIBackend, Schema } = await import("firebase/ai");
  const ai = getAI(fb().app, { backend: new GoogleAIBackend() });
  const parts: Array<{ type: "text"; text: string } | { type: "inlineData"; inlineData: { mimeType: string; data: string } }> = [{ type: "text", text: a.prompt }];
  for (const img of a.images ?? []) parts.push({ type: "inlineData", inlineData: { mimeType: img.type || "image/jpeg", data: await toBase64(img) } });
  const contents = [
    ...(a.history ?? []).map((h) => ({ role: h.role, parts: [{ type: "text" as const, text: h.text }] })),
    { role: "user" as const, parts },
  ];
  const generationConfig = {
    temperature: a.temperature ?? 0.2,
    ...(a.schema ? { responseMimeType: "application/json", responseSchema: a.schema(Schema) } : {}),
  };
  let last: unknown = null;
  for (const model of AI_MODELS) {
    try {
      const m = getGenerativeModel(ai, { model, generationConfig, ...(a.system ? { systemInstruction: a.system } : {}) } as Parameters<typeof getGenerativeModel>[1]);
      const res = await m.generateContent({ contents } as Parameters<typeof m.generateContent>[0]);
      const text = res.response.text();
      if (!text.trim()) throw new AiError("unreadable", "empty answer");
      return text;
    } catch (e) {
      last = e;
      if (e instanceof AiError) throw e;
      const k = kindOf(e);
      // a model that is not available (or busy) for this project: try the next one
      const status = (e as { customErrorData?: { status?: number } })?.customErrorData?.status;
      if (k === "quota" || status === 404 || status === 400 || status === 503) continue;
      throw new AiError(k, String((e as { message?: unknown })?.message ?? e));
    }
  }
  throw new AiError(kindOf(last), String((last as { message?: unknown })?.message ?? last));
}

/** A written answer. */
export const askText = (a: Omit<Ask, "schema">) => run(a);

/** An answer in the JSON shape of `schema`. */
export async function askJson<T>(a: Ask & { schema: (S: SchemaApi) => unknown }): Promise<T> {
  const text = await run({ temperature: 0, ...a });
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new AiError("unreadable", "the answer is not JSON");
  }
}
