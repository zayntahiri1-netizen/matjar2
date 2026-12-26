/** Invoice photo → purchase lines: number formats, OCR text, matching. Run: npm test */
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkTotal, fixLine, matchProduct, matchSupplier, nameScore, normalizeScan, parseDate, parseNumber, parseOcrText } from "../src/lib/invoice";
import type { Product, Supplier } from "../src/lib/types";

test("numbers as printed on Moroccan and French invoices", () => {
  assert.equal(parseNumber("1 234,50"), 1234.5);
  assert.equal(parseNumber("1.234,50"), 1234.5);
  assert.equal(parseNumber("1,234.50"), 1234.5);
  assert.equal(parseNumber("12,5"), 12.5);
  assert.equal(parseNumber("1.234"), 1234, "a dot before three digits groups thousands");
  assert.equal(parseNumber("0,750"), 0.75, "a lone comma before three digits is a decimal (kg)");
  assert.equal(parseNumber("١٢٣٫٥"), 123.5);
  assert.equal(parseNumber("145 DH"), 145);
  assert.equal(parseNumber(""), 0);
  assert.equal(parseDate("26/12/2026"), "2026-12-26");
  assert.equal(parseDate("Date : 03-01-27"), "2027-01-03");
  assert.equal(parseDate("31/02/2026"), null);
});

test("a line is made consistent: the printed amount decides", () => {
  assert.deepEqual(fixLine({ name: "Huile 5L", qty: 2, unitPrice: 74, total: 148 }), { name: "Huile 5L", qty: 2, unit: null, unitPrice: 74, total: 148, code: null });
  assert.equal(fixLine({ name: "Sucre", qty: 3, unitPrice: 10, total: 31.5 })!.unitPrice, 10.5, "qty × price ≠ amount → price from the amount");
  assert.equal(fixLine({ name: "Thé", unitPrice: 12, total: 36 })!.qty, 3, "missing quantity found from the amount");
  assert.equal(fixLine({ name: "", qty: 0, unitPrice: 0, total: 0 }), null);
});

test("Gemini's answer is cleaned and checked", () => {
  const inv = normalizeScan({
    supplier: "Sté Atlas Distribution", invoiceNo: "F-2026/451", date: "26/12/2026", currency: "MAD",
    lines: [{ name: "Dattes Mejhoul 5kg", qty: "4", unit: "Box", unitPrice: "120,00", total: "480,00" }, { name: "", total: 0 }],
    discount: "0", total: "480.00",
  });
  assert.equal(inv.lines.length, 1);
  assert.equal(inv.lines[0].unitPrice, 120);
  assert.equal(inv.lines[0].unit, "box");
  assert.equal(inv.date, "2026-12-26");
  assert.deepEqual(checkTotal(inv), { lines: 480, printed: 480, diff: 0 });
});

test("on-device OCR text of a printed invoice becomes lines", () => {
  const text = `ATLAS DISTRIBUTION SARL
Avenue Hassan II, Tétouan
FACTURE N° F-4512
Date : 26/12/2026
Désignation Qté P.U Montant
Dattes Mejhoul boite 5kg 4 120,00 480,00
Huile Lesieur 5L 2 74,50 149,00
Sucre morceaux 1 kg 10 11,20 112,00
Total HT 741,00
TVA 20% 148,20
Total TTC 889,20`;
  const inv = parseOcrText(text);
  assert.equal(inv.supplier, "ATLAS DISTRIBUTION SARL");
  assert.equal(inv.invoiceNo, "F-4512");
  assert.equal(inv.date, "2026-12-26");
  assert.deepEqual(inv.lines.map((l) => [l.qty, l.unitPrice, l.total]), [[4, 120, 480], [2, 74.5, 149], [10, 11.2, 112]]);
  assert.equal(inv.total, 889.2, "the highest total line (TTC)");
});

const p = (id: string, name: string, extra: Partial<Product> = {}) => ({ id, name, active: true, barcode: null, code: null, sku: null, ...extra }) as Product;

