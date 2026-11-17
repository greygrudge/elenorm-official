/**
 * Popup with the size chart shown from the product page.
 *
 * UI component. Import it from anywhere with:
 *   import { ... } from "@/components/size-guide-modal";
 */
import { useState } from "react";
import { X } from "lucide-react";

type Unit = "in" | "cm";

const SIZE_CHART = [
  { size: "S", chestIn: 38, lengthIn: 27, shoulderIn: 17 },
  { size: "M", chestIn: 40, lengthIn: 28, shoulderIn: 18 },
  { size: "L", chestIn: 42, lengthIn: 29, shoulderIn: 19 },
  { size: "XL", chestIn: 44, lengthIn: 30, shoulderIn: 20 },
  { size: "XXL", chestIn: 46, lengthIn: 31, shoulderIn: 21 },
];

export function SizeGuideModal({
  onClose,
  title,
  body,
}: {
  onClose: () => void;
  title: string;
  body: string;
}) {
  const [unit, setUnit] = useState<Unit>("in");

  const toUnit = (valInches: number) => {
    if (unit === "in") return `${valInches}"`;
    return `${Math.round(valInches * 2.54)} cm`;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title || "Size Guide"}
    >
      <div
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto border border-border bg-card p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-6 flex items-center justify-between border-b border-border pb-4">
          <div>
            <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">Apparel Sizing</p>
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
          <div className="flex items-center border border-border p-0.5" role="group" aria-label="Measurement units">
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
        <div className="border border-border">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-border bg-muted/60 text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
                <th className="py-2.5 px-3">Size</th>
                <th className="py-2.5 px-3">Chest</th>
                <th className="py-2.5 px-3">Length</th>
                <th className="py-2.5 px-3">Shoulder</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {SIZE_CHART.map((row) => (
                <tr key={row.size} className="hover:bg-muted/30 transition-colors">
                  <td className="py-2.5 px-3 font-semibold">{row.size}</td>
                  <td className="py-2.5 px-3">{toUnit(row.chestIn)}</td>
                  <td className="py-2.5 px-3">{toUnit(row.lengthIn)}</td>
                  <td className="py-2.5 px-3">{toUnit(row.shoulderIn)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Measuring Tip */}
        <div className="mt-5 border border-border/70 bg-muted/30 p-3 text-xs leading-relaxed text-muted-foreground">
          <p className="font-medium text-foreground uppercase tracking-wider text-[10px]">Fit Recommendation:</p>
          <p className="mt-1">
            ELENORM t-shirts and drop shoulders feature a modern relaxed silhouette. If you prefer a tailored fit, choose your standard size. For an exaggerated streetwear drape, size up.
          </p>
        </div>

        {body && (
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
