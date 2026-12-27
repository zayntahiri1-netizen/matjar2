/**
 * The wrappers' bridges as they really are: Android's has only methods (and WebView throws
 * "Method not found" when one is called with other arguments), the Windows program's version() and
 * platform() answer with a Promise. The app must get plain strings from both, and never throw —
 * React's state setter calls any function it is given, which is how the Android app crashed.
 */
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { nativePlatform, nativeVersion } from "../src/lib/native";
import { errorReason, isLoadError, shouldAutoReload } from "../src/lib/load-error";

const g = globalThis as unknown as Record<string, unknown>;
const setNavigator = (userAgent: string) =>
  Object.defineProperty(globalThis, "navigator", { value: { userAgent }, configurable: true, writable: true });
/** what React's useState does with what it is given */
const stateAfter = (prev: string, next: unknown) => (typeof next === "function" ? (next as (p: string) => unknown)(prev) : next);

afterEach(() => { delete g.window; });

/** an object from addJavascriptInterface: methods only, called on the bridge with their own arguments */
function javaBridge(values: Record<string, string>) {
  const bridge: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(values)) {
    bridge[name] = function (this: unknown, ...args: unknown[]) {
      if (this !== bridge || args.length !== 0) throw new Error("Method not found");
      return value;
    };
  }
  return bridge;
}

test("Android: the bridge's methods give the platform and version, and nothing throws", () => {
  setNavigator("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131 Mobile");
  g.window = { TahiroAndroid: javaBridge({ platform: "huawei", version: "1.0.15", deviceId: "x" }) };
  assert.equal(nativePlatform(), "huawei");
  assert.equal(nativeVersion(), "1.0.15");
  assert.equal(stateAfter("web", nativePlatform()), "huawei");
});

test("Windows program: version() and platform() answer with a Promise, so the device's own name is used", () => {
  setNavigator("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130 Electron/33.4.11 Safari/537.36");
  g.window = { TahiroDesktop: Object.freeze({ version: () => Promise.resolve("1.0.0"), platform: () => Promise.resolve("win32") }) };
  assert.equal(nativePlatform(), "windows");
  assert.equal(nativeVersion(), "1.0.0");
  assert.equal(typeof stateAfter("web", nativePlatform()), "string");
});

test("a bridge with plain strings, one that throws, and no bridge", () => {
  setNavigator("Mozilla/5.0 (X11; Linux x86_64) Chrome/131");
  g.window = { TahiroAndroid: { platform: "android", version: "2.0.0" } };
  assert.equal(nativePlatform(), "android");
  assert.equal(nativeVersion(), "2.0.0");
  g.window = { TahiroAndroid: { get platform(): string { throw new Error("gone"); } } };
  assert.equal(nativePlatform(), "linux");
  assert.equal(nativeVersion(), "1.0.0");
  g.window = {};
  assert.equal(nativePlatform(), "linux");
});

test("files that failed to arrive are told apart from other errors", () => {
  assert.equal(isLoadError(Object.assign(new Error("Loading chunk 123 failed."), { name: "ChunkLoadError" })), true);
  assert.equal(isLoadError(new TypeError("Failed to fetch dynamically imported module: https://x.web.app/_next/static/chunks/a.js")), true);
  assert.equal(isLoadError(new Error("Loading CSS chunk 7 failed")), true);
  assert.equal(isLoadError(new TypeError("Cannot read properties of undefined (reading 'length')")), false);
  assert.equal(isLoadError(null), false);
});

test("one reload by itself per minute at most, and a short reason", () => {
  const now = 1_800_000_000_000;
  assert.equal(shouldAutoReload(now, 0), true);
  assert.equal(shouldAutoReload(now, now - 30_000), false);
  assert.equal(shouldAutoReload(now, now - 61_000), true);
  assert.equal(errorReason(new TypeError("x is not a function")), "TypeError: x is not a function");
  assert.equal(errorReason(Object.assign(new Error("boom"), { digest: "123" })), "boom: #123");
  assert.equal(errorReason(undefined), "");
});
