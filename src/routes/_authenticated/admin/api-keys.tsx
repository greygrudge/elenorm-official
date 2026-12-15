/**
 * Store third-party API keys (OpenAI, Groq, etc.) as encrypted secrets so server functions can use them.
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute } from "@tanstack/react-router";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader } from "@/components/patterns/admin";
import { useAdminCaps, useCan } from "@/hooks/use-admin-caps";
import {
  adminListApiKeys,
  adminSetApiKey,
  adminDeleteApiKey,
  adminRevealApiKey,
  adminExportApiKeys,
  type ApiKeyRow,
} from "@/lib/api-keys.functions";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { KeyRound, Plus, Copy, Eye, EyeOff, Download } from "lucide-react";

export const Route = createFileRoute("/_authenticated/admin/api-keys")({
  head: () => ({
    meta: [{ title: "API Keys — Admin — ELENORM" }, { name: "robots", content: "noindex" }],
  }),
  component: ApiKeysPage,
  errorComponent: adminErrorComponent("API keys"),
  notFoundComponent: AdminNotFound,
});

const DESCRIPTIONS: Record<string, string> = {
  // Supabase — swapping to a different project requires a rebuild
  // (VITE_SUPABASE_* is baked into the browser bundle at build time).
  SUPABASE_URL:
    "Supabase project URL used by server code (https://<ref>.supabase.co). Rebuild required to switch projects.",
  SUPABASE_PUBLISHABLE_KEY:
    "Supabase publishable/anon key (sb_publishable_...). Safe to expose. Server mirror of VITE_SUPABASE_PUBLISHABLE_KEY.",
  SUPABASE_SERVICE_ROLE_KEY:
    "Supabase service role key (sb_secret_...). SERVER-ONLY — bypasses RLS. Rotate immediately on any leak.",
  SUPABASE_PROJECT_ID:
    "Supabase project ref (the <ref> subdomain in the URL). Server mirror of VITE_SUPABASE_PROJECT_ID.",
  VITE_SUPABASE_URL:
    "Client-bundle Supabase URL. Baked into the browser at build time — change requires a rebuild/redeploy.",
  VITE_SUPABASE_PUBLISHABLE_KEY:
    "Client-bundle Supabase publishable key. Baked into the browser at build time — change requires a rebuild/redeploy.",
  VITE_SUPABASE_PROJECT_ID:
    "Client-bundle Supabase project ref. Required for the MCP OAuth issuer. Baked at build time — rebuild to change.",

  // Email
  RESEND_API_KEY: "Resend — transactional email sender. resend.com › API Keys.",
  BREVO_API_KEY: "Brevo (Sendinblue) — transactional email fallback. app.brevo.com › SMTP & API.",

  // AI providers
  GEMINI_API_KEY: "Google Gemini direct API key. aistudio.google.com › API keys.",
  OPENAI_API_KEY: "OpenAI direct API key. platform.openai.com › API keys.",
  GROQ_API_KEY: "Groq direct API key. console.groq.com › Keys.",
  OPENROUTER_API_KEY: "OpenRouter multi-model proxy. openrouter.ai › Keys.",
  HUGGINGFACE_API_KEY:
    "Hugging Face Inference API token. huggingface.co › Settings › Access Tokens.",
  APIFREELLM_API_KEY: "ApiFreeLLM — free-tier LLM proxy (optional).",
  CUSTOM_OPENAI_BASE_URL:
    "Custom OpenAI-compatible endpoint URL (public HTTPS, ending /v1). vLLM, LocalAI, LiteLLM, self-hosted Ollama over HTTPS. Cannot reach LAN-only Ollama.",
  CUSTOM_OPENAI_API_KEY:
    "Bearer token for the Custom OpenAI-compatible endpoint. Any value your server accepts.",
  CUSTOM_OPENAI_MODEL:
    "Default model id served by the Custom endpoint (optional; the AI Settings model field overrides this).",

  // Web push
  VAPID_PUBLIC_KEY: "Web-push VAPID public key. Generate with `npx web-push generate-vapid-keys`.",
  VAPID_PRIVATE_KEY:
    "Web-push VAPID private key. Generate with `npx web-push generate-vapid-keys`.",
  VAPID_SUBJECT: "Web-push VAPID subject — a `mailto:` address.",

  // Cloudflare R2
  R2_ACCOUNT_ID: "Cloudflare account ID that owns the R2 bucket. dash.cloudflare.com › R2.",
  R2_ACCESS_KEY_ID: "R2 S3-compatible Access Key ID. R2 › Manage R2 API Tokens.",
  R2_SECRET_ACCESS_KEY: "R2 S3-compatible Secret Access Key (paired with R2_ACCESS_KEY_ID).",
  R2_BUCKET: "R2 bucket name (e.g. `elenorm`).",
  R2_ENDPOINT: "R2 S3 endpoint URL (e.g. https://<account>.r2.cloudflarestorage.com).",
  R2_PUBLIC_URL: "Public CDN base for R2 assets (e.g. https://assets.elenormbd.shop).",
  R2_QUOTA_BYTES: "Optional soft quota in bytes for storage-usage alerts.",

  // Cloudflare account
  CLOUDFLARE_ACCOUNT_ID: "Cloudflare account ID for API operations (DNS, cache purge).",
  CLOUDFLARE_API_TOKEN:
    "Cloudflare API token — needs Zone:Cache Purge + Zone:Read scopes for cache purges.",
  CLOUDFLARE_ZONE_ID: "Cloudflare zone ID for elenormbd.shop (used for cache purge).",

  // Shipping
  STEADFAST_API_KEY: "Steadfast Courier — API key. steadfast.com.bd › Merchant portal.",
  STEADFAST_SECRET_KEY: "Steadfast Courier — Secret key (paired with STEADFAST_API_KEY).",
  PATHAO_CLIENT_ID: "Pathao Courier client ID. courier.pathao.com › Developer Settings.",
  PATHAO_CLIENT_SECRET: "Pathao Courier client secret (paired with PATHAO_CLIENT_ID).",

  // Developer & Git integration
  GITHUB_TOKEN: "GitHub personal access token for repo sync, CI/CD, or automated releases.",

  // Search Console
  GOOGLE_SEARCH_CONSOLE_API_KEY:
    "Service-account JSON (single-line) with Search Console read access. See admin › SEO & Performance.",

  // Media tools
  REMOVEBG_API_KEY: "remove.bg API key for background removal in the media pipeline.",

  // Web scraping & crawling
  FIRECRAWL_API_KEY:
    "Firecrawl API key for URL scraping, product import, and SEO crawling. firecrawl.dev › API Keys.",

  // Site config
  SITE_URL: "Canonical site URL used by server code (e.g. https://elenormbd.shop).",
  PUBLIC_SITE_URL: "Public site URL surfaced in emails, sitemaps and OG tags.",

  // Internal secrets
  CRON_SECRET:
    "Shared secret required in `Authorization: Bearer <value>` for public /api/cron/* endpoints.",
  UNSUBSCRIBE_HMAC_SECRET:
    "HMAC secret for signed one-click unsubscribe links in transactional email.",
  ADMIN_SUBDOMAIN_ACCESS_KEY:
    "Shared token that clients must present to reach the admin subdomain (defense-in-depth).",
  ADMIN_SUBDOMAIN_GATE_SECRET_CURRENT:
    "Current signing secret for the admin-subdomain access cookie.",
  ADMIN_SUBDOMAIN_GATE_SECRET_PREVIOUS:
    "Previous admin-subdomain signing secret — kept during rotation so live sessions stay valid.",
  CLARITY_API_TOKEN:
    "Microsoft Clarity Data Export API JWT (Settings → Data Export → Generate new API token). Write-only sealed secret; ELENORM enforces the 10 calls/day cap with a 4-hour cache.",
  META_CAPI_ACCESS_TOKEN:
    "Meta Conversions API System User access token (Events Manager → Settings → Generate access token). Write-only sealed secret used for server-side purchase/event mirroring.",
};

function ApiKeysPage() {
  const caps = useAdminCaps();
  // Admins and the hard-granted owner role both manage API keys.
  const canManageKeys = useCan("api_keys", "write");
  const list = useServerFn(adminListApiKeys);
  // Always try — server-side enforces admin. Rendering surfaces the true error.
  const q = useQuery({ queryKey: ["api-keys"], queryFn: () => list(), retry: 1 });
  const qc = useQueryClient();
  const setKey = useServerFn(adminSetApiKey);
  const delKey = useServerFn(adminDeleteApiKey);
  const revealKey = useServerFn(adminRevealApiKey);
  const exportAll = useServerFn(adminExportApiKeys);
  const [editing, setEditing] = useState<ApiKeyRow | null>(null);
  const [addingCustom, setAddingCustom] = useState(false);
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  async function copyToClipboard(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${label} copied`);
    } catch {
      toast.error("Clipboard blocked — select and copy manually");
    }
  }

  async function handleReveal(row: ApiKeyRow) {
    if (revealed[row.name]) {
      setRevealed((r) => {
        const n = { ...r };
        delete n[row.name];
        return n;
      });
      return;
    }
    setBusy(row.name);
    try {
      const r = await revealKey({ data: { name: row.name } });
      if (!r.value) {
        toast.error("No value stored");
        return;
      }
      setRevealed((prev) => ({ ...prev, [row.name]: r.value }));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(null);
    }
  }

  async function handleCopy(row: ApiKeyRow) {
    setBusy(row.name);
    try {
      const v = revealed[row.name] ?? (await revealKey({ data: { name: row.name } })).value;
      if (!v) {
        toast.error("No value stored");
        return;
      }
      await copyToClipboard(v, row.name);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(null);
    }
  }

  async function handleCopyAll() {
    try {
      const rows = await exportAll();
      if (!rows.length) {
        toast.error("Nothing to copy");
        return;
      }
      const env = rows.map((r) => `${r.name}=${r.value}`).join("\n");
      await copyToClipboard(env, `${rows.length} keys`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    }
  }

  async function handleDownloadEnv() {
    try {
      const rows = await exportAll();
      if (!rows.length) {
        toast.error("Nothing to export");
        return;
      }
      const body =
        `# ELENORM API keys export — ${new Date().toISOString()}\n` +
        `# ${rows.length} key(s). Handle with care.\n\n` +
        rows.map((r) => `${r.name}=${r.value}`).join("\n") +
        "\n";
      const blob = new Blob([body], { type: "text/plain" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `elenorm-api-keys-${new Date().toISOString().slice(0, 10)}.env`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Downloaded .env");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    }
  }

  if (!caps.loading && !caps.error && !canManageKeys) {
    return (
      <AdminShell>
        <AdminPageHeader
          eyebrow="Security"
          title="API Keys"
          description="Only admins and the owner can manage API keys."
        />
      </AdminShell>
    );
  }

  async function clearKey(row: ApiKeyRow) {
    if (
      !confirm(
        `Remove ${row.name}? ${row.source === "env" ? "The environment value will remain in effect." : "Features using it will fail until re-added."}`,
      )
    )
      return;
    try {
      await delKey({ data: { name: row.name } });
      toast.success("Cleared");
      qc.invalidateQueries({ queryKey: ["api-keys"] });
      // Keep AI Studio in sync — provider "Configured/Missing" chip and
      // Feature Readiness depend on key presence.
      qc.invalidateQueries({ queryKey: ["ai-config"] });
      qc.invalidateQueries({ queryKey: ["ai-audit"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    }
  }

  const known = (q.data ?? []).filter((r) => r.known);
  const custom = (q.data ?? []).filter((r) => !r.known);

  return (
    <AdminShell>
      <div className="max-w-4xl">
        <AdminPageHeader
          eyebrow="Security"
          title={
            <span className="inline-flex items-center gap-3">
              <KeyRound size={20} />
              API Keys
            </span>
          }
          description="Paste API keys once — they're saved securely and read at runtime by server code."
          actions={
            <div className="flex flex-wrap gap-2">
              <button
                onClick={handleCopyAll}
                className="inline-flex items-center gap-1 border border-border px-3 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
                title="Copy all set keys as NAME=value lines"
              >
                <Copy size={13} /> Copy all
              </button>
              <button
                onClick={handleDownloadEnv}
                className="inline-flex items-center gap-1 border border-border px-3 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
                title="Download all set keys as a .env file"
              >
                <Download size={13} /> Export .env
              </button>
              <button
                onClick={() => setAddingCustom(true)}
                className="inline-flex items-center gap-1 border border-foreground bg-foreground px-3 py-2 text-xs uppercase tracking-[0.15em] text-background"
              >
                <Plus size={13} /> Add custom key
              </button>
            </div>
          }
        />

        <div className="mt-4 border border-border bg-neutral-50 p-4 text-sm">
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
            How it works
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-4 text-sm">
            <li>
              <strong>ENV</strong> — value comes from the platform's environment secret and wins
              over the DB override.
            </li>
            <li>
              <strong>DB</strong> — value stored here; picked up within 30 seconds without a
              restart.
            </li>
            <li>
              <strong>NOT SET</strong> — no value anywhere. Features that need this key will fail
              with a clear message.
            </li>
            <li>
              <strong>Custom keys</strong> — any name you add is available in server code via{" "}
              <code>getApiKey("YOUR_NAME")</code>.
            </li>
          </ul>
        </div>

        <KeyList
          title="Well-known keys"
          rows={known}
          state={q}
          onEdit={(r) => setEditing(r)}
          onClear={clearKey}
          onReveal={handleReveal}
          onCopy={handleCopy}
          revealed={revealed}
          busy={busy}
          descriptions={DESCRIPTIONS}
        />

        <div className="mt-8">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
              Custom keys
            </h2>
            <span className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
              {custom.length} defined
            </span>
          </div>
          {custom.length === 0 ? (
            <div className="border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              No custom keys yet. Use "Add custom key" to store any API secret (Stripe, Twilio, your
              own webhook token…) and read it from server code with{" "}
              <code className="mx-1">getApiKey("NAME")</code>.
            </div>
          ) : (
            <KeyList
              title=""
              rows={custom}
              state={q}
              onEdit={(r) => setEditing(r)}
              onClear={clearKey}
              onReveal={handleReveal}
              onCopy={handleCopy}
              revealed={revealed}
              busy={busy}
              descriptions={DESCRIPTIONS}
              hideHeader
            />
          )}
        </div>
      </div>

      <EditKeyDialog
        row={editing}
        onClose={() => setEditing(null)}
        onSave={async (value) => {
          if (!editing) return;
          try {
            await setKey({ data: { name: editing.name, value } });
            toast.success(`${editing.name} saved`);
            qc.invalidateQueries({ queryKey: ["api-keys"] });
            qc.invalidateQueries({ queryKey: ["ai-config"] });
            qc.invalidateQueries({ queryKey: ["ai-audit"] });
            setEditing(null);
          } catch (e) {
            toast.error(e instanceof Error ? e.message : "Failed");
          }
        }}
      />

      <AddCustomKeyDialog
        open={addingCustom}
        onClose={() => setAddingCustom(false)}
        existingNames={new Set((q.data ?? []).map((r) => r.name))}
        onSave={async (name, value) => {
          try {
            await setKey({ data: { name, value } });
            toast.success(`${name} saved`);
            qc.invalidateQueries({ queryKey: ["api-keys"] });
            qc.invalidateQueries({ queryKey: ["ai-config"] });
            qc.invalidateQueries({ queryKey: ["ai-audit"] });
            setAddingCustom(false);
          } catch (e) {
            toast.error(e instanceof Error ? e.message : "Failed");
          }
        }}
      />
    </AdminShell>
  );
}

function KeyList({
  title,
  rows,
  state,
  onEdit,
  onClear,
  onReveal,
  onCopy,
  revealed,
  busy,
  descriptions,
  hideHeader,
}: {
  title: string;
  rows: ApiKeyRow[];
  state: { isPending: boolean; isError: boolean; error: unknown; refetch: () => void };
  onEdit: (r: ApiKeyRow) => void;
  onClear: (r: ApiKeyRow) => void;
  onReveal: (r: ApiKeyRow) => void;
  onCopy: (r: ApiKeyRow) => void;
  revealed: Record<string, string>;
  busy: string | null;
  descriptions: Record<string, string>;
  hideHeader?: boolean;
}) {
  return (
    <div className={hideHeader ? "" : "mt-6"}>
      {!hideHeader && title && (
        <h2 className="mb-2 text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
          {title}
        </h2>
      )}
      <div className="border border-border">
        {state.isPending && <p className="p-4 text-sm text-muted-foreground">Loading keys…</p>}
        {state.isError && (
          <div className="border-b border-red-600 bg-red-50 p-4 text-sm text-red-800">
            <p className="font-medium">Couldn't load keys.</p>
            <p className="mt-1 text-xs">
              {state.error instanceof Error ? state.error.message : "Unknown error"}
            </p>
            <button
              onClick={() => state.refetch()}
              className="mt-2 border border-red-700 px-3 py-1 text-xs uppercase tracking-[0.15em] hover:bg-red-100"
            >
              Retry
            </button>
          </div>
        )}
        {rows.map((row) => {
          const isSet = row.source !== "unset";
          // Sealed infrastructure credentials are write-only: rotate here,
          // never display or copy. The server refuses reveal/export for them.
          const canReveal = isSet && !row.sealed;
          const clear = revealed[row.name];
          const isBusy = busy === row.name;
          return (
            <div
              key={row.name}
              className="flex flex-col gap-3 border-b border-border p-4 last:border-b-0 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <code className="text-sm font-medium">{row.name}</code>
                  <SourceBadge source={row.source} />
                  {row.sealed && (
                    <span className="border border-border bg-neutral-900 px-1.5 py-0.5 text-[10px] uppercase tracking-[0.15em] text-white">
                      Write-only
                    </span>
                  )}
                  {!row.known && (
                    <span className="border border-border bg-neutral-100 px-1.5 py-0.5 text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                      Custom
                    </span>
                  )}
                  {clear ? (
                    <code className="max-w-full truncate rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 font-mono text-xs text-amber-900">
                      {clear}
                    </code>
                  ) : (
                    row.masked && (
                      <span className="text-xs text-muted-foreground">{row.masked}</span>
                    )
                  )}
                </div>
                {descriptions[row.name] && (
                  <p className="mt-1 text-xs text-muted-foreground">{descriptions[row.name]}</p>
                )}
                {row.updated_at && (
                  <p className="mt-1 text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                    Updated {new Date(row.updated_at).toLocaleString()}
                    {row.updated_by_email ? ` · ${row.updated_by_email}` : ""}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                {canReveal && (
                  <button
                    onClick={() => onReveal(row)}
                    disabled={isBusy}
                    className="inline-flex items-center gap-1 border border-border px-3 py-1.5 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100 disabled:opacity-50"
                    title={clear ? "Hide value" : "Reveal value"}
                  >
                    {clear ? <EyeOff size={13} /> : <Eye size={13} />}
                    {clear ? "Hide" : "Show"}
                  </button>
                )}
                {canReveal && (
                  <button
                    onClick={() => onCopy(row)}
                    disabled={isBusy}
                    className="inline-flex items-center gap-1 border border-border px-3 py-1.5 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100 disabled:opacity-50"
                    title="Copy value to clipboard"
                  >
                    <Copy size={13} /> Copy
                  </button>
                )}
                {(row.source === "db" || (!row.known && row.source !== "env")) && (
                  <button
                    onClick={() => onClear(row)}
                    className="border border-border px-3 py-1.5 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
                  >
                    {row.known ? "Clear" : "Delete"}
                  </button>
                )}
                <button
                  onClick={() => onEdit(row)}
                  className="border border-foreground bg-foreground px-3 py-1.5 text-xs uppercase tracking-[0.15em] text-background"
                >
                  {row.source === "unset" ? "Add" : "Update"}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function SourceBadge({ source }: { source: "env" | "db" | "unset" }) {
  const tone =
    source === "env"
      ? "border-foreground bg-foreground text-background"
      : source === "db"
        ? "border-green-700 bg-green-50 text-green-800"
        : "border-border bg-neutral-100 text-muted-foreground";
  const label = source === "env" ? "ENV" : source === "db" ? "DB" : "NOT SET";
  return (
    <span
      className={`inline-flex border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.16em] ${tone}`}
    >
      {label}
    </span>
  );
}

function EditKeyDialog({
  row,
  onClose,
  onSave,
}: {
  row: ApiKeyRow | null;
  onClose: () => void;
  onSave: (value: string) => void;
}) {
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);
  const open = !!row;

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) {
          setValue("");
          onClose();
        }
      }}
    >
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{row?.name}</DialogTitle>
          <DialogDescription>
            {row?.source === "env" ? (
              <>
                An <strong>environment</strong> value is currently set and takes precedence. A DB
                override saved here will only apply if the environment value is removed.
              </>
            ) : (
              <>
                Paste the value from the provider. Stored in the api_keys table; only admins can
                view or edit.
              </>
            )}
          </DialogDescription>
        </DialogHeader>
        <label className="block">
          <span className="mb-1 block text-xs uppercase tracking-[0.15em] text-muted-foreground">
            Value
          </span>
          <input
            type="password"
            autoComplete="off"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="Paste value"
            className="w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none"
          />
        </label>
        <DialogFooter className="flex-col gap-2 sm:flex-row">
          <button
            onClick={() => {
              setValue("");
              onClose();
            }}
            className="border border-border px-4 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
          >
            Cancel
          </button>
          <button
            disabled={!value.trim() || saving}
            onClick={async () => {
              setSaving(true);
              try {
                await onSave(value.trim());
                setValue("");
              } finally {
                setSaving(false);
              }
            }}
            className="border border-foreground bg-foreground px-4 py-2 text-xs uppercase tracking-[0.15em] text-background disabled:opacity-40"
          >
            {saving ? "Saving…" : "Save"}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AddCustomKeyDialog({
  open,
  onClose,
  onSave,
  existingNames,
}: {
  open: boolean;
  onClose: () => void;
  onSave: (name: string, value: string) => Promise<void>;
  existingNames: Set<string>;
}) {
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);
  const trimmed = name.trim().toUpperCase();
  const validName = /^[A-Z][A-Z0-9_]{1,63}$/.test(trimmed);
  const duplicate = existingNames.has(trimmed);

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) {
          setName("");
          setValue("");
          onClose();
        }
      }}
    >
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Add custom API key</DialogTitle>
          <DialogDescription>
            Store any secret and read it in server code via <code>getApiKey("NAME")</code>. Use
            uppercase env-style names.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-[0.15em] text-muted-foreground">
              Name
            </span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value.toUpperCase())}
              placeholder="STRIPE_SECRET"
              className="w-full border border-border bg-white px-3 py-2 text-sm font-mono focus:border-foreground focus:outline-none"
            />
            {trimmed && !validName && (
              <p className="mt-1 text-xs text-red-700">
                Uppercase letters, digits, underscore; must start with a letter.
              </p>
            )}
            {duplicate && (
              <p className="mt-1 text-xs text-red-700">A key with that name already exists.</p>
            )}
          </label>
          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-[0.15em] text-muted-foreground">
              Value
            </span>
            <input
              type="password"
              autoComplete="off"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="Paste value"
              className="w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none"
            />
          </label>
        </div>
        <DialogFooter className="flex-col gap-2 sm:flex-row">
          <button
            onClick={() => {
              setName("");
              setValue("");
              onClose();
            }}
            className="border border-border px-4 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
          >
            Cancel
          </button>
          <button
            disabled={!validName || duplicate || !value.trim() || saving}
            onClick={async () => {
              setSaving(true);
              try {
                await onSave(trimmed, value.trim());
                setName("");
                setValue("");
              } finally {
                setSaving(false);
              }
            }}
            className="border border-foreground bg-foreground px-4 py-2 text-xs uppercase tracking-[0.15em] text-background disabled:opacity-40"
          >
            {saving ? "Saving…" : "Save"}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
