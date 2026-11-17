import React from "react";
import { AdminModal } from "@/components/patterns/admin";
import { Command } from "lucide-react";

interface KeyboardHelpModalProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUTS = [
  { key: "J / ↓", desc: "Select next section row" },
  { key: "K / ↑", desc: "Select previous section row" },
  { key: "Shift + J / ↓", desc: "Move selected section down in order" },
  { key: "Shift + K / ↑", desc: "Move selected section up in order" },
  { key: "Space", desc: "Toggle section visibility (Enable / Disable)" },
  { key: "E / Enter", desc: "Open section editor drawer" },
  { key: "P", desc: "Open real-time viewport preview modal" },
  { key: "D", desc: "Duplicate selected section" },
  { key: "X", desc: "Select / deselect checkbox for bulk actions" },
  { key: "N", desc: "Add new section (open type picker)" },
  { key: "?", desc: "Show / hide keyboard shortcuts cheatsheet" },
  { key: "Esc", desc: "Close any modal or discard preview" },
];

export function KeyboardHelpModal({ open, onClose }: KeyboardHelpModalProps) {
  return (
    <AdminModal
      open={open}
      onClose={onClose}
      title="Homepage Editor Keyboard Shortcuts"
      description="Accelerate storefront merchandising with direct single-key ergonomics."
      size="md"
    >
      <div className="space-y-4">
        <div className="divide-y divide-border border border-border bg-white">
          {SHORTCUTS.map((s) => (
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
            className="btn-elenorm"
          >
            Got it
          </button>
        </div>
      </div>
    </AdminModal>
  );
}