test("invoice names are matched to the shop's products and suppliers", () => {
  const products = [p("a", "تمر المجهول"), p("b", "Huile Lesieur 5L"), p("c", "Sucre morceaux 1kg", { barcode: "6111" })];
  assert.equal(matchProduct({ name: "HUILE LESIEUR 5 L", code: null }, products)?.id, "b");
  assert.equal(matchProduct({ name: "Sucre", code: "6111" }, products)?.id, "c", "barcode first");
  assert.equal(matchProduct({ name: "تمر مجهول", code: null }, products)?.id, "a");
  assert.equal(matchProduct({ name: "Farine", code: null }, products), null, "no forced match");
  assert.ok(nameScore("أرز", "ارز") === 1);
  const suppliers = [{ id: "s1", name: "Atlas Distribution" }, { id: "s2", name: "مطاحن الشمال" }] as Supplier[];
  assert.equal(matchSupplier("ATLAS DISTRIBUTION SARL", suppliers)?.id, "s1");
  assert.equal(matchSupplier("Inconnu", suppliers), null);
});

/* Text as Tesseract really returned it for photos of three invoices (fra+eng+ara, one block). */

test("real OCR: a ruled French invoice photographed at an angle (VAT on top of the lines)", () => {
  const text = `STE AGRO NORD SARL
Zone industrielle, lot 12 — Tétouan Tél : 0539 99 12 34
ICE : 001234567000089 RC : 45678
FACTURE N° FA-2026-0915
Date : 24/12/2026 Client : Tahiro
Réf     Désignation                          Qté              P.U        Montant
101     Sucre morceaux 1 kg                   10           11,90           119,00
102      Huile de table 5 L                           6             78,00            468,00
103      Thé vert 200 g                               20              14,25             285,00
104     Farine blanche 25 kg                     2        1120,00         2 240,00
Total HT 3 112,00
TVA 20% 622,40
Total TTC 3 734,40`;
  const inv = parseOcrText(text);
  assert.equal(inv.supplier, "STE AGRO NORD SARL");
  assert.equal(inv.invoiceNo, "FA-2026-0915");
  assert.equal(inv.date, "2026-12-24");
  assert.deepEqual(inv.lines.map((l) => [l.code, l.name, l.qty, l.unitPrice, l.total]), [
    ["101", "Sucre morceaux 1 kg", 10, 11.9, 119],
    ["102", "Huile de table 5 L", 6, 78, 468],
    ["103", "Thé vert 200 g", 20, 14.25, 285],
    ["104", "Farine blanche 25 kg", 2, 1120, 2240],
  ]);
  assert.equal(inv.subtotal, 3112);
  assert.equal(inv.tax, 622.4);
  assert.equal(inv.total, 3734.4);
});

test("real OCR: the quantity column lost and '1 120,00' split by a space", () => {
  const inv = parseOcrText(`Sucre morceaux 1 kg 11,90 119,00
Huile de table 5 L | 6 78,00 468,00
Thé vert 200 g BE) 14,25 285,00
Farine blanche 25 kg | 1 120,00 2 240,00
Total TTC 3 734,40`);
  assert.deepEqual(inv.lines.map((l) => [l.qty, l.unitPrice, l.total]), [[10, 11.9, 119], [6, 78, 468], [20, 14.25, 285], [2, 1120, 2240]]);
});

test("real OCR: an Arabic invoice read right to left, amounts glued together", () => {
  const inv = parseOcrText(` شركة الأطلسللتوزيع
 طنجة — الهاتف 0539 11 2233
 فاتورة رقم2026/118
 التاريخ24/12/2026
                              البيان                    الكمية             الثمنالمبلغ
 سكر حبيبي 2                    &                      10            22,50225,00
 زيت المائدة 5                   لتر                       6           78,00468,00
 دقيق أبيض 1                    &                       30           7,00210,00
 المجموع903,00`);
  assert.equal(inv.supplier, "شركة الأطلسللتوزيع");
  assert.equal(inv.invoiceNo, "2026/118");
  assert.equal(inv.date, "2026-12-24");
  assert.deepEqual(inv.lines.map((l) => [l.qty, l.unitPrice, l.total]), [[10, 22.5, 225], [6, 78, 468], [30, 7, 210]]);
  assert.equal(inv.total, 903);
  const products = [p("s", "سكر حبيبي 2 كغ"), p("z", "زيت المائدة 5 لتر"), p("d", "دقيق أبيض 1 كغ")];
  assert.deepEqual(inv.lines.map((l) => matchProduct(l, products)?.id), ["s", "z", "d"]);
});

