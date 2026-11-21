/**
 * Admin → PWA. Full configuration surface for the installed app experience:
 * identity, icons, splash, theme, install prompts, notification branding,
 * offline page, manifest preview, and cache/publish controls. Every field
 * maps to a real runtime effect — no fake toggles.
 */
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader, AdminSection } from "@/components/patterns/admin";
import { PwaAdminTabs } from "@/components/pwa-admin-tabs";
import { EnterpriseImagePicker } from "@/components/enterprise-image-picker";
import {
  adminGetPwaSettings,
  adminUpdatePwaSettings,
  adminPublishPwa,
  adminVerifyPwaManifest,
  adminBroadcastPushNotification,
  adminBumpPwaCacheVersion,
  type PwaSettingsInput,
} from "@/lib/pwa.functions";

export const Route = createFileRoute("/_authenticated/admin/pwa")({
  head: () => ({
    meta: [
      { title: "PWA — ELENORM Admin" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: PwaAdminPage,
  errorComponent: ({ error, reset }) => (
    <AdminShell>
      <div className="mx-auto max-w-3xl px-6 py-10 text-sm">
        <p className="text-red-600">Failed to load PWA settings: {String(error)}</p>
        <button
          type="button"
          onClick={reset}
          className="mt-4 inline-flex items-center gap-2 border border-border px-3 py-2 text-xs uppercase tracking-widest hover:bg-neutral-50"
        >
          Retry
        </button>
      </div>
    </AdminShell>
  ),
  notFoundComponent: () => (
    <AdminShell>
      <div className="p-6 text-sm">Not found.</div>
    </AdminShell>
  ),
});

const DEFAULTS: PwaSettingsInput = {
  app_name: "ELENORM",
  short_name: "ELENORM",
  description: "Premium minimalist men's apparel from Bangladesh.",
  lang: "en",
  version: "",
  category: "",
  icon_src_url: "",
  icon_192_url: "",
  icon_512_url: "",
  icon_maskable_url: "",
  apple_touch_url: "",
  notification_icon_url: "",
  notification_badge_url: "",
  favicon_url: "",
  splash_bg: "#000000",
  splash_logo_url: "",
  splash_text: "",
  splash_theme: "dark",
  theme_color: "#000000",
  background_color: "#ffffff",
  status_bar_color: "#000000",
  nav_bar_color: "#000000",
  theme_color_dark: "#000000",
  background_color_dark: "#000000",
  install_prompt_enabled: true,
  install_banner_enabled: true,
  prompt_after_first_visit: false,
  prompt_after_first_order: true,
  prompt_after_signin: false,
  prompt_after_notifications: false,
  notification_accent: "#000000",
  default_notification_title: "ELENORM",
  notification_sound_url: "",
  offline_logo_url: "",
  offline_message: "You appear to be offline. We'll reconnect the moment you're back.",
  offline_retry_label: "Try again",
  offline_illustration_url: "",
  offline_bg: "#ffffff",
  offline_fg: "#000000",
  display: "standalone",
  orientation: "portrait",
  start_url: "/",
  scope: "/",
};

function PwaAdminPage() {
  const qc = useQueryClient();
  const fetchFn = useServerFn(adminGetPwaSettings);
  const saveFn = useServerFn(adminUpdatePwaSettings);
  const publishFn = useServerFn(adminPublishPwa);
  const verifyFn = useServerFn(adminVerifyPwaManifest);
  const broadcastPushFn = useServerFn(adminBroadcastPushNotification);
  const bumpCacheVersionFn = useServerFn(adminBumpPwaCacheVersion);

  const q = useQuery({
    queryKey: ["admin-pwa-settings"],
    queryFn: () => fetchFn(),
  });

  const [form, setForm] = useState<PwaSettingsInput>(DEFAULTS);
  const [saving, setSaving] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [report, setReport] = useState<any>(null);
  const [publishedAt, setPublishedAt] = useState<string | null>(null);
  const [bumpingVersion, setBumpingVersion] = useState(false);
  const [broadcasting, setBroadcasting] = useState(false);
  const [pushTitle, setPushTitle] = useState("");
  const [pushBody, setPushBody] = useState("");
  const [pushUrl, setPushUrl] = useState("/");
  const [pushTarget, setPushTarget] = useState<"all" | "customers" | "admins">("all");

  useEffect(() => {
    if (!q.data) return;
    const merged = { ...DEFAULTS } as PwaSettingsInput;
    for (const key of Object.keys(DEFAULTS) as (keyof PwaSettingsInput)[]) {
      const v = (q.data as any)[key];
      if (v !== null && v !== undefined) (merged as any)[key] = v;
    }
    setForm(merged);
    setPublishedAt((q.data as any).last_published_at ?? null);
  }, [q.data]);

  function set<K extends keyof PwaSettingsInput>(key: K, value: PwaSettingsInput[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function save(): Promise<boolean> {
    setSaving(true);
    try {
      const payload: PwaSettingsInput = { ...form };
      await saveFn({ data: payload });
      toast.success("PWA settings saved");
      await qc.invalidateQueries({ queryKey: ["admin-pwa-settings"] });
      await qc.invalidateQueries({ queryKey: ["pwa-settings"] });
      return true;
    } catch (e: any) {
      toast.error(e?.message ?? "Failed to save");
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function publish() {
    try {
      const ok = await save();
      if (!ok) return;
      const origin = typeof window !== "undefined" ? window.location.origin : undefined;
      const r: any = await publishFn({ data: { origin } });
      setReport(r?.verification ?? null);
      if (r?.rolled_back) {
        toast.error("Publish rolled back — manifest verification failed. See report below.");
      } else {
        setPublishedAt(r.published_at);
        await qc.invalidateQueries({ queryKey: ["pwa-settings-public"] });
        await qc.invalidateQueries({ queryKey: ["pwa-settings"] });
        if (typeof navigator !== "undefined" && navigator.serviceWorker?.controller) {
          navigator.serviceWorker.controller.postMessage({ type: "ELENORM_PWA_REFRESH" });
        }
        toast.success("Published — manifest verified end-to-end");
      }
    } catch (e: any) {
      toast.error(e?.message ?? "Failed to publish");
    }
  }


  async function runVerify() {
    setVerifying(true);
    try {
      const origin = typeof window !== "undefined" ? window.location.origin : "";
      const r = await verifyFn({ data: { origin } });
      setReport(r);
      if ((r as any).ok) toast.success("Manifest verified — all icons reachable");
      else toast.error("Manifest has issues — see report below");
    } catch (e: any) {
      toast.error(e?.message ?? "Verification failed");
    } finally {
      setVerifying(false);
    }
  }


  async function clearCache() {
    if (typeof caches === "undefined") {
      toast.error("Cache API unavailable in this browser");
      return;
    }
    try {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
      if (navigator.serviceWorker?.controller) {
        navigator.serviceWorker.controller.postMessage({ type: "ELENORM_PWA_REFRESH" });
      }
      toast.success("Cached PWA assets cleared");
    } catch (e: any) {
      toast.error(e?.message ?? "Failed to clear cache");
    }
  }

  async function handleBumpCacheVersion() {
    setBumpingVersion(true);
    try {
      const res = await bumpCacheVersionFn();
      toast.success(`Service worker cache version bumped to ${res.version}`);
      await qc.invalidateQueries({ queryKey: ["admin-pwa-settings"] });
      await qc.invalidateQueries({ queryKey: ["pwa-settings"] });
      if (typeof navigator !== "undefined" && navigator.serviceWorker?.controller) {
        navigator.serviceWorker.controller.postMessage({ type: "ELENORM_PWA_REFRESH" });
      }
    } catch (e: any) {
      toast.error(e?.message ?? "Failed to bump cache version");
    } finally {
      setBumpingVersion(false);
    }
  }

  async function handleBroadcastPush(e: React.FormEvent) {
    e.preventDefault();
    if (!pushTitle.trim() || !pushBody.trim()) {
      toast.error("Please enter both title and body");
      return;
    }
    setBroadcasting(true);
    try {
      const res = await broadcastPushFn({
        data: {
          title: pushTitle.trim(),
          body: pushBody.trim(),
          url: pushUrl.trim() || "/",
          target: pushTarget,
        },
      });
      toast.success(`Push notification sent to ${res.sent} devices (${res.failed} failed, ${res.total} total)`);
      setPushTitle("");
      setPushBody("");
    } catch (e: any) {
      toast.error(e?.message ?? "Failed to broadcast push notification");
    } finally {
      setBroadcasting(false);
    }
  }

  const manifestPreview = useMemo(() => {
    const icons: any[] = [];
    if (form.icon_192_url)
      icons.push({ src: form.icon_192_url, sizes: "192x192", type: "image/png", purpose: "any" });
    if (form.icon_512_url)
      icons.push({ src: form.icon_512_url, sizes: "512x512", type: "image/png", purpose: "any" });
    if (form.icon_maskable_url)
      icons.push({
        src: form.icon_maskable_url,
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      });
    if (form.apple_touch_url)
      icons.push({ src: form.apple_touch_url, sizes: "180x180", type: "image/png" });
    return {
      name: form.app_name,
      short_name: form.short_name,
      description: form.description,
      lang: form.lang,
      start_url: form.start_url,
      scope: form.scope,
      display: form.display,
      orientation: form.orientation,
      background_color: form.background_color,
      theme_color: form.theme_color,
      categories: form.category ? [form.category] : undefined,
      icons,
    };
  }, [form]);

  if (q.isLoading) {
    return (
      <AdminShell>
        <p className="p-8 text-sm text-muted-foreground">Loading PWA settings…</p>
      </AdminShell>
    );
  }
  if (q.error) {
    return (
      <AdminShell>
        <p className="p-8 text-sm text-destructive">{(q.error as Error).message}</p>
      </AdminShell>
    );
  }

  return (
    <AdminShell>
      <div className="mx-auto w-full max-w-5xl space-y-8 p-4 sm:p-6">
        <AdminPageHeader
          eyebrow="System"
          title="Progressive Web App (PWA)"
          description="Configure how ELENORM installs on customer devices — identity, icons, splash, theme, install prompts, notification branding, and offline page. Changes take effect after publishing."
          actions={
            <>
              <button
                type="button"
                onClick={save}
                disabled={saving}
                className="btn-elenorm-outline"
              >
                {saving ? "Saving…" : "Save"}
              </button>
              <button type="button" onClick={publish} className="btn-elenorm">
                Save & Publish
              </button>
            </>
          }
        />
        <PwaAdminTabs />


        {publishedAt && (
          <p className="text-xs text-muted-foreground">
            Last published {new Date(publishedAt).toLocaleString()}
          </p>
        )}

        {/* ------- App Identity ------- */}
        <AdminSection title="App Identity">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="App Name (shown under installed app icon)">
              <input
                className="admin-input"
                value={form.app_name}
                onChange={(e) => set("app_name", e.target.value)}
              />
            </Field>
            <Field label="Short Name (max ~12 chars)">
              <input
                className="admin-input"
                value={form.short_name}
                onChange={(e) => set("short_name", e.target.value)}
              />
            </Field>
            <Field label="Description" span={2}>
              <textarea
                className="admin-input min-h-[80px]"
                value={form.description}
                onChange={(e) => set("description", e.target.value)}
              />
            </Field>
            <Field label="Language">
              <input
                className="admin-input"
                value={form.lang}
                onChange={(e) => set("lang", e.target.value)}
                placeholder="en"
              />
            </Field>
            <Field label="Version (optional)">
              <input
                className="admin-input"
                value={form.version ?? ""}
                onChange={(e) => set("version", e.target.value)}
              />
            </Field>
            <Field label="Category (optional)">
              <input
                className="admin-input"
                value={form.category ?? ""}
                onChange={(e) => set("category", e.target.value)}
                placeholder="shopping"
              />
            </Field>
          </div>
        </AdminSection>

        {/* ------- Icons ------- */}
        <AdminSection
          title="App Icons"
          description="Upload PNGs at the required sizes. Icons are referenced from the manifest and installed app icon. Store URLs (R2) — the database keeps only metadata."
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <IconField
              label="Main Source (≥ 512×512, used as fallback)"
              value={form.icon_src_url ?? ""}
              onChange={(v) => set("icon_src_url", v)}
              area="settings"
              keyPrefix="pwa/icons"
            />
            <IconField
              label="192×192 icon"
              value={form.icon_192_url ?? ""}
              onChange={(v) => set("icon_192_url", v)}
              area="settings"
              keyPrefix="pwa/icons"
            />
            <IconField
              label="512×512 icon"
              value={form.icon_512_url ?? ""}
              onChange={(v) => set("icon_512_url", v)}
              area="settings"
              keyPrefix="pwa/icons"
            />
            <IconField
              label="Maskable icon (512×512, safe-zone padding)"
              value={form.icon_maskable_url ?? ""}
              onChange={(v) => set("icon_maskable_url", v)}
              area="settings"
              keyPrefix="pwa/icons"
            />
            <IconField
              label="Apple Touch Icon (180×180)"
              value={form.apple_touch_url ?? ""}
              onChange={(v) => set("apple_touch_url", v)}
              area="settings"
              keyPrefix="pwa/icons"
            />
            <IconField
              label="Favicon"
              value={form.favicon_url ?? ""}
              onChange={(v) => set("favicon_url", v)}
              area="settings"
              keyPrefix="pwa/icons"
            />
          </div>
        </AdminSection>

        {/* ------- Splash ------- */}
        <AdminSection
          title="Splash Screen"
          description="Shown while the installed app boots. iOS uses the apple-touch-icon + background_color; Android uses the manifest icons + theme."
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <ColorField
              label="Splash background"
              value={form.splash_bg}
              onChange={(v) => set("splash_bg", v)}
            />
            <Field label="Splash theme">
              <select
                className="admin-input"
                value={form.splash_theme}
                onChange={(e) => set("splash_theme", e.target.value as "light" | "dark")}
              >
                <option value="dark">Dark</option>
                <option value="light">Light</option>
              </select>
            </Field>
            <IconField
              label="Splash logo"
              value={form.splash_logo_url ?? ""}
              onChange={(v) => set("splash_logo_url", v)}
              area="settings"
              keyPrefix="pwa/splash"
            />
            <Field label="Splash text (optional)">
              <input
                className="admin-input"
                value={form.splash_text ?? ""}
                onChange={(e) => set("splash_text", e.target.value)}
              />
            </Field>
          </div>
        </AdminSection>

        {/* ------- Theme ------- */}
        <AdminSection
          title="Theme & Browser Chrome"
          description="iOS Safari ignores theme_color in standalone mode; Android + desktop honor it."
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <ColorField
              label="Theme color"
              value={form.theme_color}
              onChange={(v) => set("theme_color", v)}
            />
            <ColorField
              label="Background color"
              value={form.background_color}
              onChange={(v) => set("background_color", v)}
            />
            <ColorField
              label="Status bar color"
              value={form.status_bar_color}
              onChange={(v) => set("status_bar_color", v)}
            />
            <ColorField
              label="Navigation bar color"
              value={form.nav_bar_color}
              onChange={(v) => set("nav_bar_color", v)}
            />
            <ColorField
              label="Theme color (dark)"
              value={form.theme_color_dark}
              onChange={(v) => set("theme_color_dark", v)}
            />
            <ColorField
              label="Background color (dark)"
              value={form.background_color_dark}
              onChange={(v) => set("background_color_dark", v)}
            />
            <Field label="Display mode">
              <select
                className="admin-input"
                value={form.display}
                onChange={(e) => set("display", e.target.value as any)}
              >
                <option value="standalone">Standalone</option>
                <option value="minimal-ui">Minimal UI</option>
                <option value="fullscreen">Fullscreen</option>
                <option value="browser">Browser</option>
              </select>
            </Field>
            <Field label="Orientation">
              <select
                className="admin-input"
                value={form.orientation}
                onChange={(e) => set("orientation", e.target.value as any)}
              >
                <option value="portrait">Portrait</option>
                <option value="landscape">Landscape</option>
                <option value="any">Any</option>
              </select>
            </Field>
            <Field label="Start URL">
              <input
                className="admin-input"
                value={form.start_url}
                onChange={(e) => set("start_url", e.target.value)}
              />
            </Field>
            <Field label="Scope">
              <input
                className="admin-input"
                value={form.scope}
                onChange={(e) => set("scope", e.target.value)}
              />
            </Field>
          </div>
        </AdminSection>

        {/* ------- Install ------- */}
        <AdminSection title="Installation Prompts">
          <div className="grid gap-3">
            <Toggle
              label="Enable install prompt"
              value={form.install_prompt_enabled}
              onChange={(v) => set("install_prompt_enabled", v)}
            />
            <Toggle
              label='Show "Add to Home Screen" banner'
              value={form.install_banner_enabled}
              onChange={(v) => set("install_banner_enabled", v)}
            />
            <Toggle
              label="Auto-prompt after first visit"
              value={form.prompt_after_first_visit}
              onChange={(v) => set("prompt_after_first_visit", v)}
            />
            <Toggle
              label="Auto-prompt after first order"
              value={form.prompt_after_first_order}
              onChange={(v) => set("prompt_after_first_order", v)}
            />
            <Toggle
              label="Auto-prompt after customer signs in"
              value={form.prompt_after_signin}
              onChange={(v) => set("prompt_after_signin", v)}
            />
            <Toggle
              label="Auto-prompt after enabling notifications"
              value={form.prompt_after_notifications}
              onChange={(v) => set("prompt_after_notifications", v)}
            />
          </div>
        </AdminSection>

        {/* ------- Notifications ------- */}
        <AdminSection title="Notification Branding">
          <div className="grid gap-4 sm:grid-cols-2">
            <IconField
              label="Notification icon (monochrome recommended)"
              value={form.notification_icon_url ?? ""}
              onChange={(v) => set("notification_icon_url", v)}
              area="settings"
              keyPrefix="pwa/notifications"
            />
            <IconField
              label="Notification badge (small, monochrome)"
              value={form.notification_badge_url ?? ""}
              onChange={(v) => set("notification_badge_url", v)}
              area="settings"
              keyPrefix="pwa/notifications"
            />
            <ColorField
              label="Notification accent color"
              value={form.notification_accent}
              onChange={(v) => set("notification_accent", v)}
            />
            <Field label="Default notification title">
              <input
                className="admin-input"
                value={form.default_notification_title}
                onChange={(e) => set("default_notification_title", e.target.value)}
              />
            </Field>
            <Field label="Notification sound URL (Android only, where supported)" span={2}>
              <input
                className="admin-input"
                value={form.notification_sound_url ?? ""}
                onChange={(e) => set("notification_sound_url", e.target.value)}
                placeholder="https://…/notify.mp3"
              />
            </Field>
          </div>
        </AdminSection>

        {/* ------- Offline ------- */}
        <AdminSection
          title="Offline Experience"
          description="Rendered at /offline when the service worker serves the offline fallback."
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <IconField
              label="Offline logo"
              value={form.offline_logo_url ?? ""}
              onChange={(v) => set("offline_logo_url", v)}
              area="settings"
              keyPrefix="pwa/offline"
            />
            <IconField
              label="Offline illustration"
              value={form.offline_illustration_url ?? ""}
              onChange={(v) => set("offline_illustration_url", v)}
              area="settings"
              keyPrefix="pwa/offline"
            />
            <Field label="Offline message" span={2}>
              <textarea
                className="admin-input min-h-[80px]"
                value={form.offline_message}
                onChange={(e) => set("offline_message", e.target.value)}
              />
            </Field>
            <Field label="Retry button label">
              <input
                className="admin-input"
                value={form.offline_retry_label}
                onChange={(e) => set("offline_retry_label", e.target.value)}
              />
            </Field>
            <ColorField
              label="Offline background"
              value={form.offline_bg}
              onChange={(v) => set("offline_bg", v)}
            />
            <ColorField
              label="Offline foreground"
              value={form.offline_fg}
              onChange={(v) => set("offline_fg", v)}
            />
          </div>
          <div className="mt-4">
            <a
              href="/offline"
              target="_blank"
              rel="noreferrer"
              className="text-xs uppercase tracking-[0.2em] underline-offset-4 hover:underline"
            >
              Preview offline page →
            </a>
          </div>
        </AdminSection>

        {/* ------- Manifest Preview ------- */}
        <AdminSection
          title="Manifest Preview"
          description="This is the exact JSON served at /manifest.webmanifest after publishing."
          actions={
            <a
              href="/manifest.webmanifest"

              target="_blank"
              rel="noreferrer"
              className="text-xs uppercase tracking-[0.2em] underline-offset-4 hover:underline"
            >
              Open live manifest →
            </a>
          }
        >
          <pre className="max-h-[420px] overflow-auto border border-border bg-neutral-50 p-4 text-xs">
            {JSON.stringify(manifestPreview, null, 2)}
          </pre>
        </AdminSection>

        {/* ------- Cache & Publish ------- */}
        <AdminSection title="Cache & Publish">
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={save} className="btn-elenorm-outline" disabled={saving}>
              {saving ? "Saving…" : "Save changes"}
            </button>
            <button type="button" onClick={publish} className="btn-elenorm">
              Save & publish
            </button>
            <button
              type="button"
              onClick={runVerify}
              className="btn-elenorm-outline"
              disabled={verifying}
            >
              {verifying ? "Verifying…" : "Verify manifest"}
            </button>
            <button type="button" onClick={clearCache} className="btn-elenorm-outline">
              Clear cached PWA assets
            </button>
            <button
              type="button"
              onClick={handleBumpCacheVersion}
              className="btn-elenorm-outline"
              disabled={bumpingVersion}
            >
              {bumpingVersion ? "Bumping version…" : "Bump cache version"}
            </button>
            {publishedAt && (
              <span className="text-xs text-muted-foreground">
                Last published {new Date(publishedAt).toLocaleString()}
              </span>
            )}
          </div>
          <div className="mt-4 border border-border bg-neutral-50 p-4 text-xs leading-relaxed text-muted-foreground">
            <strong className="text-foreground">Rollout behaviour:</strong> new installs always
            receive the latest icons and metadata. Existing Android installations generally update
            after the browser re-fetches the manifest (timing is decided by the OS, not by us).
            Existing iOS Home Screen installations do not refresh their icon or app name — Apple
            caches those at install time; the user must remove the app and add it again to see
            changes.
          </div>
          {report && <VerificationReport report={report} />}
        </AdminSection>

        {/* ------- Web Push Notification Broadcast Console ------- */}
        <AdminSection
          title="Web Push Notification Broadcast Console"
          description="Broadcast real-time web push notifications to subscribed customers and staff admin devices using the Web Push Protocol."
        >
          <form onSubmit={handleBroadcastPush} className="grid max-w-2xl gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Recipient Audience">
                <select
                  className="admin-input"
                  value={pushTarget}
                  onChange={(e) => setPushTarget(e.target.value as any)}
                  disabled={broadcasting}
                >
                  <option value="all">All Subscribers (Customers & Staff)</option>
                  <option value="customers">Customers Only</option>
                  <option value="admins">Staff Admins Only</option>
                </select>
              </Field>
              <Field label="Target Click URL">
                <input
                  className="admin-input"
                  value={pushUrl}
                  onChange={(e) => setPushUrl(e.target.value)}
                  placeholder="/"
                  disabled={broadcasting}
                />
              </Field>
            </div>
            <Field label="Notification Title">
              <input
                className="admin-input"
                value={pushTitle}
                onChange={(e) => setPushTitle(e.target.value)}
                placeholder="e.g. New Seasonal Drop Available"
                required
                disabled={broadcasting}
              />
            </Field>
            <Field label="Message Body">
              <textarea
                className="admin-input min-h-[80px]"
                value={pushBody}
                onChange={(e) => setPushBody(e.target.value)}
                placeholder="e.g. Explore our latest minimalist drop online now. Limited quantities."
                required
                disabled={broadcasting}
              />
            </Field>
            <div>
              <button
                type="submit"
                className="btn-elenorm inline-flex items-center gap-2"
                disabled={broadcasting}
              >
                {broadcasting ? (
                  <>
                    <span className="inline-block h-3 w-3 animate-spin border-2 border-white border-t-transparent" />
                    Broadcasting Push Notification…
                  </>
                ) : (
                  "Send Push Broadcast"
                )}
              </button>
            </div>
          </form>
        </AdminSection>
      </div>
    </AdminShell>
  );
}

function VerificationReport({ report }: { report: any }) {
  const errors: string[] = report?.errors ?? [];
  const warnings: string[] = report?.warnings ?? [];
  const checks: Array<{
    url: string;
    ok: boolean;
    status: number;
    contentType: string | null;
    note?: string;
  }> = report?.checks ?? [];
  return (
    <div className="mt-4 border border-border">
      <div
        className={`flex items-center justify-between border-b border-border px-4 py-2 text-xs uppercase tracking-[0.2em] ${
          report?.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-800"
        }`}
      >
        <span>Publish Verification — {report?.ok ? "Passed" : "Failed"}</span>
        <a
          href={report?.manifestUrl}
          target="_blank"
          rel="noreferrer"
          className="underline-offset-4 hover:underline"
        >
          Open manifest →
        </a>
      </div>
      <div className="grid gap-3 p-4 text-xs">
        {errors.length > 0 && (
          <div>
            <div className="mb-1 font-semibold text-red-800">Errors</div>
            <ul className="list-disc space-y-1 pl-5">
              {errors.map((e, i) => (
                <li key={i}>{e}</li>
              ))}
            </ul>
          </div>
        )}
        {warnings.length > 0 && (
          <div>
            <div className="mb-1 font-semibold text-amber-800">Warnings</div>
            <ul className="list-disc space-y-1 pl-5">
              {warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </div>
        )}
        {checks.length > 0 && (
          <div>
            <div className="mb-1 font-semibold">Icon probes</div>
            <ul className="space-y-1">
              {checks.map((c, i) => (
                <li key={i} className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex h-2 w-2 shrink-0 ${
                      c.ok ? "bg-emerald-600" : "bg-red-600"
                    }`}
                    aria-hidden
                  />
                  <span className="font-mono">{c.status || "ERR"}</span>
                  <span className="text-muted-foreground">{c.contentType ?? "no ct"}</span>
                  <a
                    href={c.url}
                    target="_blank"
                    rel="noreferrer"
                    className="truncate underline-offset-4 hover:underline"
                  >
                    {c.url}
                  </a>
                  {c.note && <span className="text-red-700">— {c.note}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

/* ---------- Small local widgets ---------- */

function Field({
  label,
  children,
  span,
}: {
  label: string;
  children: React.ReactNode;
  span?: 1 | 2;
}) {
  return (
    <label className={`flex flex-col gap-2 ${span === 2 ? "sm:col-span-2" : ""}`}>
      <span className="text-xs uppercase tracking-[0.18em] text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

function ColorField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <Field label={label}>
      <div className="flex items-center gap-2">
        <input
          type="color"
          value={/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(value) ? value : "#000000"}
          onChange={(e) => onChange(e.target.value)}
          className="h-10 w-14 border border-border bg-transparent"
          aria-label={`${label} picker`}
        />
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="admin-input flex-1"
          placeholder="#000000"
        />
      </div>
    </Field>
  );
}

function IconField(props: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  area: string;
  keyPrefix: string;
}) {
  return (
    <div>
      <EnterpriseImagePicker
        label={props.label}
        value={props.value}
        onChange={(v) => props.onChange(v)}
        area={props.area as any}
        keyPrefix={props.keyPrefix}
      />
    </div>
  );
}

function Toggle({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 border border-border bg-background px-4 py-3">
      <span className="text-sm">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={value}
        onClick={() => onChange(!value)}
        className={`relative inline-flex h-6 w-10 items-center border border-foreground transition-colors ${
          value ? "bg-foreground" : "bg-background"
        }`}
      >
        <span
          className={`absolute top-0.5 h-4 w-4 transition-transform ${
            value ? "translate-x-5 bg-background" : "translate-x-0.5 bg-foreground"
          }`}
        />
      </button>
    </label>
  );
}
