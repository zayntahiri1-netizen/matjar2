/**
 * The Termux deploy script runs on Android, where bash's [[ … =~ … ]] uses Android's own regular
 * expressions (NetBSD's): they refuse repeat counts above 255 ("invalid repetition count(s)") and
 * have no GNU escapes such as \s or \d. Every pattern in the script must stay inside that.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SCRIPT = readFileSync(join(process.cwd(), "scripts", "termux-deploy.sh"), "utf8");

/** the regular expression of every [[ … =~ PATTERN ]] in the script, with its line */
const PATTERNS = SCRIPT.split("\n").flatMap((text, i) =>
  [...text.matchAll(/=~\s+(\S+)\s+\]\]/g)].map((m) => ({ line: i + 1, re: m[1] })),
);

test("the deploy script's patterns are read", () => {
  assert.ok(PATTERNS.length >= 10, `only ${PATTERNS.length} patterns found`);
  assert.ok(PATTERNS.some((p) => p.re.startsWith("^sbp_")), "the Supabase token check is missing");
});

test("no repeat count above 255 (Android's limit)", () => {
  for (const { line, re } of PATTERNS) {
    for (const m of re.matchAll(/\{(\d+)(?:,(\d*))?\}/g)) {
      const counts = [m[1], m[2]].filter(Boolean).map(Number);
      assert.ok(counts.every((n) => n <= 255), `line ${line}: ${m[0]} in ${re}`);
    }
  }
});

test("no GNU escapes (\\s, \\d, \\w, \\b …) and no quotes inside the patterns", () => {
  for (const { line, re } of PATTERNS) {
    assert.doesNotMatch(re, /\\[A-Za-z]/, `line ${line}: ${re}`);
    assert.doesNotMatch(re, /["']/, `line ${line}: ${re}`);
  }
});
