/**
 * QR + barcode generation for printed documents.
 *
 * Both encoders produce data URLs / SVG markup so the output survives
 * browser print and PDF export (no canvas re-paint, no external requests).
 *
 * Shared TypeScript module (browser + server safe).
 */
import QRCode from "qrcode";
import JsBarcode from "jsbarcode";
import type { BarcodeSymbology } from "./types";

/** PNG data URL for a QR payload. Returns "" on failure — never throws. */
export async function makeQrDataUrl(value: string, sizePx = 320): Promise<string> {
  const v = (value ?? "").trim();
  if (!v) return "";
  try {
    return await QRCode.toDataURL(v, {
      errorCorrectionLevel: "M",
      margin: 1,
      width: Math.max(96, Math.min(1024, Math.round(sizePx))),
      color: { dark: "#000000", light: "#ffffff" },
    });
  } catch {
    return "";
  }
}

/**
 * Inline SVG markup for a barcode. Uses JsBarcode's SVG renderer against a
 * detached element, so it works without a live layout pass.
 *
 * Code128 encodes ASCII 32..126; anything else is stripped. Returns "" when the
 * payload cannot be encoded so callers can hide the block cleanly.
 */
export function makeBarcodeSvg(
  value: string,
  opts: { symbology: BarcodeSymbology; heightPx?: number; showText?: boolean } = {
    symbology: "code128",
  },
): string {
  if (opts.symbology === "none") return "";
  const payload = (value ?? "").replace(/[^\x20-\x7e]/g, "").trim();
  if (!payload) return "";
  if (typeof document === "undefined") return "";
  try {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    JsBarcode(svg, payload, {
      format: "CODE128",
      width: 1.6,
      height: Math.max(24, Math.min(220, Math.round(opts.heightPx ?? 48))),
      displayValue: opts.showText !== false,
      font: "monospace",
      fontSize: 12,
      textMargin: 2,
      margin: 0,
      background: "#ffffff",
      lineColor: "#000000",
    });
    svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
    return svg.outerHTML;
  } catch {
    return "";
  }
}
