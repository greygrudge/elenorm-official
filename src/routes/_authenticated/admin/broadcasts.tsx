/**
 * Admin — Notification Broadcasts
 * Enterprise campaign console: compose, target, schedule, test, send and
 * measure customer notifications across in-app, push and email.
 */
import { createFileRoute } from "@tanstack/react-router";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader, AdminEmptyState, AdminTableSkeleton } from "@/components/patterns/admin";
import { AdminModuleDisabled } from "@/components/admin/feature-gate";
import { CampaignsPanel } from "@/components/admin/broadcasts/campaigns-panel";
import { useFeatureFlag } from "@/hooks/use-feature-flag";
import {
  adminListBroadcasts,
  adminSaveBroadcast,
  adminSendBroadcast,
  adminDeleteBroadcast,
  adminGetNotificationSettings,
  adminUpdateNotificationSettings,
  adminPreviewBroadcastAudience,
  adminSendTestBroadcast,
  adminDuplicateBroadcast,
  adminCancelBroadcast,
  adminBroadcastEngagement,
} from "@/lib/admin-broadcasts.functions";
import {
  Send,
  Trash2,
  Megaphone,
  Copy,
  Pencil,
  BellRing,
  Mail,
  Smartphone,
  Clock,
  BarChart3,
  X,
  CalendarClock,
  Users,
} from "lucide-react";

const CATEGORIES = [
  "orders",
  "reviews",
  "promotions",
  "discounts",
  "new_arrivals",
  "announcements",
  "account_security",
] as const;

const SEGMENTS = [
  { v: "all", l: "All customers" },
  { v: "signed_in", l: "Signed-in customers" },
  { v: "has_orders", l: "Has orders" },
  { v: "no_orders", l: "No orders" },
];

const CHANNEL_META = {
  in_app: { label: "In-app", Icon: BellRing },
  push: { label: "Push", Icon: Smartphone },
  email: { label: "Email", Icon: Mail },
} as const;

const STATUS_FILTERS = ["all", "draft", "scheduled", "sent", "failed"] as const;

type Form = {
  id?: string;
  title: string;
  body: string;
  category: (typeof CATEGORIES)[number];
  segment: string;
  channels: string[];
  deep_link: string;
  image_url: string;
  scheduled_at: string;
};

const EMPTY_FORM: Form = {
  title: "",
  body: "",
  category: "announcements",
  segment: "all",
  channels: ["in_app", "push", "email"],
  deep_link: "",
  image_url: "",
  scheduled_at: "",
};

export const Route = createFileRoute("/_authenticated/admin/broadcasts")({
  head: () => ({
    meta: [
      { title: "Broadcasts — ELENORM Admin" },
      { name: "robots", content: "noindex,nofollow" },
      {
        name: "description",
        content:
          "Compose, target, schedule and measure customer notification campaigns across in-app, push and email.",
      },
    ],
  }),
  errorComponent: adminErrorComponent("Broadcasts"),
  notFoundComponent: AdminNotFound,
  component: GatedPage,
});

function statusTone(status: string) {
  if (status === "sent") return "border-foreground bg-foreground text-background";
  if (status === "scheduled") return "border-foreground text-foreground";
  if (status === "failed") return "border-destructive text-destructive";
  if (status === "sending") return "border-foreground/50 text-muted-foreground";
  return "border-border text-muted-foreground";
}

/**
 * `admin_notifications_broadcast` gates the whole campaign console. Sending is
 * additionally blocked server-side so a disabled flag can never deliver.
 */
function GatedPage() {
  const { enabled } = useFeatureFlag("admin_notifications_broadcast");
  if (!enabled) {
    return (
      <AdminShell>
        <AdminPageHeader
          className="mb-4"
          eyebrow="Marketing"
          title="Broadcasts"
          description="Compose, target and measure customer notification campaigns."
        />
        <AdminModuleDisabled flag="admin_notifications_broadcast" title="Broadcasts" />
      </AdminShell>
    );
  }
  return <Page />;
}

function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="border border-border p-3">
      <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="mt-1 text-xl font-medium tabular-nums">{value}</div>
      {hint && <div className="mt-0.5 text-[11px] text-muted-foreground">{hint}</div>}
    </div>
  );
}

