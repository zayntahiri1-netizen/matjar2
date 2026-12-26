/** HTML for each region of the storefront. Pure: state in, markup out. */
import type { PublicCategory, PublicItem, Storefront } from "../../src/lib/sync/core";
import { LANGS, money, shopType, strings, unitLabel, type Lang } from "./strings";
import { orderTotal, type Line } from "./order";

export const esc = (v: unknown) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const safeColor = (c: string) => (/^#[0-9a-f]{3,8}$/i.test(c) ? c : "#1d6a50");

export const icon = {
  phone: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.6a1 1 0 0 1-.25 1z"/></svg>',
  pin: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a7 7 0 0 0-7 7c0 5.25 7 13 7 13s7-7.75 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z"/></svg>',
  search: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.5 3a7.5 7.5 0 0 1 5.96 12.05l4.24 4.25-1.41 1.41-4.25-4.24A7.5 7.5 0 1 1 10.5 3zm0 2a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11z"/></svg>',
  basket: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5.4 9 9.6 3.4l1.6 1.2L7.9 9h8.2l-3.3-4.4 1.6-1.2L18.6 9H22v2h-1.2l-1.6 8.1A2 2 0 0 1 17.2 21H6.8a2 2 0 0 1-2-1.9L3.2 11H2V9zm.8 2 1.6 8h10.4l1.6-8z"/></svg>',
  whatsapp: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.25-.12-1.47-.72-1.7-.8s-.39-.12-.56.12-.64.8-.79.97-.29.19-.54.06a6.7 6.7 0 0 1-1.97-1.22 7.4 7.4 0 0 1-1.37-1.7c-.14-.25 0-.38.11-.5l.37-.43c.12-.15.16-.25.25-.42s.04-.31-.02-.43-.56-1.35-.77-1.85c-.2-.48-.41-.42-.56-.42h-.48a.92.92 0 0 0-.67.31 2.8 2.8 0 0 0-.87 2.08 4.9 4.9 0 0 0 1.02 2.58 11.1 11.1 0 0 0 4.27 3.77c.6.26 1.06.41 1.42.53a3.4 3.4 0 0 0 1.57.1 2.57 2.57 0 0 0 1.68-1.19 2.1 2.1 0 0 0 .15-1.18c-.06-.11-.23-.17-.48-.29z"/></svg>',
  plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z"/></svg>',
  minus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 11h14v2H5z"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6.4 5 5.6 5.6L17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6 10.6 12 5 6.4z"/></svg>',
};

/** Arabic-aware search: ignores harakat and the usual alef / ta marbuta / alef maqsura variants. */
export function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .trim();
}

export function visibleItems(sf: Storefront, query: string, cat: string, lang: Lang): [string, PublicItem][] {
  const q = norm(query);
  const coll = new Intl.Collator(lang === "ar" ? "ar" : lang);
  return Object.entries(sf.items)
    .filter(([, it]) => (cat === "all" || it.cat === cat) && (!q || norm(it.name).includes(q)))
    .sort(([, a], [, b]) => Number(b.inStock) - Number(a.inStock) || coll.compare(a.name, b.name));
}

export function header(sf: Storefront | null, lang: Lang): string {
  const s = strings(lang);
  const shop = sf?.shop;
  const name = shop?.name || (lang === "ar" ? "المتجر" : lang === "fr" ? "La boutique" : "The shop");
  const tel = shop?.phone ? shop.phone.replace(/[^\d+]/g, "") : "";
  return `
    <div class="brand">
      <h1 class="shop">${esc(name)}</h1>
      <p class="kind">${esc(shop ? shopType(shop.type, lang) : "")}</p>
    </div>
    <div class="facts">
      ${shop?.address ? `<p class="fact">${icon.pin}<span>${esc(shop.address)}</span></p>` : ""}
      ${tel ? `<a class="fact link" href="tel:${esc(tel)}">${icon.phone}<span dir="ltr">${esc(shop!.phone)}</span><span class="sr">${esc(s.call)}</span></a>` : ""}
    </div>
    <nav class="langs" aria-label="Language">
      ${LANGS.map((l) => `<button type="button" data-act="lang" data-lang="${l.id}" aria-pressed="${l.id === lang}" lang="${l.id}" aria-label="${esc(l.name)}" title="${esc(l.name)}">${esc(l.label)}</button>`).join("")}
    </nav>`;
}

export function chips(sf: Storefront, active: string, lang: Lang): string {
  const s = strings(lang);
  const used = new Set(Object.values(sf.items).map((i) => i.cat));
  const cats = Object.entries(sf.categories).filter(([id]) => used.has(id)) as [string, PublicCategory][];
  if (!cats.length) return "";
  const chip = (id: string, label: string, emoji = "") =>
    `<button type="button" class="chip" data-act="cat" data-cat="${esc(id)}" aria-pressed="${id === active}">${emoji ? `<span aria-hidden="true">${esc(emoji)}</span>` : ""}${esc(label)}</button>`;
  return [chip("all", s.all), ...cats.sort(([, a], [, b]) => a.name.localeCompare(b.name, lang)).map(([id, c]) => chip(id, c.name, c.emoji))].join("");
}

