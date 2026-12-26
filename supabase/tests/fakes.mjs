/**
 * Stand-ins for Google (Firebase sign-in, Firestore REST, the ID-token keys) and PayPal, as one fetch
 * function — enough of each API for the payment server's calls, with Firestore's preconditions
 * (a create on an existing document, an update of a changed version) so retries are exercised.
 * `serve()` puts the same fakes behind a local HTTP server for the Deno run of the function.
 */
import http from "node:http";

const PROJECT = "matjar1-a6721";

export function fakeGoogle({ robotEmail = "robot@example.com", robotPassword = "robot-pass", robotUid = "robotUid0000000000001" } = {}) {
  const docs = new Map(); // "tenants/u1" → { fields, updateTime }
  const calls = [];
  let clock = 0;
  const stamp = () => new Date(Date.UTC(2026, 11, 26) + ++clock).toISOString();
  const root = `projects/${PROJECT}/databases/(default)/documents`;
  let keys = { keys: [] };
  const pp = { orders: new Map(), webhookOk: true, captureStatus: "COMPLETED", seq: 0 };

  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=3600" } });
  const err = (status, s, message = s) => json(status, { error: { code: status, status: s, message } });
  const docBody = (path) => {
    const d = docs.get(path);
    return { name: `${root}/${path}`, fields: d.fields, createTime: d.updateTime, updateTime: d.updateTime };
  };

  function applyWrite(w, staged) {
    const path = w.update.name.slice(root.length + 1);
    const cur = staged.has(path) ? staged.get(path) : docs.get(path);
    if (w.currentDocument?.exists === false && cur) return err(409, "ALREADY_EXISTS");
    if (w.currentDocument?.exists === true && !cur) return err(404, "NOT_FOUND");
    if (w.currentDocument?.updateTime && (!cur || cur.updateTime !== w.currentDocument.updateTime)) return err(400, "FAILED_PRECONDITION");
    const fields = w.updateMask ? { ...(cur?.fields ?? {}), ...pickMask(w.update.fields, w.updateMask.fieldPaths) } : w.update.fields;
    staged.set(path, { fields, updateTime: stamp() });
    return null;
  }
  const pickMask = (fields, paths) => {
    const out = {};
    for (const p of paths) if (fields[p] !== undefined) out[p] = fields[p];
    return out;
  };

  function toMs(v) {
    return v?.timestampValue ? Date.parse(v.timestampValue) : v?.integerValue !== undefined ? Number(v.integerValue) : v?.doubleValue ?? v?.stringValue ?? null;
  }

  async function handle(url, init = {}) {
    const u = new URL(url);
    const method = (init.method ?? "GET").toUpperCase();
    let body;
    try {
      body = init.body ? JSON.parse(init.body) : undefined;
    } catch {
      body = String(init.body); // a form (PayPal's token request)
    }
    const auth = init.headers?.Authorization ?? init.headers?.authorization ?? "";
    calls.push({ method, path: u.pathname, auth: Boolean(auth), body });

    // ── Firebase Authentication ──
    if (u.pathname === "/v1/accounts:signInWithPassword") {
      if (body.email === robotEmail && body.password === robotPassword) return json(200, { idToken: "robot-token", expiresIn: "3600", localId: robotUid });
      return json(400, { error: { message: "INVALID_LOGIN_CREDENTIALS" } });
    }
    // ── Google's public keys for ID tokens ──
    if (u.pathname.endsWith("/securetoken@system.gserviceaccount.com") || u.pathname === "/keys") return json(200, keys);

    // ── PayPal ──
    if (u.pathname === "/v1/oauth2/token") return json(200, { access_token: "pp-token", expires_in: 32400 });
    if (u.pathname === "/v2/checkout/orders" && method === "POST") {
      const id = `ORDER${String(++pp.seq).padStart(6, "0")}ABC`;
      const unit = body.purchase_units[0];
      pp.orders.set(id, { id, status: "APPROVED", unit });
      return json(201, { id, status: "CREATED" });
    }
    const cap = /^\/v2\/checkout\/orders\/([^/]+)\/capture$/.exec(u.pathname);
    if (cap) {
      const o = pp.orders.get(cap[1]);
      if (!o) return json(404, { name: "RESOURCE_NOT_FOUND" });
      if (o.status === "COMPLETED") return json(422, { name: "UNPROCESSABLE_ENTITY", details: [{ issue: "ORDER_ALREADY_CAPTURED" }] });
      o.status = "COMPLETED";
      o.capture = { id: `CAP${cap[1]}`, status: pp.captureStatus, amount: o.unit.amount, custom_id: o.unit.custom_id };
      return json(201, orderBody(o));
    }
    const get = /^\/v2\/checkout\/orders\/([^/]+)$/.exec(u.pathname);
    if (get) {
      const o = pp.orders.get(get[1]);
      return o ? json(200, orderBody(o)) : json(404, { name: "RESOURCE_NOT_FOUND" });
    }
    if (u.pathname === "/v1/notifications/verify-webhook-signature") return json(200, { verification_status: pp.webhookOk ? "SUCCESS" : "FAILURE" });

    // ── Firestore ──
    const prefix = `/v1/${root}`;
    if (!u.pathname.startsWith(prefix)) return err(404, "NOT_FOUND", `no fake for ${u.pathname}`);
    const rest = decodeURIComponent(u.pathname.slice(prefix.length));
    const robot = auth === "Bearer robot-token";
    if (rest === ":commit" && method === "POST") {
      if (!robot) return err(403, "PERMISSION_DENIED");
      const staged = new Map();
      for (const w of body.writes) {
        const e = applyWrite(w, staged);
        if (e) return e;
      }
      for (const [k, v] of staged) docs.set(k, v);
      return json(200, { writeResults: body.writes.map(() => ({ updateTime: stamp() })), commitTime: stamp() });
    }
    const q = /^\/(.+):runQuery$/.exec(rest);
    if (q && method === "POST") {
      if (!robot) return err(403, "PERMISSION_DENIED");
      const sq = body.structuredQuery;
      const parent = q[1];
      const col = sq.from[0].collectionId;
      let rows = [...docs.keys()].filter((k) => k.startsWith(`${parent}/${col}/`) && k.split("/").length === parent.split("/").length + 2);
      if (sq.where?.fieldFilter) {
        const f = sq.where.fieldFilter;
        const want = toMs(f.value);
        rows = rows.filter((k) => {
          const v = toMs(docs.get(k).fields[f.field.fieldPath]);
          return f.op === "GREATER_THAN" ? v > want : f.op === "EQUAL" ? v === want : true;
        });
      }
      if (sq.orderBy?.[0]) {
        const fp = sq.orderBy[0].field.fieldPath;
        const dir = sq.orderBy[0].direction === "DESCENDING" ? -1 : 1;
        rows.sort((a, b) => (toMs(docs.get(a).fields[fp]) - toMs(docs.get(b).fields[fp])) * dir);
      }
      if (sq.limit) rows = rows.slice(0, sq.limit);
      return json(200, rows.length ? rows.map((k) => ({ document: docBody(k), readTime: stamp() })) : [{ readTime: stamp() }]);
    }
    const path = rest.replace(/^\//, "");
    if (method === "GET") {
      if (!robot && !path.startsWith("platform/")) return err(403, "PERMISSION_DENIED");
      return docs.has(path) ? json(200, docBody(path)) : err(404, "NOT_FOUND");
    }
    if (method === "PATCH") {
      if (!robot) return err(403, "PERMISSION_DENIED");
      const mask = u.searchParams.getAll("updateMask.fieldPaths");
      const w = { update: { name: `${root}/${path}`, fields: body.fields }, ...(mask.length ? { updateMask: { fieldPaths: mask } } : {}) };
      const staged = new Map();
      const e = applyWrite(w, staged);
      if (e) return e;
      for (const [k, v] of staged) docs.set(k, v);
      return json(200, docBody(path));
    }
    return err(400, "INVALID_ARGUMENT", `${method} ${rest}`);
  }

  function orderBody(o) {
    return {
      id: o.id,
      status: o.status,
      payer: { email_address: "buyer@example.com", payer_id: "PAYER1" },
      purchase_units: [{ custom_id: o.unit.custom_id, payments: o.capture ? { captures: [{ ...o.capture, amount: o.capture.amount }] } : undefined }],
    };
  }

  return {
    fetch: (url, init) => handle(String(url), init),
    docs,
    calls,
    pp,
    setKeys: (k) => { keys = k; },
    /** puts a document in place (plain values; numbers > 1e12 are taken as timestamps) */
    put(path, data) {
      const enc = (v) => (v === null ? { nullValue: null } : typeof v === "boolean" ? { booleanValue: v } : typeof v === "number"
        ? (v > 1e12 ? { timestampValue: new Date(v).toISOString() } : Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v })
        : { stringValue: String(v) });
      docs.set(path, { fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, enc(v)])), updateTime: stamp() });
    },
    /** a document's fields as plain values (timestamps in ms) */
    read(path) {
      const d = docs.get(path);
      if (!d) return null;
      return Object.fromEntries(Object.entries(d.fields).map(([k, v]) => [k, v.timestampValue ? Date.parse(v.timestampValue) : v.integerValue !== undefined ? Number(v.integerValue) : v.doubleValue ?? v.stringValue ?? v.booleanValue ?? null]));
    },
  };
}