/** Switch between the marketing campaign suite and notification broadcasts. */
function ModeTabs({
  tab,
  setTab,
}: {
  tab: "campaigns" | "notifications";
  setTab: (t: "campaigns" | "notifications") => void;
}) {
  const items = [
    { id: "campaigns", label: "Campaigns" },
    { id: "notifications", label: "Notifications" },
  ] as const;
  return (
    <nav aria-label="Broadcast modes" className="mt-4 flex flex-wrap gap-2">
      {items.map((i) => (
        <button
          key={i.id}
          type="button"
          onClick={() => setTab(i.id)}
          className={`inline-flex min-h-[36px] items-center border px-3 text-xs uppercase tracking-wider ${
            tab === i.id
              ? "border-foreground bg-foreground text-background"
              : "border-border hover:bg-muted"
          }`}
        >
          {i.label}
        </button>
      ))}
    </nav>
  );
}

function Page() {
  const [tab, setTab] = useState<"campaigns" | "notifications">("campaigns");
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [editorOpen, setEditorOpen] = useState(false);
  const [retention, setRetention] = useState<number>(90);
  const [statusFilter, setStatusFilter] = useState<(typeof STATUS_FILTERS)[number]>("all");
  const [query, setQuery] = useState("");
  const [form, setForm] = useState<Form>(EMPTY_FORM);
  const [audience, setAudience] = useState<{
    total: number;
    push_reachable: number;
    email_reachable: number;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [engagement, setEngagement] = useState<Record<string, any>>({});

  const list = useServerFn(adminListBroadcasts);
  const save = useServerFn(adminSaveBroadcast);
  const send = useServerFn(adminSendBroadcast);
  const del = useServerFn(adminDeleteBroadcast);
  const getSettings = useServerFn(adminGetNotificationSettings);
  const saveSettings = useServerFn(adminUpdateNotificationSettings);
  const previewAudience = useServerFn(adminPreviewBroadcastAudience);
  const sendTest = useServerFn(adminSendTestBroadcast);
  const duplicate = useServerFn(adminDuplicateBroadcast);
  const cancel = useServerFn(adminCancelBroadcast);
  const getEngagement = useServerFn(adminBroadcastEngagement);

  const refresh = useCallback(() => {
    setLoading(true);
    list()
      .then((r) => setItems((r as any) ?? []))
      .catch((e) => toast.error((e as Error).message))
      .finally(() => setLoading(false));
    getSettings()
      .then((s: any) => setRetention(s?.retention_days ?? 90))
      .catch(() => {});
  }, [list, getSettings]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Live audience estimate whenever the targeting changes.
  useEffect(() => {
    if (!editorOpen) return;
    let cancelled = false;
    setAudience(null);
    previewAudience({ data: { segment: form.segment as any } })
      .then((r: any) => {
        if (!cancelled) setAudience(r);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [editorOpen, form.segment, previewAudience]);

  const kpis = useMemo(() => {
    const sent = items.filter((b) => b.status === "sent");
    const scheduled = items.filter((b) => b.status === "scheduled");
    const drafts = items.filter((b) => b.status === "draft");
    const recipients = sent.reduce((a, b) => a + (b.total_recipients ?? 0), 0);
    return {
      total: items.length,
      sent: sent.length,
      scheduled: scheduled.length,
      drafts: drafts.length,
      recipients,
    };
  }, [items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((b) => {
      if (statusFilter !== "all" && b.status !== statusFilter) return false;
      if (!q) return true;
      return (
        String(b.title ?? "")
          .toLowerCase()
          .includes(q) ||
        String(b.body ?? "")
          .toLowerCase()
          .includes(q) ||
        String(b.category ?? "")
          .toLowerCase()
          .includes(q)
      );
    });
  }, [items, statusFilter, query]);

  const openNew = () => {
    setForm(EMPTY_FORM);
    setEditorOpen(true);
  };

  const openEdit = (b: any) => {
    setForm({
      id: b.id,
      title: b.title ?? "",
      body: b.body ?? "",
      category: b.category ?? "announcements",
      segment: b.segment ?? "all",
      channels: b.channels ?? ["in_app"],
      deep_link: b.deep_link ?? "",
      image_url: b.image_url ?? "",
      scheduled_at: b.scheduled_at ? new Date(b.scheduled_at).toISOString().slice(0, 16) : "",
    });
    setEditorOpen(true);
  };

  const errors = useMemo(() => {
    const e: string[] = [];
    if (!form.title.trim()) e.push("Title is required");
    if (!form.body.trim()) e.push("Message is required");
    if (form.channels.length === 0) e.push("Pick at least one channel");
    if (form.image_url && !/^https?:\/\//i.test(form.image_url))
      e.push("Image URL must be absolute");
    if (form.scheduled_at && new Date(form.scheduled_at).getTime() < Date.now())
      e.push("Scheduled time is in the past");
    return e;
  }, [form]);

  const submit = async () => {
    if (errors.length) {
      toast.error(errors[0]);
      return;
    }
    setSaving(true);
    try {
      await save({
        data: {
          id: form.id,
          title: form.title.trim(),
          body: form.body.trim(),
          category: form.category,
          segment: form.segment as any,
          channels: form.channels as any,
          deep_link: form.deep_link.trim() || null,
          image_url: form.image_url.trim() || null,
          scheduled_at: form.scheduled_at ? new Date(form.scheduled_at).toISOString() : null,
        },
      });
      toast.success(form.scheduled_at ? "Broadcast scheduled" : "Draft saved");
      setEditorOpen(false);
      setForm(EMPTY_FORM);
      refresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const withBusy = async (id: string, fn: () => Promise<any>) => {
    setBusyId(id);
    try {
      return await fn();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  if (tab === "campaigns") {
    return (
      <AdminShell>
        <AdminPageHeader
          title="Broadcasts"
          description="Multi-channel marketing campaigns and customer notification broadcasts."
        />
        <ModeTabs tab={tab} setTab={setTab} />
        <CampaignsPanel />
      </AdminShell>
    );
  }

  return (
    <AdminShell>
      <AdminPageHeader
        title="Broadcasts"
        description="Compose, target, schedule and measure customer notifications across in-app, push and email."
        actions={
          <button className="btn-elenorm" onClick={openNew}>
            New broadcast
          </button>
        }
      />
      <ModeTabs tab={tab} setTab={setTab} />

      <section className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Kpi label="Broadcasts" value={String(kpis.total)} />
        <Kpi label="Sent" value={String(kpis.sent)} />
        <Kpi label="Scheduled" value={String(kpis.scheduled)} hint="Dispatched automatically" />
        <Kpi label="Drafts" value={String(kpis.drafts)} />
        <Kpi
          label="Total reach"
          value={kpis.recipients.toLocaleString()}
          hint="Recipients notified"
        />
      </section>

      {editorOpen && (
        <section className="mt-6 border border-border">
          <header className="flex items-center justify-between border-b border-border px-4 py-3">
            <h2 className="text-sm font-medium">{form.id ? "Edit broadcast" : "New broadcast"}</h2>
            <button
              aria-label="Close editor"
              className="p-1 text-muted-foreground hover:text-foreground"
              onClick={() => setEditorOpen(false)}
            >
              <X className="h-4 w-4" />
            </button>
          </header>

          <div className="grid gap-6 p-4 lg:grid-cols-[1.4fr_1fr]">
            <div className="grid gap-3">
              <div>
                <div className="flex items-baseline justify-between">
                  <label
                    className="text-xs uppercase tracking-wider text-muted-foreground"
                    htmlFor="bc-title"
                  >
                    Title
                  </label>
                  <span className="text-[11px] tabular-nums text-muted-foreground">
                    {form.title.length}/200
                  </span>
                </div>
                <input
                  id="bc-title"
                  maxLength={200}
                  placeholder="Mid-season drop is live"
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                />
              </div>

              <div>
                <div className="flex items-baseline justify-between">
                  <label
                    className="text-xs uppercase tracking-wider text-muted-foreground"
                    htmlFor="bc-body"
                  >
                    Message
                  </label>
                  <span className="text-[11px] tabular-nums text-muted-foreground">
                    {form.body.length}/2000
                  </span>
                </div>
                <textarea
                  id="bc-body"
                  maxLength={2000}
                  placeholder="Keep it short — push notifications truncate after ~120 characters."
                  value={form.body}
                  onChange={(e) => setForm({ ...form, body: e.target.value })}
                  className="mt-1 min-h-[110px] w-full border border-border bg-background px-3 py-2 text-sm"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label
                    className="text-xs uppercase tracking-wider text-muted-foreground"
                    htmlFor="bc-cat"
                  >
                    Category
                  </label>
                  <select
                    id="bc-cat"
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value as any })}
                    className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c.replace(/_/g, " ")}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    Customers who muted this category will be skipped.
                  </p>
                </div>
                <div>
                  <label
                    className="text-xs uppercase tracking-wider text-muted-foreground"
                    htmlFor="bc-seg"
                  >
                    Audience
                  </label>
                  <select
                    id="bc-seg"
                    value={form.segment}
                    onChange={(e) => setForm({ ...form, segment: e.target.value })}
                    className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                  >
                    {SEGMENTS.map((s) => (
                      <option key={s.v} value={s.v}>
                        {s.l}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 flex items-center gap-1 text-[11px] text-muted-foreground">
                    <Users className="h-3 w-3" />
                    {audience
                      ? `${audience.total.toLocaleString()} customers · ${audience.push_reachable.toLocaleString()} push-reachable`
                      : "Estimating audience…"}
                  </p>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label
                    className="text-xs uppercase tracking-wider text-muted-foreground"
                    htmlFor="bc-link"
                  >
                    Deep link (optional)
                  </label>
                  <input
                    id="bc-link"
                    placeholder="/collections/new"
                    value={form.deep_link}
                    onChange={(e) => setForm({ ...form, deep_link: e.target.value })}
                    className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label
                    className="text-xs uppercase tracking-wider text-muted-foreground"
                    htmlFor="bc-img"
                  >
                    Image URL (optional)
                  </label>
                  <input
                    id="bc-img"
                    placeholder="https://assets.elenormbd.shop/…"
                    value={form.image_url}
                    onChange={(e) => setForm({ ...form, image_url: e.target.value })}
                    className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <span className="text-xs uppercase tracking-wider text-muted-foreground">
                  Channels
                </span>
                <div className="mt-2 flex flex-wrap gap-2">
                  {(Object.keys(CHANNEL_META) as Array<keyof typeof CHANNEL_META>).map((c) => {
                    const active = form.channels.includes(c);
                    const { label, Icon } = CHANNEL_META[c];
                    return (
                      <button
                        key={c}
                        type="button"
                        aria-pressed={active}
                        onClick={() =>
                          setForm({
                            ...form,
                            channels: active
                              ? form.channels.filter((x) => x !== c)
                              : [...form.channels, c],
                          })
                        }
                        className={`inline-flex min-h-[40px] items-center gap-1.5 border px-3 py-2 text-xs ${
                          active
                            ? "border-foreground bg-foreground text-background"
                            : "border-border hover:bg-muted"
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" /> {label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label
                  className="text-xs uppercase tracking-wider text-muted-foreground"
                  htmlFor="bc-when"
                >
                  Schedule (optional)
                </label>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <input
                    id="bc-when"
                    type="datetime-local"
                    value={form.scheduled_at}
                    onChange={(e) => setForm({ ...form, scheduled_at: e.target.value })}
                    className="border border-border bg-background px-3 py-2 text-sm"
                  />
                  {form.scheduled_at && (
                    <button
                      className="border border-border px-2 py-1.5 text-xs hover:bg-muted"
                      onClick={() => setForm({ ...form, scheduled_at: "" })}
                    >
                      Clear
                    </button>
                  )}
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Scheduled broadcasts are dispatched automatically once the time passes.
                </p>
              </div>

              {errors.length > 0 && (
                <ul className="border border-destructive/40 p-2 text-[11px] text-destructive">
                  {errors.map((e) => (
                    <li key={e}>· {e}</li>
                  ))}
                </ul>
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  className="btn-elenorm"
                  disabled={saving || errors.length > 0}
                  onClick={submit}
                >
                  {saving ? "Saving…" : form.scheduled_at ? "Schedule" : "Save as draft"}
                </button>
                <button
                  className="border border-border px-3 py-2 text-xs hover:bg-muted"
                  onClick={() => setEditorOpen(false)}
                >
                  Cancel
                </button>
              </div>
            </div>

            {/* Live preview */}
            <aside className="border border-border p-3">
              <div className="text-[11px] uppercase tracking-wider text-muted-foreground">
                Preview
              </div>
              <div className="mt-3 border border-border p-3">
                <div className="flex items-start gap-2">
                  <BellRing className="mt-0.5 h-4 w-4 shrink-0" />
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">
                      {form.title || "Notification title"}
                    </div>
                    <p className="mt-1 line-clamp-3 text-xs text-muted-foreground">
                      {form.body || "Your message will appear here."}
                    </p>
                    {form.deep_link && (
                      <p className="mt-1 truncate text-[11px] text-muted-foreground">
                        → {form.deep_link}
                      </p>
                    )}
                  </div>
                </div>
                {form.image_url && /^https?:\/\//i.test(form.image_url) && (
                  <img
                    src={form.image_url}
                    alt=""
                    loading="lazy"
                    className="mt-3 h-28 w-full object-cover"
                  />
                )}
              </div>
              <p className="mt-3 text-[11px] text-muted-foreground">
                Push previews truncate long copy on most devices. Aim for a title under 50
                characters and a body under 120.
              </p>
            </aside>
          </div>
        </section>
      )}

      <section className="mt-6 border border-border p-4">
        <h2 className="text-sm font-medium">Retention</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Automatically delete customer notifications older than this many days. 0 = never delete.
        </p>
        <div className="mt-3 flex items-center gap-2">
          <label className="sr-only" htmlFor="bc-retention">
            Retention days
          </label>
          <input
            id="bc-retention"
            type="number"
            min={0}
            max={3650}
            value={retention}
            onChange={(e) => setRetention(Number(e.target.value))}
            className="w-24 border border-border bg-background px-2 py-1.5 text-sm"
          />
          <span className="text-xs text-muted-foreground">days</span>
          <button
            className="ml-2 border border-border px-3 py-1.5 text-xs hover:bg-muted"
            onClick={async () => {
              try {
                await saveSettings({ data: { retention_days: retention } });
                toast.success("Retention saved");
              } catch (e) {
                toast.error((e as Error).message);
              }
            }}
          >
            Save
          </button>
        </div>
      </section>

      <section className="mt-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-medium">All broadcasts</h2>
          <div className="flex flex-wrap items-center gap-2">
            <label className="sr-only" htmlFor="bc-search">
              Search broadcasts
            </label>
            <input
              id="bc-search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search title, body, category"
              className="border border-border bg-background px-3 py-1.5 text-xs sm:w-64"
            />
            <div className="flex flex-wrap gap-1">
              {STATUS_FILTERS.map((s) => (
                <button
                  key={s}
                  onClick={() => setStatusFilter(s)}
                  aria-pressed={statusFilter === s}
                  className={`border px-2.5 py-1.5 text-[11px] uppercase tracking-wider ${
                    statusFilter === s
                      ? "border-foreground bg-foreground text-background"
                      : "border-border text-muted-foreground hover:bg-muted"
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        </div>

        {loading && (
          <div className="mt-3">
            <AdminTableSkeleton rows={4} columns={3} />
          </div>
        )}

        {!loading && filtered.length === 0 && (
          <div className="mt-3">
            <AdminEmptyState
              icon={<Megaphone size={28} strokeWidth={1.25} />}
              title={items.length === 0 ? "No broadcasts yet" : "No matching broadcasts"}
              description={
                items.length === 0
                  ? "Create a broadcast to notify customer segments across in-app, push and email."
                  : "Try a different search term or status filter."
              }
              action={
                <button className="btn-elenorm" onClick={openNew}>
                  New broadcast
                </button>
              }
            />
          </div>
        )}

        <div className="mt-3 space-y-2">
          {filtered.map((b) => {
            const busy = busyId === b.id;
            const eng = engagement[b.id];
            return (
              <article
                key={b.id}
                className="flex flex-wrap items-start justify-between gap-3 border border-border p-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`border px-2 py-0.5 text-[10px] uppercase tracking-wider ${statusTone(b.status)}`}
                    >
                      {b.status}
                    </span>
                    <span className="text-[11px] uppercase tracking-wider text-muted-foreground">
                      {String(b.category ?? "").replace(/_/g, " ")}
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      · {b.segment} ({b.total_recipients ?? "—"})
                    </span>
                    {(b.channels ?? []).map((c: string) => {
                      const meta = (CHANNEL_META as any)[c];
                      if (!meta) return null;
                      const Icon = meta.Icon;
                      return (
                        <span
                          key={c}
                          className="inline-flex items-center gap-1 border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground"
                        >
                          <Icon className="h-3 w-3" /> {meta.label}
                        </span>
                      );
                    })}
                    {b.scheduled_at && b.status === "scheduled" && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                        <CalendarClock className="h-3 w-3" />
                        {new Date(b.scheduled_at).toLocaleString()}
                      </span>
                    )}
                    {b.sent_at && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                        <Clock className="h-3 w-3" />
                        {new Date(b.sent_at).toLocaleString()}
                      </span>
                    )}
                  </div>
                  <h3 className="mt-1.5 text-sm font-medium">{b.title}</h3>
                  <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{b.body}</p>
                  {b.stats && Object.keys(b.stats).length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-3 text-[11px] text-muted-foreground">
                      {(["in_app", "push", "email"] as const).map((c) =>
                        b.stats[c] ? (
                          <span key={c} className="tabular-nums">
                            {CHANNEL_META[c].label}: {b.stats[c].sent}/
                            {b.stats[c].sent + b.stats[c].failed + b.stats[c].skipped}
                          </span>
                        ) : null,
                      )}
                    </div>
                  )}
                  {eng && (
                    <p className="mt-1 text-[11px] tabular-nums text-muted-foreground">
                      Opened {eng.opened}/{eng.delivered} ({Math.round((eng.open_rate ?? 0) * 100)}
                      %)
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  {b.status !== "sent" && b.status !== "sending" && (
                    <>
                      <button
                        disabled={busy}
                        className="inline-flex min-h-[36px] items-center gap-1 border border-border px-2 py-1.5 text-xs hover:bg-muted disabled:opacity-50"
                        onClick={() => openEdit(b)}
                      >
                        <Pencil className="h-3 w-3" /> Edit
                      </button>
                      <button
                        disabled={busy}
                        className="inline-flex min-h-[36px] items-center gap-1 border border-border px-2 py-1.5 text-xs hover:bg-muted disabled:opacity-50"
                        onClick={() =>
                          withBusy(b.id, async () => {
                            const r: any = await sendTest({ data: { id: b.id } });
                            toast.success(
                              `Test sent to you — in-app ${r.in_app ? "✓" : "✗"} · push ${r.push ? "✓" : "✗"} · email ${r.email ? "✓" : "✗"}`,
                            );
                          })
                        }
                      >
                        <BellRing className="h-3 w-3" /> Test
                      </button>
                      <button
                        disabled={busy}
                        className="inline-flex min-h-[36px] items-center gap-1 border border-border px-2 py-1.5 text-xs hover:bg-muted disabled:opacity-50"
                        onClick={() =>
                          withBusy(b.id, async () => {
                            if (
                              !confirm(
                                `Send "${b.title}" now to the "${b.segment}" audience? This cannot be undone.`,
                              )
                            )
                              return;
                            const r: any = await send({ data: { id: b.id } });
                            toast.success(`Sent to ${r.total} customers`);
                            refresh();
                          })
                        }
                      >
                        <Send className="h-3 w-3" /> Send now
                      </button>
                    </>
                  )}
                  {b.status === "scheduled" && (
                    <button
                      disabled={busy}
                      className="inline-flex min-h-[36px] items-center gap-1 border border-border px-2 py-1.5 text-xs hover:bg-muted disabled:opacity-50"
                      onClick={() =>
                        withBusy(b.id, async () => {
                          await cancel({ data: { id: b.id } });
                          toast.success("Schedule cancelled");
                          refresh();
                        })
                      }
                    >
                      <X className="h-3 w-3" /> Unschedule
                    </button>
                  )}
                  {b.status === "sent" && (
                    <button
                      disabled={busy}
                      className="inline-flex min-h-[36px] items-center gap-1 border border-border px-2 py-1.5 text-xs hover:bg-muted disabled:opacity-50"
                      onClick={() =>
                        withBusy(b.id, async () => {
                          const r: any = await getEngagement({ data: { id: b.id } });
                          setEngagement((prev) => ({ ...prev, [b.id]: r }));
                        })
                      }
                    >
                      <BarChart3 className="h-3 w-3" /> Engagement
                    </button>
                  )}
                  <button
                    disabled={busy}
                    className="inline-flex min-h-[36px] items-center gap-1 border border-border px-2 py-1.5 text-xs hover:bg-muted disabled:opacity-50"
                    onClick={() =>
                      withBusy(b.id, async () => {
                        await duplicate({ data: { id: b.id } });
                        toast.success("Duplicated as draft");
                        refresh();
                      })
                    }
                  >
                    <Copy className="h-3 w-3" /> Duplicate
                  </button>
                  <button
                    disabled={busy}
                    className="inline-flex min-h-[36px] items-center gap-1 border border-border px-2 py-1.5 text-xs hover:bg-muted disabled:opacity-50"
                    onClick={() =>
                      withBusy(b.id, async () => {
                        if (!confirm("Delete broadcast?")) return;
                        await del({ data: { id: b.id } });
                        toast.success("Deleted");
                        refresh();
                      })
                    }
                  >
                    <Trash2 className="h-3 w-3" /> Delete
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </AdminShell>
  );
}
