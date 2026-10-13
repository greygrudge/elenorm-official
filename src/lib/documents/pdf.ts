/**
 * PDF output path.
 *
 * ELENORM does not ship a JS PDF rasteriser: the browser's own print engine
 * already produces vector, selectable, correctly-paginated PDFs from the print
 * stylesheet, at a fraction of the bundle cost and with none of the font
 * fallbacks a canvas-based exporter introduces.
 *
 * What the browser does *not* do by itself is name the file — "Save as PDF"
 * uses `document.title`. So the PDF path is: set a business-meaningful title,
 * print, restore the title afterwards.
 *
 * Browser-only module (all functions no-op during SSR).
 */

/** Filesystem-safe document filename, e.g. `ELENORM-INV-000123-invoice`. */
export function documentFilename(parts: {
  recordNumber: string;
  kind?: string;
  suffix?: string;
}): string {
  return [parts.recordNumber, parts.kind, parts.suffix]
    .filter(Boolean)
    .join("-")
    .replace(/[^\w.-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 120);
}

export type PrintOptions = {
  /** Suggested PDF filename (without extension). */
  filename?: string;
  /** Called once the print/save dialog has closed. */
  onDone?: () => void;
  /** Delay before printing, to let images and codes settle. */
  delayMs?: number;
};

/**
 * Open the print / "Save as PDF" dialog for the current document view.
 *
 * Returns a cleanup function so React effects can cancel a pending print.
 */
export function printDocument(opts: PrintOptions = {}): () => void {
  if (typeof window === "undefined") return () => {};

  const previousTitle = document.title;
  if (opts.filename) document.title = opts.filename;

  let restored = false;
  const restore = () => {
    if (restored) return;
    restored = true;
    document.title = previousTitle;
    window.removeEventListener("afterprint", handleAfter);
    opts.onDone?.();
  };
  const handleAfter = () => window.setTimeout(restore, 0);
  window.addEventListener("afterprint", handleAfter);

  const timer = window.setTimeout(() => {
    try {
      window.print();
    } finally {
      // Browsers that never fire `afterprint` (older Safari) still get the
      // title back — `window.print()` is synchronous there.
      window.setTimeout(restore, 1500);
    }
  }, opts.delayMs ?? 0);

  return () => {
    window.clearTimeout(timer);
    restore();
  };
}