function stepper(id: string, qty: number, name: string, lang: Lang) {
  const s = strings(lang);
  return `<div class="stepper" role="group" aria-label="${esc(name)}">
    <button type="button" data-act="dec" data-id="${esc(id)}" aria-label="${esc(s.less(name))}">${icon.minus}</button>
    <output aria-live="polite">${qty}</output>
    <button type="button" data-act="inc" data-id="${esc(id)}" aria-label="${esc(s.more(name))}">${icon.plus}</button>
  </div>`;
}

export function grid(rows: [string, PublicItem][], cart: Record<string, number>, currency: string, lang: Lang, query: string): string {
  const s = strings(lang);
  if (!rows.length) return `<p class="note">${esc(query ? s.noResults(query) : s.empty)}</p>`;
  return rows
    .map(([id, it]) => {
      const qty = cart[id] ?? 0;
      const variants = it.variants.map((v) => [v.size, v.color].filter(Boolean).join(" ")).filter(Boolean);
      return `<article class="tile${it.inStock ? "" : " out"}">
        <div class="niche" style="--tone:${safeColor(it.color)}"><span class="emoji" aria-hidden="true">${esc(it.emoji)}</span></div>
        <h2 class="name">${esc(it.name)}</h2>
        <p class="unit">${esc(unitLabel(it.unit, lang))}${variants.length ? ` <span class="vars">${esc(s.variants)}: ${esc(variants.join("، "))}</span>` : ""}</p>
        <div class="buy">
          <p class="price">${esc(money(it.price, currency, lang))}</p>
          ${!it.inStock ? `<p class="sold">${esc(s.soldOut)}</p>` : qty ? stepper(id, qty, it.name, lang) : `<button type="button" class="add" data-act="inc" data-id="${esc(id)}" aria-label="${esc(s.addTo(it.name))}">${icon.plus}<span>${esc(s.add)}</span></button>`}
        </div>
      </article>`;
    })
    .join("");
}

export function cartLines(sf: Storefront, cart: Record<string, number>): Line[] {
  return Object.entries(cart)
    .filter(([id, q]) => q > 0 && sf.items[id])
    .map(([id, qty]) => ({ id, qty, item: sf.items[id] }));
}

export function bar(lines: Line[], currency: string, lang: Lang): string {
  const s = strings(lang);
  const count = lines.filter((l) => l.item.inStock).reduce((a, l) => a + l.qty, 0);
  if (!count) return "";
  return `<button type="button" class="barbtn" data-act="open">
    <span class="bicon">${icon.basket}</span>
    <span class="btext"><strong>${esc(s.order)}</strong><span>${esc(s.items(count))}</span></span>
    <span class="btotal">${esc(money(orderTotal(lines), currency, lang))}</span>
    <span class="bcta">${esc(s.review)}</span>
  </button>`;
}

export function sheet(
  lines: Line[], currency: string, lang: Lang, canSend: boolean,
  form: { name: string; phone: string; address: string; note: string },
): string {
  const s = strings(lang);
  const field = (k: keyof typeof form, label: string, type = "text", auto = "") =>
    `<label class="field"><span>${esc(label)} <em>${esc(s.optional)}</em></span>
      ${k === "note" || k === "address"
        ? `<textarea name="${k}" rows="2" autocomplete="${auto}">${esc(form[k])}</textarea>`
        : `<input name="${k}" type="${type}" autocomplete="${auto}" value="${esc(form[k])}"${type === "tel" ? ' dir="ltr" inputmode="tel"' : ""}>`}
    </label>`;
  return `
    <div class="sheet-head">
      <h2 id="sheet-title">${esc(s.order)}</h2>
      <button type="button" class="ghost" data-act="close" aria-label="${esc(s.close)}">${icon.close}</button>
    </div>
    <ul class="lines">
      ${lines.map((l) => `<li class="${l.item.inStock ? "" : "gone"}">
        <span class="lemoji" style="--tone:${safeColor(l.item.color)}" aria-hidden="true">${esc(l.item.emoji)}</span>
        <span class="lname">${esc(l.item.name)}${l.item.inStock ? `<small>${esc(money(l.item.price, currency, lang))}</small>` : `<small>${esc(s.nowUnavailable)}</small>`}</span>
        ${stepper(l.id, l.qty, l.item.name, lang)}
      </li>`).join("")}
    </ul>
    <p class="sum"><span>${esc(s.total)}</span><strong>${esc(money(orderTotal(lines), currency, lang))}</strong></p>
    <form class="form" data-form="order">
      ${field("name", s.name, "text", "name")}
      ${field("phone", s.phone, "tel", "tel")}
      ${field("address", s.address, "text", "street-address")}
      ${field("note", s.note)}
      ${canSend
        ? `<button type="submit" class="send">${icon.whatsapp}<span>${esc(s.send)}</span></button>`
        : `<p class="note">${esc(s.noPhone)}</p>`}
      <button type="button" class="ghost wide" data-act="clear">${esc(s.clear)}</button>
    </form>`;
}
