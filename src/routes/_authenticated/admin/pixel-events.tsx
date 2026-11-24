/**
 * Admin → Pixel Events.
 *
 * Live audit trail for Meta Pixel + Conversions API traffic. Each row is one
 * Meta event with the `eventID` shared between the browser pixel and the
 * server mirror, so the deduplication verdict is directly visible:
 *
 *   deduplicated → both halves left with the same id (Meta counts once)
 *   pixel only   → the server mirror did not land (usually no access token)
 *   CAPI only    → the browser request was blocked; the server saved the event
 *   lost         → neither half reached Meta
 */
import { createFileRoute } from "@tanstack/react-router";
import { csvCell } from "@/lib/csv";
import { AdminShell } from "@/components/admin-shell";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Fragment, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Download,
  MinusCircle,
  RefreshCw,
  Send,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import {
  listMetaEventLog,
  metaEventLogSummary,
  metaEventTimeseries,
  metaPixelDiagnostics,
  sendMetaTestEvent,
  type DedupVerdict,
  type MetaEventLogEntry,
} from "@/lib/analytics/event-log.functions";
import {
  AdminPageHeader,
  AdminSection,
  AdminStatCard,
  AdminEmptyState,
  AdminSegmentedGroup,
  adminSegmentClass,
} from "@/components/patterns/admin";

