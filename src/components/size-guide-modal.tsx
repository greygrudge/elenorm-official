/**
 * Popup with the size chart shown from the product page.
 *
 * UI component. Import it from anywhere with:
 *   import { ... } from "@/components/size-guide-modal";
 */
import { useMemo, useRef, useState } from "react";
import { Sparkles, X } from "lucide-react";
import { useDialogA11y } from "@/lib/focus-trap";

type Unit = "in" | "cm";
type FitPref = "fitted" | "regular" | "relaxed";

const SIZE_CHART = [
  { size: "S", chestIn: 38, lengthIn: 27, shoulderIn: 17 },
  { size: "M", chestIn: 40, lengthIn: 28, shoulderIn: 18 },
  { size: "L", chestIn: 42, lengthIn: 29, shoulderIn: 19 },
  { size: "XL", chestIn: 44, lengthIn: 30, shoulderIn: 20 },
  { size: "XXL", chestIn: 46, lengthIn: 31, shoulderIn: 21 },
];

function recommendSize(heightCm: number, weightKg: number, fit: FitPref): string {
  // Estimate chest & torso proportion from height/weight, then shift for fit preference.
  const h = Math.max(145, Math.min(210, heightCm));
  const w = Math.max(40, Math.min(130, weightKg));
  let score = 0;
  if (w < 60 && h < 171)
    score = 0; // S
  else if (w < 70 && h < 178)
    score = 1; // M
  else if (w < 81 && h < 184)
    score = 2; // L
  else if (w < 93 && h < 190)
    score = 3; // XL
  else score = 4; // XXL

  if (fit === "fitted") score = Math.max(0, score - 1);
  if (fit === "relaxed") score = Math.min(4, score + 1);
  return SIZE_CHART[score].size;
}

