/**
 * Firebase project matjar1-a6721 — one database for every target:
 *   website (this app) · Android app · desktop program · public storefront.
 * These keys are public by design (they identify the project); access to the
 * shop's data is decided by firebase/firestore.rules, not by hiding them.
 */
import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import { getAuth, type Auth } from "firebase/auth";
import { initializeFirestore, memoryLocalCache, type Firestore } from "firebase/firestore";

/** Web app "الموقع — بيانات المتجر الخاصة" (admin site, also loaded by the Android and desktop wrappers). */
export const firebaseConfig = {
  apiKey: "AIzaSyDfUVCOnGpYD1JwQdGAMEfVEGk7yckU2mE",
  authDomain: "matjar1-a6721.firebaseapp.com",
  projectId: "matjar1-a6721",
  storageBucket: "matjar1-a6721.firebasestorage.app",
  messagingSenderId: "36320003091",
  appId: "1:36320003091:web:678dbb31544182f313ebe6",
  measurementId: "G-TGJ0TQBFKC",
};

/** The shop's documents live under stores/{STORE_ID}/…, its public catalogue under storefront/{STORE_ID}. */
export const STORE_ID = "main";

/** Hosting sites (see firebase.json / .firebaserc). */
export const ADMIN_URL = "https://matjar1-a6721.web.app";
export const STOREFRONT_URL = "https://matjar1-a6721-store.web.app";

type Fb = { app: FirebaseApp; auth: Auth; db: Firestore };
let cached: Fb | null = null;

/** Lazily started so static pre-rendering never opens a connection. */
export function fb(): Fb {
  if (cached) return cached;
  const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
  const auth = getAuth(app);
  // The app keeps its own offline copy (IndexedDB) and journal, so Firestore only needs memory.
  const db = initializeFirestore(app, { localCache: memoryLocalCache(), ignoreUndefinedProperties: true });
  cached = { app, auth, db };
  if (typeof window !== "undefined") void startAnalytics(app);
  return cached;
}

async function startAnalytics(app: FirebaseApp) {
  try {
    const { isSupported, getAnalytics } = await import("firebase/analytics");
    if (await isSupported()) getAnalytics(app);
  } catch {
    /* analytics is optional (blocked by an ad-blocker, unsupported WebView…) */
  }
}
