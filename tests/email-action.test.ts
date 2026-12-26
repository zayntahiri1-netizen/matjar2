/**
 * Links from Firebase's e-mails are finished inside the app (Firebase's own page for them can fail
 * with "The selected page mode is invalid"). parseEmailAction must find the code in every shape the
 * owner can paste. Run: npm test
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseEmailAction } from "../src/lib/auth";

test("finds mode and code in the shapes a pasted e-mail link can take", () => {
  const base = "https://matjar1-a6721.firebaseapp.com/__/auth/action";
  // the link as Firebase sends it — here with the empty apiKey that breaks Firebase's own page
  assert.deepEqual(
    parseEmailAction(`${base}?mode=verifyEmail&oobCode=AbC-123_xyz&apiKey=&continueUrl=https%3A%2F%2Fmatjar1-a6721.web.app%2F&lang=ar`),
    { mode: "verifyEmail", oobCode: "AbC-123_xyz" },
  );
  // copied from an HTML view of the e-mail
  assert.deepEqual(parseEmailAction(`${base}?mode=resetPassword&amp;oobCode=Q1w2E3&amp;apiKey=AIza&amp;lang=ar`), {
    mode: "resetPassword", oobCode: "Q1w2E3",
  });
  // wrapped by a mail app's redirect, fully encoded
  const wrapped = `https://www.google.com/url?q=${encodeURIComponent(`${base}?mode=verifyEmail&oobCode=ZZ9_-a&apiKey=&lang=ar`)}&sa=D`;
  assert.deepEqual(parseEmailAction(wrapped), { mode: "verifyEmail", oobCode: "ZZ9_-a" });
  // pasted together with the e-mail text around it
  assert.deepEqual(parseEmailAction(`اضغط الرابط:\n${base}?mode=verifyEmail&oobCode=K7k7&lang=ar\nشكرًا`), {
    mode: "verifyEmail", oobCode: "K7k7",
  });
  // the code alone: the app asks Firebase what it is for
  assert.deepEqual(parseEmailAction("?oobCode=OnlyCode"), { mode: "", oobCode: "OnlyCode" });
  // nothing usable
  assert.equal(parseEmailAction("https://matjar1-a6721.web.app/pos"), null);
  assert.equal(parseEmailAction(""), null);
  assert.equal(parseEmailAction("%E0%A4%A"), null);
});
