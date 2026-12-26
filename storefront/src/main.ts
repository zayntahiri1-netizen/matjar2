/**
 * Public storefront of the shop — what customers see.
 * Reads one public document (storefront/main) that the shop's own apps keep in
 * sync with the catalogue: it is fetched on arrival, every 45 s while the page
 * is open, and again whenever the visitor comes back to the tab. The last copy
 * is kept on the phone, so a returning visitor sees the products instantly.
 * Orders are sent to the shop on WhatsApp; nothing private is readable from here.
 * (Firestore Lite keeps the page at ~35 KB of compressed JavaScript.)
 */
import { initializeApp } from "firebase/app";
import { doc, getDoc, getFirestore } from "firebase/firestore/lite";
import type { Storefront } from "../../src/lib/sync/core";
import { orderMessage, waLink, waNumber } from "./order";
import { pickLang, strings, type Lang } from "./strings";
import { bar, cartLines, chips, grid, header, sheet, visibleItems } from "./view";

/** Web app "المتجر للعامة" of project matjar1-a6721 */
const firebaseConfig = {
  apiKey: "AIzaSyDfUVCOnGpYD1JwQdGAMEfVEGk7yckU2mE",
  authDomain: "matjar1-a6721.firebaseapp.com",
  projectId: "matjar1-a6721",
  storageBucket: "matjar1-a6721.firebasestorage.app",
  messagingSenderId: "36320003091",
  appId: "1:36320003091:web:91a4078a18c6083213ebe6",
  measurementId: "G-6CPXCJT97N",
};
/** Which shop: ?s=<id> (each shop of the owner has its own storefront); the first shop is "main". */
const STORE_ID = (() => {
  try {
    const s = new URLSearchParams(location.search).get("s");
    return s && /^[A-Za-z0-9_-]{1,80}$/.test(s) ? s : "main";
  } catch {
    return "main";
  }
})();

// each shop keeps its own cart and cached catalogue on the visitor's phone
const SFX = STORE_ID === "main" ? "" : `.${STORE_ID}`;
const LS = { lang: "matjar.lang.v1", cart: `matjar.cart.v1${SFX}`, form: "matjar.form.v1", data: `matjar.catalogue.v1${SFX}` };
const REFRESH_MS = 45_000;
const read = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : d; } catch { return d; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };

const state = {
  lang: pickLang(read<string | null>(LS.lang, null), navigator.languages ?? [navigator.language]) as Lang,
  data: read<Storefront | null>(LS.data, null),
  status: "loading" as "loading" | "ready" | "error",
  query: "",
  cat: "all",
  cart: read<Record<string, number>>(LS.cart, {}),
  form: { name: "", phone: "", address: "", note: "", ...read(LS.form, {}) },
  open: false,
};

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const el = {
  header: $("#header"),
  search: $<HTMLInputElement>("#q"),
  searchLabel: $("#q-label"),
  chips: $("#chips"),
  grid: $("#grid"),
  bar: $("#bar"),
  sheet: $("#sheet"),
  panel: $("#sheet-panel"),
  live: $("#live"),
};

const currency = () => state.data?.shop?.currency || "MAD";

/** Re-render a region without losing the field the visitor is typing in. */
function keepFocus(region: HTMLElement, html: string) {
  const active = document.activeElement as HTMLInputElement | null;
  const name = active && region.contains(active) ? active.getAttribute("name") ?? active.dataset.act : null;
  const pos = active && "selectionStart" in active ? active.selectionStart : null;
  region.innerHTML = html;
  if (!name) return;
  const again = region.querySelector<HTMLInputElement>(`[name="${name}"], [data-act="${name}"]`);
  if (again) {
    again.focus();
    if (pos !== null && typeof again.setSelectionRange === "function") try { again.setSelectionRange(pos, pos); } catch { /* not a text field */ }
  }
}

function renderChrome() {
  const s = strings(state.lang);
  document.documentElement.lang = state.lang;
  document.documentElement.dir = state.lang === "ar" ? "rtl" : "ltr";
  document.title = state.data?.shop?.name || document.title;
  el.header.innerHTML = header(state.data, state.lang);
  el.search.placeholder = s.search;
  el.searchLabel.textContent = s.search;
  el.live.textContent = state.status === "ready" ? s.live : "";
}

