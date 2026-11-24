/**
 * Shared error + not-found boundaries for admin routes. Renders inside AdminShell
 * so navigation chrome stays available when a route loader/render throws.
 */
import { AdminShell } from "@/components/admin-shell";

export function adminErrorComponent(label: string) {
  return function AdminError({ error, reset }: { error: unknown; reset: () => void }) {
    return (
      <AdminShell>
        <div className="mx-auto max-w-3xl px-6 py-10 text-sm">
          <p className="text-red-600">
            Failed to load {label}: {String(error)}
          </p>
          <button
            type="button"
            onClick={reset}
            className="mt-4 inline-flex items-center gap-2 border border-border px-3 py-2 text-xs uppercase tracking-widest hover:bg-neutral-50"
          >
            Retry
          </button>
        </div>
      </AdminShell>
    );
  };
}

export function AdminNotFound() {
  return (
    <AdminShell>
      <div className="p-6 text-sm">Not found.</div>
    </AdminShell>
  );
}
