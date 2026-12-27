/**
 * ESC/POS bytes, byte by byte: what a receipt printer receives for a picture (lib/escpos.ts).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CUT, DRAWER, ESC_INIT, columnBlocks, fitWidth, rasterBlocks, receiptBytes, toBase64, toMono, trimRows, type Mono,
} from "../src/lib/escpos";

/** a picture from rows of "#" (black) and "." (white) */
const pic = (...rows: string[]): Mono => ({
  width: rows[0].length,
  height: rows.length,
  bits: Uint8Array.from(rows.join("").split("").map((c) => (c === "#" ? 1 : 0))),
});
const rowsOf = (m: Mono) => Array.from({ length: m.height }, (_, y) => Array.from(m.bits.subarray(y * m.width, (y + 1) * m.width)).map((b) => (b ? "#" : ".")).join(""));

test("pixels → black and white: dark ink black, light grey and transparent white", () => {
  const rgba = [0, 0, 0, 255, 255, 255, 255, 255, 150, 150, 150, 255, 200, 200, 200, 255, 0, 0, 0, 0];
  const m = toMono(rgba, 5, 1, 165);
  assert.deepEqual(Array.from(m.bits), [1, 0, 1, 0, 0]);
  assert.deepEqual(Array.from(toMono(rgba, 5, 1, 128).bits), [1, 0, 0, 0, 0]);
});

test("white rows above and below are dropped, a margin kept", () => {
  const m = pic("....", "....", ".#..", "..#.", "....", "....", "....");
  assert.deepEqual(rowsOf(trimRows(m, 1)), ["....", ".#..", "..#.", "...."]);
  assert.deepEqual(rowsOf(trimRows(m, 0)), [".#..", "..#."]);
  assert.equal(trimRows(pic("....", "....")).height, 0);
});

test("the picture is centred on a wider line and cut evenly from a narrower one", () => {
  assert.deepEqual(rowsOf(fitWidth(pic("##"), 6)), ["..##.."]);
  assert.deepEqual(rowsOf(fitWidth(pic("#..#.."), 4)), ["..#."]);
  const same = pic("#.");
  assert.equal(fitWidth(same, 2), same);
});

test("GS v 0: header, bytes per row, leftmost dot in the highest bit", () => {
  const m = pic("#.......#.......", "........########", "#..............#");
  const b = rasterBlocks(m);
  assert.deepEqual(Array.from(b.subarray(0, 8)), [0x1d, 0x76, 0x30, 0x00, 2, 0, 3, 0]);
  assert.deepEqual(Array.from(b.subarray(8)), [0x80, 0x80, 0x00, 0xff, 0x80, 0x01]);
});

test("GS v 0: a width that is not a whole byte is padded with white", () => {
  const b = rasterBlocks(pic("##########"));
  assert.deepEqual(Array.from(b), [0x1d, 0x76, 0x30, 0x00, 2, 0, 1, 0, 0xff, 0xc0]);
});

test("GS v 0: tall pictures go in bands", () => {
  const m: Mono = { width: 8, height: 300, bits: new Uint8Array(8 * 300).fill(1) };
  const b = rasterBlocks(m, 128);
  const heights: number[] = [];
  for (let at = 0; at < b.length;) {
    assert.deepEqual(Array.from(b.subarray(at, at + 4)), [0x1d, 0x76, 0x30, 0x00]);
    const rows = b[at + 6] | (b[at + 7] << 8);
    heights.push(rows);
    at += 8 + rows * (b[at + 4] | (b[at + 5] << 8));
  }
  assert.deepEqual(heights, [128, 128, 44]);
});

test("ESC * 33: 24-row bands column by column, top dot in the highest bit", () => {
  const rows = Array.from({ length: 24 }, (_, y) => (y === 0 ? "#." : y === 23 ? ".#" : ".."));
  const b = columnBlocks(pic(...rows));
  assert.deepEqual(Array.from(b.subarray(0, 3)), [0x1b, 0x33, 24]);
  assert.deepEqual(Array.from(b.subarray(3, 8)), [0x1b, 0x2a, 33, 2, 0]);
  assert.deepEqual(Array.from(b.subarray(8, 14)), [0x80, 0, 0, 0, 0, 0x01]);
  assert.deepEqual(Array.from(b.subarray(14)), [0x0a, 0x1b, 0x32]);
});

test("a whole job: wake, drawer, each copy with its feed and cut", () => {
  const m = pic("########");
  const picture = rasterBlocks(m);
  const one = receiptBytes(m, { command: "raster", feed: 4, cut: true, drawer: false, copies: 1 });
  assert.deepEqual(Array.from(one), [...ESC_INIT, ...picture, 0x1b, 0x64, 4, ...CUT]);
  const two = receiptBytes(m, { command: "raster", feed: 3, cut: false, drawer: true, copies: 2 });
  assert.deepEqual(Array.from(two), [...ESC_INIT, ...DRAWER, ...picture, 0x1b, 0x64, 3, ...picture, 0x1b, 0x64, 3]);
  const older = receiptBytes(m, { command: "column", feed: 0, cut: true, drawer: false, copies: 1 });
  assert.deepEqual(Array.from(older.subarray(0, 5)), [...ESC_INIT, 0x1b, 0x33, 24]);
});

test("base64 of a large job matches Node's", () => {
  const bytes = Uint8Array.from({ length: 100_003 }, (_, i) => (i * 7919) & 0xff);
  assert.equal(toBase64(bytes), Buffer.from(bytes).toString("base64"));
});
