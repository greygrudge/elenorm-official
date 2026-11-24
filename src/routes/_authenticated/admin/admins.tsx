/**
 * Manage staff accounts: invite admins, assign roles (admin/manager/employee/viewer), remove access.
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute } from "@tanstack/react-router";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader, AdminTableSkeleton, AdminEmptyState } from "@/components/patterns/admin";
import { Users, ShieldCheck, UserPlus, Search, Mail, Copy, Clock } from "lucide-react";
import {
  adminListStaff,
  adminSetUserRole,
  adminRemoveStaff,
  type StaffRole,
} from "@/lib/authz.functions";
import {
  adminListStaffAccessRequests,
  adminDecideStaffAccessRequest,
} from "@/lib/staff-access.functions";
import { useAdminCaps } from "@/hooks/use-admin-caps";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";

export const Route = createFileRoute("/_authenticated/admin/admins")({
  head: () => ({ meta: [{ title: "Staff — ELENORM" }, { name: "robots", content: "noindex" }] }),
  component: StaffPage,
  errorComponent: adminErrorComponent("staff"),
  notFoundComponent: AdminNotFound,
});

const ROLE_OPTIONS: { value: StaffRole; label: string; desc: string }[] = [
  { value: "admin", label: "Admin", desc: "Full access, can manage staff and payment methods" },
  {
    value: "manager",
    label: "Manager",
    desc: "Everything day-to-day except staff & payment methods",
  },
  {
    value: "employee",
    label: "Employee",
    desc: "Fulfill orders, returns, reviews, Pathao — no editing catalog or settings",
  },
  { value: "viewer", label: "Viewer", desc: "Read-only access to everything" },
];

const ROLE_META: Record<StaffRole, { label: string; tone: string; dot: string }> = {
  owner: {
    label: "Owner",
    tone: "bg-foreground text-background border-foreground",
    dot: "bg-foreground",
  },
  admin: {
    label: "Admin",
    tone: "bg-foreground text-background border-foreground",
    dot: "bg-foreground",
  },
  manager: {
    label: "Manager",
    tone: "bg-neutral-800 text-background border-neutral-800",
    dot: "bg-neutral-800",
  },
  employee: {
    label: "Employee",
    tone: "bg-white text-foreground border-foreground",
    dot: "bg-foreground/60",
  },
  viewer: {
    label: "Viewer",
    tone: "bg-neutral-100 text-muted-foreground border-border",
    dot: "bg-neutral-400",
  },
};

type StaffRow = {
  user_id: string;
  email: string;
  role: StaffRole;
  created_at: string;
  is_self: boolean;
};

function initials(email: string) {
  const [name] = email.split("@");
  const parts = name.split(/[._-]+/).filter(Boolean);
  return (
    ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || email[0]?.toUpperCase() || "?"
  );
}

function StaffPage() {
  const list = useServerFn(adminListStaff);
  const setRole = useServerFn(adminSetUserRole);
  const removeStaff = useServerFn(adminRemoveStaff);
  const qc = useQueryClient();
  const caps = useAdminCaps();
  const q = useQuery({ queryKey: ["staff"], queryFn: () => list(), retry: 1 });

  const [email, setEmail] = useState("");
  const [role, setSelRole] = useState<StaffRole>("employee");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<StaffRow | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<StaffRole | "all">("all");

  async function invite(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim()) return;
    setBusy(true);
    try {
      await setRole({ data: { email: email.trim(), role } });
      toast.success(`Assigned ${role} to ${email}`);
      setEmail("");
      qc.invalidateQueries({ queryKey: ["staff"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  const rows = (q.data ?? []) as StaffRow[];
  const counts = useMemo(() => {
    const c: Record<StaffRole, number> = { admin: 0, owner: 0, manager: 0, employee: 0, viewer: 0 };
    rows.forEach((r) => (c[r.role] = (c[r.role] ?? 0) + 1));
    return c;
  }, [rows]);

  const filtered = rows.filter((r) => {
    if (filter !== "all" && r.role !== filter) return false;
    if (!query.trim()) return true;
    return r.email.toLowerCase().includes(query.trim().toLowerCase());
  });

  if (!caps.loading && !caps.error && !caps.isAdmin) {
    return (
      <AdminShell>
        <AdminPageHeader
          eyebrow="Team"
          title="Staff"
          description="Only admins can manage staff roles."
        />
      </AdminShell>
    );
  }

  return (
    <AdminShell>
      <AdminPageHeader
        eyebrow="Team"
        title="Staff"
        description="Invite team members, review access requests, and manage roles across ELENORM."
      />

      {/* KPI strip */}
      <div className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-6">
        <Kpi label="Total staff" value={rows.length} icon={<Users size={14} />} />
        <Kpi label="Owner" value={counts.owner} tone="bg-foreground text-background" />
        <Kpi label="Admins" value={counts.admin} tone="bg-foreground text-background" />
        <Kpi label="Managers" value={counts.manager} />
        <Kpi label="Employees" value={counts.employee} />
        <Kpi label="Viewers" value={counts.viewer} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0">
          {/* Pending access requests */}
          <StaffAccessRequestsPanel
            onApproved={() => {
              qc.invalidateQueries({ queryKey: ["staff"] });
            }}
          />

          {/* Toolbar */}
          <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search
                size={14}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
              />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by email…"
                className="w-full border border-border bg-white py-2 pl-9 pr-3 text-sm focus:border-foreground focus:outline-none"
              />
            </div>
            <select
              value={filter}
              onChange={(e) => setFilter(e.target.value as StaffRole | "all")}
              className="border border-border bg-white px-3 py-2 text-xs uppercase tracking-[0.15em] focus:border-foreground focus:outline-none"
            >
              <option value="all">All roles</option>
              {ROLE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>

          {/* Current staff list */}
          <h2 className="mt-6 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
            <ShieldCheck size={12} />
            Current staff
            <span className="text-muted-foreground/60">· {filtered.length}</span>
          </h2>
          <div className="mt-3 border border-border">
            {q.isPending && <AdminTableSkeleton rows={4} columns={3} />}
            {q.isError && (
              <div className="border-b border-red-600 bg-red-50 p-4 text-sm text-red-800">
                <p className="font-medium">Couldn't load staff list.</p>
                <p className="mt-1 text-xs">
                  {q.error instanceof Error ? q.error.message : "Unknown error"}
                </p>
                <button
                  onClick={() => q.refetch()}
                  className="mt-2 border border-red-700 px-3 py-1 text-xs uppercase tracking-[0.15em] hover:bg-red-100"
                >
                  Retry
                </button>
              </div>
            )}
            {!q.isPending && !q.isError && filtered.length === 0 && (
              <AdminEmptyState
                icon={<Users size={28} strokeWidth={1.5} />}
                title={rows.length === 0 ? "No staff yet" : "No matches"}
                description={
                  rows.length === 0
                    ? "Invite your first teammate on the right to grant admin, manager, employee, or viewer access."
                    : "Try clearing the search or role filter."
                }
              />
            )}
            {filtered.map((u) => (
              <div
                key={u.user_id}
                className="flex flex-col gap-3 border-b border-border p-3 last:border-b-0 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <div className="grid h-9 w-9 shrink-0 place-items-center border border-border bg-neutral-50 text-[11px] font-semibold uppercase tracking-wider">
                    {initials(u.email)}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-medium">
                        {u.email}
                        {u.is_self && (
                          <span className="ml-1 text-xs text-muted-foreground">(you)</span>
                        )}
                      </p>
                      <span
                        className={`inline-flex items-center gap-1.5 border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.16em] ${ROLE_META[u.role].tone}`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${u.role === "admin" || u.role === "manager" ? "bg-background" : ROLE_META[u.role].dot}`}
                        />
                        {ROLE_META[u.role].label}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      Added {new Date(u.created_at).toLocaleDateString()}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 gap-2">
                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(u.email);
                      toast.success("Email copied");
                    }}
                    title="Copy email"
                    className="grid h-8 w-8 place-items-center border border-border hover:bg-neutral-100"
                  >
                    <Copy size={12} />
                  </button>
                  {u.role === "owner" ? (
                    <span className="grid place-items-center border border-border px-3 py-1.5 text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                      Protected
                    </span>
                  ) : (
                    !u.is_self && (
                      <button
                        onClick={() => setEditing(u)}
                        className="border border-foreground bg-foreground px-3 py-1.5 text-xs uppercase tracking-[0.15em] text-background hover:opacity-90"
                      >
                        Change role
                      </button>
                    )
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Right column: invite + role legend */}
        <div className="space-y-6">
          <form onSubmit={invite} className="border border-foreground bg-white p-4">
            <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em]">
              <UserPlus size={14} /> Invite / assign role
            </p>
            <p className="mt-1 text-[11px] text-muted-foreground">
              The person must already have signed up at <code>/auth</code> with this email.
            </p>
            <label className="mt-3 block">
              <span className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                Email
              </span>
              <div className="relative mt-1">
                <Mail
                  size={14}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="teammate@example.com"
                  className="w-full border border-border bg-white py-2 pl-9 pr-3 text-sm focus:border-foreground focus:outline-none"
                />
              </div>
            </label>
            <label className="mt-3 block">
              <span className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                Role
              </span>
              <select
                value={role}
                onChange={(e) => setSelRole(e.target.value as StaffRole)}
                className="mt-1 w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none"
              >
                {ROLE_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
              <span className="mt-1 block text-[11px] text-muted-foreground">
                {ROLE_OPTIONS.find((o) => o.value === role)?.desc}
              </span>
            </label>
            <button disabled={busy} className="btn-elenorm mt-4 w-full disabled:opacity-50">
              {busy ? "Assigning…" : "Assign role"}
            </button>
          </form>

          <div className="border border-border">
            <p className="border-b border-border bg-neutral-50 p-3 text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
              Role reference
            </p>
            {ROLE_OPTIONS.map((r) => (
              <div
                key={r.value}
                className="flex flex-col gap-1 border-b border-border p-3 last:border-b-0"
              >
                <span
                  className={`inline-flex w-fit border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.16em] ${ROLE_META[r.value].tone}`}
                >
                  {r.label}
                </span>
                <span className="text-xs text-muted-foreground">{r.desc}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <ChangeRoleDialog
        row={editing}
        onClose={() => setEditing(null)}
        onApply={async (newRole) => {
          if (!editing) return;
          try {
            await setRole({ data: { email: editing.email, role: newRole } });
            toast.success("Role updated");
            qc.invalidateQueries({ queryKey: ["staff"] });
            setEditing(null);
          } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed");
          }
        }}
        onRemove={async () => {
          if (!editing) return;
          if (!confirm(`Remove staff access for ${editing.email}?`)) return;
          try {
            await removeStaff({ data: { user_id: editing.user_id } });
            toast.success("Access removed");
            qc.invalidateQueries({ queryKey: ["staff"] });
            setEditing(null);
          } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed");
          }
        }}
      />
    </AdminShell>
  );
}

function Kpi({
  label,
  value,
  icon,
  tone,
}: {
  label: string;
  value: number;
  icon?: React.ReactNode;
  tone?: string;
}) {
  return (
    <div className={`border border-border p-3 ${tone ?? "bg-white"}`}>
      <p className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.15em] opacity-70">
        {icon}
        {label}
      </p>
      <p className="mt-1 text-xl font-semibold">{value}</p>
    </div>
  );
}

function ChangeRoleDialog({
  row,
  onClose,
  onApply,
  onRemove,
}: {
  row: StaffRow | null;
  onClose: () => void;
  onApply: (r: StaffRole) => void;
  onRemove: () => void;
}) {
  const [selected, setSelected] = useState<StaffRole | null>(null);
  const open = !!row;

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) {
          setSelected(null);
          onClose();
        }
      }}
    >
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Change role</DialogTitle>
          <DialogDescription>
            {row?.email} — currently <strong>{row ? ROLE_META[row.role].label : ""}</strong>
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          {ROLE_OPTIONS.map((r) => {
            const isCurrent = row?.role === r.value;
            const isSelected = selected === r.value;
            return (
              <button
                key={r.value}
                onClick={() => setSelected(r.value)}
                className={`flex w-full flex-col items-start gap-1 border p-3 text-left transition-colors ${
                  isSelected
                    ? "border-foreground bg-foreground text-background"
                    : "border-border bg-white hover:bg-neutral-50"
                }`}
              >
                <div className="flex w-full items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-[0.16em]">
                    {r.label}
                  </span>
                  {isCurrent && (
                    <span
                      className={`text-[10px] uppercase tracking-[0.15em] ${isSelected ? "text-background" : "text-muted-foreground"}`}
                    >
                      Current
                    </span>
                  )}
                </div>
                <span
                  className={`text-xs ${isSelected ? "text-background/80" : "text-muted-foreground"}`}
                >
                  {r.desc}
                </span>
              </button>
            );
          })}
        </div>
        <DialogFooter className="flex-col gap-2 sm:flex-row sm:justify-between">
          <button
            onClick={onRemove}
            className="w-full border border-border px-4 py-2 text-xs uppercase tracking-[0.15em] text-red-700 hover:bg-neutral-50 sm:w-auto"
          >
            Remove staff access
          </button>
          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              onClick={() => {
                setSelected(null);
                onClose();
              }}
              className="border border-border px-4 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
            >
              Cancel
            </button>
            <button
              disabled={!selected || selected === row?.role}
              onClick={() => selected && onApply(selected)}
              className="border border-foreground bg-foreground px-4 py-2 text-xs uppercase tracking-[0.15em] text-background disabled:opacity-40"
            >
              Apply
            </button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type AccessRequestRow = {
  id: string;
  user_id: string;
  email: string;
  note: string | null;
  status: "pending" | "approved" | "denied";
  admin_note: string | null;
  reviewed_at: string | null;
  created_at: string;
};

function StaffAccessRequestsPanel({ onApproved }: { onApproved: () => void }) {
  const list = useServerFn(adminListStaffAccessRequests);
  const decide = useServerFn(adminDecideStaffAccessRequest);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["staff-access-requests"], queryFn: () => list() });
  const [busyId, setBusyId] = useState<string | null>(null);

  const rows = (q.data ?? []) as AccessRequestRow[];
  const pending = rows.filter((r) => r.status === "pending");
  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? rows : pending;

  async function act(row: AccessRequestRow, decision: "approved" | "denied") {
    setBusyId(row.id);
    try {
      // The server grants the Employee role and records the decision together,
      // so approval can never leave a granted role on a pending request.
      await decide({ data: { id: row.id, decision } });
      toast.success(
        decision === "approved" ? `Approved — ${row.email} is now Employee` : "Request denied",
      );
      if (decision === "approved") onApproved();
      qc.invalidateQueries({ queryKey: ["staff-access-requests"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusyId(null);
    }
  }

  if (q.isLoading) return null;
  if (pending.length === 0 && !showAll) {
    return rows.length > 0 ? (
      <div className="text-right">
        <button
          onClick={() => setShowAll(true)}
          className="inline-flex items-center gap-1 text-[10px] uppercase tracking-[0.15em] text-muted-foreground hover:text-foreground"
        >
          <Clock size={11} />
          Show past staff access requests ({rows.length}) →
        </button>
      </div>
    ) : null;
  }

  return (
    <div className="border border-foreground">
      <div className="flex items-center justify-between border-b border-foreground bg-foreground px-3 py-2 text-background">
        <p className="text-[10px] font-semibold uppercase tracking-[0.2em]">
          Access requests {pending.length > 0 && `· ${pending.length} pending`}
        </p>
        <button
          onClick={() => setShowAll((v) => !v)}
          className="text-[10px] uppercase tracking-[0.15em] text-background/80 hover:text-background"
        >
          {showAll ? "Hide reviewed" : "Show all"}
        </button>
      </div>
      {visible.length === 0 ? (
        <p className="p-3 text-xs text-muted-foreground">No pending requests.</p>
      ) : (
        visible.map((r) => (
          <div
            key={r.id}
            className="flex flex-col gap-2 border-b border-border p-3 last:border-b-0 sm:flex-row sm:items-start sm:justify-between"
          >
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{r.email}</p>
              {r.note && <p className="mt-1 text-xs text-muted-foreground">{r.note}</p>}
              <p className="mt-1 text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                {r.status} · {new Date(r.created_at).toLocaleString()}
              </p>
            </div>
            {r.status === "pending" && (
              <div className="flex shrink-0 gap-2">
                <button
                  disabled={busyId === r.id}
                  onClick={() => act(r, "denied")}
                  className="border border-border px-3 py-1.5 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100 disabled:opacity-50"
                >
                  Deny
                </button>
                <button
                  disabled={busyId === r.id}
                  onClick={() => act(r, "approved")}
                  className="border border-foreground bg-foreground px-3 py-1.5 text-xs uppercase tracking-[0.15em] text-background disabled:opacity-50"
                >
                  {busyId === r.id ? "…" : "Approve as Employee"}
                </button>
              </div>
            )}
          </div>
        ))
      )}
    </div>
  );
}