export const Route = createFileRoute("/_authenticated/admin/pixel-events")({
  head: () => ({
    meta: [
      { title: "Pixel Events — ELENORM Admin" },
      {
        name: "description",
        content:
          "Meta Pixel and Conversions API event log with deduplication status, product IDs and order values.",
      },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: PixelEventsPage,
  errorComponent: adminErrorComponent("pixel events"),
  notFoundComponent: AdminNotFound,
});

const WINDOWS = [
  { label: "1h", hours: 1 },
  { label: "24h", hours: 24 },
  { label: "7d", hours: 24 * 7 },
  { label: "30d", hours: 24 * 30 },
];

const EVENT_FILTERS = [
  "All",
  "AddToCart",
  "InitiateCheckout",
  "Purchase",
  "ViewContent",
  "PageView",
  "Search",
];

const DEDUP_LABEL: Record<DedupVerdict, string> = {
  deduplicated: "Deduplicated",
  pixel_only: "Pixel only",
  capi_only: "CAPI only",
  lost: "Lost",
  unknown: "Unknown",
};

function dedupClass(v: DedupVerdict) {
  if (v === "deduplicated") return "border-foreground bg-foreground text-background";
  if (v === "lost") return "border-foreground bg-white text-foreground font-semibold";
  return "border-border bg-white text-muted-foreground";
}

type TestEventName = "PageView" | "ViewContent" | "AddToCart" | "InitiateCheckout" | "Purchase";

const TEST_EVENTS: TestEventName[] = [
  "PageView",
  "ViewContent",
  "AddToCart",
  "InitiateCheckout",
  "Purchase",
];

function checkIcon(status: "pass" | "warn" | "fail") {
  if (status === "pass") return <CheckCircle2 className="h-4 w-4" aria-hidden="true" />;
  if (status === "fail") return <XCircle className="h-4 w-4" aria-hidden="true" />;
  return <MinusCircle className="h-4 w-4" aria-hidden="true" />;
}

/** Download the currently filtered rows as CSV for offline reconciliation. */
function exportCsv(rows: MetaEventLogEntry[]) {
  const head = [
    "time",
    "meta_event",
    "canonical_event",
    "source",
    "event_id",
    "pixel_status",
    "capi_status",
    "dedup",
    "value",
    "currency",
    "num_items",
    "content_ids",
    "order_id",
    "page_path",
    "warnings",
    "error",
  ];
  const esc = csvCell;
  const body = rows.map((r) =>
    [
      r.created_at,
      r.meta_event,
      r.canonical_event,
      r.source,
      r.event_id,
      r.pixel_status,
      r.capi_status,
      r.dedup,
      r.value,
      r.currency,
      r.num_items,
      r.content_ids?.join("|"),
      r.transaction_id,
      r.page_path,
      r.warnings.join("|"),
      r.error,
    ]
      .map(esc)
      .join(","),
  );
  const blob = new Blob([[head.join(","), ...body].join("\n")], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `pixel-events-${new Date().toISOString().slice(0, 19)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function money(n: number) {
  return `৳${Math.round(n).toLocaleString("en-US")}`;
}

function PixelEventsPage() {
  const [hours, setHours] = useState(24);
  const [event, setEvent] = useState("All");
  const [dedup, setDedup] = useState<DedupVerdict | "all">("all");
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  const [testEvent, setTestEvent] = useState<TestEventName>("Purchase");
  const [testCode, setTestCode] = useState("");

  const fetchList = useServerFn(listMetaEventLog);
  const fetchSummary = useServerFn(metaEventLogSummary);
  const fetchDiagnostics = useServerFn(metaPixelDiagnostics);
  const fetchSeries = useServerFn(metaEventTimeseries);
  const fireTest = useServerFn(sendMetaTestEvent);

  const summaryQ = useQuery({
    queryKey: ["pixel-events-summary", hours],
    queryFn: () => fetchSummary({ data: { windowHours: hours } }),
    refetchInterval: 60_000,
  });

  const diagQ = useQuery({
    queryKey: ["pixel-events-diagnostics"],
    queryFn: () => fetchDiagnostics(),
    refetchInterval: 5 * 60_000,
  });

  const seriesQ = useQuery({
    queryKey: ["pixel-events-series", hours],
    queryFn: () => fetchSeries({ data: { windowHours: hours } }),
    refetchInterval: 60_000,
  });

  const testM = useMutation({
    mutationFn: () =>
      fireTest({
        data: { event: testEvent, ...(testCode.trim() ? { testCode: testCode.trim() } : {}) },
      }),
    onSuccess: () => {
      void listQ.refetch();
      void summaryQ.refetch();
      void diagQ.refetch();
    },
  });

  const listQ = useQuery({
    queryKey: ["pixel-events", hours, event, dedup, onlyProblems, search],
    queryFn: () =>
      fetchList({
        data: {
          windowHours: hours,
          ...(event === "All" ? {} : { event }),
          ...(dedup === "all" ? {} : { dedup }),
          onlyProblems,
          ...(search.trim() ? { search: search.trim() } : {}),
          limit: 200,
        },
      }),
    refetchInterval: 60_000,
  });

  const entries: MetaEventLogEntry[] = listQ.data?.entries ?? [];
  const s = summaryQ.data;

  const funnel = useMemo(() => {
    const rows = s?.byEvent ?? [];
    return ["AddToCart", "InitiateCheckout", "Purchase"].map((name) => {
      const row = rows.find((r) => r.event === name);
      return {
        name,
        total: row?.total ?? 0,
        withIds: row?.withIds ?? 0,
        withValue: row?.withValue ?? 0,
        value: row?.value ?? 0,
        deduplicated: row?.deduplicated ?? 0,
        lost: row?.lost ?? 0,
      };
    });
  }, [s]);

  return (
    <AdminShell>
      <div className="space-y-8">
        <AdminPageHeader
          eyebrow="Analytics"
          title="Pixel Events"
          description="Meta Pixel and Conversions API event log — product IDs, order values and deduplication status for every tracked event."
          actions={
            <button
              type="button"
              onClick={() => {
                void summaryQ.refetch();
                void listQ.refetch();
                void diagQ.refetch();
                void seriesQ.refetch();
              }}
              className={adminSegmentClass(false)}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Refresh
            </button>
          }
        />

        <AdminSegmentedGroup ariaLabel="Time window" role="radiogroup">
          {WINDOWS.map((w) => (
            <button
              key={w.hours}
              type="button"
              role="radio"
              aria-checked={hours === w.hours}
              onClick={() => setHours(w.hours)}
              className={adminSegmentClass(hours === w.hours)}
            >
              {w.label}
            </button>
          ))}
        </AdminSegmentedGroup>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <AdminStatCard
            label="Events logged"
            value={s ? s.total.toLocaleString("en-US") : "—"}
            hint={
              s?.lastEventAt ? `Last ${new Date(s.lastEventAt).toLocaleString()}` : "No events yet"
            }
            icon={<Activity className="h-4 w-4" />}
          />
          <AdminStatCard
            label="Deduplicated"
            value={s ? s.dedup.deduplicated.toLocaleString("en-US") : "—"}
            hint="Pixel + server mirror share an eventID"
            icon={<CheckCircle2 className="h-4 w-4" />}
          />
          <AdminStatCard
            label="Payload problems"
            value={s ? s.problems.toLocaleString("en-US") : "—"}
            hint="Missing IDs, value, currency or order id"
            icon={<AlertTriangle className="h-4 w-4" />}
          />
          <AdminStatCard
            label="Conversions API"
            value={
              diagQ.data
                ? diagQ.data.capiLive
                  ? "Verified"
                  : diagQ.data.capiTokenPresent
                    ? "Token rejected"
                    : "Token missing"
                : s
                  ? s.capiConfigured
                    ? "Active"
                    : "Token missing"
                  : "—"
            }
            hint={
              diagQ.data?.capiLive
                ? `Pixel ${diagQ.data.pixelId ?? "—"}${diagQ.data.pixelName ? ` · ${diagQ.data.pixelName}` : ""}`
                : diagQ.data?.capiTokenPresent
                  ? "Meta rejected the credentials — see diagnostics"
                  : "Add META_CAPI_ACCESS_TOKEN to enable the mirror"
            }
            icon={<ShieldCheck className="h-4 w-4" />}
          />
        </div>

        <AdminSection
          title="Integration diagnostics"
          description="Live configuration and credential checks against Meta — re-verified on every load."
        >
          {diagQ.isLoading ? (
            <p className="py-6 text-sm text-muted-foreground">Running checks…</p>
          ) : diagQ.data ? (
            <ul className="divide-y divide-border border border-border">
              {diagQ.data.checks.map((c) => (
                <li key={c.id} className="flex items-start gap-3 p-3">
                  <span
                    className={
                      c.status === "fail"
                        ? "mt-0.5 text-foreground"
                        : c.status === "pass"
                          ? "mt-0.5 text-foreground"
                          : "mt-0.5 text-muted-foreground"
                    }
                  >
                    {checkIcon(c.status)}
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-medium">
                      {c.label}
                      <span className="ml-2 text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
                        {c.status}
                      </span>
                    </p>
                    <p className="mt-0.5 break-words text-xs text-muted-foreground">{c.detail}</p>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-6 text-sm text-muted-foreground">Diagnostics unavailable.</p>
          )}

          <div className="mt-4 border border-border p-4">
            <p className="text-sm font-medium">Send a Conversions API test event</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Fires a real server-side event with synthetic product data. Paste a Test events code
              from Events Manager to route it to the test stream instead of live traffic.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <AdminSegmentedGroup ariaLabel="Test event" role="radiogroup">
                {TEST_EVENTS.map((t) => (
                  <button
                    key={t}
                    type="button"
                    role="radio"
                    aria-checked={testEvent === t}
                    onClick={() => setTestEvent(t)}
                    className={adminSegmentClass(testEvent === t)}
                  >
                    {t}
                  </button>
                ))}
              </AdminSegmentedGroup>
              <label className="sr-only" htmlFor="pixel-test-code">
                Test events code
              </label>
              <input
                id="pixel-test-code"
                value={testCode}
                onChange={(e) => setTestCode(e.target.value)}
                placeholder="TEST12345 (optional)"
                className="min-h-10 w-[180px] border border-border bg-white px-3 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
              />
              <button
                type="button"
                onClick={() => testM.mutate()}
                disabled={testM.isPending}
                className={adminSegmentClass(false)}
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                {testM.isPending ? "Sending…" : "Send test event"}
              </button>
            </div>
            {testM.data && (
              <p className="mt-3 break-all text-xs text-muted-foreground">
                {testM.data.ok
                  ? `Accepted by Meta (HTTP ${testM.data.status}) — event id ${testM.data.eventId}`
                  : `Not sent: ${testM.data.skipped ?? testM.data.error ?? "unknown error"}`}
              </p>
            )}
            {testM.isError && (
              <p className="mt-3 text-xs text-muted-foreground">
                {(testM.error as Error)?.message}
              </p>
            )}
          </div>
        </AdminSection>

        <AdminSection
          title="Event volume"
          description="Deduplication mix over the selected window — a growing pixel-only or lost share means one half of the pair is failing."
        >
          {seriesQ.data && seriesQ.data.buckets.some((b) => b.total > 0) ? (
            <div className="flex items-end gap-1 overflow-x-auto">
              {seriesQ.data.buckets.map((b) => {
                const max = Math.max(...seriesQ.data!.buckets.map((x) => x.total), 1);
                const h = (n: number) => `${Math.round((n / max) * 120)}px`;
                return (
                  <div
                    key={b.start}
                    className="flex min-w-[10px] flex-1 flex-col items-stretch justify-end gap-px"
                    title={`${new Date(b.start).toLocaleString()} — ${b.total} events (${b.deduplicated} deduplicated, ${b.pixelOnly} pixel only, ${b.capiOnly} CAPI only, ${b.lost} lost)`}
                  >
                    <div style={{ height: h(b.lost) }} className="bg-foreground/25" />
                    <div style={{ height: h(b.capiOnly) }} className="bg-foreground/50" />
                    <div style={{ height: h(b.pixelOnly) }} className="bg-foreground/70" />
                    <div style={{ height: h(b.deduplicated) }} className="bg-foreground" />
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="py-6 text-sm text-muted-foreground">
              No events recorded in this window yet.
            </p>
          )}
          {seriesQ.data && (
            <p className="mt-3 text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
              {seriesQ.data.bucketHours}h buckets · dark = deduplicated, light = lost
            </p>
          )}
        </AdminSection>

        <AdminSection
          title="Commerce funnel integrity"
          description="AddToCart → InitiateCheckout → Purchase, with the share of events carrying product IDs and monetary values."
        >
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-border text-left text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
                  <th className="py-2 pr-4">Event</th>
                  <th className="py-2 pr-4">Fired</th>
                  <th className="py-2 pr-4">With product IDs</th>
                  <th className="py-2 pr-4">With value</th>
                  <th className="py-2 pr-4">Total value</th>
                  <th className="py-2 pr-4">Dedup</th>
                  <th className="py-2">Lost</th>
                </tr>
              </thead>
              <tbody>
                {funnel.map((f) => (
                  <tr key={f.name} className="border-b border-border/60">
                    <td className="py-3 pr-4 font-medium">{f.name}</td>
                    <td className="py-3 pr-4 tabular-nums">{f.total}</td>
                    <td className="py-3 pr-4 tabular-nums">
                      {f.withIds}
                      {f.total > 0 && f.withIds < f.total && (
                        <span className="ml-2 text-xs text-muted-foreground">
                          ({f.total - f.withIds} missing)
                        </span>
                      )}
                    </td>
                    <td className="py-3 pr-4 tabular-nums">{f.withValue}</td>
                    <td className="py-3 pr-4 tabular-nums">{money(f.value)}</td>
                    <td className="py-3 pr-4 tabular-nums">{f.deduplicated}</td>
                    <td className="py-3 tabular-nums">{f.lost}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </AdminSection>

        <AdminSection
          title="Recent events"
          description="Newest first. Select a row for the full payload."
        >
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <AdminSegmentedGroup ariaLabel="Event filter" role="radiogroup">
                {EVENT_FILTERS.map((e) => (
                  <button
                    key={e}
                    type="button"
                    role="radio"
                    aria-checked={event === e}
                    onClick={() => setEvent(e)}
                    className={adminSegmentClass(event === e)}
                  >
                    {e}
                  </button>
                ))}
              </AdminSegmentedGroup>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <AdminSegmentedGroup ariaLabel="Deduplication filter" role="radiogroup">
                {(["all", "deduplicated", "pixel_only", "capi_only", "lost"] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    role="radio"
                    aria-checked={dedup === d}
                    onClick={() => setDedup(d)}
                    className={adminSegmentClass(dedup === d)}
                  >
                    {d === "all" ? "All statuses" : DEDUP_LABEL[d]}
                  </button>
                ))}
              </AdminSegmentedGroup>
              <button
                type="button"
                aria-pressed={onlyProblems}
                onClick={() => setOnlyProblems((v) => !v)}
                className={adminSegmentClass(onlyProblems)}
              >
                Problems only
              </button>
              <label className="sr-only" htmlFor="pixel-event-search">
                Search by event ID, order or path
              </label>
              <input
                id="pixel-event-search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Event ID, order or path…"
                className="min-h-10 min-w-[220px] flex-1 border border-border bg-white px-3 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
              />
              <button
                type="button"
                onClick={() => exportCsv(entries)}
                disabled={entries.length === 0}
                className={adminSegmentClass(false)}
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
              </button>
            </div>

            {listQ.isLoading ? (
              <p className="py-8 text-center text-sm text-muted-foreground">Loading events…</p>
            ) : entries.length === 0 ? (
              <AdminEmptyState
                title="No events in this window"
                description="Events appear here as soon as the storefront fires a Meta event with a server mirror."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[900px] border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-border text-left text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
                      <th className="py-2 pr-4">Time</th>
                      <th className="py-2 pr-4">Event</th>
                      <th className="py-2 pr-4">Value</th>
                      <th className="py-2 pr-4">Product IDs</th>
                      <th className="py-2 pr-4">Order</th>
                      <th className="py-2 pr-4">Pixel</th>
                      <th className="py-2 pr-4">CAPI</th>
                      <th className="py-2">Dedup</th>
                    </tr>
                  </thead>
                  <tbody>
                    {entries.map((e) => (
                      <Fragment key={e.id}>
                        <tr
                          onClick={() => setOpen(open === e.id ? null : e.id)}
                          className="cursor-pointer border-b border-border/60 hover:bg-muted/40"
                        >
                          <td className="py-3 pr-4 whitespace-nowrap tabular-nums text-xs text-muted-foreground">
                            {new Date(e.created_at).toLocaleTimeString()}
                          </td>
                          <td className="py-3 pr-4">
                            <span className="font-medium">{e.meta_event ?? "—"}</span>
                            {e.custom_event && (
                              <span className="ml-2 text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                                custom
                              </span>
                            )}
                            <span className="block text-xs text-muted-foreground">
                              {e.canonical_event ?? ""}
                              {e.source === "server" ? " · server" : ""}
                            </span>
                          </td>
                          <td className="py-3 pr-4 tabular-nums">
                            {e.value === null ? "—" : `${money(e.value)} ${e.currency ?? ""}`}
                          </td>
                          <td className="py-3 pr-4 text-xs">
                            {e.content_ids?.length
                              ? `${e.content_ids.length} · ${e.content_ids[0]?.slice(0, 8)}…`
                              : "—"}
                          </td>
                          <td className="py-3 pr-4 text-xs">{e.transaction_id ?? "—"}</td>
                          <td className="py-3 pr-4 text-xs">{e.pixel_status ?? "—"}</td>
                          <td className="py-3 pr-4 text-xs">
                            {e.capi_status ?? "—"}
                            {e.capi_skipped ? ` (${e.capi_skipped})` : ""}
                          </td>
                          <td className="py-3">
                            <span
                              className={`inline-flex border px-2 py-1 text-[10px] uppercase tracking-[0.15em] ${dedupClass(e.dedup)}`}
                            >
                              {DEDUP_LABEL[e.dedup]}
                            </span>
                            {e.warnings.length > 0 && (
                              <span className="ml-2 text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                                {e.warnings.length} warning{e.warnings.length > 1 ? "s" : ""}
                              </span>
                            )}
                          </td>
                        </tr>
                        {open === e.id && (
                          <tr className="border-b border-border/60 bg-muted/20">
                            <td colSpan={8} className="p-4">
                              <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                                <div>
                                  <dt className="uppercase tracking-[0.15em] text-muted-foreground">
                                    Event ID (dedup key)
                                  </dt>
                                  <dd className="mt-1 break-all font-mono">{e.event_id}</dd>
                                </div>
                                <div>
                                  <dt className="uppercase tracking-[0.15em] text-muted-foreground">
                                    Page
                                  </dt>
                                  <dd className="mt-1 break-all">{e.page_path ?? "—"}</dd>
                                </div>
                                <div>
                                  <dt className="uppercase tracking-[0.15em] text-muted-foreground">
                                    Product IDs
                                  </dt>
                                  <dd className="mt-1 break-all font-mono">
                                    {e.content_ids?.join(", ") || "—"}
                                  </dd>
                                </div>
                                <div>
                                  <dt className="uppercase tracking-[0.15em] text-muted-foreground">
                                    Items / HTTP
                                  </dt>
                                  <dd className="mt-1">
                                    {e.num_items ?? "—"} · {e.capi_http_status ?? "—"}
                                  </dd>
                                </div>
                                {e.error && (
                                  <div className="sm:col-span-2">
                                    <dt className="uppercase tracking-[0.15em] text-muted-foreground">
                                      Error
                                    </dt>
                                    <dd className="mt-1 break-all">{e.error}</dd>
                                  </div>
                                )}
                                {e.warnings.length > 0 && (
                                  <div className="sm:col-span-2">
                                    <dt className="uppercase tracking-[0.15em] text-muted-foreground">
                                      Warnings
                                    </dt>
                                    <dd className="mt-1">{e.warnings.join(" · ")}</dd>
                                  </div>
                                )}
                              </dl>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </AdminSection>
      </div>
    </AdminShell>
  );
}
