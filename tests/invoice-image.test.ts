/** Cleaning invoice photos before on-device OCR (straighten, even light, erase borders). Run: npm test */
import { test } from "node:test";
import assert from "node:assert/strict";
import { adaptiveThreshold, cleanForOcr, estimateSkew, flattenLight, removeLines, rotate, type Gray } from "../src/lib/invoice-image";

/** rows of short dark dashes, like lines of text, on white paper */
function page(w = 800, h = 600): Gray {
  const px = new Uint8Array(w * h).fill(245);
  for (let row = 0; row < 12; row++) {
    for (let x = 40; x < w - 40; x++) {
      if (x % 23 > 15) continue;
      for (let t = 0; t < 8; t++) px[(40 + row * 45 + t) * w + x] = 25;
    }
  }
  return { w, h, px };
}
const ink = (g: Gray) => g.px.reduce((n, v) => n + (v < 128 ? 1 : 0), 0);

test("the angle of the text is found and undone", () => {
  const g = page();
  assert.equal(estimateSkew(g), 0);
  for (const deg of [-3, 2.5, 6]) {
    const tilted = rotate(g, -deg); // turned clockwise: lines go down to the right
    const a = estimateSkew(tilted);
    assert.ok(Math.abs(a - deg) < 0.2, `estimated ${a} for ${deg}`);
    assert.ok(Math.abs(estimateSkew(rotate(tilted, a))) < 0.15);
  }
});

test("table borders are erased, letters are kept", () => {
  const w = 600, h = 300, px = new Uint8Array(w * h).fill(255);
  for (let x = 10; x < 590; x++) { px[100 * w + x] = 0; px[101 * w + x] = 0; }
  for (let y = 10; y < 290; y++) px[y * w + 300] = 0;
  for (let y = 150; y < 180; y++) for (let x = 50; x < 54; x++) px[y * w + x] = 0; // a letter's stroke
  const mask = new Uint8Array(w * h);
  removeLines({ w, h, px }, { mask });
  assert.equal(ink({ w, h, px }), 30 * 4);
  assert.ok(mask.reduce((n, v) => n + v, 0) >= 580 * 2 + 270);
});

test("a shadow across the page is evened out", () => {
  const g = page();
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (y > 200 && y < 400) g.px[y * g.w + x] = Math.round(g.px[y * g.w + x] * 0.55);
  const flat = flattenLight(g);
  const paper = (img: Gray, y: number) => img.px[y * img.w + 20];
  assert.ok(Math.abs(paper(flat, 100) - paper(flat, 300)) < 25, `${paper(flat, 100)} vs ${paper(flat, 300)}`);
  // the text inside the shadow is still dark and the paper light, so a threshold separates them
  const bw = adaptiveThreshold(flat);
  assert.ok(Math.abs(ink(bw) - ink(adaptiveThreshold(page()))) < ink(bw) * 0.15);
});

test("the whole clean-up on a tilted ruled table", () => {
  const w = 900, h = 500, px = new Uint8Array(w * h).fill(240);
  for (const y of [80, 160, 240, 320]) for (let x = 60; x < 840; x++) { px[y * w + x] = 30; px[(y + 1) * w + x] = 30; }
  for (const x of [60, 300, 600, 839]) for (let y = 80; y < 322; y++) px[y * w + x] = 30;
  for (let row = 0; row < 3; row++) for (let x = 90; x < 280; x++) if (x % 14 < 9) for (let t = 0; t < 10; t++) px[(110 + row * 80 + t) * w + x] = 30;
  const tilted = rotate({ w, h, px }, -2);
  const { image, angle, cleared } = cleanForOcr(tilted);
  assert.ok(Math.abs(angle - 2) < 0.25, String(angle));
  assert.ok(cleared > 2500, `cleared ${cleared}`);
  const left = ink(image);
  assert.ok(left > 3 * 136 * 10 * 0.6 && left < 3 * 136 * 10 * 1.8, `text pixels left: ${left}`);
});
