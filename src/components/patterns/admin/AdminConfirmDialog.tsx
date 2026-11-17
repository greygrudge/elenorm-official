/**
 * Small modal for "are you sure?" prompts (delete, revoke, etc.). Uses the
 * same visual style as other admin modals — bordered card, no fancy library.
 */
import { type ReactNode, useEffect } from "react";

export type AdminConfirmDialogProps = {
  open: boolean;
  title: ReactNode;
  description?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  variant?: "default" | "destructive" | string;
  busy?: boolean;
  loading?: boolean;
  onConfirm: () => unknown;
  onCancel?: () => void;
  onOpenChange?: (open: boolean) => void;
};

export function AdminConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  destructive,
  variant,
  busy,
  loading,
  onConfirm,
  onCancel,
  onOpenChange,
}: AdminConfirmDialogProps) {
  const isBusy = busy ?? loading ?? false;
  const isDestructive = destructive ?? (variant === "destructive");

  const handleCancel = () => {
    onCancel?.();
    onOpenChange?.(false);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") handleCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onCancel, onOpenChange]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={handleCancel}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="w-full max-w-md border border-border bg-white p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <p className="text-sm font-semibold uppercase tracking-[0.2em]">{title}</p>
        {description && <p className="mt-3 text-sm text-muted-foreground">{description}</p>}
        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            onClick={handleCancel}
            disabled={isBusy}
            className="flex min-h-[38px] items-center justify-center border border-border px-4 py-2 text-xs uppercase tracking-[0.15em] transition-colors hover:bg-neutral-100 disabled:opacity-50 touch-manipulation"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isBusy}
            className={`flex min-h-[38px] items-center justify-center px-4 py-2 text-xs uppercase tracking-[0.15em] transition-colors disabled:opacity-50 touch-manipulation ${
              isDestructive
                ? "bg-red-600 text-white hover:bg-red-700"
                : "bg-foreground text-background hover:opacity-90"
            }`}
          >
            {isBusy ? "…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
