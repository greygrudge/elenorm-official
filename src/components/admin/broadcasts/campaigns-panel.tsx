/**
 * Multi-channel campaign console (email · web push · storefront banner).
 *
 * Lives inside /admin/broadcasts as the "Campaigns" tab. All mutations go
 * through `src/lib/campaigns.functions.ts`, which enforces permissions,
 * feature flags and audit logging server-side.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  BarChart3,
  Copy,
  Mail,
  Megaphone,
  Pencil,
  Send,
  Smartphone,
  Square,
  Trash2,
  Users,
  X,
} from "lucide-react";
import {
  AdminEmptyState,
  AdminModal,
  AdminTableSkeleton,
  AdminStatCard,
} from "@/components/patterns/admin";
import {
  listCampaigns,
  saveCampaign,
  deleteCampaign,
  previewCampaignAudience,
  renderCampaignPreview,
  sendCampaignTestEmail,
  launchCampaign,
  stopCampaign,
  cancelCampaignSchedule,
  listCampaignRecipients,
} from "@/lib/campaigns.functions";

const CHANNELS = [
  { id: "email", label: "Email", icon: Mail },
  { id: "push", label: "Web push", icon: Smartphone },
  { id: "storefront_banner", label: "Storefront banner", icon: Megaphone },
] as const;

const SEGMENTS = [
  { id: "all_subscribers", label: "All subscribers" },
  { id: "registered_customers", label: "Registered customers" },
  { id: "repeat_buyers", label: "Repeat buyers (2+ orders)" },
  { id: "lapsed_90d", label: "Lapsed (no order in 90 days)" },
  { id: "custom", label: "Custom email list" },
] as const;

type Channel = (typeof CHANNELS)[number]["id"];

function statusTone(status: string) {
  if (status === "completed") return "border-foreground bg-foreground text-background";
  if (status === "processing") return "border-foreground text-foreground";
  if (status === "scheduled") return "border-foreground/60 text-foreground";
  if (status === "failed") return "border-destructive text-destructive";
  return "border-border text-muted-foreground";
}

const emptyForm = {
  id: undefined as string | undefined,
  title: "",
  subject: "",
  preview_text: "",
  content_text: "",
  cta_label: "",
  cta_url: "",
  channels: ["email"] as Channel[],
  segment_target: "all_subscribers" as (typeof SEGMENTS)[number]["id"],
  custom_emails: "",
  banner_text: "",
  banner_variant: "solid" as "solid" | "outline",
  scheduled_local: "",
};

export function CampaignsPanel() {
  const list = useServerFn(listCampaigns);
  const save = useServerFn(saveCampaign);
  const del = useServerFn(deleteCampaign);
  const preview = useServerFn(previewCampaignAudience);
  const render = useServerFn(renderCampaignPreview);
  const test = useServerFn(sendCampaignTestEmail);
  const launch = useServerFn(launchCampaign);
  const stop = useServerFn(stopCampaign);
  const unschedule = useServerFn(cancelCampaignSchedule);
  const recipientsFn = useServerFn(listCampaignRecipients);

  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ ...emptyForm });
  const [audience, setAudience] = useState<{ total: number; email: number; push: number } | null>(
    null,
  );
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<{ id: string; rows: any[] } | null>(null);

  const refresh = useCallback(async () => {
    try {
      const rows: any = await list();
      setItems(Array.isArray(rows) ? rows : []);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [list]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const kpis = useMemo(() => {
    const sent = items.reduce((a, c) => a + (c.sent_count ?? 0), 0);
    const failed = items.reduce((a, c) => a + (c.failed_count ?? 0), 0);
    return {
      total: items.length,
      live: items.filter((c) => c.status === "processing").length,
      scheduled: items.filter((c) => c.status === "scheduled").length,
      sent,
      deliverability: sent + failed > 0 ? Math.round((sent / (sent + failed)) * 100) : 100,
    };
  }, [items]);

  const withBusy = async (id: string, fn: () => Promise<void>) => {
    setBusyId(id);
    try {
      await fn();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  const openNew = () => {
    setForm({ ...emptyForm });
    setAudience(null);
    setPreviewHtml(null);
    setOpen(true);
  };

  const openEdit = (c: any) => {
    setForm({
      id: c.id,
      title: c.title ?? "",
      subject: c.subject ?? "",
      preview_text: c.preview_text ?? "",
      content_text: c.content_text ?? "",
      cta_label: c.cta_label ?? "",
      cta_url: c.cta_url ?? "",
      channels: (c.channels ?? ["email"]) as Channel[],
      segment_target: c.segment_target ?? "all_subscribers",
      custom_emails: (c.segment_filter_json?.emails ?? []).join("\n"),
      banner_text: c.banner_config?.text ?? "",
      banner_variant: c.banner_config?.variant ?? "solid",
      scheduled_local: c.scheduled_for ? toLocalInput(c.scheduled_for) : "",
    });
    setAudience(null);
    setPreviewHtml(null);
    setOpen(true);
  };

  const toggleChannel = (id: Channel) =>
    setForm((f) => ({
      ...f,
      channels: f.channels.includes(id)
        ? (f.channels.filter((c) => c !== id) as Channel[])
        : ([...f.channels, id] as Channel[]),
    }));

  const buildPayload = () => ({
    id: form.id,
    title: form.title.trim(),
    subject: form.subject.trim() || null,
    preview_text: form.preview_text.trim() || null,
    content_text: form.content_text.trim(),
    cta_label: form.cta_label.trim() || null,
    cta_url: form.cta_url.trim() || null,
    channels: form.channels,
    segment_target: form.segment_target,
    segment_filter_json:
      form.segment_target === "custom"
        ? {
            emails: form.custom_emails
              .split(/[\n,;]/)
              .map((s) => s.trim())
              .filter(Boolean),
          }
        : {},
    banner_config: form.channels.includes("storefront_banner")
      ? { text: form.banner_text.trim() || null, variant: form.banner_variant, dismissible: true }
      : {},
    scheduled_for: form.scheduled_local ? new Date(form.scheduled_local).toISOString() : null,
  });

  const doSave = async () => {
    if (!form.title.trim() || !form.content_text.trim()) {
      toast.error("Title and message are required");
      return;
    }
    if (form.channels.length === 0) {
      toast.error("Pick at least one channel");
      return;
    }
    setBusyId("form");
    try {
      const res: any = await save({ data: buildPayload() as any });
      toast.success(form.id ? "Campaign updated" : "Campaign created");
      setForm((f) => ({ ...f, id: res.id }));
      setOpen(false);
      await refresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="mt-6 space-y-6">
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <AdminStatCard label="Campaigns" value={String(kpis.total)} />
        <AdminStatCard label="Live" value={String(kpis.live)} hint="Banner / dispatching" />
        <AdminStatCard label="Scheduled" value={String(kpis.scheduled)} />
        <AdminStatCard label="Messages sent" value={kpis.sent.toLocaleString()} />
        <AdminStatCard label="Deliverability" value={`${kpis.deliverability}%`} />
      </section>

      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-medium uppercase tracking-wider text-muted-foreground">
          Campaigns
        </h2>
        <button className="btn-elenorm" onClick={openNew}>
          New campaign
        </button>
      </div>

      {loading ? (
        <AdminTableSkeleton rows={4} />
      ) : items.length === 0 ? (
        <AdminEmptyState
          icon={<Megaphone className="h-6 w-6" />}
          title="No campaigns yet"
          description="Create a multi-channel campaign to reach customers by email, web push or a storefront banner."
        />
      ) : (
        <div className="space-y-3">
          {items.map((c) => {
            const busy = busyId === c.id;
            const chans: string[] = c.channels ?? [];
            return (
              <article key={c.id} className="border border-border p-4">
                <div className="flex flex-wrap items-center gap-2 text-[11px] uppercase tracking-wider">
                  <span className={`border px-2 py-0.5 ${statusTone(c.status)}`}>{c.status}</span>
                  {chans.map((ch) => (
                    <span
                      key={ch}
                      className="border border-border px-2 py-0.5 text-muted-foreground"
                    >
                      {CHANNELS.find((x) => x.id === ch)?.label ?? ch}
                    </span>
                  ))}
                  <span className="inline-flex items-center gap-1 text-muted-foreground">
                    <Users className="h-3 w-3" />
                    {SEGMENTS.find((s) => s.id === c.segment_target)?.label ?? c.segment_target}
                  </span>
                  {c.scheduled_for && c.status === "scheduled" && (
                    <span className="text-muted-foreground">
                      {new Date(c.scheduled_for).toLocaleString()}
                    </span>
                  )}
                </div>

                <h3 className="mt-2 text-sm font-medium">{c.title}</h3>
                <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{c.content_text}</p>
                <p className="mt-1.5 text-[11px] tabular-nums text-muted-foreground">
                  {(c.sent_count ?? 0).toLocaleString()} sent ·{" "}
                  {(c.failed_count ?? 0).toLocaleString()} failed ·{" "}
                  {(c.total_recipients ?? 0).toLocaleString()} targeted
                </p>

                <div className="mt-3 flex flex-wrap gap-2">
                  {c.status !== "processing" && c.status !== "completed" && (
                    <>
                      <ActionBtn
                        icon={Pencil}
                        label="Edit"
                        disabled={busy}
                        onClick={() => openEdit(c)}
                      />
                      <ActionBtn
                        icon={Send}
                        label="Test"
                        disabled={busy}
                        onClick={() =>
                          withBusy(c.id, async () => {
                            const r: any = await test({ data: { id: c.id } });
                            toast.success(
                              `Test sent — email ${r.email ? "✓" : "✗"} · push ${r.push ? "✓" : "✗"}`,
                            );
                          })
                        }
                      />
                      <ActionBtn
                        icon={Megaphone}
                        label="Launch now"
                        disabled={busy}
                        onClick={() =>
                          withBusy(c.id, async () => {
                            if (!confirm(`Launch "${c.title}" now? This cannot be undone.`)) return;
                            const r: any = await launch({ data: { id: c.id } });
                            toast.success(`Dispatched to ${r.total} recipients (${r.sent} sent)`);
                            await refresh();
                          })
                        }
                      />
                    </>
                  )}
                  {c.status === "scheduled" && (
                    <ActionBtn
                      icon={X}
                      label="Unschedule"
                      disabled={busy}
                      onClick={() =>
                        withBusy(c.id, async () => {
                          await unschedule({ data: { id: c.id } });
                          toast.success("Schedule cancelled");
                          await refresh();
                        })
                      }
                    />
                  )}
                  {c.status === "processing" && (
                    <ActionBtn
                      icon={Square}
                      label="End campaign"
                      disabled={busy}
                      onClick={() =>
                        withBusy(c.id, async () => {
                          await stop({ data: { id: c.id } });
                          toast.success("Campaign ended");
                          await refresh();
                        })
                      }
                    />
                  )}
                  <ActionBtn
                    icon={BarChart3}
                    label="Telemetry"
                    disabled={busy}
                    onClick={() =>
                      withBusy(c.id, async () => {
                        const rows: any = await recipientsFn({ data: { id: c.id } });
                        setTelemetry({ id: c.id, rows: Array.isArray(rows) ? rows : [] });
                      })
                    }
                  />
                  <ActionBtn
                    icon={Copy}
                    label="Duplicate"
                    disabled={busy}
                    onClick={() =>
                      withBusy(c.id, async () => {
                        await save({
                          data: {
                            title: `${c.title} (copy)`,
                            subject: c.subject,
                            preview_text: c.preview_text,
                            content_text: c.content_text,
                            content_html: c.content_html,
                            cta_label: c.cta_label,
                            cta_url: c.cta_url,
                            channels: c.channels,
                            segment_target: c.segment_target,
                            segment_filter_json: c.segment_filter_json ?? {},
                            banner_config: c.banner_config ?? {},
                            scheduled_for: null,
                          } as any,
                        });
                        toast.success("Duplicated as draft");
                        await refresh();
                      })
                    }
                  />
                  <ActionBtn
                    icon={Trash2}
                    label="Delete"
                    disabled={busy}
                    onClick={() =>
                      withBusy(c.id, async () => {
                        if (!confirm("Delete campaign?")) return;
                        await del({ data: { id: c.id } });
                        toast.success("Deleted");
                        await refresh();
                      })
                    }
                  />
                </div>

                {telemetry && telemetry.id === c.id && (
                  <div className="mt-3 max-h-64 overflow-auto border border-border">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
                        <tr>
                          <th className="px-2 py-1.5">Recipient</th>
                          <th className="px-2 py-1.5">Channel</th>
                          <th className="px-2 py-1.5">Status</th>
                          <th className="px-2 py-1.5">Detail</th>
                        </tr>
                      </thead>
                      <tbody>
                        {telemetry.rows.length === 0 && (
                          <tr>
                            <td className="px-2 py-2 text-muted-foreground" colSpan={4}>
                              No recipient rows yet.
                            </td>
                          </tr>
                        )}
                        {telemetry.rows.map((r) => (
                          <tr key={r.id} className="border-t border-border">
                            <td className="px-2 py-1.5 break-all">{r.recipient_key}</td>
                            <td className="px-2 py-1.5">{r.recipient_type}</td>
                            <td className="px-2 py-1.5">{r.status}</td>
                            <td className="px-2 py-1.5 text-muted-foreground">
                              {r.error_message ?? "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      <AdminModal
        open={open}
        onClose={() => setOpen(false)}
        title={form.id ? "Edit campaign" : "New campaign"}
        footer={
          <div className="flex flex-wrap gap-2">
            <button className="btn-elenorm" disabled={busyId === "form"} onClick={doSave}>
              {form.id ? "Save campaign" : "Create campaign"}
            </button>
            <button
              className="inline-flex min-h-[40px] items-center border border-border px-3 text-xs hover:bg-muted"
              onClick={() => setOpen(false)}
            >
              Cancel
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <Field label="Internal title">
            <input
              className="input-elenorm w-full"
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
            />
          </Field>

          <div>
            <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Channels</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {CHANNELS.map((ch) => {
                const active = form.channels.includes(ch.id);
                const Icon = ch.icon;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => toggleChannel(ch.id)}
                    className={`inline-flex min-h-[36px] items-center gap-1.5 border px-2.5 text-xs ${
                      active
                        ? "border-foreground bg-foreground text-background"
                        : "border-border hover:bg-muted"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" /> {ch.label}
                  </button>
                );
              })}
            </div>
          </div>

          {form.channels.includes("email") && (
            <>
              <Field label="Email subject">
                <input
                  className="input-elenorm w-full"
                  value={form.subject}
                  onChange={(e) => setForm((f) => ({ ...f, subject: e.target.value }))}
                  placeholder="Falls back to the internal title"
                />
              </Field>
              <Field label="Preview text">
                <input
                  className="input-elenorm w-full"
                  value={form.preview_text}
                  onChange={(e) => setForm((f) => ({ ...f, preview_text: e.target.value }))}
                />
              </Field>
            </>
          )}

          <Field label="Message">
            <textarea
              rows={6}
              className="input-elenorm w-full"
              value={form.content_text}
              onChange={(e) => setForm((f) => ({ ...f, content_text: e.target.value }))}
            />
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="CTA label">
              <input
                className="input-elenorm w-full"
                value={form.cta_label}
                onChange={(e) => setForm((f) => ({ ...f, cta_label: e.target.value }))}
              />
            </Field>
            <Field label="CTA URL">
              <input
                className="input-elenorm w-full"
                value={form.cta_url}
                onChange={(e) => setForm((f) => ({ ...f, cta_url: e.target.value }))}
              />
            </Field>
          </div>

          {form.channels.includes("storefront_banner") && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Banner text">
                <input
                  className="input-elenorm w-full"
                  value={form.banner_text}
                  onChange={(e) => setForm((f) => ({ ...f, banner_text: e.target.value }))}
                  placeholder="Falls back to the message"
                />
              </Field>
              <Field label="Banner style">
                <select
                  className="input-elenorm w-full"
                  value={form.banner_variant}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      banner_variant: e.target.value as "solid" | "outline",
                    }))
                  }
                >
                  <option value="solid">Solid (inverted)</option>
                  <option value="outline">Outline</option>
                </select>
              </Field>
            </div>
          )}

          <Field label="Audience">
            <select
              className="input-elenorm w-full"
              value={form.segment_target}
              onChange={(e) => setForm((f) => ({ ...f, segment_target: e.target.value as any }))}
            >
              {SEGMENTS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </Field>

          {form.segment_target === "custom" && (
            <Field label="Email list (one per line)">
              <textarea
                rows={4}
                className="input-elenorm w-full"
                value={form.custom_emails}
                onChange={(e) => setForm((f) => ({ ...f, custom_emails: e.target.value }))}
              />
            </Field>
          )}

          <Field label="Schedule (optional)">
            <input
              type="datetime-local"
              className="input-elenorm w-full"
              value={form.scheduled_local}
              onChange={(e) => setForm((f) => ({ ...f, scheduled_local: e.target.value }))}
            />
          </Field>

          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
            <button
              type="button"
              className="inline-flex min-h-[36px] items-center gap-1.5 border border-border px-2.5 text-xs hover:bg-muted"
              onClick={async () => {
                try {
                  const p = buildPayload();
                  const r: any = await preview({
                    data: {
                      segment_target: p.segment_target,
                      segment_filter_json: p.segment_filter_json,
                      channels: p.channels,
                    } as any,
                  });
                  setAudience(r);
                } catch (e) {
                  toast.error((e as Error).message);
                }
              }}
            >
              <Users className="h-3.5 w-3.5" /> Estimate audience
            </button>
            {audience && (
              <span className="text-xs tabular-nums text-muted-foreground">
                {audience.total} recipients · {audience.email} email · {audience.push} push
              </span>
            )}
            {form.id && form.channels.includes("email") && (
              <button
                type="button"
                className="inline-flex min-h-[36px] items-center gap-1.5 border border-border px-2.5 text-xs hover:bg-muted"
                onClick={async () => {
                  try {
                    const r: any = await render({ data: { id: form.id! } });
                    setPreviewHtml(r.html);
                  } catch (e) {
                    toast.error((e as Error).message);
                  }
                }}
              >
                <Mail className="h-3.5 w-3.5" /> Preview email
              </button>
            )}
          </div>

          {previewHtml && (
            <iframe
              title="Email preview"
              sandbox=""
              srcDoc={previewHtml}
              className="h-72 w-full border border-border bg-white"
            />
          )}
        </div>
      </AdminModal>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</span>
      <div className="mt-1.5">{children}</div>
    </label>
  );
}

function ActionBtn({
  icon: Icon,
  label,
  onClick,
  disabled,
}: {
  icon: any;
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="inline-flex min-h-[36px] items-center gap-1 border border-border px-2 py-1.5 text-xs hover:bg-muted disabled:opacity-50"
    >
      <Icon className="h-3 w-3" /> {label}
    </button>
  );
}

/** ISO → value accepted by <input type="datetime-local">. */
function toLocalInput(iso: string) {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(
    d.getMinutes(),
  )}`;
}
