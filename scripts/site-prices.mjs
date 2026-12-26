/**
 * Runs in GitHub Actions before the website is built: reads the subscription prices that the platform
 * owner saved in his panel (platform/config, readable by everyone) so the store page is built with
 * them. Any failure keeps the default prices of src/lib/site-prices.ts; the page also updates its
 * prices in the browser (components/site/LivePrices.tsx).
 */
import fs from "node:fs";

const CONFIG = "https://firestore.googleapis.com/v1/projects/matjar1-a6721/databases/(default)/documents/platform/config";
const FIELDS = [
  ["NEXT_PUBLIC_PRICE_FIRST_MAD", "firstMad"],
  ["NEXT_PUBLIC_PRICE_MONTHLY_MAD", "monthlyMad"],
  ["NEXT_PUBLIC_PRICE_FIRST_USD", "first"],
  ["NEXT_PUBLIC_PRICE_MONTHLY_USD", "monthly"],
];

try {
  const res = await fetch(CONFIG, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const fields = (await res.json()).fields ?? {};
  const lines = [];
  for (const [env, key] of FIELDS) {
    const v = fields[key];
    const n = v ? Number(v.integerValue ?? v.doubleValue) : NaN;
    if (Number.isFinite(n) && n > 0 && n < 1e6) lines.push(`${env}=${n}`);
  }
  if (lines.length && process.env.GITHUB_ENV) fs.appendFileSync(process.env.GITHUB_ENV, `${lines.join("\n")}\n`);
  console.log(lines.length ? `store page prices: ${lines.join(", ")}` : "store page prices: defaults");
} catch (e) {
  console.log(`store page prices: defaults (${e instanceof Error ? e.message : e})`);
}
