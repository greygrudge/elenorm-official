/**
 * Storefront connectivity banner. Warns while the browser is offline and
 * confirms reconnection, refetching stale route data so the page recovers
 * without a manual reload. Announced politely for screen readers.
 */
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { WifiOff, Wifi } from "lucide-react";
import { useOnlineStatus } from "@/hooks/use-online-status";

export function ConnectionBanner() {
  const { online, wasOffline } = useOnlineStatus();
  const queryClient = useQueryClient();
  const router = useRouter();
  const [showRestored, setShowRestored] = useState(false);

  useEffect(() => {
    if (!online || !wasOffline) return;
    setShowRestored(true);
    // Recover the current view: refetch queries that failed while offline.
    queryClient.invalidateQueries();
    router.invalidate();
    const t = setTimeout(() => setShowRestored(false), 4000);
    return () => clearTimeout(t);
  }, [online, wasOffline, queryClient, router]);

  if (online && !showRestored) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex items-center justify-center gap-2 px-4 py-2 text-[11px] uppercase tracking-[0.16em] ${
        online
          ? "bg-foreground text-background"
          : "border-b border-border bg-muted text-foreground"
      }`}
    >
      {online ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
      <span>{online ? "Back online" : "You're offline — some features are unavailable"}</span>
    </div>
  );
}
