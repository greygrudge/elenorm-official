/**
 * Branded offline page. Reads styling from live pwa_settings so the offline
 * experience matches the admin's brand rather than a generic browser error.
 */
import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery, queryOptions } from "@tanstack/react-query";
import { getPwaSettings } from "@/lib/pwa.functions";
import { HairlineSignalLost } from "@/components/hairline/figures";

const offlineOpts = queryOptions({
  queryKey: ["pwa-settings"],
  queryFn: () => getPwaSettings(),
  staleTime: 5 * 60_000,
});

export const Route = createFileRoute("/offline")({
  head: () => ({
    meta: [{ title: "Offline — ELENORM" }, { name: "robots", content: "noindex" }],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(offlineOpts),
  component: OfflinePage,
});

function OfflinePage() {
  const { data } = useSuspenseQuery(offlineOpts);
  const s = (data ?? {}) as any;
  const bg = s.offline_bg || "#ffffff";
  const fg = s.offline_fg || "#000000";
  const logo = s.offline_logo_url || s.icon_512_url || null;
  const illustration = s.offline_illustration_url || null;
  const message =
    s.offline_message || "You appear to be offline. We'll reconnect the moment you're back.";
  const retry = s.offline_retry_label || "Try again";

  return (
    <div
      className="flex min-h-dvh items-center justify-center px-6"
      style={{ backgroundColor: bg, color: fg }}
    >
      <div className="max-w-md text-center">
        {logo && (
          <img
            src={logo}
            alt={s.app_name || "ELENORM"}
            className="mx-auto mb-8 h-16 w-16 object-contain"
          />
        )}
        {illustration ? (
          <img
            src={illustration}
            alt=""
            className="mx-auto mb-8 h-40 w-auto object-contain opacity-90"
          />
        ) : (
          <div className="mb-6 flex justify-center">
            <HairlineSignalLost />
          </div>
        )}
        <p className="text-[11px] font-semibold uppercase tracking-[0.25em] opacity-70">
          Offline Mode
        </p>
        <h1 className="mt-4 text-3xl font-medium">Connection Lost</h1>
        <p className="mt-3 text-sm opacity-75 leading-relaxed">{message}</p>
        <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => location.reload()}
            className="w-full sm:w-auto inline-flex min-h-[44px] items-center justify-center gap-2 border px-6 py-2.5 text-xs uppercase tracking-[0.2em] font-medium transition-opacity hover:opacity-80"
            style={{ borderColor: fg, color: fg }}
          >
            {retry}
          </button>
          <a
            href="/"
            className="w-full sm:w-auto inline-flex min-h-[44px] items-center justify-center gap-2 border px-6 py-2.5 text-xs uppercase tracking-[0.2em] transition-opacity hover:opacity-80 opacity-70"
            style={{ borderColor: fg, color: fg }}
          >
            Go Home
          </a>
        </div>
      </div>
    </div>
  );
}
