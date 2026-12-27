/**
 * CI check on Windows (.github/workflows/build.yml): one RAW job through the real print spooler
 * (raw-print.js → koffi → winspool.drv) to a printer whose port is a file. The file must then hold
 * exactly the bytes sent. Not part of the program (package.json → build.files).
 *   node test-raw-print.js "<printer name>" "<port file>"
 */
"use strict";
const fs = require("node:fs");
const rawPrint = require("./raw-print");

const [name, file] = process.argv.slice(2);
if (!name || !file) {
  console.error("usage: node test-raw-print.js <printer> <port file>");
  process.exit(2);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  // a receipt printer's bytes: wake, a line of text, a small picture (GS v 0), feed, cut
  const bytes = Buffer.from([
    0x1b, 0x40, ...Buffer.from("Tahiro POS spooler test\n", "latin1"),
    0x1d, 0x76, 0x30, 0x00, 2, 0, 2, 0, 0xff, 0x00, 0x81, 0x7e,
    0x1b, 0x64, 4, 0x1d, 0x56, 0x42, 0x00,
  ]);
  let refused = "";
  try {
    rawPrint.sendWindows("Tahiro No Such Printer", bytes);
  } catch (e) {
    refused = e.message;
  }
  if (!/printer not found/.test(refused)) throw new Error(`an unknown printer was not refused (${refused || "no error"})`);

  const job = rawPrint.sendWindows(name, bytes);
  console.log(`job ${job} sent to ${name}`);
  // the spooler writes the port file on its own time
  for (let i = 0; i < 60; i++) {
    const got = fs.existsSync(file) ? fs.readFileSync(file) : Buffer.alloc(0);
    if (got.length >= bytes.length) {
      if (!got.subarray(0, bytes.length).equals(bytes) || got.length !== bytes.length) {
        throw new Error(`the printer received other bytes: ${got.toString("hex")} (sent ${bytes.toString("hex")})`);
      }
      console.log(`the printer received the ${bytes.length} bytes unchanged`);
      return;
    }
    await sleep(500);
  }
  throw new Error("nothing reached the printer's port within 30 s");
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
