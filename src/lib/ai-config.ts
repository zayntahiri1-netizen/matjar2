/**
 * Settings of the invoice reader, kept in the business record (stores/main → `ai`), so every
 * device of the owner and of his workers uses the same ones. Only the owner can change them.
 *
 *  appCheckKey — reCAPTCHA Enterprise site key that Firebase App Check uses to prove the requests
 *                come from this app. Firebase AI Logic (Gemini) refuses requests without it
 *                (App Check is enforced for AI Logic since November 2026). It is public by design.
 */
import { doc, getDoc, setDoc } from "firebase/firestore";
import { fb } from "@/lib/firebase";
import { currentStoreId } from "@/lib/tenancy";

export type AiConfig = { appCheckKey: string | null };

const LS_KEY = "tahiro.ai.v1";

export function cachedAiConfig(): AiConfig {
  try {
    const raw = localStorage.getItem(LS_KEY);
    const v = raw ? (JSON.parse(raw) as Partial<AiConfig>) : {};
    return { appCheckKey: typeof v.appCheckKey === "string" && v.appCheckKey ? v.appCheckKey : null };
  } catch {
    return { appCheckKey: null };
  }
}

function cache(c: AiConfig) {
  try { localStorage.setItem(LS_KEY, JSON.stringify(c)); } catch { /* ignore */ }
}

/** Reads the settings from the cloud (falls back to the copy on this device when offline). */
export async function loadAiConfig(): Promise<AiConfig> {
  try {
    const s = await getDoc(doc(fb().db, "stores", currentStoreId()));
    const ai = (s.exists() ? (s.data().ai as Partial<AiConfig> | undefined) : undefined) ?? {};
    const c = { appCheckKey: typeof ai.appCheckKey === "string" && ai.appCheckKey.trim() ? ai.appCheckKey.trim() : null };
    cache(c);
    return c;
  } catch {
    return cachedAiConfig();
  }
}

/** Owner only (the rules refuse anyone else), needs internet. */
export async function saveAiConfig(c: AiConfig): Promise<void> {
  const clean = { appCheckKey: c.appCheckKey?.trim() || null };
  await setDoc(doc(fb().db, "stores", currentStoreId()), { ai: clean }, { merge: true });
  cache(clean);
}
