/**
 * Cloud Firestore over its REST API, signed in as the billing robot: a Firebase account made only
 * for the payment server (scripts/termux-deploy.sh creates it). The security rules
 * (firebase/firestore.rules → isBillingRobot) let it write the subscription fields and the payment
 * records, nothing else: never a shop's data. Plain JavaScript, so the same file runs in the
 * Supabase Edge Function (Deno) and in the tests (Node).
 */

const TS = Symbol.for("tahiro.timestamp");

/** A timestamp field (milliseconds) — written as a Firestore timestamp, read back as milliseconds. */
export const ts = (ms) => ({ [TS]: Number(ms) });

export function encode(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === "object" && v[TS] !== undefined) return { timestampValue: new Date(v[TS]).toISOString() };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw new Error("not a finite number");
    return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  }
  if (typeof v === "string") return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(encode) } };
  if (typeof v === "object") return { mapValue: { fields: encodeFields(v) } };
  throw new Error(`cannot store a ${typeof v}`);
}

export const encodeFields = (obj) =>
  Object.fromEntries(Object.entries(obj).filter(([, x]) => x !== undefined).map(([k, x]) => [k, encode(x)]));

export function decode(val) {
  if (!val || typeof val !== "object") return null;
  if ("nullValue" in val) return null;
  if ("booleanValue" in val) return val.booleanValue === true;
  if ("integerValue" in val) return Number(val.integerValue);
  if ("doubleValue" in val) return Number(val.doubleValue);
  if ("timestampValue" in val) return Date.parse(val.timestampValue);
  if ("stringValue" in val) return String(val.stringValue);
  if ("arrayValue" in val) return (val.arrayValue?.values ?? []).map(decode);
  if ("mapValue" in val) return decodeFields(val.mapValue?.fields ?? {});
  if ("referenceValue" in val) return String(val.referenceValue);
  return null;
}

export const decodeFields = (fields) => Object.fromEntries(Object.entries(fields ?? {}).map(([k, x]) => [k, decode(x)]));

/** One path segment: letters, digits, - and _ only (no way to reach another document). */
export function seg(id) {
  const s = String(id ?? "");
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(s)) throw new Error(`bad document id: ${s.slice(0, 40)}`);
  return s;
}
const checkPath = (path) => String(path).split("/").map(seg).join("/");

export class FirestoreError extends Error {
  constructor(httpStatus, body) {
    const status = body?.error?.status ?? `HTTP_${httpStatus}`;
    super(`Firestore ${httpStatus} ${status}: ${String(body?.error?.message ?? "").slice(0, 200)}`);
    this.httpStatus = httpStatus;
    this.status = status;
  }
}

/** A write lost a race (the document changed, or already exists): read again and retry. */
export const isConflict = (e) =>
  e instanceof FirestoreError && (e.status === "FAILED_PRECONDITION" || e.status === "ALREADY_EXISTS" || e.status === "ABORTED");

const OPS = { "==": "EQUAL", ">": "GREATER_THAN", ">=": "GREATER_THAN_OR_EQUAL", "<": "LESS_THAN", "<=": "LESS_THAN_OR_EQUAL" };

