/**
 * AI configuration: active provider, model, per-feature routing, rate limits, monthly cap.
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute } from "@tanstack/react-router";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader } from "@/components/patterns/admin";
import {
  getAiConfig,
  updateAiConfig,
  testAiProvider,
  getAiFeatureAudit,
} from "@/lib/ai/ai-config.functions";
import { aiUsageStats } from "@/lib/ai/ai-history.functions";
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Cpu,
  Eye,
  Gauge,
  Key,
  Loader2,
  RefreshCw,
  RotateCcw,
  Save,
  Settings2,
  Sparkles,
  XCircle,
  Zap,
} from "lucide-react";

export const Route = createFileRoute("/_authenticated/admin/ai/settings")({
  head: () => ({
    meta: [{ title: "AI Settings — ELENORM Admin" }, { name: "robots", content: "noindex" }],
  }),
  component: AiSettingsPage,
  errorComponent: adminErrorComponent("AI settings"),
  notFoundComponent: AdminNotFound,
});

// Every feature that calls orchestrate(). Keep in sync with AI_FEATURES on the server.
const ROUTABLE_FEATURES: { id: string; label: string; hint?: string; vision?: boolean }[] = [
  { id: "support.chat", label: "Customer Support Chat", hint: "Public chat widget on the storefront" },
  { id: "product.description", label: "Product Description", hint: "Admin → generate product body copy" },
  { id: "product.seo", label: "Product SEO", hint: "Admin → product meta title/description" },
  { id: "product.assistant", label: "Product Content Pack", hint: "Admin → full product content pack" },
  { id: "product.image_analysis", label: "Products from Images", hint: "Admin → extract product from photos", vision: true },
  { id: "site.seo", label: "Site SEO", hint: "Admin → site-wide SEO copy" },
  { id: "errors.analyze", label: "Error Incident Analysis", hint: "Admin → Errors → Analyze & Suggest Fix" },
  { id: "system.test", label: "Playground / Test", hint: "Admin → test connection" },
];

type FeatureRoute = { provider: string; model: string } | null;
type FeatureRoutes = Record<string, FeatureRoute>;

type Cfg = {
  enabled: boolean;
  active_provider: string;
  active_model: string;
  temperature: number;
  max_tokens: number;
  rate_limit_per_minute: number;
  fallback_provider: string | null;
  fallback_model: string | null;
  logging_enabled: boolean;
  lovable_monthly_cap: number;
  feature_routes: FeatureRoutes;
};

type Tab = "overview" | "provider" | "features" | "failover" | "keys";

function AiSettingsPage() {
  const fetchCfg = useServerFn(getAiConfig);
  const save = useServerFn(updateAiConfig);
  const test = useServerFn(testAiProvider);
  const stats = useServerFn(aiUsageStats);
  const audit = useServerFn(getAiFeatureAudit);
  const qc = useQueryClient();

  const cfgQ = useQuery({ queryKey: ["ai-config"], queryFn: () => fetchCfg(), refetchOnWindowFocus: true });
  const statsQ = useQuery({ queryKey: ["ai-stats"], queryFn: () => stats() });
  const auditQ = useQuery({ queryKey: ["ai-audit"], queryFn: () => audit(), refetchOnWindowFocus: true });

  const [tab, setTab] = useState<Tab>("overview");
  const [draft, setDraft] = useState<Cfg | null>(null);
  const [saved, setSaved] = useState<Cfg | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState<string | null>(null); // provider id currently being tested
  const [testResult, setTestResult] = useState<{
    provider?: string;
    ok: boolean;
    text?: string;
    error?: string;
    durationMs?: number;
  } | null>(null);

  // Always resync draft from server config after loads/refetches.
  useEffect(() => {
    if (cfgQ.data?.config) {
      const c = cfgQ.data.config as any;
      const next: Cfg = {
        enabled: !!c.enabled,
        active_provider: c.active_provider,
        active_model: c.active_model,
        temperature: Number(c.temperature),
        max_tokens: c.max_tokens,
        rate_limit_per_minute: c.rate_limit_per_minute,
        fallback_provider: c.fallback_provider,
        fallback_model: c.fallback_model,
        logging_enabled: !!c.logging_enabled,
        lovable_monthly_cap: Number(c.lovable_monthly_cap ?? 500),
        feature_routes: (c.feature_routes ?? {}) as FeatureRoutes,
      };
      setDraft(next);
      setSaved(next);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfgQ.dataUpdatedAt]);

  const isDirty = useMemo(
    () => (draft && saved ? JSON.stringify(draft) !== JSON.stringify(saved) : false),
    [draft, saved],
  );

  const topProvider = useMemo(() => {
    const bp = statsQ.data?.by_provider_30d ?? {};
    const entries = Object.entries(bp) as [string, number][];
    if (!entries.length) return null;
    entries.sort((a, b) => b[1] - a[1]);
    return entries[0];
  }, [statsQ.data]);

  if (cfgQ.isLoading || !draft || !cfgQ.data) {
    return (
      <AdminShell>
        <div className="py-16 text-center text-sm text-muted-foreground">Loading…</div>
      </AdminShell>
    );
  }
  const providers = cfgQ.data.providers;
  const activeProviderMeta = providers.find((p: any) => p.id === draft.active_provider);
  const fallbackProviderMeta = draft.fallback_provider
    ? providers.find((p: any) => p.id === draft.fallback_provider)
    : null;

  const set = <K extends keyof Cfg>(k: K, v: Cfg[K]) => setDraft({ ...draft!, [k]: v });

  const setFeatureRoute = (featureId: string, route: FeatureRoute) => {
    const next = { ...draft!.feature_routes };
    if (route === null) delete next[featureId];
    else next[featureId] = route;
    set("feature_routes", next);
  };

  const onSave = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      await save({ data: draft });
      toast.success("AI settings saved");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["ai-config"] }),
        qc.invalidateQueries({ queryKey: ["ai-audit"] }),
        qc.invalidateQueries({ queryKey: ["api-keys"] }),
      ]);
    } catch (e: any) {
      toast.error(e?.message ?? "Save failed");
    } finally {
      setSaving(false);
    }
  };

  const onRevert = () => {
    if (saved) setDraft(saved);
    toast.info("Reverted unsaved changes");
  };

  const onRefreshProviders = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["ai-config"] }),
      qc.invalidateQueries({ queryKey: ["ai-audit"] }),
      qc.invalidateQueries({ queryKey: ["ai-stats"] }),
    ]);
    toast.success("Refreshed");
  };

  const onTest = async (providerId: string, model: string) => {
    setTesting(providerId);
    setTestResult(null);
    try {
      const r = await test({ data: { provider: providerId as any, model } });
      setTestResult({ provider: providerId, ...(r as any) });
      if (r.ok) toast.success(`${providerId} OK (${r.durationMs}ms)`);
      else toast.error(r.error ?? "Test failed");
    } catch (e: any) {
      setTestResult({ provider: providerId, ok: false, error: String(e?.message ?? e) });
      toast.error(e?.message ?? "Test failed");
    } finally {
      setTesting(null);
    }
  };

  const s24 = statsQ.data?.last24h;
  const s30 = statsQ.data?.last30d;
  const successRate24 =
    s24 && s24.requests > 0 ? Math.round((s24.ok / s24.requests) * 1000) / 10 : null;



  const capUsed = cfgQ.data?.lovableUsageThisMonth ?? 0;
  const capMax = draft.lovable_monthly_cap;
  const capPct = capMax > 0 ? Math.min(100, Math.round((capUsed / capMax) * 100)) : 0;
  const readyFeatures = auditQ.data?.features.filter((f: any) => f.enabled).length ?? 0;
  const totalFeatures = auditQ.data?.features.length ?? 0;

  const tabs: { id: Tab; label: string; icon: any; badge?: string }[] = [
    { id: "overview", label: "Overview", icon: Activity },
    { id: "provider", label: "Default Provider", icon: Cpu },
    {
      id: "features",
      label: "Feature Routing",
      icon: Sparkles,
      badge: `${readyFeatures}/${totalFeatures}`,
    },
    { id: "failover", label: "Failover", icon: RefreshCw },
    { id: "keys", label: "Provider Keys", icon: Key },
  ];

  return (
    <AdminShell>
      <AdminPageHeader
        eyebrow="AI Studio"
        title="AI Settings"
        description="Configure the AI provider that powers every AI feature. Keys are stored in the platform secret vault — never in the database, never exposed to the browser."
        actions={
          <div className="flex items-center gap-2">
            <button
              onClick={onRefreshProviders}
              className="inline-flex items-center gap-1.5 border border-border bg-background px-3 py-1.5 text-xs uppercase tracking-[0.15em] hover:bg-muted"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </button>
            <span
              className={`inline-flex items-center gap-1.5 border border-border px-3 py-1.5 text-[10px] uppercase tracking-[0.2em] ${
                draft.enabled
                  ? "bg-foreground text-background"
                  : "bg-background text-muted-foreground"
              }`}
            >
              <span
                className={`inline-block h-1.5 w-1.5 rounded-full ${
                  draft.enabled ? "bg-background" : "bg-destructive"
                }`}
              />
              AI {draft.enabled ? "Active" : "Disabled"}
            </span>
          </div>
        }
      />

      {/* KPI strip */}
      <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <KpiCard
          icon={Activity}
          label="Requests 24h"
          value={s24?.requests ?? 0}
          sub={s24 ? `${s24.ok} ok · ${s24.err} err` : "—"}
        />
        <KpiCard
          icon={Gauge}
          label="Success rate 24h"
          value={successRate24 != null ? `${successRate24}%` : "—"}
          sub={s24 ? `${s24.ok}/${s24.requests}` : "—"}
          tone={
            successRate24 == null
              ? undefined
              : successRate24 >= 98
                ? "good"
                : successRate24 >= 90
                  ? "warn"
                  : "bad"
          }
        />
        <KpiCard
          icon={Zap}
          label="Tokens 24h"
          value={((s24?.tokens_in ?? 0) + (s24?.tokens_out ?? 0)).toLocaleString()}
          sub={s24 ? `${(s24.tokens_in ?? 0).toLocaleString()} in / ${(s24.tokens_out ?? 0).toLocaleString()} out` : "—"}
        />
        <KpiCard
          icon={Sparkles}
          label="Est. cost 30d"
          value={`$${(s30?.cost_usd ?? 0).toFixed(3)}`}
          sub={s30 ? `${s30.requests.toLocaleString()} requests` : "—"}
        />
        <KpiCard
          icon={Cpu}
          label="Top provider 30d"
          value={topProvider ? topProvider[0] : "—"}
          sub={topProvider ? `${topProvider[1].toLocaleString()} calls` : "no traffic"}
        />
        <KpiCard
          icon={Gauge}
          label="Lovable cap"
          value={capMax === 0 ? "Unlimited" : `${capUsed}/${capMax}`}
          sub={
            capMax === 0 ? (
              "no cap"
            ) : (
              <span className="mt-1 block">
                <span className="block h-1 w-full border border-border bg-background">
                  <span
                    className={`block h-full ${
                      capPct >= 90 ? "bg-destructive" : capPct >= 75 ? "bg-foreground" : "bg-foreground/60"
                    }`}
                    style={{ width: `${capPct}%` }}
                  />
                </span>
                <span className="mt-1 block text-[10px] uppercase tracking-[0.15em]">
                  {capPct}% used
                </span>
              </span>
            )
          }
          tone={capMax > 0 && capPct >= 90 ? "bad" : capMax > 0 && capPct >= 75 ? "warn" : undefined}
        />
      </div>

      {/* Tabs */}
      <div className="mt-8 flex flex-wrap gap-1 border-b border-border">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`-mb-px inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-xs uppercase tracking-[0.2em] transition ${
                active
                  ? "border-foreground text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
              {t.badge && (
                <span className="border border-border px-1.5 py-0.5 text-[9px] tracking-normal">
                  {t.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="mt-6 pb-28">
        {/* OVERVIEW */}
        {tab === "overview" && (
          <div className="space-y-6">
            <Section title="System" icon={Settings2}>
              <Row label="AI enabled" hint="Master switch. When off, all AI features are blocked.">
                <Toggle checked={draft.enabled} onChange={(v) => set("enabled", v)} />
              </Row>
              <Row
                label="Log every request"
                hint="Store prompts + responses in AI History for review and reuse."
              >
                <Toggle checked={draft.logging_enabled} onChange={(v) => set("logging_enabled", v)} />
              </Row>
              <Row
                label="Rate limit"
                hint="Requests per user per minute. Guards against runaway loops."
              >
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    max={1000}
                    value={draft.rate_limit_per_minute}
                    onChange={(e) => set("rate_limit_per_minute", Number(e.target.value))}
                    className="w-28 border border-border bg-background px-3 py-2 text-sm"
                  />
                  <span className="text-xs text-muted-foreground">req / min / user</span>
                </div>
              </Row>
              <Row
                label="Lovable AI monthly cap"
                hint={`Pauses Lovable AI once this many successful requests happen this month, keeping the workspace inside its free credit allowance. 0 = no cap.`}
              >
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={0}
                    max={1000000}
                    step={50}
                    value={draft.lovable_monthly_cap}
                    onChange={(e) => set("lovable_monthly_cap", Number(e.target.value))}
                    className="w-28 border border-border bg-background px-3 py-2 text-sm"
                  />
                  <span className="text-xs text-muted-foreground">
                    {capMax === 0
                      ? "unlimited (charges possible)"
                      : `${capUsed} / ${capMax} used this month`}
                  </span>
                </div>
              </Row>
            </Section>

            {auditQ.data && (
              <Section title="Feature Readiness" icon={CheckCircle2}>
                <p className="text-xs text-muted-foreground">
                  Each feature is checked against its routed provider (or the global active provider
                  when unrouted) and its configured key.
                </p>
                <div className="grid gap-2">
                  {auditQ.data.features.map((f: any) => (
                    <div
                      key={f.id}
                      className="flex items-start justify-between gap-4 border border-border p-3"
                    >
                      <div className="flex items-start gap-2">
                        {f.enabled ? (
                          <CheckCircle2 className="mt-0.5 h-4 w-4 text-green-700" />
                        ) : (
                          <XCircle className="mt-0.5 h-4 w-4 text-destructive" />
                        )}
                        <div>
                          <p className="text-sm">{f.label}</p>
                          <p className="mt-0.5 text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                            {f.routed ? "Routed" : "Default"} ·{" "}
                            {f.effectiveProviderLabel ?? f.effectiveProvider} · {f.effectiveModel}
                            {f.requiresVision && (
                              <span className="ml-2 inline-flex items-center gap-1">
                                <Eye className="h-3 w-3" /> vision
                              </span>
                            )}
                          </p>
                          {!f.enabled && f.reasons.length > 0 && (
                            <p className="mt-1 text-xs text-destructive">{f.reasons.join(" · ")}</p>
                          )}
                        </div>
                      </div>
                      <button
                        onClick={() => setTab("features")}
                        className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground hover:text-foreground"
                      >
                        Route →
                      </button>
                    </div>
                  ))}
                </div>
              </Section>
            )}
          </div>
        )}

        {/* PROVIDER */}
        {tab === "provider" && (
          <Section title="Default Provider" icon={Cpu}>
            <p className="text-sm text-muted-foreground">
              Used for any feature that isn't given its own route.
            </p>
            <Row label="Provider">
              <select
                className="border border-border bg-background px-3 py-2 text-sm"
                value={draft.active_provider}
                onChange={(e) => {
                  const p = providers.find((x: any) => x.id === e.target.value);
                  set("active_provider", e.target.value);
                  if (p) set("active_model", p.defaultModel);
                }}
              >
                {providers.map((p: any) => (
                  <option key={p.id} value={p.id}>
                    {p.label} {p.configured ? "" : "— key missing"}
                  </option>
                ))}
              </select>
            </Row>

            {activeProviderMeta && !activeProviderMeta.configured && (
              <div className="border border-border bg-muted/30 p-4 text-sm">
                <div className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <p className="font-medium">{activeProviderMeta.label} key not configured.</p>
                    <p className="mt-1 text-muted-foreground">
                      Add the{" "}
                      <code className="bg-background px-1">{activeProviderMeta.keyEnvVar}</code>{" "}
                      secret on <strong>Admin → API Keys</strong>, then click Refresh.
                    </p>
                  </div>
                </div>
              </div>
            )}

            <Row label="Model">
              <select
                className="border border-border bg-background px-3 py-2 text-sm"
                value={draft.active_model}
                onChange={(e) => set("active_model", e.target.value)}
              >
                {(activeProviderMeta?.models ?? []).map((m: string) => (
                  <option key={m} value={m}>
                    {m}
                    {m === activeProviderMeta?.defaultModel ? " · default" : ""}
                  </option>
                ))}
              </select>
            </Row>

            <Row label="Temperature" hint="0 = deterministic, 2 = wild. 0.6–0.8 is typical for copy.">
              <input
                type="number"
                min={0}
                max={2}
                step={0.1}
                value={draft.temperature}
                onChange={(e) => set("temperature", Number(e.target.value))}
                className="w-28 border border-border bg-background px-3 py-2 text-sm"
              />
            </Row>
            <Row label="Max output tokens">
              <input
                type="number"
                min={64}
                max={32000}
                step={64}
                value={draft.max_tokens}
                onChange={(e) => set("max_tokens", Number(e.target.value))}
                className="w-28 border border-border bg-background px-3 py-2 text-sm"
              />
            </Row>

            <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
              <button
                onClick={() => onTest(draft.active_provider, draft.active_model)}
                disabled={testing === draft.active_provider}
                className="inline-flex items-center gap-2 border border-border bg-background px-4 py-2 text-sm hover:bg-muted disabled:opacity-50"
              >
                {testing === draft.active_provider ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Zap className="h-4 w-4" />
                )}
                Test connection
              </button>
              {testResult && testResult.provider === draft.active_provider && (
                <span
                  className={`inline-flex items-center gap-2 text-sm ${testResult.ok ? "text-green-700" : "text-destructive"}`}
                >
                  {testResult.ok ? (
                    <CheckCircle2 className="h-4 w-4" />
                  ) : (
                    <AlertCircle className="h-4 w-4" />
                  )}
                  {testResult.ok
                    ? `OK — "${testResult.text?.slice(0, 60)}" (${testResult.durationMs}ms)`
                    : testResult.error}
                </span>
              )}
            </div>
          </Section>
        )}

        {/* FEATURES */}
        {tab === "features" && (
          <Section title="Feature Routing" icon={Sparkles}>
            <p className="text-sm text-muted-foreground">
              Send each AI feature to a specific provider/model. Leave as <em>Use default</em> to
              fall back to the Default Provider.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => set("feature_routes", {})}
                className="border border-border bg-background px-3 py-1.5 text-[10px] uppercase tracking-[0.2em] hover:bg-muted"
              >
                Reset all to default
              </button>
              <button
                onClick={() => {
                  const next: FeatureRoutes = { ...draft.feature_routes };
                  for (const f of ROUTABLE_FEATURES) {
                    next[f.id] = {
                      provider: draft.active_provider,
                      model: draft.active_model,
                    };
                  }
                  set("feature_routes", next);
                }}
                className="border border-border bg-background px-3 py-1.5 text-[10px] uppercase tracking-[0.2em] hover:bg-muted"
              >
                Pin all to current default
              </button>
            </div>
            <div className="grid gap-2">
              {ROUTABLE_FEATURES.map((f) => {
                const route = draft.feature_routes[f.id] ?? null;
                const providerMeta = route
                  ? providers.find((p: any) => p.id === route.provider)
                  : null;
                const models = providerMeta?.models ?? [];
                const auditRow = auditQ.data?.features.find((x: any) => x.id === f.id);
                return (
                  <div key={f.id} className="border border-border p-3">
                    <div className="grid gap-3 sm:grid-cols-[1fr_180px_220px]">
                      <div>
                        <div className="flex items-center gap-2">
                          <p className="text-sm">{f.label}</p>
                          {f.vision && (
                            <span className="inline-flex items-center gap-1 border border-border px-1.5 py-0.5 text-[9px] uppercase tracking-[0.2em]">
                              <Eye className="h-3 w-3" /> vision
                            </span>
                          )}
                          {auditRow && (
                            <span
                              className={`text-[9px] uppercase tracking-[0.2em] ${auditRow.enabled ? "text-green-700" : "text-destructive"}`}
                            >
                              {auditRow.enabled ? "Ready" : "Blocked"}
                            </span>
                          )}
                        </div>
                        {f.hint && <p className="text-[11px] text-muted-foreground">{f.hint}</p>}
                        <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
                          {f.id}
                        </p>
                      </div>
                      <select
                        className="border border-border bg-background px-2 py-1.5 text-sm"
                        value={route?.provider ?? ""}
                        onChange={(e) => {
                          const v = e.target.value;
                          if (!v) return setFeatureRoute(f.id, null);
                          const p = providers.find((x: any) => x.id === v);
                          setFeatureRoute(f.id, { provider: v, model: p?.defaultModel ?? "" });
                        }}
                      >
                        <option value="">Use default</option>
                        {providers.map((p: any) => (
                          <option key={p.id} value={p.id}>
                            {p.label}
                            {p.configured ? "" : " — key missing"}
                          </option>
                        ))}
                      </select>
                      <select
                        className="border border-border bg-background px-2 py-1.5 text-sm disabled:opacity-40"
                        disabled={!route}
                        value={route?.model ?? ""}
                        onChange={(e) => {
                          if (!route) return;
                          setFeatureRoute(f.id, { provider: route.provider, model: e.target.value });
                        }}
                      >
                        {!route && <option value="">—</option>}
                        {models.map((m: string) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </div>
                    {auditRow && !auditRow.enabled && auditRow.reasons.length > 0 && (
                      <p className="mt-2 text-xs text-destructive">
                        {auditRow.reasons.join(" · ")}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </Section>
        )}

        {/* FAILOVER */}
        {tab === "failover" && (
          <Section title="Failover" icon={RefreshCw}>
            <p className="text-sm text-muted-foreground">
              If the active provider fails (rate-limit, outage, invalid key), the orchestrator
              retries once with the fallback.
            </p>
            <Row label="Fallback provider">
              <select
                className="border border-border bg-background px-3 py-2 text-sm"
                value={draft.fallback_provider ?? ""}
                onChange={(e) => {
                  const v = e.target.value || null;
                  set("fallback_provider", v);
                  if (v) {
                    const p = providers.find((x: any) => x.id === v);
                    set("fallback_model", p?.defaultModel ?? null);
                  } else {
                    set("fallback_model", null);
                  }
                }}
              >
                <option value="">None</option>
                {providers.map((p: any) => (
                  <option key={p.id} value={p.id}>
                    {p.label} {p.configured ? "" : "— key missing"}
                  </option>
                ))}
              </select>
            </Row>
            {fallbackProviderMeta && (
              <>
                <Row label="Fallback model">
                  <select
                    className="border border-border bg-background px-3 py-2 text-sm"
                    value={draft.fallback_model ?? fallbackProviderMeta.defaultModel}
                    onChange={(e) => set("fallback_model", e.target.value)}
                  >
                    {fallbackProviderMeta.models.map((m: string) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </Row>
                {!fallbackProviderMeta.configured && (
                  <div className="border border-border bg-muted/30 p-3 text-xs">
                    <AlertCircle className="mr-1 inline h-3.5 w-3.5" />
                    Fallback key is missing — failover will not trigger until{" "}
                    <code>{fallbackProviderMeta.keyEnvVar}</code> is configured.
                  </div>
                )}
              </>
            )}
            {draft.fallback_provider === draft.active_provider && (
              <div className="border border-border bg-muted/30 p-3 text-xs">
                Fallback provider is the same as the active provider — failover will only help if
                the fallback model differs.
              </div>
            )}
          </Section>
        )}

        {/* KEYS */}
        {tab === "keys" && (
          <Section title="Provider Keys" icon={Key}>
            <p className="text-sm text-muted-foreground">
              Keys live in the platform secret vault. Configure them on{" "}
              <strong>Admin → API Keys</strong>. Use <em>Ping</em> to verify a provider without
              switching your default.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              {providers.map((p: any) => {
                const isTesting = testing === p.id;
                const tr = testResult && testResult.provider === p.id ? testResult : null;
                return (
                  <div key={p.id} className="border border-border p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate font-medium">{p.label}</p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Secret: <code>{p.keyEnvVar}</code>
                        </p>
                      </div>
                      <span
                        className={`shrink-0 border border-border px-2 py-0.5 text-[10px] uppercase tracking-[0.15em] ${
                          p.configured
                            ? "bg-foreground text-background"
                            : "bg-background text-muted-foreground"
                        }`}
                      >
                        {p.configured ? "Configured" : "Missing"}
                      </span>
                    </div>
                    <p className="mt-3 text-xs text-muted-foreground">
                      {p.models.length} models · {p.supportsImages ? "Vision-capable" : "Text-only"}
                    </p>
                    <div className="mt-3 flex items-center gap-2">
                      <button
                        onClick={() => onTest(p.id, p.defaultModel)}
                        disabled={!p.configured || isTesting}
                        className="inline-flex items-center gap-1.5 border border-border bg-background px-3 py-1.5 text-[10px] uppercase tracking-[0.2em] hover:bg-muted disabled:opacity-40"
                      >
                        {isTesting ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Zap className="h-3 w-3" />
                        )}
                        Ping
                      </button>
                      {tr && (
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] ${tr.ok ? "text-green-700" : "text-destructive"}`}
                        >
                          {tr.ok ? (
                            <CheckCircle2 className="h-3 w-3" />
                          ) : (
                            <AlertCircle className="h-3 w-3" />
                          )}
                          {tr.ok ? `${tr.durationMs}ms` : (tr.error?.slice(0, 60) ?? "failed")}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </Section>
        )}
      </div>

      {/* Sticky save bar */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="min-w-0 text-xs">
            {isDirty ? (
              <span className="inline-flex items-center gap-2 text-foreground">
                <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-foreground" />
                Unsaved changes
              </span>
            ) : (
              <span className="text-muted-foreground">All changes saved</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={onRevert}
              disabled={!isDirty || saving}
              className="inline-flex items-center gap-1.5 border border-border bg-background px-4 py-2 text-xs uppercase tracking-[0.2em] hover:bg-muted disabled:opacity-40"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Revert
            </button>
            <button
              onClick={onSave}
              disabled={!isDirty || saving}
              className="inline-flex items-center gap-1.5 bg-foreground px-5 py-2 text-xs uppercase tracking-[0.2em] text-background hover:opacity-90 disabled:opacity-40"
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              Save settings
            </button>
          </div>
        </div>
      </div>
    </AdminShell>
  );
}

function KpiCard({
  icon: Icon,
  label,
  value,
  sub,
  tone,
}: {
  icon: any;
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  tone?: "good" | "warn" | "bad";
}) {
  const toneClass =
    tone === "good"
      ? "text-green-700"
      : tone === "warn"
        ? "text-foreground"
        : tone === "bad"
          ? "text-destructive"
          : "";
  return (
    <div className="border border-border p-4">
      <div className="flex items-center justify-between">
        <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">{label}</p>
        <Icon className="h-3.5 w-3.5 text-muted-foreground" />
      </div>
      <p className={`mt-2 text-2xl font-medium ${toneClass}`}>{value}</p>
      {sub != null && (
        <div className="mt-1 text-[11px] text-muted-foreground">{sub}</div>
      )}
    </div>
  );
}

function Section({
  title,
  icon: Icon,
  children,
}: {
  title: string;
  icon?: any;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-4 border border-border p-6">
      <h2 className="inline-flex items-center gap-2 text-sm font-medium uppercase tracking-[0.25em]">
        {Icon && <Icon className="h-3.5 w-3.5" />}
        {title}
      </h2>
      <div className="space-y-4">{children}</div>
    </div>
  );
}

function Row({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-2 sm:grid-cols-[220px_1fr] sm:items-center">
      <div>
        <p className="text-sm">{label}</p>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
      <div>{children}</div>
    </div>
  );
}

function Toggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      aria-pressed={checked}
      className={`inline-flex h-6 w-11 items-center border border-border ${checked ? "bg-foreground" : "bg-background"}`}
    >
      <span
        className={`inline-block h-4 w-4 transform bg-background transition ${checked ? "translate-x-6 border border-foreground" : "translate-x-1"}`}
      />
    </button>
  );
}
