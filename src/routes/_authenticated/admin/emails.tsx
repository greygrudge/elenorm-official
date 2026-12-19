/**
 * Manage transactional email templates (order confirmation, shipping, etc.) and providers.
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader } from "@/components/patterns/admin";
import { listEmailLog, emailLogStats, resendEmail } from "@/lib/emails-admin.functions";
import {
  listTemplates,
  saveTemplate,
  resetTemplate,
  previewTemplate,
  sendTemplatePreview,
  getResendDomains,
  getBrevoSenders,
  previewBroadcast,
  sendBroadcast,
} from "@/lib/email-templates.functions";
import { adminUpdateSetting, getAdminSettings } from "@/lib/settings.functions";
import { sendTestEmail } from "@/lib/emails-admin.functions";
import {
  getEmailProviders,
  updateEmailProviders,
  testEmailProvider,
  checkEmailProviderHealth,
  getEmailDiagnostics,
  resetEmailBreaker,
} from "@/lib/email-providers.functions";
import { getEmailQuota, updateEmailQuota } from "@/lib/email-quota.functions";

// settingsQueryOptions removed here — SettingsTab loads full row set via getAdminSettings.
import { toast } from "sonner";

const VALID_TABS: Tab[] = ["log", "templates", "broadcast", "providers", "quota", "test", "settings"];

export const Route = createFileRoute("/_authenticated/admin/emails")({
  validateSearch: (search: Record<string, unknown>): { tab?: string } =>
    typeof search.tab === "string" ? { tab: search.tab } : {},
  head: () => ({
    meta: [{ title: "Emails — Admin — ELENORM" }, { name: "robots", content: "noindex" }],
  }),
  component: EmailsAdminPage,
  errorComponent: adminErrorComponent("emails"),
  notFoundComponent: AdminNotFound,
});

type Tab = "log" | "templates" | "broadcast" | "providers" | "quota" | "test" | "settings";

const EVENTS: { key: string; label: string }[] = [
  { key: "all", label: "All events" },
  { key: "order_confirmed", label: "Order confirmed" },
  { key: "order_shipped", label: "Order shipped" },
  { key: "order_delivered", label: "Order delivered" },
  { key: "order_cancelled", label: "Order cancelled" },
  { key: "return_update", label: "Return update" },
  { key: "welcome", label: "Welcome" },
  { key: "newsletter_welcome", label: "Newsletter — welcome" },
  { key: "review_thanks", label: "Review — thank you" },
  { key: "review_request", label: "Review request" },
  { key: "newsletter", label: "Newsletter broadcast" },
  { key: "test", label: "Test" },
];

const TEMPLATES = [
  { value: "order_confirmation", label: "Order confirmation (with items)" },
  { value: "order_confirmed", label: "Order confirmed (status)" },
  { value: "order_shipped", label: "Order shipped" },
  { value: "order_delivered", label: "Order delivered" },
  { value: "order_cancelled", label: "Order cancelled" },
  { value: "return_approved", label: "Return approved" },
  { value: "return_rejected", label: "Return rejected" },
  { value: "return_completed", label: "Return completed" },
  { value: "welcome", label: "Welcome" },
  { value: "newsletter_welcome", label: "Newsletter — welcome" },
  { value: "review_thanks", label: "Review — thank you" },
  { value: "review_request", label: "Review request" },
] as const;

function EmailsAdminPage() {
  const navigate = useNavigate({ from: Route.fullPath });
  const search = Route.useSearch();
  const initialTab: Tab =
    search.tab && (VALID_TABS as string[]).includes(search.tab) ? (search.tab as Tab) : "log";
  const [tab, setTabState] = useState<Tab>(initialTab);

  useEffect(() => {
    if (search.tab && (VALID_TABS as string[]).includes(search.tab) && search.tab !== tab) {
      setTabState(search.tab as Tab);
    }
  }, [search.tab, tab]);

  function setTab(next: Tab) {
    setTabState(next);
    navigate({ search: { tab: next }, replace: true });
  }

  return (
    <AdminShell>
      <AdminPageHeader
        className="mb-6"
        eyebrow="Communications"
        title="Emails"
        actions={
          <div className="flex flex-wrap gap-1 border border-border bg-white">
            {VALID_TABS.map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`min-h-[38px] px-3.5 py-2 text-xs uppercase tracking-[0.15em] transition-colors ${
                  tab === t ? "bg-foreground text-background" : "hover:bg-neutral-100"
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        }
      />
      {tab === "log" && <LogTab />}
      {tab === "templates" && <TemplatesTab />}
      {tab === "broadcast" && <BroadcastTab />}
      {tab === "providers" && <ProvidersTab />}
      {tab === "quota" && <QuotaTab />}
      {tab === "test" && <TestTab />}
      {tab === "settings" && <SettingsTab />}
    </AdminShell>
  );
}

function StatusBadge({ status }: { status: string }) {
  const cls =
    status === "sent"
      ? "border-green-600 text-green-700 bg-green-50"
      : status === "failed"
        ? "border-red-600 text-red-700 bg-red-50"
        : "border-neutral-400 text-neutral-600 bg-neutral-50";
  return (
    <span
      className={`inline-block border px-2 py-0.5 text-[10px] uppercase tracking-[0.15em] ${cls}`}
    >
      {status}
    </span>
  );
}

// ---------- Log tab ----------

function LogTab() {
  const list = useServerFn(listEmailLog);
  const stats = useServerFn(emailLogStats);
  const resend = useServerFn(resendEmail);
  const qc = useQueryClient();
  const [status, setStatus] = useState<"all" | "sent" | "failed" | "skipped">("all");
  const [event, setEvent] = useState<string>("all");
  const [logQuery, setLogQuery] = useState("");
  const [preview, setPreview] = useState<{ subject: string; html: string } | null>(null);

  const rows = useQuery({
    queryKey: ["email-log", status, event],
    queryFn: () => list({ data: { status, event, limit: 200 } }),
  });
  const s = useQuery({ queryKey: ["email-log-stats"], queryFn: () => stats() });

  const lq = logQuery.trim().toLowerCase();
  const visibleRows = lq
    ? (rows.data ?? []).filter(
        (r) =>
          r.to_email?.toLowerCase().includes(lq) ||
          r.subject?.toLowerCase().includes(lq) ||
          r.error?.toLowerCase().includes(lq) ||
          r.event?.toLowerCase().includes(lq),
      )
    : (rows.data ?? []);

  const resendMut = useMutation({
    mutationFn: (id: string) => resend({ data: { id } }),
    onSuccess: (r) => {
      if (r.status === "sent") toast.success("Resent");
      else toast.error(r.error ?? "Resend failed");
      qc.invalidateQueries({ queryKey: ["email-log"] });
      qc.invalidateQueries({ queryKey: ["email-log-stats"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Resend failed"),
  });

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { label: "Last 7 days", value: s.data?.total ?? 0 },
          { label: "Sent", value: s.data?.sent ?? 0 },
          { label: "Failed", value: s.data?.failed ?? 0 },
          { label: "Skipped", value: s.data?.skipped ?? 0 },
        ].map((c) => (
          <div key={c.label} className="border border-border bg-white p-4">
            <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
              {c.label}
            </p>
            <p className="mt-2 text-2xl font-medium">{c.value}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          value={logQuery}
          onChange={(e) => setLogQuery(e.target.value)}
          placeholder="Search recipient, subject, error…"
          aria-label="Search email log"
          className="min-w-[220px] flex-1 border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
        />
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as any)}
          className="border border-border bg-white px-3 py-2 text-sm"
        >
          <option value="all">All statuses</option>
          <option value="sent">Sent</option>
          <option value="failed">Failed</option>
          <option value="skipped">Skipped</option>
        </select>
        <select
          value={event}
          onChange={(e) => setEvent(e.target.value)}
          className="border border-border bg-white px-3 py-2 text-sm"
        >
          {EVENTS.map((e) => (
            <option key={e.key} value={e.key}>
              {e.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => {
            void rows.refetch();
            void s.refetch();
          }}
          className="border border-border bg-white px-3 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
        >
          {rows.isFetching ? "Refreshing…" : "Refresh"}
        </button>
      </div>

      <div className="border border-border bg-white overflow-x-auto">
        <div className="min-w-[820px]">
          <div className="grid grid-cols-[110px_1fr_140px_100px_100px_140px] gap-3 border-b border-border px-4 py-2 text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
            <div>When</div>
            <div>To / Subject</div>
            <div>Event</div>
            <div>Provider</div>
            <div>Status</div>
            <div className="text-right">Action</div>
          </div>
          {rows.isLoading && <div className="p-6 text-sm text-muted-foreground">Loading…</div>}
          {!rows.isLoading && visibleRows.length === 0 && (
            <div className="p-6 text-sm text-muted-foreground">
              {lq ? `No email logs matching “${logQuery}”.` : "No email activity yet."}
            </div>
          )}
          {visibleRows.map((r) => {
            const prov = (r as any).provider as string | null | undefined;
            const attempts = (r as any).attempts as number | null | undefined;
            return (
              <div
                key={r.id}
                className="grid grid-cols-[110px_1fr_140px_100px_100px_140px] gap-3 border-b border-border px-4 py-3 text-sm last:border-b-0"
              >
                <div className="text-xs text-muted-foreground">
                  {new Date(r.created_at).toLocaleString()}
                </div>
                <div className="min-w-0">
                  <p className="truncate">{r.to_email}</p>
                  <p className="truncate text-xs text-muted-foreground">{r.subject}</p>
                  {r.error && (
                    <p className="mt-1 truncate text-xs text-red-600" title={r.error}>
                      {r.error}
                    </p>
                  )}
                </div>
                <div
                  className="min-w-0 truncate text-xs uppercase tracking-[0.1em] text-muted-foreground"
                  title={r.event}
                >
                  {r.event}
                </div>
                <div className="text-xs">
                  {prov ? (
                    <span
                      className={`inline-block border px-2 py-0.5 uppercase tracking-[0.15em] ${
                        prov === "brevo"
                          ? "border-blue-600 text-blue-700 bg-blue-50"
                          : prov === "resend"
                            ? "border-purple-600 text-purple-700 bg-purple-50"
                            : "border-neutral-400 text-neutral-600 bg-neutral-50"
                      }`}
                      title={attempts ? `Attempts: ${attempts}` : undefined}
                    >
                      {prov}
                    </span>
                  ) : (
                    <span className="text-[11px] text-muted-foreground">—</span>
                  )}
                </div>
                <div>
                  <StatusBadge status={r.status} />
                </div>
                <div className="flex justify-end gap-1">
                  {r.body_snapshot && (
                    <button
                      onClick={() => setPreview({ subject: r.subject, html: r.body_snapshot! })}
                      className="border border-border px-2 py-1 text-xs uppercase tracking-[0.1em] hover:bg-neutral-100"
                    >
                      View
                    </button>
                  )}
                  {r.status !== "sent" && (
                    <button
                      onClick={() => resendMut.mutate(r.id)}
                      disabled={resendMut.isPending}
                      className="border border-border px-2 py-1 text-xs uppercase tracking-[0.1em] hover:bg-neutral-100 disabled:opacity-50"
                    >
                      Retry
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {preview && (
        <PreviewModal
          subject={preview.subject}
          html={preview.html}
          onClose={() => setPreview(null)}
        />
      )}
    </div>
  );
}

function PreviewModal({
  subject,
  html,
  onClose,
}: {
  subject: string;
  html: string;
  onClose: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
    >
      <div
        className="flex h-[90vh] w-full max-w-3xl flex-col bg-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <p className="truncate text-sm font-medium">{subject}</p>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 min-h-[38px] items-center justify-center border border-border px-3 text-xs uppercase tracking-[0.1em] transition-colors hover:bg-muted touch-manipulation"
          >
            Close
          </button>
        </div>
        <iframe title="Email preview" sandbox="" srcDoc={html} className="flex-1 w-full border-0" />
      </div>
    </div>
  );
}

// ---------- Templates tab ----------

function TemplatesTab() {
  const list = useServerFn(listTemplates);
  const save = useServerFn(saveTemplate);
  const reset = useServerFn(resetTemplate);
  const preview = useServerFn(previewTemplate);
  const sendPrev = useServerFn(sendTemplatePreview);
  const qc = useQueryClient();

  const tmpls = useQuery({ queryKey: ["email-templates"], queryFn: () => list() });
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const active = tmpls.data?.find((t) => t.key === activeKey) ?? tmpls.data?.[0];

  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [enabled, setEnabled] = useState(false);
  const [previewHtml, setPreviewHtml] = useState<string>("");
  const [previewSubject, setPreviewSubject] = useState<string>("");
  const [testTo, setTestTo] = useState("");
  const [showPreview, setShowPreview] = useState(false);
  const [previewWidth, setPreviewWidth] = useState<"desktop" | "mobile">("desktop");

  const isDirty =
    !!active &&
    (subject !== (active.subject ?? "") ||
      body !== (active.body_md ?? "") ||
      enabled !== active.enabled);

  function insertVar(v: string) {
    const token = `{{${v}}}`;
    setBody((b) => (b ? `${b}${b.endsWith(" ") || b.endsWith("\n") ? "" : " "}${token}` : token));
    navigator.clipboard?.writeText(token).catch(() => {});
    toast.success(`Inserted ${token}`);
  }

  // Hydrate the editor when active template changes
  useEffect(() => {
    if (!active) return;
    setSubject(active.subject ?? "");
    setBody(active.body_md ?? "");
    setEnabled(active.enabled);
  }, [active?.key]);

  // Live preview whenever the editor content changes (debounced). The draft
  // subject/body are sent to the server so the preview shows unsaved edits
  // instead of the last saved version.
  useEffect(() => {
    if (!active) return;
    const t = setTimeout(() => {
      preview({
        data: {
          key: active.key as any,
          draft: { subject, body_md: body, enabled },
        },
      })
        .then((r) => {
          setPreviewHtml(r.html);
          setPreviewSubject(r.subject);
        })
        .catch(() => {});
    }, 250);
    return () => clearTimeout(t);
  }, [active?.key, subject, body, enabled]);

  const saveMut = useMutation({
    mutationFn: () => save({ data: { key: active!.key as any, subject, body_md: body, enabled } }),
    onSuccess: () => {
      toast.success("Template saved");
      qc.invalidateQueries({ queryKey: ["email-templates"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Save failed"),
  });

  const resetMut = useMutation({
    mutationFn: () => reset({ data: { key: active!.key as any } }),
    onSuccess: () => {
      toast.success("Reset to default");
      setSubject("");
      setBody("");
      setEnabled(false);
      qc.invalidateQueries({ queryKey: ["email-templates"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Reset failed"),
  });

  const sendMut = useMutation({
    mutationFn: () => sendPrev({ data: { key: active!.key as any, to: testTo.trim() } }),
    onSuccess: (r) => {
      if (r.status === "sent") toast.success(`Preview sent to ${testTo}`);
      else toast.error(r.error ?? "Send failed");
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Send failed"),
  });

  if (tmpls.isLoading || !active) {
    return <p className="text-sm text-muted-foreground">Loading templates…</p>;
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[240px_1fr]">
      <aside className="space-y-1 border border-border bg-white p-2">
        {tmpls.data?.map((t) => (
          <button
            key={t.key}
            onClick={() => setActiveKey(t.key)}
            className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs ${
              t.key === active.key ? "bg-foreground text-background" : "hover:bg-neutral-100"
            }`}
          >
            <span className="truncate">{t.label}</span>
            {t.override && (
              <span
                className={`text-[9px] uppercase tracking-[0.15em] ${
                  t.enabled ? "text-green-600" : "text-neutral-400"
                } ${t.key === active.key ? "!text-neutral-300" : ""}`}
              >
                {t.enabled ? "on" : "off"}
              </span>
            )}
          </button>
        ))}
      </aside>

      <div className="space-y-4">
        <div className="border border-border bg-white p-4">
          <div className="mb-3 flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-medium">{active.label}</h2>
                {isDirty && (
                  <span className="border border-amber-500/50 bg-amber-50 px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] text-amber-800">
                    Unsaved
                  </span>
                )}
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                <span>Insert variable:</span>
                {active.vars.map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => insertVar(v)}
                    title={`Click to insert {{${v}}}`}
                    className="border border-border bg-neutral-50 px-1.5 py-0.5 font-mono text-[11px] text-foreground transition-colors hover:border-foreground hover:bg-neutral-100"
                  >
                    {`{{${v}}}`}
                  </button>
                ))}
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                className="h-4 w-4 accent-black"
              />
              Use this override
            </label>
          </div>

          <label className="block">
            <span className="mb-1 block text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
              Subject
            </span>
            <input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder={`Default: (auto)`}
              maxLength={200}
              className="w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
            />
          </label>

          <label className="mt-3 block">
            <span className="mb-1 block text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
              HTML body (inner, wrapped in ELENORM chrome automatically)
            </span>
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={14}
              spellCheck={false}
              placeholder="Write HTML. Use {{variable}} to insert data."
              className="w-full border border-border bg-white px-3 py-2 font-mono text-xs focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
            />
          </label>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              onClick={() => saveMut.mutate()}
              disabled={saveMut.isPending || !subject.trim() || !body.trim()}
              className="btn-elenorm disabled:opacity-50"
            >
              {saveMut.isPending ? "Saving…" : "Save template"}
            </button>
            <button
              onClick={() => setShowPreview(true)}
              className="border border-border px-4 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
            >
              Preview
            </button>
            {active.override && (
              <button
                onClick={() => {
                  if (confirm("Reset to default? Your custom template will be lost."))
                    resetMut.mutate();
                }}
                disabled={resetMut.isPending}
                className="border border-border px-4 py-2 text-xs uppercase tracking-[0.15em] text-red-700 hover:bg-red-50 disabled:opacity-50"
              >
                Reset to default
              </button>
            )}
            <div className="ml-auto flex items-center gap-2">
              <input
                type="email"
                value={testTo}
                onChange={(e) => setTestTo(e.target.value)}
                placeholder="you@example.com"
                className="border border-border bg-white px-3 py-2 text-xs"
              />
              <button
                onClick={() => sendMut.mutate()}
                disabled={sendMut.isPending || !testTo.trim()}
                className="border border-border px-3 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100 disabled:opacity-50"
              >
                {sendMut.isPending ? "Sending…" : "Send preview"}
              </button>
            </div>
          </div>
        </div>

        <div className="border border-border bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2 text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
            <div className="min-w-0 truncate">
              Live preview ·{" "}
              <span className="normal-case tracking-normal text-foreground">{previewSubject}</span>
            </div>
            <div className="flex border border-border bg-white">
              <button
                type="button"
                onClick={() => setPreviewWidth("desktop")}
                className={`px-2.5 py-1 text-[10px] uppercase tracking-[0.12em] ${
                  previewWidth === "desktop"
                    ? "bg-foreground text-background"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Desktop
              </button>
              <button
                type="button"
                onClick={() => setPreviewWidth("mobile")}
                className={`px-2.5 py-1 text-[10px] uppercase tracking-[0.12em] ${
                  previewWidth === "mobile"
                    ? "bg-foreground text-background"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Mobile
              </button>
            </div>
          </div>
          <div className="flex justify-center bg-neutral-100/60">
            <iframe
              title="Template preview"
              sandbox=""
              srcDoc={previewHtml}
              className={`h-[520px] border-0 bg-white transition-[width] ${
                previewWidth === "mobile" ? "w-[390px] border-x border-border shadow-sm" : "w-full"
              }`}
            />
          </div>
        </div>
      </div>

      {showPreview && (
        <PreviewModal
          subject={previewSubject}
          html={previewHtml}
          onClose={() => setShowPreview(false)}
        />
      )}
    </div>
  );
}

// ---------- Broadcast tab ----------

function BroadcastTab() {
  const preview = useServerFn(previewBroadcast);
  const send = useServerFn(sendBroadcast);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [previewHtml, setPreviewHtml] = useState("");
  const [testTo, setTestTo] = useState("");

  const previewMut = useMutation({
    mutationFn: () =>
      preview({ data: { subject: subject || "(subject)", body_html: body || "<p>(body)</p>" } }),
    onSuccess: (r) => setPreviewHtml(r.html),
    onError: (e) => toast.error(e instanceof Error ? e.message : "Preview failed"),
  });

  const testMut = useMutation({
    mutationFn: () =>
      send({ data: { subject, body_html: body, test_only: true, test_to: testTo } }),
    onSuccess: (r) => {
      if (r.sent > 0) toast.success(`Test sent to ${testTo}`);
      else toast.error(`Failed (${r.failed}/${r.total})`);
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Send failed"),
  });

  const sendMut = useMutation({
    mutationFn: () => send({ data: { subject, body_html: body, test_only: false } }),
    onSuccess: (r) => {
      toast.success(
        `Broadcast finished — ${r.sent} sent, ${r.failed} failed, ${r.skipped} skipped (of ${r.total}).`,
      );
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Broadcast failed"),
  });

  const canSend = subject.trim().length >= 3 && body.trim().length >= 10;

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
      <div className="space-y-4 border border-border bg-white p-5">
        <div>
          <h2 className="text-sm font-medium">Newsletter broadcast</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Sends to all confirmed newsletter subscribers. Rate limited to 3 broadcasts per hour.
            Each email includes an unsubscribe link.
          </p>
        </div>
        <label className="block">
          <span className="mb-1 block text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
            Subject
          </span>
          <input
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            maxLength={150}
            className="w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
            HTML body
          </span>
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={14}
            spellCheck={false}
            placeholder="<p>Hello,</p><p>New drop is live — <a href='https://elenorm.vercel.app/shop'>shop now</a>.</p>"
            className="w-full border border-border bg-white px-3 py-2 font-mono text-xs focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
          />
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => previewMut.mutate()}
            disabled={previewMut.isPending}
            className="border border-border px-4 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100 disabled:opacity-50"
          >
            {previewMut.isPending ? "Rendering…" : "Refresh preview"}
          </button>
          <div className="ml-auto flex items-center gap-2">
            <input
              type="email"
              value={testTo}
              onChange={(e) => setTestTo(e.target.value)}
              placeholder="you@example.com"
              className="border border-border bg-white px-3 py-2 text-xs"
            />
            <button
              onClick={() => testMut.mutate()}
              disabled={!canSend || !testTo.trim() || testMut.isPending}
              className="border border-border px-3 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100 disabled:opacity-50"
            >
              {testMut.isPending ? "Sending…" : "Send test"}
            </button>
          </div>
        </div>
        <div className="pt-2">
          <button
            onClick={() => {
              if (
                confirm("Send this broadcast to ALL confirmed subscribers? This cannot be undone.")
              ) {
                sendMut.mutate();
              }
            }}
            disabled={!canSend || sendMut.isPending}
            className="btn-elenorm w-full disabled:opacity-50"
          >
            {sendMut.isPending ? "Sending broadcast…" : "Send broadcast to all subscribers"}
          </button>
        </div>
      </div>

      <div className="border border-border bg-white">
        <div className="border-b border-border px-4 py-2 text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
          Live preview
        </div>
        <iframe
          title="Broadcast preview"
          sandbox=""
          srcDoc={previewHtml}
          className="h-[600px] w-full border-0"
        />
      </div>
    </div>
  );
}

// ---------- Test tab ----------

function TestTab() {
  const send = useServerFn(sendTestEmail);
  const [to, setTo] = useState("");
  const [template, setTemplate] =
    useState<(typeof TEMPLATES)[number]["value"]>("order_confirmation");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ status: string; id?: string; error?: string } | null>(
    null,
  );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setResult(null);
    try {
      const r = await send({ data: { to: to.trim(), template } });
      setResult(r as any);
      if (r.status === "sent") toast.success("Test email sent");
      else if (r.status === "skipped") toast.message("Skipped by settings toggle");
      else toast.error(`Failed: ${r.error ?? "unknown"}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-xl space-y-6">
      <div className="border border-border bg-neutral-50 p-4 text-sm">
        Send a sample of any transactional template to a real inbox. Uses your configured Resend
        sender. Bypasses the per-event toggle so you can test even when a template is disabled.
      </div>
      <form onSubmit={submit} className="space-y-4 border border-border bg-white p-5">
        <label className="block">
          <span className="mb-1 block text-xs uppercase tracking-[0.15em] text-muted-foreground">
            Send to
          </span>
          <input
            type="email"
            required
            value={to}
            onChange={(e) => setTo(e.target.value)}
            placeholder="you@example.com"
            className="w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs uppercase tracking-[0.15em] text-muted-foreground">
            Template
          </span>
          <select
            value={template}
            onChange={(e) => setTemplate(e.target.value as any)}
            className="w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
          >
            {TEMPLATES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        <button disabled={busy || !to.trim()} className="btn-elenorm disabled:opacity-50">
          {busy ? "Sending…" : "Send test email"}
        </button>
      </form>
      {result && (
        <div
          className={`border p-4 text-sm ${result.status === "sent" ? "border-green-600 bg-green-50" : result.status === "skipped" ? "border-neutral-400 bg-neutral-50" : "border-red-600 bg-red-50"}`}
        >
          <p className="font-medium uppercase tracking-[0.15em] text-xs">Result: {result.status}</p>
          {result.id && (
            <p className="mt-1 text-xs text-muted-foreground">Provider id: {result.id}</p>
          )}
          {result.error && <p className="mt-1 text-xs">{result.error}</p>}
        </div>
      )}
    </div>
  );
}

// ---------- Settings tab ----------

const CUSTOMER_EVENT_GROUPS: Array<{
  id: string;
  title: string;
  description: string;
  items: Array<[string, string, string]>;
}> = [
  {
    id: "orders",
    title: "Order lifecycle",
    description: "Transactional emails tied to an order's status.",
    items: [
      ["order_confirmed", "Order placed / confirmed", "Sent immediately after checkout."],
      ["order_shipped", "Order shipped", "Sent when the courier is dispatched."],
      ["order_delivered", "Order delivered", "Sent on successful delivery."],
      ["order_cancelled", "Order cancelled", "Sent when an order is cancelled by staff."],
      ["return_update", "Return request update", "Sent when a return status changes."],
    ],
  },
  {
    id: "relationship",
    title: "Customer relationship",
    description: "Onboarding, retention, and post-purchase engagement.",
    items: [
      ["welcome", "Welcome (new account)", "Sent right after signup."],
      ["newsletter_welcome", "Newsletter welcome", "Sent when someone subscribes."],
      ["review_thanks", "Review — thank you", "Sent after a review is approved."],
      ["review_request", "Review request", "Sent 3 days after delivery."],
    ],
  },
];

const ADMIN_EVENTS: Array<[string, string, string]> = [
  ["admin_new_order", "New order placed", "Notify ops the moment an order comes in."],
  ["admin_new_review", "New review submitted", "Notify ops when a customer leaves a review."],
];

function SettingsTab() {
  const qc = useQueryClient();
  const router = useRouter();
  const adminSettingsFn = useServerFn(getAdminSettings);
  const settings = useQuery({
    queryKey: ["admin-settings"],
    queryFn: () => adminSettingsFn(),
    staleTime: 30_000,
  });
  const domainsFn = useServerFn(getResendDomains);
  const domains = useQuery({
    queryKey: ["resend-domains"],
    queryFn: () => domainsFn(),
    staleTime: 60_000,
  });
  const brevoFn = useServerFn(getBrevoSenders);
  const brevo = useQuery({
    queryKey: ["brevo-senders"],
    queryFn: () => brevoFn(),
    staleTime: 60_000,
  });
  const providersFn = useServerFn(getEmailProviders);
  const providersQ = useQuery({
    queryKey: ["email-providers"],
    queryFn: () => providersFn(),
    staleTime: 30_000,
  });
  const update = useServerFn(adminUpdateSetting);
  const testSend = useServerFn(sendTestEmail);
  const s = settings.data?.emails;

  const [fromName, setFromName] = useState("");
  const [fromAddress, setFromAddress] = useState("");
  const [replyTo, setReplyTo] = useState("");
  const [adminNotifyAddresses, setAdminNotifyAddresses] = useState("");
  const [events, setEvents] = useState({
    order_confirmed: true,
    order_shipped: true,
    order_delivered: true,
    order_cancelled: true,
    return_update: true,
    welcome: true,
    newsletter_welcome: true,
    review_thanks: true,
    review_request: true,
    admin_new_order: true,
    admin_new_review: true,
  });
  const [initial, setInitial] = useState<string>("");
  const [selfTestBusy, setSelfTestBusy] = useState(false);

  useEffect(() => {
    if (!s) return;
    const defaults = {
      order_confirmed: true,
      order_shipped: true,
      order_delivered: true,
      order_cancelled: true,
      return_update: true,
      welcome: true,
      newsletter_welcome: true,
      review_thanks: true,
      review_request: true,
      admin_new_order: true,
      admin_new_review: true,
    };
    const nextEvents = { ...defaults, ...s.events };
    setFromName(s.from_name ?? "ELENORM");
    setFromAddress(s.from_address ?? "");
    setReplyTo(s.reply_to ?? "");
    setAdminNotifyAddresses((s as any).admin_notify_addresses ?? "");
    setEvents(nextEvents);
    setInitial(
      JSON.stringify({
        fromName: s.from_name ?? "ELENORM",
        fromAddress: s.from_address ?? "",
        replyTo: s.reply_to ?? "",
        adminNotifyAddresses: (s as any).admin_notify_addresses ?? "",
        events: nextEvents,
      }),
    );
  }, [s]);

  const currentSnap = JSON.stringify({
    fromName,
    fromAddress,
    replyTo,
    adminNotifyAddresses,
    events,
  });
  const dirty = initial !== "" && currentSnap !== initial;

  const verified = (domains.data?.domains ?? []).filter((d) => d.status === "verified");
  const domainOfFrom = fromAddress.split("@")[1] ?? "";
  const fromDomainVerified = !!verified.find((d) => d.name === domainOfFrom);
  const brevoSenderMatches = !!(brevo.data?.senders ?? []).find(
    (x: any) => x.active && x.email?.toLowerCase() === fromAddress.trim().toLowerCase(),
  );
  const sandbox = !fromAddress.trim() || (!fromDomainVerified && !brevoSenderMatches);
  const fromValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fromAddress.trim());
  const replyValid = !replyTo.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(replyTo.trim());

  const providers = providersQ.data?.providers ?? [];
  const configuredCount = providers.filter((p: any) => p.configured).length;
  const healthyCount = providers.filter((p: any) => (p.health as any)?.ok).length;
  const enabledProviderCount = providers.filter((p: any) => {
    const cfg = providersQ.data?.config as any;
    return p.configured && cfg?.enabled_providers?.[p.id] !== false;
  }).length;

  const customerKeys = CUSTOMER_EVENT_GROUPS.flatMap((g) => g.items.map(([k]) => k));
  const customerOn = customerKeys.filter((k) => (events as any)[k]).length;
  const adminOn = ADMIN_EVENTS.filter(([k]) => (events as any)[k]).length;

  const save = useMutation({
    mutationFn: () =>
      update({
        data: {
          key: "emails",
          value: {
            from_name: fromName,
            from_address: fromAddress,
            reply_to: replyTo,
            admin_notify_addresses: adminNotifyAddresses,
            events,
          },
        },
      }),
    onSuccess: () => {
      toast.success("Email settings saved");
      qc.invalidateQueries({ queryKey: ["admin-settings"] });
      qc.invalidateQueries({ queryKey: ["site-settings"] });
      router.invalidate();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Save failed"),
  });

  function revert() {
    if (!s) return;
    const snap = JSON.parse(initial || "{}");
    setFromName(snap.fromName ?? "");
    setFromAddress(snap.fromAddress ?? "");
    setReplyTo(snap.replyTo ?? "");
    setAdminNotifyAddresses(snap.adminNotifyAddresses ?? "");
    setEvents(snap.events);
  }

  function toggleGroup(items: Array<[string, string, string]>, on: boolean) {
    const patch: any = {};
    for (const [k] of items) patch[k] = on;
    setEvents({ ...events, ...patch });
  }

  async function sendSelfTest() {
    if (!fromAddress.trim() || !fromValid) {
      toast.error("Set a valid From email first.");
      return;
    }
    const to = window.prompt("Send a test welcome email to:", replyTo || fromAddress);
    if (!to) return;
    setSelfTestBusy(true);
    try {
      const r = await testSend({ data: { to: to.trim(), template: "welcome" } });
      if (r.status === "sent") toast.success(`Sent to ${to}`);
      else toast.error(r.error ?? "Send failed");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Send failed");
    } finally {
      setSelfTestBusy(false);
    }
  }

  const kpis = [
    {
      label: "Providers healthy",
      value: `${healthyCount}/${providers.length}`,
      tone:
        healthyCount === 0 ? "danger" : healthyCount === providers.length ? "success" : "warning",
    },
    {
      label: "Providers enabled",
      value: `${enabledProviderCount}/${configuredCount || "—"}`,
      tone: enabledProviderCount > 0 ? "success" : "danger",
    },
    {
      label: "Sender",
      value: sandbox ? "Sandbox" : "Verified",
      tone: sandbox ? "warning" : "success",
    },
    {
      label: "Customer events",
      value: `${customerOn}/${customerKeys.length}`,
      tone: customerOn > 0 ? "success" : "neutral",
    },
    {
      label: "Admin alerts",
      value: `${adminOn}/${ADMIN_EVENTS.length}`,
      tone: adminOn > 0 ? "success" : "neutral",
    },
  ] as const;

  return (
    <div className="space-y-6 pb-24">
      {/* KPI strip */}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
        {kpis.map((k) => {
          const toneCls =
            k.tone === "success"
              ? "border-green-600"
              : k.tone === "warning"
                ? "border-yellow-500"
                : k.tone === "danger"
                  ? "border-red-600"
                  : "border-border";
          const dot =
            k.tone === "success"
              ? "bg-green-600"
              : k.tone === "warning"
                ? "bg-yellow-500"
                : k.tone === "danger"
                  ? "bg-red-600"
                  : "bg-neutral-400";
          return (
            <div key={k.label} className={`border ${toneCls} bg-white p-3`}>
              <div className="flex items-center gap-1.5">
                <span className={`inline-block h-1.5 w-1.5 ${dot}`} />
                <p className="text-[9px] uppercase tracking-[0.2em] text-muted-foreground">
                  {k.label}
                </p>
              </div>
              <p className="mt-1.5 text-lg font-medium">{k.value}</p>
            </div>
          );
        })}
      </div>

      <div className="border border-border bg-neutral-50 px-4 py-3 text-sm">
        <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
          Heads up — auth emails are not managed here
        </p>
        <p className="mt-1.5 text-sm">
          Signup verification and password reset emails are sent by the platform's built-in auth
          service. The customer-facing emails you <em>can</em> control are listed under{" "}
          <strong>Templates</strong>. Primary / Fallback assignment lives in the{" "}
          <strong>Providers</strong> tab.
        </p>
      </div>

      <ProvidersOverview
        providersQ={providersQ}
        domainsQ={domains}
        brevoQ={brevo}
        fromName={fromName}
        fromAddress={fromAddress}
        replyTo={replyTo}
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          {sandbox && (
            <div className="border border-yellow-500 bg-yellow-50 p-4 text-sm text-yellow-900">
              <p className="font-medium">
                {!fromAddress.trim()
                  ? "No sender address configured."
                  : `${domainOfFrom} is not verified in either provider.`}
              </p>
              <p className="mt-1">
                Pick a verified domain below and set an address like{" "}
                <code>orders@{verified[0]?.name ?? "yourdomain.com"}</code>. Emails will be blocked
                by the provider until this matches a verified sender.
              </p>
            </div>
          )}

          {/* Sender card */}
          <div className="space-y-4 border border-border bg-white p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm uppercase tracking-[0.15em]">Sender identity</h2>
              <button
                type="button"
                onClick={sendSelfTest}
                disabled={selfTestBusy || !fromValid}
                className="border border-border px-3 py-1.5 text-[11px] uppercase tracking-[0.15em] hover:bg-neutral-100 disabled:opacity-50"
                title="Sends a Welcome template test through the routed provider"
              >
                {selfTestBusy ? "Sending…" : "Send test"}
              </button>
            </div>

            {/* Inbox preview */}
            <div className="border border-border bg-neutral-50 p-3">
              <p className="text-[9px] uppercase tracking-[0.2em] text-muted-foreground">
                Inbox preview
              </p>
              <p className="mt-1.5 text-sm">
                <span className="font-medium">{fromName || "ELENORM"}</span>{" "}
                <span className="text-muted-foreground">
                  &lt;{fromAddress || "no-sender@configured"}&gt;
                </span>
              </p>
              <p className="text-xs text-muted-foreground">
                Reply-to: {replyTo || <em>(same as From)</em>}
              </p>
            </div>

            <label className="block">
              <span className="mb-1 block text-xs uppercase tracking-[0.15em] text-muted-foreground">
                From name
              </span>
              <input
                value={fromName}
                onChange={(e) => setFromName(e.target.value)}
                maxLength={80}
                className="w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
              />
            </label>

            <div className="block">
              <div className="mb-1 flex items-center justify-between">
                <span className="block text-xs uppercase tracking-[0.15em] text-muted-foreground">
                  Verified Resend domains
                </span>
                {domains.isLoading && (
                  <span className="text-[10px] text-muted-foreground">Checking…</span>
                )}
              </div>
              {!domains.isLoading && (domains.data?.domains ?? []).length === 0 && (
                <p className="text-xs text-muted-foreground">
                  No domains found in Resend. Add and verify one in the Resend dashboard.
                </p>
              )}
              {(domains.data?.domains ?? []).length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {domains.data!.domains.map((d) => {
                    const ok = d.status === "verified";
                    const selected = domainOfFrom === d.name;
                    return (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => {
                          const local = fromAddress.split("@")[0] || "orders";
                          setFromAddress(`${local}@${d.name}`);
                        }}
                        className={`border px-3 py-1.5 text-xs transition-colors ${
                          selected
                            ? "border-foreground bg-foreground text-background"
                            : ok
                              ? "border-green-600 text-green-700 hover:bg-green-50"
                              : "border-yellow-500 text-yellow-800 hover:bg-yellow-50"
                        }`}
                        title={`Status: ${d.status}${d.region ? ` · ${d.region}` : ""}`}
                      >
                        {d.name} · {d.status}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <label className="block">
              <span className="mb-1 flex items-center justify-between text-xs uppercase tracking-[0.15em] text-muted-foreground">
                From email
                {fromAddress && !fromValid && (
                  <span className="normal-case tracking-normal text-red-600">Invalid address</span>
                )}
              </span>
              <div className="flex gap-2">
                <input
                  value={fromAddress}
                  onChange={(e) => setFromAddress(e.target.value)}
                  placeholder="orders@yourdomain.com"
                  maxLength={200}
                  className={`w-full border bg-white px-3 py-2 text-sm focus:outline-none ${
                    fromAddress && !fromValid
                      ? "border-red-600 focus:border-red-700"
                      : "border-border focus:border-foreground"
                  }`}
                />
                {fromAddress && (
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard
                        .writeText(fromAddress)
                        .then(() => toast.success("Copied"));
                    }}
                    className="border border-border px-3 py-2 text-[11px] uppercase tracking-[0.15em] hover:bg-neutral-100"
                  >
                    Copy
                  </button>
                )}
              </div>
            </label>

            <label className="block">
              <span className="mb-1 flex items-center justify-between text-xs uppercase tracking-[0.15em] text-muted-foreground">
                Reply-to (optional)
                {replyTo && !replyValid && (
                  <span className="normal-case tracking-normal text-red-600">Invalid address</span>
                )}
              </span>
              <input
                value={replyTo}
                onChange={(e) => setReplyTo(e.target.value)}
                placeholder="support@yourdomain.com"
                maxLength={200}
                className={`w-full border bg-white px-3 py-2 text-sm focus:outline-none ${
                  replyTo && !replyValid
                    ? "border-red-600 focus:border-red-700"
                    : "border-border focus:border-foreground"
                }`}
              />
            </label>
          </div>

          {/* Admin notifications */}
          <div className="space-y-4 border border-border bg-white p-5">
            <div>
              <h2 className="text-sm uppercase tracking-[0.15em]">Admin notifications</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Internal email alerts sent to the operations team.
              </p>
            </div>
            <label className="block">
              <span className="mb-1 block text-xs uppercase tracking-[0.15em] text-muted-foreground">
                Recipients (comma-separated)
              </span>
              <input
                value={adminNotifyAddresses}
                onChange={(e) => setAdminNotifyAddresses(e.target.value)}
                placeholder="ops@yourdomain.com, owner@yourdomain.com"
                maxLength={1000}
                className="w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
              />
              <span className="mt-1 block text-[11px] text-muted-foreground">
                {adminNotifyAddresses.trim() === ""
                  ? "Empty → falls back to your Contact email."
                  : `${adminNotifyAddresses.split(",").filter((x) => x.trim()).length} recipient(s) configured.`}
              </span>
            </label>
            <div className="divide-y divide-border border border-border">
              {ADMIN_EVENTS.map(([key, label, desc]) => (
                <label
                  key={key}
                  className="flex cursor-pointer items-start justify-between gap-3 px-3 py-2.5 hover:bg-neutral-50"
                >
                  <span>
                    <span className="block text-sm">{label}</span>
                    <span className="block text-[11px] text-muted-foreground">{desc}</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={(events as any)[key]}
                    onChange={(e) => setEvents({ ...events, [key]: e.target.checked })}
                    className="mt-1 h-4 w-4 accent-black"
                  />
                </label>
              ))}
            </div>
          </div>

          {/* Customer event groups */}
          {CUSTOMER_EVENT_GROUPS.map((group) => {
            const enabledInGroup = group.items.filter(([k]) => (events as any)[k]).length;
            const allOn = enabledInGroup === group.items.length;
            const allOff = enabledInGroup === 0;
            return (
              <div key={group.id} className="space-y-3 border border-border bg-white p-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="text-sm uppercase tracking-[0.15em]">{group.title}</h2>
                    <p className="mt-1 text-xs text-muted-foreground">{group.description}</p>
                  </div>
                  <div className="flex items-center gap-2 text-[11px]">
                    <span className="text-muted-foreground">
                      {enabledInGroup}/{group.items.length} on
                    </span>
                    <button
                      type="button"
                      onClick={() => toggleGroup(group.items, true)}
                      disabled={allOn}
                      className="border border-border px-2 py-1 uppercase tracking-[0.1em] hover:bg-neutral-100 disabled:opacity-40"
                    >
                      All on
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleGroup(group.items, false)}
                      disabled={allOff}
                      className="border border-border px-2 py-1 uppercase tracking-[0.1em] hover:bg-neutral-100 disabled:opacity-40"
                    >
                      All off
                    </button>
                  </div>
                </div>
                <div className="divide-y divide-border border border-border">
                  {group.items.map(([key, label, desc]) => (
                    <label
                      key={key}
                      className="flex cursor-pointer items-start justify-between gap-3 px-3 py-2.5 hover:bg-neutral-50"
                    >
                      <span>
                        <span className="block text-sm">{label}</span>
                        <span className="block text-[11px] text-muted-foreground">{desc}</span>
                      </span>
                      <input
                        type="checkbox"
                        checked={(events as any)[key]}
                        onChange={(e) => setEvents({ ...events, [key]: e.target.checked })}
                        className="mt-1 h-4 w-4 accent-black"
                      />
                    </label>
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        <aside className="space-y-4">
          <details className="border border-border bg-white" open>
            <summary className="cursor-pointer list-none px-5 py-4 text-xs uppercase tracking-[0.15em] text-muted-foreground hover:bg-neutral-50">
              Resend setup ▾
            </summary>
            <div className="px-5 pb-5 text-sm">
              <p className="text-sm">
                Sends via the Resend REST API using <code>RESEND_API_KEY</code>. No connector or
                gateway is required.
              </p>
              <p className="mt-3 text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                Verify a sender domain
              </p>
              <ol className="mt-2 space-y-1 list-decimal pl-4 text-xs">
                <li>
                  Sign in to Resend → <strong>Domains</strong> → <strong>Add Domain</strong>.
                </li>
                <li>
                  Enter a subdomain (e.g. <code>send.yourdomain.com</code>).
                </li>
                <li>Add SPF, DKIM and DMARC records at your DNS provider.</li>
                <li>
                  Wait for status <strong>Verified</strong>.
                </li>
                <li>Click a verified domain, then Save.</li>
              </ol>
            </div>
          </details>

          <details className="border border-border bg-white">
            <summary className="cursor-pointer list-none px-5 py-4 text-xs uppercase tracking-[0.15em] text-muted-foreground hover:bg-neutral-50">
              Brevo setup ▾
            </summary>
            <div className="px-5 pb-5 text-sm">
              <p className="text-sm">
                Sends via <code>api.brevo.com/v3/smtp/email</code> using <code>BREVO_API_KEY</code>.
              </p>
              <p className="mt-3 text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                Verify a sender / domain
              </p>
              <ol className="mt-2 space-y-1 list-decimal pl-4 text-xs">
                <li>
                  Brevo → <strong>Senders, Domains &amp; Dedicated IPs</strong>.
                </li>
                <li>Authenticate your domain (SPF/DKIM/DMARC).</li>
                <li>
                  Add a <strong>Sender</strong> on that domain.
                </li>
                <li>
                  Wait for <strong>Authenticated</strong> status.
                </li>
                <li>Match the From email above to the authenticated sender.</li>
              </ol>
            </div>
          </details>

          <div className="border border-border bg-white p-5 text-xs text-muted-foreground">
            <p className="text-[10px] uppercase tracking-[0.15em]">Tip</p>
            <p className="mt-2">
              Rotate API keys under Project Settings → Secrets. Health checks re-run on next
              provider action or via the Providers tab.
            </p>
          </div>
        </aside>
      </div>

      {/* Sticky save bar */}
      <div className="fixed bottom-0 left-0 right-0 z-30 border-t border-border bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 md:px-6">
          <p className="text-xs text-muted-foreground">
            {dirty ? (
              <>
                <span className="mr-1.5 inline-block h-1.5 w-1.5 bg-yellow-500 align-middle" />
                Unsaved changes
              </>
            ) : (
              <>
                <span className="mr-1.5 inline-block h-1.5 w-1.5 bg-green-600 align-middle" />
                All changes saved
              </>
            )}
          </p>
          <div className="flex items-center gap-2">
            <button
              onClick={revert}
              disabled={!dirty || save.isPending}
              className="border border-border px-4 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100 disabled:opacity-40"
            >
              Revert
            </button>
            <button
              onClick={() => save.mutate()}
              disabled={
                save.isPending || !dirty || (fromAddress.trim() !== "" && !fromValid) || !replyValid
              }
              className="btn-elenorm disabled:opacity-50"
            >
              {save.isPending ? "Saving…" : "Save settings"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------- Providers overview (side-by-side Resend + Brevo) ----------

function ProvidersOverview({
  providersQ,
  domainsQ,
  brevoQ,
  fromName,
  fromAddress,
  replyTo,
}: {
  providersQ: any;
  domainsQ: any;
  brevoQ: any;
  fromName: string;
  fromAddress: string;
  replyTo: string;
}) {
  const cfg = providersQ.data?.config;
  const providers = providersQ.data?.providers ?? [];
  const domainOfFrom = fromAddress.split("@")[1] ?? "";

  // For each provider, compute the categories where it acts as primary / fallback.
  function categoriesFor(providerId: "resend" | "brevo") {
    if (!cfg) return { primary: [] as string[], fallback: [] as string[] };
    const cats = new Set<string>([
      ...ALL_CATEGORY_KEYS,
      ...Object.keys(cfg.category_overrides ?? {}),
    ]);
    const primary: string[] = [];
    const fallback: string[] = [];
    for (const k of cats) {
      const ov = cfg.category_overrides?.[k] ?? {};
      const p = ov.primary === undefined ? cfg.default_primary : ov.primary;
      const fb = ov.fallback === undefined ? cfg.default_fallback : ov.fallback;
      if (p === providerId) primary.push(k);
      else if (fb === providerId && cfg.failover_enabled) fallback.push(k);
    }
    return { primary, fallback };
  }

  const blocks: Array<{
    id: "resend" | "brevo";
    label: string;
    envKey: string;
    verifiedItems: string[];
    verifiedCount: number;
    fromDomainMatches: boolean;
    listLoading: boolean;
    listNote: string;
  }> = [
    {
      id: "resend",
      label: "Resend",
      envKey: "RESEND_API_KEY",
      verifiedItems: (domainsQ.data?.domains ?? [])
        .filter((d: any) => d.status === "verified")
        .map((d: any) => d.name),
      verifiedCount: (domainsQ.data?.domains ?? []).length,
      fromDomainMatches: !!(domainsQ.data?.domains ?? []).find(
        (d: any) => d.name === domainOfFrom && d.status === "verified",
      ),
      listLoading: domainsQ.isLoading,
      listNote: "Verified domains",
    },
    {
      id: "brevo",
      label: "Brevo",
      envKey: "BREVO_API_KEY",
      verifiedItems: (brevoQ.data?.senders ?? [])
        .filter((s: any) => s.active)
        .map((s: any) => s.email),
      verifiedCount: (brevoQ.data?.senders ?? []).length,
      fromDomainMatches: !!(brevoQ.data?.senders ?? []).find(
        (s: any) => s.active && s.email?.toLowerCase() === fromAddress.trim().toLowerCase(),
      ),
      listLoading: brevoQ.isLoading,
      listNote: "Authenticated senders",
    },
  ];

  return (
    <div className="space-y-3">
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">Providers</p>
          <h2 className="mt-1 text-lg font-medium">Sender providers overview</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            The From name, From email and Reply-to below are shared across both providers. Primary /
            Fallback assignment is managed in the <strong>Providers</strong> tab.
          </p>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        {blocks.map((b) => {
          const p = providers.find((x: any) => x.id === b.id);
          const configured = !!p?.configured;
          const enabled = cfg ? cfg.enabled_providers?.[b.id] !== false : false;
          const healthOk = !!(p?.health as any)?.ok;
          const { primary, fallback } = categoriesFor(b.id);
          const isDefaultPrimary = cfg?.default_primary === b.id;
          const isDefaultFallback = cfg?.default_fallback === b.id;

          return (
            <div key={b.id} className="border border-border bg-white p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                    Provider
                  </p>
                  <h3 className="mt-1 text-base font-medium">{b.label}</h3>
                </div>
                <div className="flex flex-wrap gap-1">
                  {isDefaultPrimary && (
                    <span className="inline-block border border-foreground bg-foreground px-2 py-0.5 text-[10px] uppercase tracking-[0.15em] text-background">
                      Primary
                    </span>
                  )}
                  {isDefaultFallback && (
                    <span className="inline-block border border-foreground px-2 py-0.5 text-[10px] uppercase tracking-[0.15em]">
                      Fallback
                    </span>
                  )}
                  {!isDefaultPrimary && !isDefaultFallback && (
                    <span className="inline-block border border-neutral-300 px-2 py-0.5 text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                      Unused (default)
                    </span>
                  )}
                </div>
              </div>

              <div className="mt-3 flex flex-wrap gap-1.5 text-[10px]">
                <span
                  className={`inline-block border px-2 py-0.5 uppercase tracking-[0.15em] ${
                    configured
                      ? "border-green-600 bg-green-50 text-green-700"
                      : "border-red-600 bg-red-50 text-red-700"
                  }`}
                >
                  {configured ? "Configured" : "Missing key"}
                </span>
                <span
                  className={`inline-block border px-2 py-0.5 uppercase tracking-[0.15em] ${
                    enabled
                      ? "border-green-600 bg-green-50 text-green-700"
                      : "border-neutral-400 bg-neutral-50 text-neutral-600"
                  }`}
                >
                  {enabled ? "Enabled" : "Disabled"}
                </span>
                <span
                  className={`inline-block border px-2 py-0.5 uppercase tracking-[0.15em] ${
                    healthOk
                      ? "border-green-600 bg-green-50 text-green-700"
                      : "border-neutral-400 bg-neutral-50 text-neutral-600"
                  }`}
                  title={(p?.health as any)?.detail ?? ""}
                >
                  {healthOk ? "Healthy" : "Unreachable"}
                </span>
              </div>

              <div className="mt-4 space-y-2 text-xs">
                <div>
                  <span className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                    From name
                  </span>
                  <p className="mt-0.5">
                    {fromName || <em className="text-muted-foreground">not set</em>}
                  </p>
                </div>
                <div>
                  <span className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                    From email
                  </span>
                  <p className="mt-0.5 break-all">
                    {fromAddress || <em className="text-muted-foreground">not set</em>}
                    {fromAddress && (
                      <span
                        className={`ml-2 inline-block border px-1.5 py-0.5 text-[9px] uppercase tracking-[0.15em] ${
                          b.fromDomainMatches
                            ? "border-green-600 text-green-700"
                            : "border-yellow-500 text-yellow-800"
                        }`}
                        title={
                          b.fromDomainMatches
                            ? `Matches an ${b.id === "resend" ? "verified domain" : "authenticated sender"} in ${b.label}`
                            : `Not ${b.id === "resend" ? "verified in Resend" : "authenticated in Brevo"} — this provider will reject the send`
                        }
                      >
                        {b.fromDomainMatches ? "OK" : "Not verified"}
                      </span>
                    )}
                  </p>
                </div>
                <div>
                  <span className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                    Reply-to
                  </span>
                  <p className="mt-0.5 break-all">
                    {replyTo || <em className="text-muted-foreground">(uses From email)</em>}
                  </p>
                </div>

                <div>
                  <span className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                    {b.listNote}
                  </span>
                  {b.listLoading && <p className="mt-0.5 text-muted-foreground">Checking…</p>}
                  {!b.listLoading && b.verifiedItems.length === 0 && (
                    <p className="mt-0.5 text-muted-foreground">
                      None found. Add one in the {b.label} dashboard.
                    </p>
                  )}
                  {!b.listLoading && b.verifiedItems.length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {b.verifiedItems.slice(0, 8).map((item) => (
                        <span
                          key={item}
                          className="inline-block border border-green-600 bg-green-50 px-1.5 py-0.5 text-[10px] text-green-700"
                        >
                          {item}
                        </span>
                      ))}
                      {b.verifiedItems.length > 8 && (
                        <span className="text-[10px] text-muted-foreground">
                          +{b.verifiedItems.length - 8} more
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <div>
                  <span className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                    Routed events
                  </span>
                  <div className="mt-1 space-y-1">
                    <p className="text-[11px]">
                      <span className="mr-1 font-medium">Primary for:</span>
                      {primary.length === 0 ? (
                        <span className="text-muted-foreground">none</span>
                      ) : (
                        <span className="text-muted-foreground">{primary.join(", ")}</span>
                      )}
                    </p>
                    <p className="text-[11px]">
                      <span className="mr-1 font-medium">Fallback for:</span>
                      {fallback.length === 0 ? (
                        <span className="text-muted-foreground">none</span>
                      ) : (
                        <span className="text-muted-foreground">{fallback.join(", ")}</span>
                      )}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// Reference list of email categories used to enumerate routed events per provider.
const ALL_CATEGORY_KEYS = [
  "order_confirmed",
  "order_shipped",
  "order_delivered",
  "order_cancelled",
  "return_update",
  "welcome",
  "newsletter_welcome",
  "newsletter",
  "review_thanks",
  "review_request",
  "admin_new_order",
  "admin_new_review",
];

// Test tab removed — the Templates tab's per-template "Send preview" action already
// covers ad-hoc test sends. Kept the note here for future readers.

// ---------- Providers tab (Phase 1.1) ----------

const CATEGORY_LABELS: [string, string][] = [
  ["order_confirmed", "Order confirmed / placed"],
  ["order_shipped", "Order shipped"],
  ["order_delivered", "Order delivered"],
  ["order_cancelled", "Order cancelled"],
  ["return_update", "Return update"],
  ["welcome", "Welcome"],
  ["newsletter_welcome", "Newsletter welcome"],
  ["newsletter", "Newsletter broadcast"],
  ["review_thanks", "Review — thank you"],
  ["review_request", "Review request"],
  ["admin_new_order", "Admin — new order"],
  ["admin_new_review", "Admin — new review"],
  ["test", "Test emails"],
];

// ---------------------------------------------------------------------------
// Live connectivity diagnostics
// ---------------------------------------------------------------------------

function ConnectivityPanel() {
  const run = useServerFn(getEmailDiagnostics);
  const resetBreaker = useServerFn(resetEmailBreaker);
  const qc = useQueryClient();
  const diag = useQuery({
    queryKey: ["email-diagnostics"],
    queryFn: () => run({ data: { force: false } }),
    staleTime: 60_000,
  });

  const recheck = useMutation({
    mutationFn: () => run({ data: { force: true } }),
    onSuccess: (d) => {
      qc.setQueryData(["email-diagnostics"], d);
      toast.success("Connectivity re-checked");
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Check failed"),
  });

  const clear = useMutation({
    mutationFn: (provider?: "brevo" | "resend") => resetBreaker({ data: { provider } }),
    onSuccess: () => {
      toast.success("Circuit reset");
      recheck.mutate();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Reset failed"),
  });

  const d = diag.data;

  return (
    <div className="space-y-4 border border-border bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm uppercase tracking-[0.15em]">Connectivity</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Live account, sender and credit data pulled straight from the provider APIs.
            {d ? ` Checked ${new Date(d.checked_at).toLocaleTimeString()}.` : ""}
          </p>
        </div>
        <button
          type="button"
          onClick={() => recheck.mutate()}
          disabled={recheck.isPending}
          className="border border-border px-3 py-1.5 text-[11px] uppercase tracking-[0.15em] hover:bg-neutral-50 disabled:opacity-50"
        >
          {recheck.isPending ? "Checking…" : "Re-check"}
        </button>
      </div>

      {diag.isLoading && <p className="text-sm text-muted-foreground">Probing providers…</p>}
      {diag.isError && (
        <p className="text-sm text-red-700">
          {diag.error instanceof Error ? diag.error.message : "Diagnostics failed"}
        </p>
      )}

      {d && (
        <>
          {d.issues.length > 0 && (
            <ul className="space-y-1.5">
              {d.issues.map((i, idx) => (
                <li
                  key={idx}
                  className={`border-l-2 pl-3 text-sm ${
                    i.level === "error"
                      ? "border-red-600 text-red-800"
                      : i.level === "warn"
                        ? "border-yellow-500 text-yellow-900"
                        : "border-border text-muted-foreground"
                  }`}
                >
                  {i.message}
                </li>
              ))}
            </ul>
          )}
          {d.issues.length === 0 && (
            <p className="border-l-2 border-green-600 pl-3 text-sm text-green-800">
              All checks passed — providers reachable and sender verified.
            </p>
          )}

          <div className="grid gap-3 md:grid-cols-2">
            {d.providers.map((p) => (
              <div key={p.provider} className="border border-border p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium capitalize">{p.provider}</p>
                  <span
                    className={`inline-flex items-center gap-1.5 text-[10px] uppercase tracking-[0.15em] ${
                      p.reachable ? "text-green-700" : "text-red-700"
                    }`}
                  >
                    <span
                      className={`inline-block h-1.5 w-1.5 ${p.reachable ? "bg-green-600" : "bg-red-600"}`}
                    />
                    {p.reachable ? "Connected" : p.configured ? "Unreachable" : "No key"}
                  </span>
                </div>
                <dl className="mt-3 space-y-1 text-xs">
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">Account</dt>
                    <dd className="text-right">{p.account?.label ?? "—"}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">Plan</dt>
                    <dd className="text-right">{p.plan ?? "—"}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">Credits left</dt>
                    <dd className="text-right">{p.credits ?? "—"}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">Latency</dt>
                    <dd className="text-right">
                      {p.latency_ms !== null ? `${p.latency_ms} ms` : "—"}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">Circuit</dt>
                    <dd className="text-right capitalize">{p.breaker.status}</dd>
                  </div>
                  {p.stats && (
                    <div className="flex justify-between gap-2">
                      <dt className="text-muted-foreground">30d delivered / bounced</dt>
                      <dd className="text-right">
                        {p.stats.delivered ?? 0} /{" "}
                        {(p.stats.hard_bounces ?? 0) + (p.stats.soft_bounces ?? 0)}
                      </dd>
                    </div>
                  )}
                </dl>

                {p.senders.length > 0 && (
                  <div className="mt-3">
                    <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                      Verified senders
                    </p>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {p.senders.slice(0, 8).map((sd) => (
                        <span
                          key={`${sd.kind}:${sd.value}`}
                          className={`border px-1.5 py-0.5 text-[11px] ${
                            sd.verified ? "border-border" : "border-yellow-500 text-yellow-900"
                          }`}
                        >
                          {sd.value}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {p.error && <p className="mt-3 text-xs text-red-700">{p.error}</p>}

                {p.breaker.status !== "closed" && (
                  <button
                    type="button"
                    onClick={() => clear.mutate(p.provider)}
                    disabled={clear.isPending}
                    className="mt-3 border border-border px-3 py-1.5 text-[11px] uppercase tracking-[0.15em] hover:bg-neutral-50 disabled:opacity-50"
                  >
                    Reset circuit
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="border border-border p-4 text-sm">
            <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
              Sender identity
            </p>
            <p className="mt-1.5">
              <strong>{d.sender.address || "not set"}</strong> — {d.sender.detail}
            </p>
          </div>
        </>
      )}
    </div>
  );
}

function ProvidersTab() {
  const get = useServerFn(getEmailProviders);
  const save = useServerFn(updateEmailProviders);
  const test = useServerFn(testEmailProvider);
  const health = useServerFn(checkEmailProviderHealth);
  const qc = useQueryClient();

  const data = useQuery({ queryKey: ["email-providers"], queryFn: () => get() });

  // Local editable copy of the config.
  const [cfg, setCfg] = useState<any>(null);
  useEffect(() => {
    if (data.data?.config) setCfg(JSON.parse(JSON.stringify(data.data.config)));
  }, [data.data]);

  const [testTo, setTestTo] = useState("");

  const saveMut = useMutation({
    mutationFn: () => save({ data: cfg }),
    onSuccess: () => {
      toast.success("Provider config saved");
      qc.invalidateQueries({ queryKey: ["email-providers"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Save failed"),
  });

  const testMut = useMutation({
    mutationFn: (provider: "brevo" | "resend") => test({ data: { provider, to: testTo.trim() } }),
    onSuccess: (r: any) => {
      if (r.ok) toast.success(`Sent via ${r.provider ?? "provider"} → ${testTo}`);
      else toast.error(r.error ?? "Failed");
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });

  const healthMut = useMutation({
    mutationFn: (provider: "brevo" | "resend") => health({ data: { provider } }),
    onSuccess: (r, provider) => {
      if ((r as any).ok) toast.success(`${provider} — reachable`);
      else toast.error(`${provider} — ${(r as any).detail ?? "unhealthy"}`);
      qc.invalidateQueries({ queryKey: ["email-providers"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });

  if (data.isLoading || !cfg) {
    return <p className="text-sm text-muted-foreground">Loading providers…</p>;
  }

  const providers = data.data!.providers;

  return (
    <div className="space-y-6">
      <div className="border border-border bg-neutral-50 px-4 py-3 text-sm">
        <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
          Enterprise routing
        </p>
        <p className="mt-1.5 text-sm">
          Emails are dispatched through a unified provider layer. Set a default primary/fallback,
          override per email category, and configure retries/timeouts. Failures automatically fail
          over to the fallback when enabled. Keys never leave server-side secrets.
        </p>
      </div>

      <ConnectivityPanel />

      {/* Providers list */}
      <div className="grid gap-3 md:grid-cols-2">
        {providers.map((p) => {
          const enabled = cfg.enabled_providers[p.id] !== false;
          const healthOk = (p.health as any)?.ok;
          return (
            <div key={p.id} className="border border-border bg-white p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">
                    Provider
                  </p>
                  <h3 className="mt-1 text-lg font-medium">{p.label}</h3>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Secret: <code>{p.envKey}</code>
                    {" · "}
                    <a href={p.docs} target="_blank" rel="noreferrer" className="underline">
                      API docs
                    </a>
                  </p>
                </div>
                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={enabled}
                    onChange={(e) =>
                      setCfg({
                        ...cfg,
                        enabled_providers: { ...cfg.enabled_providers, [p.id]: e.target.checked },
                      })
                    }
                    className="h-4 w-4 accent-black"
                  />
                  Enabled
                </label>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                <span
                  className={`inline-block border px-2 py-0.5 uppercase tracking-[0.15em] ${
                    p.configured
                      ? "border-green-600 text-green-700 bg-green-50"
                      : "border-red-600 text-red-700 bg-red-50"
                  }`}
                >
                  {p.configured ? "Configured" : "Missing key"}
                </span>
                <span
                  className={`inline-block border px-2 py-0.5 uppercase tracking-[0.15em] ${
                    healthOk
                      ? "border-green-600 text-green-700 bg-green-50"
                      : "border-neutral-400 text-neutral-600 bg-neutral-50"
                  }`}
                  title={(p.health as any)?.detail ?? ""}
                >
                  {healthOk ? "Healthy" : "Unreachable"}
                </span>
                <button
                  onClick={() => healthMut.mutate(p.id)}
                  disabled={healthMut.isPending}
                  className="border border-border px-2 py-1 uppercase tracking-[0.15em] hover:bg-neutral-100 disabled:opacity-50"
                >
                  Re-check
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Routing defaults */}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="border border-border bg-white p-5 space-y-3">
          <h2 className="text-sm uppercase tracking-[0.15em]">Default routing</h2>
          <label className="block">
            <span className="mb-1 block text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
              Primary provider
            </span>
            <select
              value={cfg.default_primary}
              onChange={(e) => setCfg({ ...cfg, default_primary: e.target.value })}
              className="w-full border border-border bg-white px-3 py-2 text-sm"
            >
              {providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
              Fallback provider
            </span>
            <select
              value={cfg.default_fallback ?? ""}
              onChange={(e) => setCfg({ ...cfg, default_fallback: e.target.value || null })}
              className="w-full border border-border bg-white px-3 py-2 text-sm"
            >
              <option value="">None</option>
              {providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={cfg.failover_enabled}
              onChange={(e) => setCfg({ ...cfg, failover_enabled: e.target.checked })}
              className="h-4 w-4 accent-black"
            />
            Automatic failover to fallback on failure
          </label>
        </div>

        <div className="border border-border bg-white p-5 space-y-3">
          <h2 className="text-sm uppercase tracking-[0.15em]">Retry policy</h2>
          <label className="block">
            <span className="mb-1 block text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
              Retries per provider
            </span>
            <input
              type="number"
              min={0}
              max={10}
              value={cfg.retry_count}
              onChange={(e) => setCfg({ ...cfg, retry_count: Number(e.target.value) })}
              className="w-full border border-border bg-white px-3 py-2 text-sm"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
              Retry delay (ms, linear backoff)
            </span>
            <input
              type="number"
              min={0}
              max={60000}
              step={100}
              value={cfg.retry_delay_ms}
              onChange={(e) => setCfg({ ...cfg, retry_delay_ms: Number(e.target.value) })}
              className="w-full border border-border bg-white px-3 py-2 text-sm"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
              Request timeout (ms)
            </span>
            <input
              type="number"
              min={1000}
              max={120000}
              step={500}
              value={cfg.timeout_ms}
              onChange={(e) => setCfg({ ...cfg, timeout_ms: Number(e.target.value) })}
              className="w-full border border-border bg-white px-3 py-2 text-sm"
            />
          </label>
        </div>
      </div>

      {/* Per-category overrides */}
      <div className="border border-border bg-white">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm uppercase tracking-[0.15em]">Per-category routing</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Leave a category as "Default" to inherit the defaults above. Set Primary to "Disabled"
            to stop sending this category entirely.
          </p>
        </div>
        <div className="divide-y divide-border">
          {CATEGORY_LABELS.map(([key, label]) => {
            const ov = cfg.category_overrides?.[key] ?? {};
            const primaryVal = ov.primary === null ? "__disabled__" : (ov.primary ?? "__default__");
            const fallbackVal = ov.fallback === null ? "__none__" : (ov.fallback ?? "__default__");
            const updateOv = (next: any) => {
              const co = { ...(cfg.category_overrides ?? {}) };
              if (
                Object.keys(next).length === 0 ||
                (next.primary === undefined && next.fallback === undefined)
              ) {
                delete co[key];
              } else {
                co[key] = next;
              }
              setCfg({ ...cfg, category_overrides: co });
            };
            return (
              <div
                key={key}
                className="grid grid-cols-1 gap-3 px-4 py-3 md:grid-cols-[1fr_180px_180px]"
              >
                <div className="flex flex-col justify-center">
                  <p className="text-sm">{label}</p>
                  <p className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                    {key}
                  </p>
                </div>
                <select
                  value={primaryVal}
                  onChange={(e) => {
                    const v = e.target.value;
                    const next = { ...ov };
                    if (v === "__default__") delete next.primary;
                    else if (v === "__disabled__") next.primary = null;
                    else next.primary = v;
                    updateOv(next);
                  }}
                  className="border border-border bg-white px-2 py-1.5 text-xs"
                >
                  <option value="__default__">Primary: Default</option>
                  {providers.map((p) => (
                    <option key={p.id} value={p.id}>
                      Primary: {p.label}
                    </option>
                  ))}
                  <option value="__disabled__">Disabled</option>
                </select>
                <select
                  value={fallbackVal}
                  onChange={(e) => {
                    const v = e.target.value;
                    const next = { ...ov };
                    if (v === "__default__") delete next.fallback;
                    else if (v === "__none__") next.fallback = null;
                    else next.fallback = v;
                    updateOv(next);
                  }}
                  className="border border-border bg-white px-2 py-1.5 text-xs"
                >
                  <option value="__default__">Fallback: Default</option>
                  {providers.map((p) => (
                    <option key={p.id} value={p.id}>
                      Fallback: {p.label}
                    </option>
                  ))}
                  <option value="__none__">Fallback: None</option>
                </select>
              </div>
            );
          })}
        </div>
      </div>

      {/* Test send per provider */}
      <div className="border border-border bg-white p-5">
        <h2 className="text-sm uppercase tracking-[0.15em]">Send provider test email</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Sends a minimal test message directly through the chosen provider, bypassing routing.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <input
            type="email"
            value={testTo}
            onChange={(e) => setTestTo(e.target.value)}
            placeholder="you@example.com"
            className="min-w-[220px] flex-1 border border-border bg-white px-3 py-2 text-sm"
          />
          {providers.map((p) => (
            <button
              key={p.id}
              onClick={() => testMut.mutate(p.id)}
              disabled={testMut.isPending || !testTo.trim() || !p.configured}
              className="border border-border px-3 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100 disabled:opacity-40"
            >
              Send via {p.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex items-center gap-2">
        <button
          onClick={() => saveMut.mutate()}
          disabled={saveMut.isPending}
          className="btn-elenorm disabled:opacity-50"
        >
          {saveMut.isPending ? "Saving…" : "Save provider config"}
        </button>
        <button
          onClick={() => data.data && setCfg(JSON.parse(JSON.stringify(data.data.config)))}
          className="border border-border px-4 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
        >
          Revert
        </button>
      </div>
    </div>
  );
}

// ---------- Quota tab ----------
// Live view of each provider's plan usage plus the critical-mail reserve that
// keeps order/auth email deliverable even when bulk mail is running.

function QuotaTab() {
  const load = useServerFn(getEmailQuota);
  const save = useServerFn(updateEmailQuota);
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ["admin", "email-quota"],
    queryFn: () => load(),
    refetchInterval: 60_000,
  });

  const [enabled, setEnabled] = useState(true);
  const [reserve, setReserve] = useState(25);
  const [limits, setLimits] = useState<Record<string, { daily: string; monthly: string }>>({});

  useEffect(() => {
    if (!data) return;
    setEnabled(data.config.enabled);
    setReserve(data.config.reserve_pct);
    const next: Record<string, { daily: string; monthly: string }> = {};
    for (const p of data.providers) {
      next[p.provider] = {
        daily: p.day_limit === null ? "" : String(p.day_limit),
        monthly: p.month_limit === null ? "" : String(p.month_limit),
      };
    }
    setLimits(next);
  }, [data]);

  const mutation = useMutation({
    mutationFn: async () => {
      const payload: any = { enabled, reserve_pct: reserve, limits: {} };
      for (const [id, v] of Object.entries(limits)) {
        payload.limits[id] = {
          daily: v.daily.trim() === "" ? null : Number(v.daily),
          monthly: v.monthly.trim() === "" ? null : Number(v.monthly),
        };
      }
      return save({ data: payload });
    },
    onSuccess: () => {
      toast.success("Quota settings saved");
      qc.invalidateQueries({ queryKey: ["admin", "email-quota"] });
    },
    onError: (e: any) => toast.error(e?.message ?? "Save failed"),
  });

  if (isLoading || !data) {
    return <p className="text-xs uppercase tracking-[0.15em] text-muted-foreground">Loading…</p>;
  }

  return (
    <div className="space-y-8">
      <div className="grid gap-4 sm:grid-cols-2">
        {data.providers.map((p) => {
          const dayPct = p.day_limit ? Math.min(100, (p.day_used / p.day_limit) * 100) : 0;
          const monthPct = p.month_limit ? Math.min(100, (p.month_used / p.month_limit) * 100) : 0;
          return (
            <div key={p.provider} className="border border-border p-5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs uppercase tracking-[0.2em]">{p.provider}</h3>
                <span
                  className={`border px-2 py-0.5 text-[10px] uppercase tracking-[0.15em] ${
                    p.low_ok
                      ? "border-green-600 text-green-700"
                      : p.critical_ok
                        ? "border-amber-600 text-amber-700"
                        : "border-red-600 text-red-700"
                  }`}
                >
                  {p.low_ok ? "healthy" : p.critical_ok ? "critical only" : "exhausted"}
                </span>
              </div>
              <div className="mt-4 space-y-3 text-xs text-muted-foreground">
                <div>
                  <div className="flex justify-between">
                    <span>Today</span>
                    <span className="text-foreground">
                      {p.day_used} / {p.day_limit ?? "∞"}
                    </span>
                  </div>
                  <div className="mt-1 h-1 w-full bg-neutral-200">
                    <div className="h-1 bg-foreground" style={{ width: `${dayPct}%` }} />
                  </div>
                </div>
                <div>
                  <div className="flex justify-between">
                    <span>This month</span>
                    <span className="text-foreground">
                      {p.month_used} / {p.month_limit ?? "∞"}
                    </span>
                  </div>
                  <div className="mt-1 h-1 w-full bg-neutral-200">
                    <div className="h-1 bg-foreground" style={{ width: `${monthPct}%` }} />
                  </div>
                </div>
                <p>
                  Reserved for critical mail: <span className="text-foreground">{p.reserve}</span> ·
                  bulk headroom left:{" "}
                  <span className="text-foreground">{p.remaining_low ?? "∞"}</span>
                </p>
              </div>
            </div>
          );
        })}
      </div>

      <div className="border border-border p-5">
        <h3 className="text-xs uppercase tracking-[0.2em]">Governor</h3>
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
          Bulk mail (abandoned carts, newsletters, review requests) is held back once the
          non-reserved portion of a provider's daily allowance is used up. Order, shipping, account
          and admin-alert mail always uses the reserve. Held-back reminders retry automatically on
          the next run — nothing is lost. Bulk emails held back today:{" "}
          <span className="text-foreground">{data.held_today}</span>.
        </p>

        <label className="mt-5 flex items-center gap-3 text-xs uppercase tracking-[0.15em]">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            className="h-4 w-4"
          />
          Enforce provider limits
        </label>

        <div className="mt-5 max-w-xs">
          <label className="block text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
            Critical reserve ({reserve}% of daily limit)
          </label>
          <input
            type="range"
            min={0}
            max={90}
            step={5}
            value={reserve}
            onChange={(e) => setReserve(Number(e.target.value))}
            className="mt-2 w-full"
          />
        </div>

        <div className="mt-6 space-y-4">
          {data.providers.map((p) => (
            <div key={p.provider} className="grid gap-3 sm:grid-cols-3 sm:items-end">
              <span className="text-xs uppercase tracking-[0.15em]">{p.provider}</span>
              <div>
                <label className="block text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                  Daily limit
                </label>
                <input
                  type="number"
                  min={1}
                  placeholder="unlimited"
                  value={limits[p.provider]?.daily ?? ""}
                  onChange={(e) =>
                    setLimits((prev) => ({
                      ...prev,
                      [p.provider]: {
                        daily: e.target.value,
                        monthly: prev[p.provider]?.monthly ?? "",
                      },
                    }))
                  }
                  className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                  Monthly limit
                </label>
                <input
                  type="number"
                  min={1}
                  placeholder="unlimited"
                  value={limits[p.provider]?.monthly ?? ""}
                  onChange={(e) =>
                    setLimits((prev) => ({
                      ...prev,
                      [p.provider]: {
                        daily: prev[p.provider]?.daily ?? "",
                        monthly: e.target.value,
                      },
                    }))
                  }
                  className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                />
              </div>
            </div>
          ))}
        </div>

        <p className="mt-4 text-[11px] text-muted-foreground">
          Free-plan defaults: Brevo {data.free_plan_limits.brevo.daily}/day · Resend{" "}
          {data.free_plan_limits.resend.daily}/day and {data.free_plan_limits.resend.monthly}/month.
          Leave a field blank for unlimited (paid plans).
        </p>

        <button
          onClick={() => mutation.mutate()}
          disabled={mutation.isPending}
          className="mt-6 bg-foreground px-6 py-3 text-xs uppercase tracking-[0.2em] text-background disabled:opacity-50"
        >
          {mutation.isPending ? "Saving…" : "Save quota settings"}
        </button>
      </div>
    </div>
  );
}
