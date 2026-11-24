import React, { useState } from "react";
import { AdminModal } from "@/components/patterns/admin";
import { Clock, Calendar, AlertCircle } from "lucide-react";

interface BatchScheduleModalProps {
  open: boolean;
  selectedCount: number;
  onClose: () => void;
  onApply: (startsAt: string | null, endsAt: string | null) => Promise<void>;
}

function toLocalInput(date: Date): string {
  const d = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 16);
}

export function BatchScheduleModal({
  open,
  selectedCount,
  onClose,
  onApply,
}: BatchScheduleModalProps) {
  const [startsAt, setStartsAt] = useState<string>("");
  const [endsAt, setEndsAt] = useState<string>("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  function applyPreset(daysFromNow: number) {
    const now = new Date();
    const future = new Date(now.getTime() + daysFromNow * 24 * 60 * 60 * 1000);
    setStartsAt(toLocalInput(now));
    setEndsAt(toLocalInput(future));
  }

  function applyWeekend() {
    const now = new Date();
    const day = now.getDay(); // 0 is Sunday, 5 is Friday
    const daysUntilFriday = (5 - day + 7) % 7;
    const friday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + daysUntilFriday,
      0,
      0,
      0,
    );
    const sunday = new Date(
      friday.getFullYear(),
      friday.getMonth(),
      friday.getDate() + 2,
      23,
      59,
      59,
    );
    setStartsAt(toLocalInput(friday));
    setEndsAt(toLocalInput(sunday));
  }

  function clearSchedule() {
    setStartsAt("");
    setEndsAt("");
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      const s = startsAt ? new Date(startsAt).toISOString() : null;
      const eDate = endsAt ? new Date(endsAt).toISOString() : null;
      await onApply(s, eDate);
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <AdminModal
      open={open}
      onClose={onClose}
      title="Batch Schedule Campaign"
      description={`Set synchronization dates across ${selectedCount} selected section${selectedCount === 1 ? "" : "s"}.`}
      size="md"
    >
      <form onSubmit={handleSubmit} className="space-y-5 text-sm">
        {/* Preset quick actions */}
        <div>
          <label className="mb-1.5 block text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
            Quick Timing Presets
          </label>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => applyPreset(2)}
              className="border border-border bg-background px-2.5 py-1 text-xs hover:bg-neutral-100 uppercase tracking-[0.12em]"
            >
              48 Hours
            </button>
            <button
              type="button"
              onClick={applyWeekend}
              className="border border-border bg-background px-2.5 py-1 text-xs hover:bg-neutral-100 uppercase tracking-[0.12em]"
            >
              This Weekend
            </button>
            <button
              type="button"
              onClick={() => applyPreset(7)}
              className="border border-border bg-background px-2.5 py-1 text-xs hover:bg-neutral-100 uppercase tracking-[0.12em]"
            >
              Next 7 Days
            </button>
            <button
              type="button"
              onClick={() => applyPreset(30)}
              className="border border-border bg-background px-2.5 py-1 text-xs hover:bg-neutral-100 uppercase tracking-[0.12em]"
            >
              30 Days
            </button>
            <button
              type="button"
              onClick={clearSchedule}
              className="border border-border bg-neutral-100 px-2.5 py-1 text-xs hover:bg-neutral-200 uppercase tracking-[0.12em] text-muted-foreground"
            >
              Clear Schedule
            </button>
          </div>
        </div>

        {/* Inputs */}
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
              Starts At (Optional)
            </label>
            <div className="relative">
              <input
                type="datetime-local"
                value={startsAt}
                onChange={(e) => setStartsAt(e.target.value)}
                className="w-full border border-border bg-background px-3 py-2 text-sm focus:border-foreground focus:outline-none"
              />
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Leave blank to publish immediately once enabled.
            </p>
          </div>

          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
              Ends At (Optional)
            </label>
            <div className="relative">
              <input
                type="datetime-local"
                value={endsAt}
                onChange={(e) => setEndsAt(e.target.value)}
                className="w-full border border-border bg-background px-3 py-2 text-sm focus:border-foreground focus:outline-none"
              />
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Leave blank to keep section visible indefinitely.
            </p>
          </div>
        </div>

        {startsAt && endsAt && new Date(startsAt) >= new Date(endsAt) && (
          <div className="flex items-center gap-2 border border-red-300 bg-red-50 p-2 text-xs text-red-800">
            <AlertCircle size={14} className="shrink-0" />
            <span>End date must occur after the start date.</span>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-border pt-4">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="border border-border px-4 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={
              isSubmitting || Boolean(startsAt && endsAt && new Date(startsAt) >= new Date(endsAt))
            }
            className="btn-elenorm disabled:opacity-50"
          >
            {isSubmitting
              ? "Updating..."
              : `Apply to ${selectedCount} Section${selectedCount === 1 ? "" : "s"}`}
          </button>
        </div>
      </form>
    </AdminModal>
  );
}
