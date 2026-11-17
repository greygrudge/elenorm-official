import React from "react";
import { AdminModal } from "@/components/patterns/admin";

interface OrdersKeyboardHelpModalProps {
  open: boolean;
  onClose: () => void;
}

const ORDER_SHORTCUTS = [
  { key: "J / ↓", desc: "Focus next order in ledger" },
  { key: "K / ↑", desc: "Focus previous order in ledger" },
  { key: "X / Space", desc: "Toggle selection checkbox for bulk operations" },
  { key: "Enter / M", desc: "Open & manage focused order" },
  { key: "I", desc: "Open & print invoice in new tab" },
  { key: "S / P", desc: "Open & print packing slip in new tab" },
  { key: "R", desc: "Refresh orders live feed" },
  { key: "/", desc: "Focus search bar" },
  { key: "?", desc: "Show / hide keyboard shortcuts cheatsheet" },
  { key: "Esc", desc: "Clear selection or close dialog" },
];

export function OrdersKeyboardHelpModal({ open, onClose }: OrdersKeyboardHelpModalProps) {
  return (
    <AdminModal
      open={open}
      onClose={onClose}
      title="Orders Ledger Keyboard Shortcuts"
      description="Accelerate order fulfillment, courier dispatch, and printing with single-key ergonomics."
      size="md"
    >
      <div className="space-y-4">
        <div className="divide-y divide-border border border-border bg-white">
          {ORDER_SHORTCUTS.map((s) => (
            <div key={s.key} className="flex items-center justify-between px-3 py-2 text-xs">
              <span className="text-muted-foreground">{s.desc}</span>
              <kbd className="border border-border bg-neutral-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-foreground">
                {s.key}
              </kbd>
            </div>
          ))}
        </div>
        <div className="flex justify-end pt-2">
          <button
            type="button"
            onClick={onClose}
            className="border border-border px-4 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
          >
            Got it
          </button>
        </div>
      </div>
    </AdminModal>
  );
}