function renderCatalog() {
  const s = strings(state.lang);
  if (state.status === "loading") { el.grid.innerHTML = `<p class="note">${s.loading}</p>`; el.chips.innerHTML = ""; return; }
  if (state.status === "error" || !state.data) {
    el.grid.innerHTML = `<div class="note"><p>${s.error}</p><button type="button" class="ghost" data-act="retry">${s.retry}</button></div>`;
    el.chips.innerHTML = "";
    return;
  }
  if (state.cat !== "all" && !state.data.categories[state.cat]) state.cat = "all";
  el.chips.innerHTML = chips(state.data, state.cat, state.lang);
  keepFocus(el.grid, grid(visibleItems(state.data, state.query, state.cat, state.lang), state.cart, currency(), state.lang, state.query));
}

function renderCart() {
  if (!state.data) { el.bar.innerHTML = ""; return; }
  // products removed from the catalogue leave the basket
  for (const id of Object.keys(state.cart)) if (!state.data.items[id]) delete state.cart[id];
  write(LS.cart, state.cart);
  const lines = cartLines(state.data, state.cart);
  el.bar.innerHTML = state.open ? "" : bar(lines, currency(), state.lang);
  if (state.open && !lines.length) setOpen(false);
  if (state.open) keepFocus(el.panel, sheet(lines, currency(), state.lang, Boolean(waNumber(state.data.shop?.phone, currency())), state.form));
}

function render() {
  renderChrome();
  renderCatalog();
  renderCart();
}

function setOpen(open: boolean) {
  state.open = open;
  el.sheet.hidden = !open;
  document.body.classList.toggle("locked", open);
  renderCart();
  if (open) el.panel.querySelector<HTMLElement>("button, input")?.focus();
  else el.bar.querySelector<HTMLElement>("button")?.focus();
}

function change(id: string, delta: number) {
  const item = state.data?.items[id];
  if (!item || (delta > 0 && !item.inStock)) return;
  const next = Math.max(0, (state.cart[id] ?? 0) + delta);
  if (next) state.cart[id] = next;
  else delete state.cart[id];
  renderCatalog();
  renderCart();
}

document.addEventListener("click", (e) => {
  const t = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
  if (!t) {
    if (e.target === el.sheet) setOpen(false); // backdrop
    return;
  }
  const act = t.dataset.act;
  if (act === "lang") { state.lang = t.dataset.lang as Lang; write(LS.lang, state.lang); render(); }
  else if (act === "cat") { state.cat = t.dataset.cat || "all"; renderCatalog(); }
  else if (act === "inc") change(t.dataset.id!, 1);
  else if (act === "dec") change(t.dataset.id!, -1);
  else if (act === "open") setOpen(true);
  else if (act === "close") setOpen(false);
  else if (act === "clear") { state.cart = {}; setOpen(false); renderCatalog(); renderCart(); }
  else if (act === "retry") start();
});

el.search.addEventListener("input", () => { state.query = el.search.value; renderCatalog(); });

el.panel.addEventListener("input", (e) => {
  const f = e.target as HTMLInputElement;
  if (f.name in state.form) {
    (state.form as Record<string, string>)[f.name] = f.value;
    write(LS.form, { name: state.form.name, phone: state.form.phone, address: state.form.address });
  }
});

el.panel.addEventListener("submit", (e) => {
  e.preventDefault();
  if (!state.data) return;
  const number = waNumber(state.data.shop?.phone, currency());
  if (!number) return;
  const msg = orderMessage(cartLines(state.data, state.cart), state.form, currency(), state.lang);
  window.open(waLink(number, msg), "_blank", "noopener");
});

document.addEventListener("keydown", (e) => { if (e.key === "Escape" && state.open) setOpen(false); });

/* ── catalogue: cached copy first, then the shop's current one ── */
const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
let timer: ReturnType<typeof setTimeout> | null = null;
let busy = false;

async function refresh() {
  if (busy) return;
  busy = true;
  if (timer) clearTimeout(timer);
  try {
    const snap = await getDoc(doc(db, "storefront", STORE_ID));
    const d = (snap.exists() ? snap.data() : {}) as Partial<Storefront>;
    state.data = { shop: d.shop, categories: d.categories ?? {}, items: d.items ?? {} };
    state.status = "ready";
    write(LS.data, state.data);
  } catch {
    // keep showing the last copy if there is one
    state.status = state.data ? "ready" : "error";
  } finally {
    busy = false;
    render();
    if (document.visibilityState === "visible") timer = setTimeout(refresh, REFRESH_MS);
  }
}

function start() {
  state.status = state.data ? "ready" : "loading";
  render();
  void refresh();
}

document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") void refresh(); });
window.addEventListener("online", () => void refresh());

start();

void import("firebase/analytics")
  .then(async ({ isSupported, getAnalytics }) => { if (await isSupported()) getAnalytics(app); })
  .catch(() => undefined);
