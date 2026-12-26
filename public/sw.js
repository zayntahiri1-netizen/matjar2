/* Tahiro POS service worker — installable, offline-first app shell.
 * Works on Android (Play Store TWA), Huawei (AppGallery/WebView, no GMS),
 * desktop (Chrome/Edge install + Electron) and the plain website.
 * Shop data no longer goes through this origin: it syncs with Firestore
 * (firestore.googleapis.com), which this worker never intercepts, and the app
 * keeps its own offline copy in IndexedDB. */
const VERSION = "tahiro-v2.1.0";
const SHELL = `${VERSION}-shell`;
const RUNTIME = `${VERSION}-runtime`;
const IMAGES = `${VERSION}-images`;

const APP_SHELL = [
  "/",
  "/store",
  "/store/fr",
  "/store/en",
  "/subscribe",
  "/pos",
  "/inventory",
  "/ledger",
  "/purchases",
  "/sales",
  "/staff",
  "/reports",
  "/expenses",
  "/settings",
  "/audit",
  "/recall",
  "/shops",
  "/invoice",
  "/manifest.webmanifest",
  "/icon.svg",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/maskable-512.png",
  "/icons/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL).then((cache) => cache.addAll(APP_SHELL).catch(() => undefined)).then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") self.skipWaiting();
  // "CACHE_BOOTSTRAP" (sent by older app builds) needs nothing any more: data lives in IndexedDB
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;

  // Firebase Hosting reserved paths are always live
  if (sameOrigin && url.pathname.startsWith("/__/")) return;

  // the store page's videos and pictures: the browser's own cache (and video seeking) handles them
  if (sameOrigin && url.pathname.startsWith("/media/")) return;
  if (req.headers.has("range")) return;

  // immutable build assets: cache first
  if (sameOrigin && url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      caches.match(req).then((hit) =>
        hit ||
        fetch(req).then((res) => {
          const copy = res.clone();
          caches.open(RUNTIME).then((c) => c.put(req, copy));
          return res;
        }),
      ),
    );
    return;
  }

  // icons & images
  if (sameOrigin && (url.pathname.startsWith("/icons/") || url.pathname === "/icon.svg")) {
    event.respondWith(
      caches.open(IMAGES).then((cache) =>
        cache.match(req).then(
          (hit) =>
            hit ||
            fetch(req).then((res) => {
              cache.put(req, res.clone());
              return res;
            }),
        ),
      ),
    );
    return;
  }

  // web fonts (Google Fonts) — offline safe
  if (/fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) {
    event.respondWith(
      caches.open(RUNTIME).then((cache) =>
        cache.match(req).then(
          (hit) =>
            hit ||
            fetch(req)
              .then((res) => {
                cache.put(req, res.clone());
                return res;
              })
              .catch(() => new Response("", { status: 200 })),
        ),
      ),
    );
    return;
  }

  // navigations: network first, fall back to the cached app shell
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(SHELL).then((c) => c.put(req, copy));
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || caches.match("/"))),
    );
    return;
  }

  // everything else on the same origin: stale while revalidate
  if (sameOrigin) {
    event.respondWith(
      caches.match(req).then((hit) => {
        const network = fetch(req)
          .then((res) => {
            const copy = res.clone();
            caches.open(RUNTIME).then((c) => c.put(req, copy));
            return res;
          })
          .catch(() => hit);
        return hit || network;
      }),
    );
  }
});
