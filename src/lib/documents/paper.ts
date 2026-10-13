/**
 * Paper registry for the document engine.
 *
 * Every printable format is declared once here with its physical dimensions and
 * safe margins, so templates and the print stylesheet stay in sync. Sizes are
 * in millimetres because `@page { size: … }` and print layout are physical.
 *
 * Shared TypeScript module.
 */
import type { PaperSizeId } from "./types";

export type PaperSpec = {
  id: PaperSizeId;
  label: string;
  /** Short hint shown in admin settings. */
  hint: string;
  width_mm: number;
  height_mm: number;
  /** Content margins. */
  margin_mm: { top: number; right: number; bottom: number; left: number };
  /** Base font size in points for this format. */
  base_pt: number;
  /** Formats narrower than 120mm render the single-column compact layout. */
  narrow: boolean;
  /** Continuous roll (thermal) — no fixed page height in print. */
  continuous: boolean;
};

export const PAPER_SIZES: Record<PaperSizeId, PaperSpec> = {
  a4: {
    id: "a4",
    label: "A4",
    hint: "210 × 297 mm — standard invoice sheet",
    width_mm: 210,
    height_mm: 297,
    margin_mm: { top: 14, right: 14, bottom: 14, left: 14 },
    base_pt: 9,
    narrow: false,
    continuous: false,
  },
  a5: {
    id: "a5",
    label: "A5",
    hint: "148 × 210 mm — half sheet, compact invoices",
    width_mm: 148,
    height_mm: 210,
    margin_mm: { top: 10, right: 10, bottom: 10, left: 10 },
    base_pt: 8,
    narrow: false,
    continuous: false,
  },
  letter: {
    id: "letter",
    label: "US Letter",
    hint: "216 × 279 mm — North America",
    width_mm: 216,
    height_mm: 279,
    margin_mm: { top: 14, right: 14, bottom: 14, left: 14 },
    base_pt: 9,
    narrow: false,
    continuous: false,
  },
  label_4x6: {
    id: "label_4x6",
    label: 'Label 4" × 6"',
    hint: "102 × 152 mm — courier shipping label",
    width_mm: 102,
    height_mm: 152,
    margin_mm: { top: 4, right: 4, bottom: 4, left: 4 },
    base_pt: 7.5,
    narrow: true,
    continuous: false,
  },
  thermal_80: {
    id: "thermal_80",
    label: "Thermal 80 mm",
    hint: "80 mm roll — receipt printers",
    width_mm: 80,
    height_mm: 297,
    margin_mm: { top: 4, right: 4, bottom: 4, left: 4 },
    base_pt: 7.5,
    narrow: true,
    continuous: true,
  },
};

export const PAPER_ORDER: PaperSizeId[] = ["a4", "a5", "letter", "label_4x6", "thermal_80"];

/** Resolve a persisted paper id, falling back to A4 for unknown values. */
export function getPaper(id: string | null | undefined): PaperSpec {
  return PAPER_SIZES[(id ?? "") as PaperSizeId] ?? PAPER_SIZES.a4;
}

/** Content width (page width minus horizontal margins), in mm. */
export function contentWidthMm(spec: PaperSpec): number {
  return spec.width_mm - spec.margin_mm.left - spec.margin_mm.right;
}

/**
 * `@page` rule for a spec. Continuous rolls get `auto` height so a long
 * receipt is not padded out to a fixed page.
 */
export function pageRule(spec: PaperSpec): string {
  const size = spec.continuous
    ? `${spec.width_mm}mm auto`
    : `${spec.width_mm}mm ${spec.height_mm}mm`;
  return `@page { size: ${size}; margin: 0; }`;
}
