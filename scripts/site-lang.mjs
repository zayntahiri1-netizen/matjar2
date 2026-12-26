/**
 * Runs after `next build`. Every page shares one <html> tag (Arabic, right to left); the French and
 * English store pages get their own language and direction written into the file, for search
 * engines that read the tag without running the page's script.
 */
import fs from "node:fs";

for (const [file, lang] of [["out/store/fr.html", "fr"], ["out/store/en.html", "en"]]) {
  if (!fs.existsSync(file)) continue;
  const html = fs.readFileSync(file, "utf8");
  const fixed = html.replace('<html lang="ar" dir="rtl"', `<html lang="${lang}" dir="ltr"`);
  if (fixed !== html) fs.writeFileSync(file, fixed);
}