export function SizeGuideModal({
  onClose,
  title,
  body,
  availableSizes,
  onSelectSize,
}: {
  onClose: () => void;
  title: string;
  body: string;
  availableSizes?: string[];
  onSelectSize?: (size: string) => void;
}) {
  const [unit, setUnit] = useState<Unit>("in");
  const [heightCm, setHeightCm] = useState<number>(173);
  const [weightKg, setWeightKg] = useState<number>(68);
  const [fitPref, setFitPref] = useState<FitPref>("regular");
  const [fitFinderOpen, setFitFinderOpen] = useState<boolean>(true);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useDialogA11y(true, dialogRef, onClose);

  const recommended = useMemo(
    () => recommendSize(heightCm, weightKg, fitPref),
    [heightCm, weightKg, fitPref],
  );
  const recRow = SIZE_CHART.find((r) => r.size === recommended) ?? SIZE_CHART[2];

  const toUnit = (valInches: number) => {
    if (unit === "in") return `${valInches}"`;
    return `${Math.round(valInches * 2.54)} cm`;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={title || "Size Guide"}
        tabIndex={-1}
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto border border-border bg-card p-6 shadow-2xl outline-none focus-visible:ring-2 focus-visible:ring-foreground"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-6 flex items-center justify-between border-b border-border pb-4">
          <div>
            <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
              Apparel Sizing
            </p>
            <h3 className="text-base font-medium tracking-tight mt-0.5">{title || "Size Guide"}</h3>
          </div>
          <button
            onClick={onClose}
            aria-label="Close size guide"
            className="flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center -mr-2 text-muted-foreground transition-colors hover:text-foreground touch-manipulation"
          >
            <X size={18} />
          </button>
        </div>

        {/* Unit Toggle */}
        <div className="mb-4 flex items-center justify-between">
          <p className="text-xs text-muted-foreground">Garment measurements lying flat</p>
          <div
            className="flex items-center border border-border p-0.5"
            role="group"
            aria-label="Measurement units"
          >
            <button
              type="button"
              onClick={() => setUnit("in")}
              className={`px-3 py-1 text-[11px] uppercase tracking-wider transition-colors ${
                unit === "in"
                  ? "bg-foreground text-background font-medium"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Inches
            </button>
            <button
              type="button"
              onClick={() => setUnit("cm")}
              className={`px-3 py-1 text-[11px] uppercase tracking-wider transition-colors ${
                unit === "cm"
                  ? "bg-foreground text-background font-medium"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              CM
            </button>
          </div>
        </div>

        {/* Structured Table */}
        <div className="overflow-x-auto border border-border">
          <table className="w-full min-w-[300px] text-left text-xs">
            <thead>
              <tr className="border-b border-border bg-muted/60 text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
                <th className="py-2 px-2.5 sm:py-2.5 sm:px-3">Size</th>
                <th className="py-2 px-2.5 sm:py-2.5 sm:px-3">Chest</th>
                <th className="py-2 px-2.5 sm:py-2.5 sm:px-3">Length</th>
                <th className="py-2 px-2.5 sm:py-2.5 sm:px-3">Shoulder</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {SIZE_CHART.map((row) => {
                const isRec = row.size === recommended;
                return (
                  <tr
                    key={row.size}
                    className={`transition-colors ${
                      isRec ? "bg-foreground/10 font-medium" : "hover:bg-muted/30"
                    }`}
                  >
                    <td className="py-2 px-2.5 sm:py-2.5 sm:px-3 font-semibold whitespace-nowrap">
                      {row.size}
                      {isRec && (
                        <span className="ml-1.5 text-[9px] uppercase tracking-wider text-foreground">
                          Best fit
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-2.5 sm:py-2.5 sm:px-3 whitespace-nowrap">{toUnit(row.chestIn)}</td>
                    <td className="py-2 px-2.5 sm:py-2.5 sm:px-3 whitespace-nowrap">{toUnit(row.lengthIn)}</td>
                    <td className="py-2 px-2.5 sm:py-2.5 sm:px-3 whitespace-nowrap">{toUnit(row.shoulderIn)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Interactive Fit Finder */}
        <div className="mt-5 border border-border bg-muted/25 p-4">
          <button
            type="button"
            onClick={() => setFitFinderOpen((v) => !v)}
            aria-expanded={fitFinderOpen}
            className="flex w-full items-center justify-between text-left"
          >
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.18em] text-foreground">
              <Sparkles size={13} aria-hidden="true" />
              Interactive Fit Finder
            </span>
            <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
              {fitFinderOpen ? "Hide" : "Open"}
            </span>
          </button>
          {fitFinderOpen && (
            <div className="mt-3 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="block text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                    Height (cm)
                  </span>
                  <input
                    type="number"
                    min={145}
                    max={210}
                    value={heightCm}
                    onChange={(e) => setHeightCm(Number(e.target.value) || 170)}
                    className="mt-1 h-9 w-full border border-border bg-background px-2.5 text-sm tabular-nums focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
                  />
                </label>
                <label className="block">
                  <span className="block text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                    Weight (kg)
                  </span>
                  <input
                    type="number"
                    min={40}
                    max={130}
                    value={weightKg}
                    onChange={(e) => setWeightKg(Number(e.target.value) || 68)}
                    className="mt-1 h-9 w-full border border-border bg-background px-2.5 text-sm tabular-nums focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
                  />
                </label>
              </div>
              <div>
                <span className="block text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                  Fit preference
                </span>
                <div
                  className="mt-1.5 grid grid-cols-3 gap-1.5"
                  role="group"
                  aria-label="Fit preference"
                >
                  {(["fitted", "regular", "relaxed"] as const).map((pref) => (
                    <button
                      key={pref}
                      type="button"
                      onClick={() => setFitPref(pref)}
                      aria-pressed={fitPref === pref}
                      className={`min-h-[34px] border px-2 py-1 text-[10px] uppercase tracking-[0.15em] transition-colors ${
                        fitPref === pref
                          ? "border-foreground bg-foreground text-background font-medium"
                          : "border-border bg-background text-foreground hover:bg-muted"
                      }`}
                    >
                      {pref}
                    </button>
                  ))}
                </div>
              </div>
              <div
                aria-live="polite"
                className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5 text-xs"
              >
                <div>
                  <span className="text-muted-foreground">Recommended size: </span>
                  <span className="font-semibold text-foreground">
                    Size {recommended} ({toUnit(recRow.chestIn)} chest · {toUnit(recRow.lengthIn)}{" "}
                    length)
                  </span>
                </div>
                {onSelectSize &&
                  (!availableSizes || availableSizes.includes(recommended)) && (
                    <button
                      type="button"
                      onClick={() => {
                        onSelectSize(recommended);
                        onClose();
                      }}
                      className="min-h-[34px] border border-foreground bg-foreground px-3 text-[10px] font-medium uppercase tracking-[0.16em] text-background transition-opacity hover:opacity-85"
                    >
                      Apply Size {recommended}
                    </button>
                  )}
              </div>
            </div>
          )}
        </div>

        {/* Measuring Tip */}
        <div className="mt-5 border border-border/70 bg-muted/30 p-3 text-xs leading-relaxed text-muted-foreground">
          <p className="font-medium text-foreground uppercase tracking-wider text-[10px]">
            Fit Recommendation:
          </p>
          <p className="mt-1">
            ELENORM t-shirts and drop shoulders feature a modern relaxed silhouette. If you prefer a
            tailored fit, choose your standard size. For an exaggerated streetwear drape, size up.
          </p>
        </div>

        {body &&
          !/chest/i.test(body) &&
          !(body.includes("38") && body.includes("40") && body.includes("42")) && (
            <div className="mt-4 border-t border-border pt-3">
              <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-muted-foreground">
                {body}
              </pre>
            </div>
          )}
      </div>
    </div>
  );
}

export default SizeGuideModal;
