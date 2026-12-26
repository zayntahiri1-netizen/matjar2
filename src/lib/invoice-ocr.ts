/**
 * Reads an invoice photo ON THE DEVICE with Tesseract (French, English and Arabic): nothing is
 * sent anywhere. Less accurate than Gemini, so its lines always go through the review screen.
 * The first use downloads the recognition engine and languages (a few MB, then cached).
 *
 * Before reading, the photo is cleaned (invoice-image.ts): straightened, its light evened out and
 * its table borders erased — on a ruled invoice the borders otherwise make Tesseract drop the
 * quantity and price cells.
 */
import { parseOcrText, type ScannedInvoice } from "@/lib/invoice";
import { cleanForOcr, grayFromRGBA, rgbaFromGray } from "@/lib/invoice-image";

export type OcrProgress = (share: number, step: "load" | "read") => void;

/** About 1800 px wide (text a good size for Tesseract), never more than ~4.5 million pixels. */
const TARGET_WIDTH = 1800;
const MAX_PIXELS = 4_500_000;

async function bitmapOf(image: Blob): Promise<ImageBitmap> {
  try {
    // photos keep their camera orientation (EXIF)
    return await createImageBitmap(image, { imageOrientation: "from-image" });
  } catch {
    return await createImageBitmap(image);
  }
}

function canvasBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/png"));
}

/** The picture Tesseract reads best: scaled, straight, evenly lit, without table borders. */
export async function prepareForOcr(image: Blob): Promise<{ blob: Blob; angle: number }> {
  const bmp = await bitmapOf(image);
  let scale = Math.min(2.5, TARGET_WIDTH / Math.max(1, bmp.width));
  if (bmp.width * bmp.height * scale * scale > MAX_PIXELS) scale = Math.sqrt(MAX_PIXELS / (bmp.width * bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale)), h = Math.max(1, Math.round(bmp.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) { bmp.close?.(); return { blob: image, angle: 0 }; }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  try {
    const { image: clean, angle } = cleanForOcr(grayFromRGBA(ctx.getImageData(0, 0, w, h).data, w, h));
    const out = document.createElement("canvas");
    out.width = clean.w;
    out.height = clean.h;
    const octx = out.getContext("2d");
    if (!octx) throw new Error("no canvas");
    octx.putImageData(new ImageData(rgbaFromGray(clean), clean.w, clean.h), 0, 0);
    const blob = await canvasBlob(out);
    if (blob) return { blob, angle };
  } catch {
    // not enough memory on an old phone: the scaled grey picture still reads
  }
  ctx.filter = "grayscale(1) contrast(1.35)";
  ctx.drawImage(canvas, 0, 0);
  return { blob: (await canvasBlob(canvas)) ?? image, angle: 0 };
}

export async function readInvoiceOCR(image: Blob, onProgress?: OcrProgress): Promise<{ text: string; invoice: ScannedInvoice }> {
  const { createWorker, PSM } = await import("tesseract.js");
  const worker = await createWorker(["fra", "eng", "ara"], 1, {
    logger: (m: { status: string; progress: number }) => onProgress?.(m.progress ?? 0, m.status === "recognizing text" ? "read" : "load"),
  });
  try {
    // one block of text read line by line across the page: each invoice row stays one line of
    // text with its quantity, price and amount (the automatic layout splits tables into columns)
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK, preserve_interword_spaces: "1" });
    const { blob } = await prepareForOcr(image);
    const { data } = await worker.recognize(blob);
    const text = data.text ?? "";
    return { text, invoice: parseOcrText(text) };
  } finally {
    await worker.terminate().catch(() => undefined);
  }
}
