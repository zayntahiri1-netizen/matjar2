/**
 * ESC/POS for receipt printers (Epson, Xprinter, WDLink, Gprinter, Rongta, HPRT, Sunmi, Bixolon…).
 * The receipt goes as one black-and-white picture, so every language, font, frame and barcode comes
 * out as it is on screen, whatever characters the printer itself knows. A picture can be sent two ways,
 * because printers differ:
 *  • "raster" (GS v 0): nearly every printer made in the last twenty years;
 *  • "column" (ESC * 33): older printers that ignore GS v 0.
 * Pure functions (no browser): lib/printing.ts draws the picture, the wrappers send the bytes.
 */

export type EscPosCommand = "raster" | "column";

/** A black-and-white picture: `bits[y * width + x]` is 1 for a black dot. */
export type Mono = { width: number; height: number; bits: Uint8Array };

/** Dots per line for each paper width, as most printers come (203 dpi: 8 dots a millimetre). */
export const PAPER_DOTS = { "58": 384, "80": 576 } as const;

/** How dark a grey dot must be to print black (0–255): higher prints darker. */
export const DARKNESS = { light: 128, normal: 165, dark: 200 } as const;
export type Darkness = keyof typeof DARKNESS;

/** RGBA pixels (as a canvas gives them) → black and white; transparent counts as white paper. */
export function toMono(rgba: ArrayLike<number>, width: number, height: number, threshold: number = DARKNESS.normal): Mono {
  const bits = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < bits.length; i += 1, p += 4) {
    const a = rgba[p + 3] / 255;
    const lum = (rgba[p] * 299 + rgba[p + 1] * 587 + rgba[p + 2] * 114) / 1000;
    const onWhite = lum * a + 255 * (1 - a);
    bits[i] = onWhite < threshold ? 1 : 0;
  }
  return { width, height, bits };
}

const rowIsWhite = (m: Mono, y: number) => {
  for (let x = 0, i = y * m.width; x < m.width; x += 1, i += 1) if (m.bits[i]) return false;
  return true;
};

/** Drops the white rows above and below the receipt (paper is not wasted), keeping `margin` rows. */
export function trimRows(m: Mono, margin = 8): Mono {
  let top = 0;
  while (top < m.height && rowIsWhite(m, top)) top += 1;
  if (top === m.height) return { width: m.width, height: 0, bits: new Uint8Array(0) };
  let bottom = m.height - 1;
  while (bottom > top && rowIsWhite(m, bottom)) bottom -= 1;
  const from = Math.max(0, top - margin);
  const to = Math.min(m.height - 1, bottom + margin);
  const height = to - from + 1;
  return { width: m.width, height, bits: m.bits.slice(from * m.width, (to + 1) * m.width) };
}

/** The picture at exactly the printer's width: centred when narrower, the same cut from both sides when wider. */
export function fitWidth(m: Mono, dots: number): Mono {
  if (m.width === dots) return m;
  const bits = new Uint8Array(dots * m.height);
  const shift = Math.floor((dots - m.width) / 2);
  for (let y = 0; y < m.height; y += 1) {
    for (let x = 0; x < dots; x += 1) {
      const sx = x - shift;
      if (sx >= 0 && sx < m.width) bits[y * dots + x] = m.bits[y * m.width + sx];
    }
  }
  return { width: dots, height: m.height, bits };
}

/** One row of dots → bytes, eight dots a byte, the leftmost dot in the highest bit. */
function packRow(m: Mono, y: number, out: Uint8Array, at: number): void {
  const bytes = Math.ceil(m.width / 8);
  for (let b = 0; b < bytes; b += 1) {
    let v = 0;
    for (let k = 0; k < 8; k += 1) {
      const x = b * 8 + k;
      if (x < m.width && m.bits[y * m.width + x]) v |= 0x80 >> k;
    }
    out[at + b] = v;
  }
}

/** GS v 0, in bands of `band` rows so that printers with a small memory keep up. */
export function rasterBlocks(m: Mono, band = 128): Uint8Array {
  const rowBytes = Math.ceil(m.width / 8);
  const parts: Uint8Array[] = [];
  for (let y0 = 0; y0 < m.height; y0 += band) {
    const rows = Math.min(band, m.height - y0);
    const part = new Uint8Array(8 + rowBytes * rows);
    part.set([0x1d, 0x76, 0x30, 0x00, rowBytes & 0xff, rowBytes >> 8, rows & 0xff, rows >> 8]);
    for (let r = 0; r < rows; r += 1) packRow(m, y0 + r, part, 8 + r * rowBytes);
    parts.push(part);
  }
  return concat(...parts);
}

/** ESC * 33 (24-dot double density): bands of 24 rows sent column by column, three bytes a column. */
export function columnBlocks(m: Mono): Uint8Array {
  const parts: Uint8Array[] = [Uint8Array.of(0x1b, 0x33, 24)]; // line spacing = 24 dots: bands touch
  for (let y0 = 0; y0 < m.height; y0 += 24) {
    const part = new Uint8Array(5 + m.width * 3 + 1);
    part.set([0x1b, 0x2a, 33, m.width & 0xff, m.width >> 8]);
    for (let x = 0; x < m.width; x += 1) {
      for (let k = 0; k < 3; k += 1) {
        let v = 0;
        for (let bit = 0; bit < 8; bit += 1) {
          const y = y0 + k * 8 + bit;
          if (y < m.height && m.bits[y * m.width + x]) v |= 0x80 >> bit;
        }
        part[5 + x * 3 + k] = v;
      }
    }
    part[part.length - 1] = 0x0a;
    parts.push(part);
  }
  parts.push(Uint8Array.of(0x1b, 0x32)); // default line spacing again
  return concat(...parts);
}

export type EscPosJob = {
  command: EscPosCommand;
  /** blank lines after the receipt, so it clears the cutter */
  feed: number;
  cut: boolean;
  /** open the cash drawer plugged into the printer */
  drawer: boolean;
  copies: number;
};

export const ESC_INIT = Uint8Array.of(0x1b, 0x40);
/** feed n lines (ESC d n) */
export const feedLines = (n: number) => Uint8Array.of(0x1b, 0x64, Math.max(0, Math.min(255, Math.round(n))));
/** feed to the cutter and cut, leaving a small hinge (GS V 66 0) */
export const CUT = Uint8Array.of(0x1d, 0x56, 0x42, 0x00);
/** a pulse on the drawer's pin 2: 50 ms on, 500 ms off (ESC p 0 25 250) */
export const DRAWER = Uint8Array.of(0x1b, 0x70, 0x00, 25, 250);

/** The whole job: wake the printer, open the drawer if asked, then each copy with its feed and cut. */
export function receiptBytes(m: Mono, job: EscPosJob): Uint8Array {
  const picture = job.command === "column" ? columnBlocks(m) : rasterBlocks(m);
  const parts: Uint8Array[] = [ESC_INIT];
  if (job.drawer) parts.push(DRAWER);
  const copies = Math.max(1, Math.min(5, Math.round(job.copies) || 1));
  for (let c = 0; c < copies; c += 1) {
    parts.push(picture, feedLines(job.feed));
    if (job.cut) parts.push(CUT);
  }
  return concat(...parts);
}

export function concat(...parts: (Uint8Array | readonly number[])[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** Bytes → base64, in slices (one call per byte would be slow, one call for all can overflow the stack). */
export function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
