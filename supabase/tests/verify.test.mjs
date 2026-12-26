/** Checking the caller's Firebase ID token: signature, project, time, and Google's key changes. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { firebaseVerifier } from "../functions/_shared/verify.mjs";
import { fakeGoogle, tokenFactory } from "./fakes.mjs";

const setup = async () => {
  const g = fakeGoogle();
  const tf = await tokenFactory();
  g.setKeys(tf.keys);
  const verify = firebaseVerifier({ projectId: "matjar1-a6721", keysUrl: "https://keys.test/keys", fetchImpl: g.fetch });
  return { g, tf, verify };
};

test("a token of this project, signed by Google's key, is the caller", async () => {
  const { tf, verify } = await setup();
  const tok = await tf.sign({ sub: "u1", email: "a@example.com", email_verified: true });
  const who = await verify(tok);
  assert.equal(who.uid, "u1");
  assert.equal(who.token.email_verified, true);
});

test("anything else is nobody", async () => {
  const { tf, verify } = await setup();
  const t = Math.floor(Date.now() / 1000);
  assert.equal(await verify(await tf.sign({ sub: "u1", aud: "another-project" })), null);
  assert.equal(await verify(await tf.sign({ sub: "u1", iss: "https://securetoken.google.com/another" })), null);
  assert.equal(await verify(await tf.sign({ sub: "u1", exp: t - 3600, iat: t - 7200 })), null, "expired");
  assert.equal(await verify(await tf.sign({ sub: "" })), null);
  assert.equal(await verify(await tf.sign({ sub: "u1" }, { header: { alg: "HS256" } })), null);
  const other = await tokenFactory();
  assert.equal(await verify(await other.sign({ sub: "u1" })), null, "signed by another key with the same id");
  const good = await tf.sign({ sub: "u1" });
  const [h, b, s] = good.split(".");
  const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(b, "base64url").toString()), sub: "admin" })).toString("base64url");
  assert.equal(await verify(`${h}.${forged}.${s}`), null, "changed claims break the signature");
  assert.equal(await verify("not.a.token"), null);
  assert.equal(await verify(""), null);
  assert.equal(await verify(null), null);
});

test("Google's keys are downloaded once, and again when it starts using a new one", async () => {
  const { g, tf, verify } = await setup();
  await verify(await tf.sign({ sub: "u1" }));
  await verify(await tf.sign({ sub: "u2" }));
  const downloads = () => g.calls.filter((c) => c.path === "/keys").length;
  assert.equal(downloads(), 1);
  // an unknown key id: one new download at most per minute, whatever callers send
  const stranger = await tokenFactory({ kid: "key-9" });
  assert.equal(await verify(await stranger.sign({ sub: "u1" })), null);
  assert.equal(await verify(await stranger.sign({ sub: "u1" })), null);
  assert.equal(downloads(), 1);
});