test("real OCR: an Arabic invoice in visual order (amount first, name last), with edge noise", () => {
  const L = "\u200e", R = "\u200f";
  const inv = parseOcrText(`33 22 11 0539 wil — ${R}طبحة${L}
${L}2026/118 ${R}فاتورة رقم${L}         |
24/12/2026 ${R}التاريخ${L}          ;
                                    ${R}البيان                       الكمية                الثمنالمبلغ${L}            0
225,00            22,50                       10                     & 2 ${R}سكر حبيبي${L}          |
468,00             78,00                         6          ${R}إٍ زيت المائدة 5                     لتر${L}
210,00             7,00                           30 ${R}أبيض 1                        كغ${L} 345)           ١
 ${R}كاك ل    ا   دادا${L} ee ee I LL 0e 20   _    -         -         cas ${R}يتا${L}              I
903,00 ${R}المجموع${L}
|
ER SE EE RÉ ${R}الو${L} SNS ES res i i anis dar die     re SC         LL.                                       |`);
  assert.equal(inv.invoiceNo, "2026/118");
  assert.deepEqual(inv.lines.map((l) => [l.qty, l.unitPrice, l.total]), [[10, 22.5, 225], [6, 78, 468], [30, 7, 210]]);
  assert.equal(inv.total, 903);
  assert.equal(inv.supplier, null, "no line of noise is taken for the supplier");
});

test("real OCR: a receipt ('24 x 7.20') and a total read without its decimal comma", () => {
  const inv = parseOcrText(`MARJANE GROS
Bon de livraison BL 77812
Date 23-12-2026
Lait 1L          24 x 7.20    172.80
Eau 1.5L         36 x 4.50    162.00
Biscuit choco    12 x 3.00     36.00
NET A PAYER 37080`);
  assert.equal(inv.supplier, "MARJANE GROS");
  assert.equal(inv.invoiceNo, "77812");
  assert.equal(inv.date, "2026-12-23");
  assert.deepEqual(inv.lines.map((l) => [l.name, l.qty, l.unitPrice, l.total]), [["Lait 1L", 24, 7.2, 172.8], ["Eau 1.5L", 36, 4.5, 162], ["Biscuit choco", 12, 3, 36]]);
  assert.equal(inv.total, 370.8, "37080 is 370,80 without its comma (the lines say so)");
});

test("OCR rows that are not product lines stay out", () => {
  const inv = parseOcrText(`Tél : 0539 99 12 34
Total Quartz 5W30 2 95,00 190,00
Remise 5% 9,50
Net à payer 180,50`);
  assert.deepEqual(inv.lines.map((l) => [l.name, l.qty, l.unitPrice, l.total]), [["Total Quartz 5W30", 2, 95, 190]], "a brand called Total is still a product");
  assert.equal(inv.discount, 9.5);
  assert.equal(inv.total, 180.5);
  const codes = [p("x", "Lait 1L", { code: "101" }), p("y", "Sucre morceaux 1 kg")];
  assert.equal(matchProduct({ name: "Sucre morceaux 1 kg", code: "101" }, codes)?.id, "y", "a supplier's reference equal to one of the shop's codes does not win over the name");
});

test("an invoice line without a unit takes the product's pack whose cost matches its price", async () => {
  const { unitForPrice } = await import("../src/lib/cart");
  const oil = { ...p("o", "زيت المائدة 5 لتر"), baseUnit: "l", conversions: [{ unit: "bottle", factor: 5 }], costPrice: 15.6, sellPrice: 18 } as Product;
  assert.equal(unitForPrice(oil, 78), "bottle", "78 is the price of a 5 L bottle, not of a litre");
  assert.equal(unitForPrice(oil, 15.9), "l");
  assert.equal(unitForPrice(oil, 78, "l"), "l", "a unit printed on the invoice wins");
  const dates = { ...p("d", "تمر"), baseUnit: "kg", conversions: [{ unit: "box", factor: 5, price: 145 }], costPrice: 0, sellPrice: 45 } as Product;
  assert.equal(unitForPrice(dates, 130), "box", "no cost yet: the selling price is the guide");
});
