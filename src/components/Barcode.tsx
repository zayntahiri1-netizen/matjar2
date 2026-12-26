"use client";

import React, { useEffect, useRef } from "react";
import JsBarcode from "jsbarcode";

/** A printable barcode: EAN-13 for 12–13 digits, CODE128 for anything else (labels, coupon codes). */
export function Barcode({ value, height = 38, width = 1.5, fontSize = 11 }: { value: string; height?: number; width?: number; fontSize?: number }) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (!ref.current || !value) return;
    const tryFormat = (format: string) => {
      JsBarcode(ref.current as unknown as SVGElement, value, { format, height, width, displayValue: true, fontSize, margin: 2, background: "#ffffff", lineColor: "#0b1c31" });
    };
    try {
      if (/^\d{12,13}$/.test(value)) tryFormat("EAN13");
      else tryFormat("CODE128");
    } catch {
      try { tryFormat("CODE128"); } catch { /* unusable code */ }
    }
  }, [value, height, width, fontSize]);
  return <svg ref={ref} className="mx-auto block max-w-full" />;
}
