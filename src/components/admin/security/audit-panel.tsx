import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { listAuditLog, auditLogFacets, type AuditRow } from "@/lib/audit.functions";
import { csvCell } from "@/lib/csv";

const PAGE_SIZE = 100;

export function AuditPage() {
  const list = useServerFn(listAuditLog);
  const facets = useServerFn(auditLogFacets);
  const [q, setQ] = useState("");
  const [action, setAction] = useState("");
  const [entity, setEntity] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<AuditRow | null>(null);

  const facetsQ = useQuery({ queryKey: ["admin-audit-facets"], queryFn: () => facets() });

  const filters = useMemo(
    () => ({
      q: q || undefined,
      action: action || undefined,
      entity: entity || undefined,
      from: from ? new Date(from).toISOString() : undefined,
      to: to ? new Date(to).toISOString() : undefined,
      limit: PAGE_SIZE,
      offset: page * PAGE_SIZE,
    }),
    [q, action, entity, from, to, page],
  );

  const logQ = useQuery({
    queryKey: ["admin-audit-log", filters],
    queryFn: () => list({ data: filters }),
    placeholderData: (prev) => prev,
  });

  const rows = logQ.data?.rows ?? [];
  const total = logQ.data?.total ?? 0;
  const maxPage = Math.max(0, Math.ceil(total / PAGE_SIZE) - 1);

  function reset() {
    setQ("");
    setAction("");
    setEntity("");
    setFrom("");
    setTo("");
    setPage(0);
  }

  function exportCsv() {
    const header = [
      "created_at",
      "user_email",
      "action",
      "entity",
      "entity_id",
      "ip",
      "country",
      "city",
    ];
    const escape = csvCell;
    const csv = [header.join(",")]
      .concat(
        rows.map((r) =>
          [
            r.created_at,
            r.user_email ?? r.user_id ?? "",
            r.action,
            r.entity ?? "",
            r.entity_id ?? "",
            r.ip_address ?? "",
            r.country ?? "",
            r.city ?? "",
          ]
            .map(escape)
            .join(","),
        ),
      )
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `audit-log-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
          {total.toLocaleString()} recorded action{total === 1 ? "" : "s"} — user, IP and location
          context
        </p>
        <button
          onClick={exportCsv}
          disabled={rows.length === 0}
          className="inline-flex min-h-[36px] items-center border border-border px-4 text-[10px] uppercase tracking-[0.25em] disabled:opacity-40"
        >
          Export CSV
        </button>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-6">
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(0);
          }}
          placeholder="Search action / entity / id…"
          className="border border-border px-3 py-2 text-sm md:col-span-2"
          aria-label="Search"
        />
        <select
          value={action}
          onChange={(e) => {
            setAction(e.target.value);
            setPage(0);
          }}
          className="border border-border px-3 py-2 text-sm"
          aria-label="Action filter"
        >
          <option value="">All actions</option>
          {(facetsQ.data?.actions ?? []).map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
        <select
          value={entity}
          onChange={(e) => {
            setEntity(e.target.value);
            setPage(0);
          }}
          className="border border-border px-3 py-2 text-sm"
          aria-label="Entity filter"
        >
          <option value="">All entities</option>
          {(facetsQ.data?.entities ?? []).map((e) => (
            <option key={e} value={e}>
              {e}
            </option>
          ))}
        </select>
        <input
          type="datetime-local"
          value={from}
          onChange={(e) => {
            setFrom(e.target.value);
            setPage(0);
          }}
          className="border border-border px-3 py-2 text-sm"
          aria-label="From date"
        />
        <input
          type="datetime-local"
          value={to}
          onChange={(e) => {
            setTo(e.target.value);
            setPage(0);
          }}
          className="border border-border px-3 py-2 text-sm"
          aria-label="To date"
        />
      </div>

      <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
        <div>
          {logQ.isFetching ? "Loading…" : `${total.toLocaleString()} events`} · page {page + 1} of{" "}
          {maxPage + 1}
        </div>
        <div className="flex gap-2">
          <button onClick={reset} className="underline">
            Reset filters
          </button>
          <button
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            disabled={page === 0}
            className="border border-border px-2 py-1 disabled:opacity-30"
          >
            Prev
          </button>
          <button
            onClick={() => setPage((p) => Math.min(maxPage, p + 1))}
            disabled={page >= maxPage}
            className="border border-border px-2 py-1 disabled:opacity-30"
          >
            Next
          </button>
        </div>
      </div>

      <div className="mt-4 overflow-x-auto border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-xs uppercase tracking-[0.15em] text-muted-foreground">
            <tr>
              <th className="px-3 py-2 text-left">When</th>
              <th className="px-3 py-2 text-left">User</th>
              <th className="px-3 py-2 text-left">Action</th>
              <th className="px-3 py-2 text-left">Entity</th>
              <th className="px-3 py-2 text-left">IP / Location</th>
              <th className="px-3 py-2 text-left">Details</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && !logQ.isFetching ? (
              <tr>
                <td colSpan={6} className="px-3 py-8 text-center text-muted-foreground">
                  No audit events match those filters.
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.id} className="border-t border-border">
                  <td className="whitespace-nowrap px-3 py-2 text-xs">
                    {new Date(r.created_at).toLocaleString()}
                  </td>
                  <td className="px-3 py-2 text-xs">{r.user_email ?? r.user_id ?? "—"}</td>
                  <td className="px-3 py-2 font-mono text-xs">{r.action}</td>
                  <td className="px-3 py-2 text-xs">
                    {r.entity ?? "—"}
                    {r.entity_id ? (
                      <div className="text-muted-foreground">{r.entity_id.slice(0, 8)}…</div>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 text-xs">
                    {r.ip_address ?? "—"}
                    {r.country || r.city ? (
                      <div className="text-muted-foreground">
                        {[r.city, r.country].filter(Boolean).join(", ")}
                      </div>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 text-xs">
                    <button
                      onClick={() => setSelected(r)}
                      className="border border-border px-2 py-1 text-[10px] uppercase tracking-[0.2em]"
                    >
                      View
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {selected ? (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setSelected(null)}
        >
          <div
            className="max-h-[85vh] w-full max-w-2xl overflow-auto bg-background p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-start justify-between">
              <div>
                <div className="text-xs uppercase tracking-[0.25em] text-muted-foreground">
                  Event
                </div>
                <div className="font-mono text-sm">{selected.action}</div>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="flex h-8 min-h-[32px] items-center justify-center border border-border px-3 text-xs uppercase tracking-wider transition-colors hover:bg-muted touch-manipulation"
              >
                Close
              </button>
            </div>
            <dl className="grid grid-cols-2 gap-3 text-xs">
              <dt className="text-muted-foreground">When</dt>
              <dd>{new Date(selected.created_at).toLocaleString()}</dd>
              <dt className="text-muted-foreground">User</dt>
              <dd>{selected.user_email ?? selected.user_id ?? "—"}</dd>
              <dt className="text-muted-foreground">Entity</dt>
              <dd>
                {selected.entity ?? "—"}
                {selected.entity_id ? ` · ${selected.entity_id}` : ""}
              </dd>
              <dt className="text-muted-foreground">IP</dt>
              <dd>{selected.ip_address ?? "—"}</dd>
              <dt className="text-muted-foreground">Location</dt>
              <dd>{[selected.city, selected.country].filter(Boolean).join(", ") || "—"}</dd>
            </dl>
            <div className="mt-4">
              <div className="mb-1 text-xs uppercase tracking-[0.25em] text-muted-foreground">
                Metadata
              </div>
              <pre className="max-h-80 overflow-auto border border-border bg-muted/30 p-3 text-xs">
                {JSON.stringify(selected.meta ?? {}, null, 2)}
              </pre>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
