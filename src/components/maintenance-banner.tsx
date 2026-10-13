/**
 * Maintenance banner. Reads public_status and, when the site is in maintenance
 * or a major outage, shows a top-of-page announcement. Non-blocking — customers
 * can still browse. Full read-only enforcement lives server-side.
 */
import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";

type PublicStatus = {
  overall: "operational" | "degraded" | "partial_outage" | "major_outage" | "maintenance";
  message: string | null;
  read_only?: boolean;
  updated_at: string | null;
};

export function MaintenanceBanner() {
  const [status, setStatus] = useState<PublicStatus | null>(null);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    // Load via a lightweight fetch to a public JSON endpoint (site_settings public policy allows public_status).
    // We defer the import to avoid pulling server code into the client bundle.
    const load = async () => {
      try {
        const res = await fetch("/api/public/reliability/status", {
          credentials: "omit",
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = (await res.json()) as PublicStatus;
        if (!cancelled) setStatus(data);
      } catch {
        /* silent */
      }
    };
    void load();
    // Re-check periodically so switching maintenance on/off reaches open tabs.
    timer = setInterval(load, 60_000);
    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
    };
  }, []);

  if (!status) return null;
  if (status.overall === "operational" || status.overall === "degraded") return null;

  const bg =
    status.overall === "maintenance"
      ? "bg-blue-600"
      : status.overall === "major_outage"
        ? "bg-red-700"
        : "bg-amber-600";
  const label =
    status.overall === "maintenance"
      ? "Scheduled maintenance"
      : status.overall === "major_outage"
        ? "Service disruption"
        : "Partial outage";

  return (
    <div className={`${bg} text-white text-xs sm:text-sm px-4 py-2 text-center`}>
      <span className="font-semibold uppercase tracking-wide mr-2">{label}</span>
      <span>
        {status.message ??
          (status.overall === "maintenance"
            ? "We're performing scheduled maintenance. You can keep browsing."
            : "Some features may be temporarily unavailable.")}
      </span>
      {status.read_only && (
        <span className="ml-2 opacity-90">New orders are paused right now.</span>
      )}
      <Link to="/status" className="ml-3 underline underline-offset-2">Status →</Link>
    </div>
  );
}
