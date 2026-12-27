/**
 * The real StoreProvider in each subscription state (lib/tenant.tsx gives the state; here a test
 * value): preview shows the sample shop and refuses every change, an expired store does not even
 * connect, a paid one syncs; paying in preview switches to the real (empty) store, whose first
 * shop gets the store code as its storefront address.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { AuthContext, type AuthApi, type AuthUser } from "../src/lib/auth";
import { StoreProvider, useStore, type StoreApi } from "../src/lib/store";
import { DEFAULT_API, TenantContext, type TenantApi } from "../src/lib/tenant";
import { setCurrentStore } from "../src/lib/tenancy";
import { FakeServer } from "./fake-remote";
import type { Entity } from "../src/lib/types";
import type { Scope } from "../src/lib/sync/remote";

const dom = new JSDOM("<!doctype html><html><body><div id='root'></div></body></html>", { url: "https://matjar1-a6721.web.app/pos" });
for (const k of ["window", "document", "localStorage", "HTMLElement", "Node", "CustomEvent", "Event", "KeyboardEvent"]) {
  Object.defineProperty(globalThis, k, { value: (dom.window as unknown as Record<string, unknown>)[k], configurable: true, writable: true });
}
Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
(globalThis as unknown as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const wait = async (ms = 20) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
async function until(cond: () => boolean, label: string, tries = 150) {
  for (let i = 0; i < tries; i++) { if (cond()) return; await wait(20); }
  assert.fail(`timed out waiting for: ${label}`);
}

const OWNER: AuthUser = { uid: "u1", email: "shop@example.com", verified: true, worker: false };
const auth: AuthApi = {
  ready: true, user: OWNER,
  signIn: async () => undefined, signInWorker: async () => undefined, checkLogin: async () => "", changePassword: async () => undefined,
  confirmOwnerPassword: async () => undefined, signUp: async () => undefined, resetPassword: async () => undefined, signOut: async () => undefined,
  resendConfirmation: async () => undefined, refresh: async () => true,
  inspectEmailCode: async () => ({ operation: "VERIFY_EMAIL", email: null }), applyEmailCode: async () => undefined, setNewPassword: async () => undefined,
};
const T0 = Date.UTC(2026, 11, 26, 15);
const tenantIn = (billing: TenantApi["billing"]): TenantApi => ({ ...DEFAULT_API, storeId: "u1", code: "k7q39p", role: "owner", billing, now: T0 });

async function mount(server: FakeServer, tenant: TenantApi) {
  let api: StoreApi | null = null;
  let connects = 0;
  const Probe = () => { api = useStore(); return null; };
  const root = createRoot(document.getElementById("root")!);
  const remote = (scope?: (e: Entity) => Scope | null) => { connects++; return server.remote(scope, "u1"); };
  const render = async (t: TenantApi) => {
    await act(async () => {
      root.render(
        <AuthContext.Provider value={auth}>
          <TenantContext.Provider value={t}>
            <StoreProvider remote={remote}><Probe /></StoreProvider>
          </TenantContext.Provider>
        </AuthContext.Provider>,
      );
    });
  };
  await render(tenant);
  return { root, api: () => api!, connects: () => connects, render };
}

const LINE = { id: "l1", productId: "x", name: "x", unit: "piece", factor: 1, displayQty: 1, price: 10, cost: 5, discount: 0 };

test("preview: the sample shop, no cloud, every change opens the payment window instead of an error", async () => {
  setCurrentStore("u1", "k7q39p");
  const server = new FakeServer();
  const { root, api, connects } = await mount(server, tenantIn({ kind: "preview" }));
  try {
    await until(() => Boolean(api()?.snap?.products.length), "sample products shown");
    assert.equal(api().billingMode, "preview");
    assert.equal(connects(), 0, "preview never connects to the cloud");
    let res: unknown = "x";
    await act(async () => {
      res = api().recordSale({ lines: [LINE], discount: 0, discountIsPct: false, customerId: null, customerName: null, received: 10, card: 0 });
      api().notify("customer required", "warn"); // what a screen shows after a refused sale
    });
    assert.equal(res, null);
    assert.equal(api().paywall, true);
    assert.equal(api().toast, null, "the payment window answers, not an error toast");
    await act(async () => { api().upsert("products", { id: "new", name: "new" }); });
    assert.ok(!api().snap!.products.some((p) => p.id === "new"));
    await assert.rejects(api().resetEmpty("owner-pass"), /subscription/);
    await act(async () => { api().setPaywall(false); });
    assert.equal(api().paywall, false);
    assert.equal(server.row("products", "x"), null);
  } finally {
    await act(async () => root.unmount());
  }
});

test("expired: nothing opens and nothing connects", async () => {
  const server = new FakeServer();
  const { root, api, connects } = await mount(server, tenantIn({ kind: "expired", until: T0 - 1 }));
  try {
    await wait(120);
    assert.equal(api().billingMode, "locked");
    assert.equal(api().snap, null);
    assert.equal(connects(), 0);
    let res: unknown = "x";
    await act(async () => { res = api().recordSale({ lines: [LINE], discount: 0, discountIsPct: false, customerId: null, customerName: null, received: 10, card: 0 }); });
    assert.equal(res, null);
  } finally {
    await act(async () => root.unmount());
  }
});

test("paying in preview: the real store opens (empty), its first shop gets the store code as storefront id", async () => {
  setCurrentStore("u1", "k7q39p");
  const server = new FakeServer();
  const { root, api, connects, render } = await mount(server, tenantIn({ kind: "preview" }));
  try {
    await until(() => Boolean(api()?.snap?.products.length), "preview");
    await render(tenantIn({ kind: "active", until: T0 + 31 * 86_400_000, daysLeft: 31 }));
    await until(() => api().billingMode === "cloud" && api().setup === "choose", "the empty cloud store asks how to start");
    assert.ok(connects() >= 1);
    assert.equal(api().snap, null, "the sample data is gone");
    await act(async () => { await api().startStore("empty", { name: "محل الوفاء" }); });
    await until(() => Boolean(server.row("shops", "shop-main")), "the shop reached the cloud");
    assert.equal(server.row("shops", "shop-main")!.publicId, "k7q39p");
    assert.equal(server.row("shops", "shop-main")!.name, "محل الوفاء");
    // and now a change works
    await until(() => api().status === "online", "online");
    await act(async () => { api().upsert("customers", { id: "c1", name: "زبون", phone: null, creditLimit: 0, balance: 0 }); });
    await until(() => Boolean(server.row("customers", "c1")), "a real change is saved");
  } finally {
    await act(async () => root.unmount());
    setCurrentStore("main", "main");
  }
});
