/**
 * Who is calling: the app sends the signed-in account's Firebase ID token, and this checks it the way
 * Firebase's own servers do — Google's signature (RS256, public keys of securetoken), this project,
 * not expired. Web Crypto only (no package), so it runs in Deno and in Node alike.
 */

export const GOOGLE_KEYS = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const SKEW = 60; // seconds of clock difference allowed

const b64url = (s) => {
  const t = String(s).replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(t + "===".slice((t.length + 3) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
const json = (part) => JSON.parse(new TextDecoder().decode(b64url(part)));

export function firebaseVerifier({ projectId, keysUrl = GOOGLE_KEYS, fetchImpl = fetch, now = () => Date.now() }) {
  let keys = new Map();
  let keysUntil = 0;
  let loadedAt = 0;

  async function load() {
    const res = await fetchImpl(keysUrl);
    if (!res.ok) throw new Error(`google keys: HTTP ${res.status}`);
    const body = await res.json();
    const next = new Map();
    for (const k of body.keys ?? []) {
      if (k.kty !== "RSA" || !k.kid || !k.n || !k.e) continue;
      next.set(k.kid, await crypto.subtle.importKey(
        "jwk", { kty: "RSA", n: k.n, e: k.e, alg: "RS256", ext: true },
        { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"],
      ));
    }
    const maxAge = Number(/max-age=(\d+)/.exec(res.headers.get("cache-control") ?? "")?.[1] ?? 3600);
    keys = next;
    loadedAt = now();
    keysUntil = loadedAt + Math.min(Math.max(maxAge, 60), 6 * 3600) * 1000;
  }

  async function keyFor(kid) {
    if (now() >= keysUntil) await load();
    // Google changed its keys since the last download (at most once a minute, whatever a caller sends)
    if (!keys.has(kid) && now() - loadedAt > 60_000) await load();
    return keys.get(kid) ?? null;
  }

  /** The caller as { uid, token: claims }, or null when the token is not a valid one of this project. */
  return async function verify(idToken) {
    if (typeof idToken !== "string" || idToken.length > 4096) return null;
    const parts = idToken.split(".");
    if (parts.length !== 3) return null;
    let header, claims;
    try {
      header = json(parts[0]);
      claims = json(parts[1]);
    } catch {
      return null;
    }
    if (header?.alg !== "RS256" || typeof header.kid !== "string") return null;
    const key = await keyFor(header.kid);
    if (!key) return null;
    const ok = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5", key, b64url(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
    ).catch(() => false);
    if (!ok) return null;
    const t = Math.floor(now() / 1000);
    if (claims.aud !== projectId || claims.iss !== `https://securetoken.google.com/${projectId}`) return null;
    if (typeof claims.sub !== "string" || !claims.sub || claims.sub.length > 128) return null;
    if (!(Number(claims.exp) > t - SKEW) || !(Number(claims.iat) <= t + SKEW)) return null;
    if (claims.auth_time !== undefined && !(Number(claims.auth_time) <= t + SKEW)) return null;
    return { uid: claims.sub, token: claims };
  };
}
