/**
 * Full-screen overlay showing progress bars while big files upload to R2.
 *
 * UI component. Import it from anywhere with:
 *   import { ... } from "@/components/upload-progress-overlay";
 */
import { useEffect, useState } from "react";
import {
  subscribeUploads,
  cancelUpload,
  clearFinishedUploads,
  formatBytes,
  formatSpeed,
  formatEta,
  type UploadItem,
} from "@/lib/upload-progress";
import { X, CheckCircle2, AlertCircle, ChevronDown, ChevronUp } from "lucide-react";
import { BrandLoader } from "@/components/ui/brand-loader";

export function UploadProgressOverlay() {
  const [items, setItems] = useState<UploadItem[]>([]);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => subscribeUploads(setItems), []);

  if (items.length === 0) return null;

  const active = items.filter((i) => i.status === "uploading" || i.status === "queued");
  const doneCount = items.filter((i) => i.status === "done").length;
  const errorCount = items.filter((i) => i.status === "error").length;
  const totalBytes = items.reduce((s, i) => s + i.total, 0);
  const loadedBytes = items.reduce((s, i) => s + i.loaded, 0);
  const pct = totalBytes > 0 ? Math.round((loadedBytes / totalBytes) * 100) : 0;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 right-4 z-[100] w-[min(94vw,380px)] border border-border bg-background shadow-lg"
    >
      <div className="flex w-full items-center justify-between gap-2 border-b border-border px-3 py-2">
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          aria-expanded={!collapsed}
          className="flex min-h-[44px] min-w-0 flex-1 items-center justify-between gap-2 text-left sm:min-h-0"
        >
          <div className="flex min-w-0 items-center gap-2">
            {active.length > 0 ? (
              <BrandLoader size="sm" className="shrink-0 text-foreground" />
            ) : errorCount > 0 ? (
              <AlertCircle size={14} className="shrink-0 text-destructive" />
            ) : (
              <CheckCircle2 size={14} className="shrink-0" />
            )}
            <div className="min-w-0 text-xs">
              <p className="truncate font-medium">
                {active.length > 0
                  ? `Uploading ${active.length} file${active.length === 1 ? "" : "s"} · ${pct}%`
                  : errorCount > 0
                    ? `${doneCount} done · ${errorCount} failed`
                    : `${doneCount} upload${doneCount === 1 ? "" : "s"} complete`}
              </p>
              <p className="text-[10px] text-muted-foreground">
                {formatBytes(loadedBytes)} / {formatBytes(totalBytes)}
              </p>
            </div>
          </div>
          <span className="shrink-0 text-muted-foreground" aria-hidden="true">
            {collapsed ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </span>
        </button>
        {active.length === 0 && (
          <button
            type="button"
            onClick={clearFinishedUploads}
            className="inline-flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[var(--ap-radius-sm)] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:h-7 sm:w-7 sm:min-h-0 sm:min-w-0"
            aria-label="Clear finished uploads"
          >
            <X size={12} aria-hidden="true" />
          </button>
        )}
      </div>

      {!collapsed && (
        <ul className="max-h-[50vh] divide-y divide-border overflow-y-auto">
          {items.map((it) => {
            const pctItem = it.total > 0 ? Math.round((it.loaded / it.total) * 100) : 0;
            return (
              <li key={it.id} className="px-3 py-2 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <p className="truncate font-medium" title={it.name}>
                    {it.name}
                  </p>
                  {it.status === "uploading" && (
                    <button
                      type="button"
                      onClick={() => cancelUpload(it.id)}
                      className="min-h-[44px] px-2 text-[10px] uppercase tracking-[0.15em] text-muted-foreground hover:text-foreground sm:min-h-0 sm:px-0"
                    >
                      Cancel
                    </button>
                  )}
                  {it.status === "done" && <CheckCircle2 size={12} className="mt-0.5 shrink-0" />}
                  {it.status === "error" && (
                    <AlertCircle size={12} className="mt-0.5 shrink-0 text-destructive" />
                  )}
                </div>
                <div className="mt-1 h-1 w-full overflow-hidden bg-border">
                  <div
                    className={`h-full w-full origin-left transition-transform duration-200 ${
                      it.status === "error"
                        ? "bg-destructive"
                        : it.status === "done"
                          ? "bg-foreground"
                          : "bg-foreground/70"
                    }`}
                    style={{
                      transform: `scaleX(${Math.max(0, Math.min(100, it.status === "done" ? 100 : pctItem)) / 100})`,
                    }}
                  />
                </div>
                <div className="mt-1 flex items-center justify-between text-[10px] text-muted-foreground tabular-nums">
                  <span>
                    {formatBytes(it.loaded)} / {formatBytes(it.total)}
                    {it.status === "uploading" && ` · ${formatSpeed(it.speed)}`}
                  </span>
                  <span>
                    {it.status === "uploading"
                      ? `ETA ${formatEta(it.eta)}`
                      : it.status === "done"
                        ? "Done"
                        : it.status === "error"
                          ? (it.error ?? "Failed")
                          : it.status === "cancelled"
                            ? "Cancelled"
                            : "Queued"}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