/** The fakes behind one local HTTP server (for running the real function in Deno). */
export function serve(fake, port = 0) {
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const headers = Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k === "authorization" ? "Authorization" : k, String(v)]));
    const r = await fake.fetch(`http://127.0.0.1${req.url}`, { method: req.method, headers, body: chunks.length ? Buffer.concat(chunks).toString() : undefined });
    res.writeHead(r.status, Object.fromEntries(r.headers));
    res.end(await r.text());
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` })));
}

/** An RSA key in Google's format and a signer for Firebase-like ID tokens. */
export async function tokenFactory({ projectId = PROJECT, kid = "key-1" } = {}) {
  const pair = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const b64 = (obj) => Buffer.from(typeof obj === "string" ? obj : JSON.stringify(obj)).toString("base64url");
  return {
    keys: { keys: [{ kty: "RSA", alg: "RS256", use: "sig", kid, n: jwk.n, e: jwk.e }] },
    async sign(claims, { header = {}, key = pair.privateKey } = {}) {
      const t = Math.floor(Date.now() / 1000);
      const head = b64({ alg: "RS256", kid, typ: "JWT", ...header });
      const body = b64({ iss: `https://securetoken.google.com/${projectId}`, aud: projectId, iat: t, exp: t + 3600, auth_time: t, ...claims });
      const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${head}.${body}`));
      return `${head}.${body}.${Buffer.from(sig).toString("base64url")}`;
    },
  };
}