export function firestoreClient({
  projectId,
  apiKey,
  email,
  password,
  referer,
  fetchImpl = fetch,
  now = () => Date.now(),
  firestoreBase = "https://firestore.googleapis.com",
  identityBase = "https://identitytoolkit.googleapis.com",
}) {
  const root = `projects/${projectId}/databases/(default)/documents`;
  const docUrl = (path) => `${firestoreBase}/v1/${root}/${checkPath(path)}`;
  const docName = (path) => `${root}/${checkPath(path)}`;
  let token = null;
  let tokenUntil = 0;

  /** The robot's ID token (an hour long; renewed five minutes before it ends). */
  async function idToken() {
    if (token && now() < tokenUntil) return token;
    if (!email || !password) throw new Error("billing robot is not set up");
    const res = await fetchImpl(`${identityBase}/v1/accounts:signInWithPassword?key=${encodeURIComponent(apiKey)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(referer ? { Referer: referer } : {}) },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.idToken) throw new Error(`robot sign-in refused: ${body?.error?.message ?? res.status}`);
    token = body.idToken;
    tokenUntil = now() + Math.max(60, Number(body.expiresIn ?? 3600) - 300) * 1000;
    return token;
  }

  async function request(method, url, payload, { auth = true } = {}) {
    const headers = { "Content-Type": "application/json" };
    if (auth) headers.Authorization = `Bearer ${await idToken()}`;
    const res = await fetchImpl(url, { method, headers, body: payload === undefined ? undefined : JSON.stringify(payload) });
    const body = await res.json().catch(() => ({}));
    return { res, body };
  }

  const docOf = (d) => (d && d.name ? { id: d.name.split("/").pop(), data: decodeFields(d.fields), updateTime: d.updateTime ?? null } : null);

  const write = (path, data, { mask, exists, updateTime } = {}) => ({
    update: { name: docName(path), fields: encodeFields(data) },
    ...(mask ? { updateMask: { fieldPaths: Object.keys(data) } } : {}),
    ...(exists !== undefined ? { currentDocument: { exists } } : updateTime ? { currentDocument: { updateTime } } : {}),
  });

  return {
    /** A document, or null when it does not exist. `auth: false` reads a public document. */
    async get(path, opts = {}) {
      const { res, body } = await request("GET", docUrl(path), undefined, opts);
      if (res.status === 404) return null;
      if (!res.ok) throw new FirestoreError(res.status, body);
      return docOf(body);
    },
    /** Writes a whole document (replaces what was there). */
    async set(path, data) {
      const { res, body } = await request("PATCH", docUrl(path), { fields: encodeFields(data) });
      if (!res.ok) throw new FirestoreError(res.status, body);
    },
    /** Changes some fields (creates the document when it does not exist). */
    async merge(path, data) {
      const mask = Object.keys(data).map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join("&");
      const { res, body } = await request("PATCH", `${docUrl(path)}?${mask}`, { fields: encodeFields(data) });
      if (!res.ok) throw new FirestoreError(res.status, body);
    },
    /** Documents of a sub-collection: where [field, op, value], orderBy [field, "asc"|"desc"], limit. */
    async query(parentPath, collectionId, { where, orderBy, limit } = {}) {
      const structuredQuery = {
        from: [{ collectionId: seg(collectionId) }],
        ...(where ? { where: { fieldFilter: { field: { fieldPath: where[0] }, op: OPS[where[1]], value: encode(where[2]) } } } : {}),
        ...(orderBy ? { orderBy: [{ field: { fieldPath: orderBy[0] }, direction: orderBy[1] === "desc" ? "DESCENDING" : "ASCENDING" }] } : {}),
        ...(limit ? { limit } : {}),
      };
      const { res, body } = await request("POST", `${docUrl(parentPath)}:runQuery`, { structuredQuery });
      if (!res.ok) throw new FirestoreError(res.status, Array.isArray(body) ? body[0] : body);
      return (Array.isArray(body) ? body : []).map((r) => docOf(r.document)).filter(Boolean);
    },
    /** Several writes, all or none. */
    async commit(writes) {
      const { res, body } = await request("POST", `${firestoreBase}/v1/${root}:commit`, { writes });
      if (!res.ok) throw new FirestoreError(res.status, body);
    },
    /** Change these fields only if the document is still the version that was read. */
    updateWrite: (path, data, updateTime) => write(path, data, { mask: true, updateTime }),
    /** Create a document that must not exist yet. */
    createWrite: (path, data) => write(path, data, { exists: false }),
    /** Write a whole document, whatever was there. */
    setWrite: (path, data) => write(path, data),
  };
}
