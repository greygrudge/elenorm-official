/**
 * Admin Messages Inbox — lists and manages storefront contact submissions.
 */
import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader } from "@/components/patterns/admin";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import {
  adminListContactMessages,
  adminUpdateContactMessageStatus,
  type ContactMessageRow,
} from "@/lib/contact.functions";
import { CONTACT_STATUSES, type ContactMessageStatus } from "@/lib/contact";
import { CheckCheck, Mail, MailOpen, Phone, RefreshCw } from "lucide-react";

export const Route = createFileRoute("/_authenticated/admin/messages")({
  head: () => ({
    meta: [{ title: "Messages — Admin | ELENORM" }, { name: "robots", content: "noindex,nofollow" }],
  }),
  component: AdminMessagesPage,
  errorComponent: adminErrorComponent("messages"),
  notFoundComponent: AdminNotFound,
});

function AdminMessagesPage() {
  const listMessages = useServerFn(adminListContactMessages);
  const updateStatus = useServerFn(adminUpdateContactMessageStatus);

  const [statusFilter, setStatusFilter] = useState<"all" | ContactMessageStatus>("all");
  const [rows, setRows] = useState<ContactMessageRow[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await listMessages({ data: { status: statusFilter } });
      setRows(data);
      setSelectedId((prev) => (prev && data.some((r) => r.id === prev) ? prev : data[0]?.id ?? null));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load messages");
    }
  }, [listMessages, statusFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleStatusChange(row: ContactMessageRow, next: ContactMessageStatus) {
    if (row.status === next) return;
    setBusyId(row.id);
    try {
      await updateStatus({ data: { id: row.id, status: next } });
      setRows((prev) =>
        (prev ?? []).map((item) => (item.id === row.id ? { ...item, status: next } : item)),
      );
      toast.success(`Marked message as ${next}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to update message status");
    } finally {
      setBusyId(null);
    }
  }

  const active = rows?.find((r) => r.id === selectedId) ?? null;

  return (
    <AdminShell>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <AdminPageHeader
          eyebrow="Customer Care"
          title="Contact Messages"
          description="Storefront enquiries submitted through /contact."
        />
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex min-h-[38px] items-center gap-1.5 border border-border bg-white px-3 py-1.5 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
        >
          <RefreshCw size={12} aria-hidden="true" /> Refresh
        </button>
      </div>

      <div className="mt-5 flex flex-wrap gap-2">
        {(["all", ...CONTACT_STATUSES] as const).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setStatusFilter(s)}
            className={`min-h-[38px] border px-3 py-1.5 text-xs uppercase tracking-[0.15em] transition-colors ${
              statusFilter === s
                ? "border-foreground bg-foreground text-background"
                : "border-border bg-white text-foreground hover:bg-neutral-100"
            }`}
          >
            {s === "all" ? "All" : s}
          </button>
        ))}
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="border border-border bg-white lg:col-span-5">
          {rows === null ? (
            <div className="p-6 text-xs uppercase tracking-[0.15em] text-muted-foreground">
              Loading messages…
            </div>
          ) : rows.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              No contact messages found for this filter.
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {rows.map((row) => {
                const isSelected = row.id === selectedId;
                return (
                  <li key={row.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(row.id)}
                      className={`w-full p-4 text-left transition-colors hover:bg-neutral-50 ${
                        isSelected ? "bg-neutral-100" : "bg-white"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-medium text-foreground">
                          {row.name}
                        </span>
                        <span
                          className={`shrink-0 border px-1.5 py-0.5 text-[10px] uppercase tracking-[0.14em] ${
                            row.status === "new"
                              ? "border-foreground bg-foreground text-background"
                              : "border-border bg-white text-muted-foreground"
                          }`}
                        >
                          {row.status}
                        </span>
                      </div>
                      <p className="mt-1 truncate text-xs text-muted-foreground">
                        {row.topic}
                        {row.order_ref ? ` · #${row.order_ref}` : ""}
                      </p>
                      <p className="mt-1 line-clamp-2 text-xs text-neutral-600">{row.message}</p>
                      <p className="mt-2 text-[10px] font-mono text-muted-foreground">
                        {new Date(row.created_at).toLocaleString("en-GB")}
                      </p>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="border border-border bg-white p-6 lg:col-span-7">
          {!active ? (
            <p className="text-sm text-muted-foreground">Select a message to view details.</p>
          ) : (
            <div>
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
                <div>
                  <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                    {active.topic}
                    {active.order_ref ? ` · Order ${active.order_ref}` : ""}
                  </p>
                  <h2 className="mt-1 text-lg font-medium text-foreground">{active.name}</h2>
                  <div className="mt-1 flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <Mail size={12} aria-hidden="true" /> {active.email}
                    </span>
                    {active.phone && (
                      <span className="inline-flex items-center gap-1">
                        <Phone size={12} aria-hidden="true" /> {active.phone}
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busyId === active.id || active.status === "read"}
                    onClick={() => void handleStatusChange(active, "read")}
                    className="inline-flex min-h-[38px] items-center gap-1.5 border border-border bg-white px-3 py-1.5 text-xs uppercase tracking-[0.14em] hover:bg-neutral-100 disabled:opacity-40"
                  >
                    <MailOpen size={12} aria-hidden="true" /> Mark read
                  </button>
                  <button
                    type="button"
                    disabled={busyId === active.id || active.status === "resolved"}
                    onClick={() => void handleStatusChange(active, "resolved")}
                    className="inline-flex min-h-[38px] items-center gap-1.5 border border-foreground bg-foreground px-3 py-1.5 text-xs uppercase tracking-[0.14em] text-background hover:opacity-90 disabled:opacity-40"
                  >
                    <CheckCheck size={12} aria-hidden="true" /> Mark resolved
                  </button>
                </div>
              </div>

              <div className="mt-5 whitespace-pre-wrap border border-border bg-neutral-50 p-4 text-sm leading-relaxed text-foreground">
                {active.message}
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                <span className="text-xs text-muted-foreground">
                  Received {new Date(active.created_at).toLocaleString("en-GB")}
                </span>
                <a
                  href={`mailto:${active.email}?subject=${encodeURIComponent(
                    `Re: [${active.topic}]${active.order_ref ? ` Order #${active.order_ref}` : ""} — ELENORM`,
                  )}`}
                  className="inline-flex min-h-[40px] items-center gap-2 border border-foreground bg-white px-4 py-2 text-xs uppercase tracking-[0.15em] text-foreground hover:bg-foreground hover:text-background"
                >
                  <Mail size={13} aria-hidden="true" /> Reply by email
                </a>
              </div>
            </div>
          )}
        </div>
      </div>
    </AdminShell>
  );
}
