/**
 * Generates every raster icon the platforms need (Play Store, AppGallery/Huawei,
 * iOS, desktop wrappers) from the single vector brand mark in src/app/icon.svg.
 * Run: node scripts/generate-icons.mjs
 */
import sharp from "sharp";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const OUT = path.join(ROOT, "public", "icons");
const SRC = path.join(ROOT, "src", "app", "icon.svg");

/** Monochrome variant for Android 13+ themed icons (white on transparent). */
const MONO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <path d="M256 78l132 46v118c0 84-56 152-132 182-76-30-132-98-132-182V124z" fill="#ffffff"/>
  <path d="M180 132h152v46h-52v96h-48v-96h-52z" fill="#06121f"/>
  <g fill="#06121f">
    <rect x="168" y="300" width="12" height="66" rx="6"/><rect x="192" y="300" width="7" height="66" rx="3.5"/>
    <rect x="210" y="300" width="14" height="66" rx="7"/><rect x="236" y="300" width="7" height="66" rx="3.5"/>
    <rect x="255" y="300" width="12" height="66" rx="6"/><rect x="279" y="300" width="7" height="66" rx="3.5"/>
    <rect x="298" y="300" width="14" height="66" rx="7"/><rect x="324" y="300" width="7" height="66" rx="3.5"/>
  </g>
</svg>`;

async function main() {
  if (!existsSync(OUT)) await mkdir(OUT, { recursive: true });
  const svg = await readFile(SRC);

  const sizes = [
    { file: "icon-72.png", size: 72 },
    { file: "icon-96.png", size: 96 },
    { file: "icon-128.png", size: 128 },
    { file: "icon-144.png", size: 144 },
    { file: "icon-192.png", size: 192 },
    { file: "icon-384.png", size: 384 },
    { file: "icon-512.png", size: 512 },
  ];
  for (const s of sizes) {
    await sharp(svg, { density: 384 }).resize(s.size, s.size).png().toFile(path.join(OUT, s.file));
    console.log("✓", s.file);
  }

  // maskable (Android adaptive icons): 80 % safe zone over a solid brand background
  const base = await sharp(svg, { density: 384 }).resize(512, 512).png().toBuffer();
  const inner = await sharp(base).resize(410, 410).png().toBuffer();
  const bg = await sharp({
    create: { width: 512, height: 512, channels: 4, background: { r: 6, g: 18, b: 31, alpha: 1 } },
  }).png().toBuffer();
  await sharp(bg).composite([{ input: inner, top: 51, left: 51 }]).png().toFile(path.join(OUT, "maskable-512.png"));
  await sharp(bg).composite([{ input: await sharp(inner).resize(154, 154).png().toBuffer(), top: 51, left: 51 }])
    .png().resize(192, 192).toFile(path.join(OUT, "maskable-192.png"));
  console.log("✓ maskable-512.png / maskable-192.png");

  // monochrome (Android themed icons)
  await sharp(Buffer.from(MONO), { density: 384 }).resize(512, 512).png().toFile(path.join(OUT, "monochrome-512.png"));
  console.log("✓ monochrome-512.png");

  // iOS / iPadOS home screen + legacy favicon
  await sharp(svg, { density: 384 }).resize(180, 180).png().toFile(path.join(OUT, "apple-touch-icon.png"));
  await sharp(svg, { density: 384 }).resize(32, 32).png().toFile(path.join(OUT, "favicon-32.png"));
  await sharp(svg, { density: 384 }).resize(16, 16).png().toFile(path.join(OUT, "favicon-16.png"));
  console.log("✓ apple-touch-icon.png / favicon-32.png / favicon-16.png");

  // Play Store / AppGallery listing artwork (512 icon + 1024 promo tile)
  await sharp(svg, { density: 384 }).resize(512, 512).png().toFile(path.join(OUT, "store-icon-512.png"));
  const tile = await sharp({
    create: { width: 1024, height: 500, channels: 4, background: { r: 7, g: 26, b: 52, alpha: 1 } },
  }).png().toBuffer();
  await sharp(tile)
    .composite([{ input: await sharp(base).resize(360, 360).png().toBuffer(), top: 70, left: 60 }])
    .png().toFile(path.join(OUT, "store-feature-1024x500.png"));
  console.log("✓ store-icon-512.png / store-feature-1024x500.png");

  await writeFile(
    path.join(OUT, "README.txt"),
    `Tahiro POS icons — generated from src/app/icon.svg by scripts/generate-icons.mjs\nRegenerate: node scripts/generate-icons.mjs\n`,
  );
  console.log("\nAll icons written to public/icons/");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
