/**
 * Configure admin push notifications (new order alerts on your phone).
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute } from "@tanstack/react-router";
import { csvCell } from "@/lib/csv";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader, AdminEmptyState } from "@/components/patterns/admin";
import {
  Smartphone,
  Bell,
  RefreshCw,
  Download,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  MinusCircle,
  Search,
  ShieldCheck,
  Zap,
  ServerCrash,
  Monitor,
  Tablet,
  Trash2,
  BellRing,
  BellOff,
  Info,
  Send,
} from "lucide-react";
import {
  getVapidPublicKey,
  saveAdminPushSubscription,
  deleteAdminPushSubscription,
  listAdminPushSubscriptions,
  sendTestPush,
} from "@/lib/push.functions";
import {
  listMyNotificationPrefs,
  updateNotificationPref,
  listNotificationsLog,
} from "@/lib/notifications.functions";

export const Route = createFileRoute("/_authenticated/admin/notifications")({
  head: () => ({
    meta: [{ title: "Notifications — Admin | ELENORM" }, { name: "robots", content: "noindex" }],
  }),
  component: NotificationsPage,
  errorComponent: adminErrorComponent("notifications"),
  notFoundComponent: AdminNotFound,
});

type Category = "access" | "business" | "system";

const CATEGORY_META: Record<
  Category,
  { label: string; desc: string; icon: any; accent: string }
> = {
  access: {
    label: "Access & security",
    desc: "Admin sign-ins, staff role changes, access requests, credential changes, failed sign-in bursts.",
    icon: ShieldCheck,
    accent: "text-amber-700",
  },
  business: {
    label: "Business events",
    desc: "New orders, cancellations, refunds, manual discounts, low-stock alerts, product edits.",
    icon: Zap,
    accent: "text-emerald-700",
  },
  system: {
    label: "System & errors",
    desc: "Critical and error-level events, AI provider failures, and other system alerts.",
    icon: ServerCrash,
    accent: "text-sky-700",
  },
};

/** Parse a User-Agent string into a compact { browser, os, device, icon } summary. */
function parseUserAgent(ua: string | null | undefined) {
  const s = ua ?? "";
  const isTablet = /iPad|Tablet/i.test(s);
  const isMobile = /Mobi|Android|iPhone|iPod/i.test(s) && !isTablet;
  const os = /Windows NT/i.test(s)
    ? "Windows"
    : /Mac OS X/i.test(s) && !/iPhone|iPad/i.test(s)
      ? "macOS"
      : /Android/i.test(s)
        ? "Android"
        : /iPhone|iPad|iPod/i.test(s)
          ? "iOS"
          : /Linux/i.test(s)
            ? "Linux"
            : "Unknown OS";
  const browser = /Edg\//i.test(s)
    ? "Edge"
    : /OPR\/|Opera/i.test(s)
      ? "Opera"
      : /Chrome\//i.test(s) && !/Chromium/i.test(s)
        ? "Chrome"
        : /Firefox\//i.test(s)
          ? "Firefox"
          : /Safari\//i.test(s)
            ? "Safari"
            : "Browser";
  return {
    browser,
    os,
    device: isMobile ? "mobile" : isTablet ? "tablet" : "desktop",
    icon: isMobile ? Smartphone : isTablet ? Tablet : Monitor,
  };
}

function relativeTime(iso: string | null | undefined) {
  if (!iso) return "never";
  const then = new Date(iso).getTime();
  const now = Date.now();
  const diff = Math.max(0, now - then);
  const s = Math.floor(diff / 1000);
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d}d ago`;
  return new Date(iso).toLocaleDateString();
}

function urlBase64ToUint8Array(base64String: string) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const b64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b64);
  const arr = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; ++i) arr[i] = raw.charCodeAt(i);
  return arr;
}

type LogStatus = "delivered" | "partial" | "failed" | "skipped";

function statusOf(row: any): LogStatus {
  if (row.skipped) return "skipped";
  if (row.delivered_count > 0 && row.failed_count === 0) return "delivered";
  if (row.delivered_count > 0 && row.failed_count > 0) return "partial";
  return "failed";
}

const CATEGORY_TONE: Record<Category, string> = {
  access: "bg-amber-50 text-amber-800 border-amber-200",
  business: "bg-emerald-50 text-emerald-800 border-emerald-200",
  system: "bg-sky-50 text-sky-800 border-sky-200",
};

function CategoryBadge({ category }: { category: Category }) {
  return (
    <span
      className={`inline-flex items-center border px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.14em] ${CATEGORY_TONE[category] ?? ""}`}
    >
      {category}
    </span>
  );
}

const STATUS_TONE: Record<LogStatus, string> = {
  delivered: "bg-emerald-50 text-emerald-800 border-emerald-200",
  partial: "bg-amber-50 text-amber-800 border-amber-200",
  failed: "bg-red-50 text-red-800 border-red-200",
  skipped: "bg-neutral-100 text-muted-foreground border-border",
};

function StatusBadge({ status }: { status: LogStatus }) {
  const Icon =
    status === "delivered"
      ? CheckCircle2
      : status === "partial"
        ? AlertTriangle
        : status === "failed"
          ? XCircle
          : MinusCircle;
  return (
    <span
      className={`inline-flex items-center gap-1 border px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.14em] ${STATUS_TONE[status]}`}
    >
      <Icon size={10} />
      {status}
    </span>
  );
}

function exportCsv(rows: any[]) {
  if (!rows.length) return;
  const headers = [
    "created_at",
    "category",
    "event_type",
    "title",
    "body",
    "url",
    "target_user_id",
    "delivered_count",
    "failed_count",
    "skipped",
    "status",
    "meta",
  ];
  const escape = csvCell;
  const lines = [headers.join(",")];
  for (const r of rows) {
    lines.push(
      [
        r.created_at,
        r.category,
        r.event_type,
        r.title,
        r.body,
        r.url ?? "",
        r.target_user_id ?? "",
        r.delivered_count,
        r.failed_count,
        r.skipped,
        statusOf(r),
        r.meta ?? {},
      ]
        .map(escape)
        .join(","),
    );
  }
  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `notifications-audit-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function NotificationsPage() {
  const getKey = useServerFn(getVapidPublicKey);
  const save = useServerFn(saveAdminPushSubscription);
  const del = useServerFn(deleteAdminPushSubscription);
  const list = useServerFn(listAdminPushSubscriptions);
  const test = useServerFn(sendTestPush);
  const getPrefs = useServerFn(listMyNotificationPrefs);
  const setPref = useServerFn(updateNotificationPref);
  const getLog = useServerFn(listNotificationsLog);
  const qc = useQueryClient();

  const { data: keyData } = useQuery({ queryKey: ["vapid-pub"], queryFn: () => getKey() });
  const { data: subs } = useQuery({ queryKey: ["admin-push-subs"], queryFn: () => list() });
  const { data: prefs } = useQuery({ queryKey: ["admin-notif-prefs"], queryFn: () => getPrefs() });
  const [tab, setTab] = useState<"settings" | "log">("settings");
  const [logCategory, setLogCategory] = useState<"" | Category>("");
  const [logEventType, setLogEventType] = useState<string>("");
  const [logStatus, setLogStatus] = useState<"" | "delivered" | "partial" | "failed" | "skipped">(
    "",
  );
  const [logSince, setLogSince] = useState<number>(24);
  const [logSearch, setLogSearch] = useState<string>("");
  const [debouncedSearch, setDebouncedSearch] = useState<string>("");
  const [logLimit, setLogLimit] = useState<number>(100);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [autoRefresh, setAutoRefresh] = useState<boolean>(true);

  useEffect(() => {
    const id = window.setTimeout(() => setDebouncedSearch(logSearch.trim()), 300);
    return () => window.clearTimeout(id);
  }, [logSearch]);

  const {
    data: logData,
    isFetching: logFetching,
    refetch: refetchLog,
  } = useQuery({
    queryKey: [
      "admin-notif-log",
      logCategory,
      logEventType,
      logStatus,
      logSince,
      debouncedSearch,
      logLimit,
    ],
    queryFn: () =>
      getLog({
        data: {
          ...(logCategory ? { category: logCategory } : {}),
          ...(logEventType ? { event_type: logEventType } : {}),
          ...(logStatus ? { status: logStatus } : {}),
          ...(logSince ? { since_hours: logSince } : {}),
          ...(debouncedSearch ? { search: debouncedSearch } : {}),
          limit: logLimit,
        },
      }),
    enabled: tab === "log",
    refetchInterval: tab === "log" && autoRefresh ? 30_000 : false,
  });

  const logRows: any[] = (logData as any)?.rows ?? [];
  const logStats = (logData as any)?.stats ?? {
    total: 0,
    delivered: 0,
    partial: 0,
    failed: 0,
    skipped: 0,
    sent_devices: 0,
    failed_devices: 0,
  };
  const eventTypes: { event_type: string; count: number }[] =
    (logData as any)?.event_types ?? [];
  const logTotal: number = (logData as any)?.total ?? 0;


  const [supported, setSupported] = useState<boolean | null>(null);
  const [permission, setPermission] = useState<NotificationPermission | null>(null);
  const [subscribed, setSubscribed] = useState<boolean>(false);
  const [currentEndpoint, setCurrentEndpoint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const ok = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    setSupported(ok);
    if (ok) {
      setPermission(Notification.permission);
      navigator.serviceWorker.ready.then(async (reg) => {
        if (!reg) return;
        const sub = await reg.pushManager.getSubscription().catch(() => null);
        setSubscribed(!!sub);
        setCurrentEndpoint(sub?.endpoint ?? null);
      });
    }
  }, []);

  async function enable() {
    if (!keyData?.key) return toast.error("VAPID key not configured on server.");
    setBusy(true);
    try {
      const perm = await Notification.requestPermission();
      setPermission(perm);
      if (perm !== "granted") throw new Error("Permission denied");

      if (!("serviceWorker" in navigator)) {
        throw new Error("Service workers not supported on this browser.");
      }

      // Ensure admin service worker (or fallback root worker) is registered
      let reg = await navigator.serviceWorker.getRegistration("/admin");
      if (!reg) reg = await navigator.serviceWorker.getRegistration();
      if (!reg) {
        reg = await navigator.serviceWorker.register("/admin-sw.js", { scope: "/admin" });
      }

      // CRITICAL: Must wait for the worker to be fully activated and ready before subscribing
      const readyReg = await navigator.serviceWorker.ready;
      const targetReg = reg || readyReg;

      // Clean up any stale subscription (e.g. from a previous VAPID key pair or old origin registration)
      // Browsers reject subscribe() with a "push service error" if a subscription under a different key already exists
      const existing = await targetReg.pushManager.getSubscription().catch(() => null);
      if (existing) {
        try {
          await existing.unsubscribe();
        } catch (unsubErr) {
          console.warn("[push] Could not unsubscribe existing push subscription:", unsubErr);
        }
      }

      const keyBytes = urlBase64ToUint8Array(keyData.key);
      const sub = await targetReg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: keyBytes.buffer as ArrayBuffer,
      });

      const raw = sub.toJSON() as any;
      if (!raw?.keys?.p256dh || !raw?.keys?.auth) {
        throw new Error("Browser returned an invalid push subscription object.");
      }

      await save({
        data: {
          endpoint: raw.endpoint,
          p256dh: raw.keys.p256dh,
          auth: raw.keys.auth,
          user_agent: navigator.userAgent.slice(0, 400),
        },
      });
      setSubscribed(true);
      setCurrentEndpoint(raw.endpoint);
      toast.success("Notifications enabled on this device");
      qc.invalidateQueries({ queryKey: ["admin-push-subs"] });
    } catch (e: any) {
      console.error("[admin-push] enable failed:", e);
      const msg = e?.message ?? "Failed to enable";
      if (msg.toLowerCase().includes("push service error")) {
        toast.error("Push service error: If using Brave, enable 'Google services for push messaging' in brave://settings/privacy. On Edge/Chrome, check network/VPN access to push services.", {
          duration: 8000,
        });
      } else {
        toast.error(msg);
      }
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    try {
      const reg =
        (await navigator.serviceWorker.getRegistration("/admin")) ??
        (await navigator.serviceWorker.getRegistration()) ??
        (await navigator.serviceWorker.ready);
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await del({ data: { endpoint: sub.endpoint } });
        await sub.unsubscribe();
      }
      setSubscribed(false);
      setCurrentEndpoint(null);
      toast.success("Notifications disabled on this device");
      qc.invalidateQueries({ queryKey: ["admin-push-subs"] });
    } catch (e: any) {
      toast.error(e.message ?? "Failed to disable");
    } finally {
      setBusy(false);
    }
  }

  const testMut = useMutation({
    mutationFn: () => test(),
    onSuccess: (r) => {
      toast.success(`Sent to ${r.sent} device(s), ${r.failed} failed`);
      qc.invalidateQueries({ queryKey: ["admin-notif-log"] });
    },
    onError: (e: any) => toast.error(e.message ?? "Test failed"),
  });

  const prefMut = useMutation({
    mutationFn: (input: { category: Category; enabled: boolean }) => setPref({ data: input }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin-notif-prefs"] }),
    onError: (e: any) => toast.error(e.message ?? "Failed to update"),
  });

  const revokeMut = useMutation({
    mutationFn: (endpoint: string) => del({ data: { endpoint } }),
    onSuccess: (_r, endpoint) => {
      toast.success("Device revoked");
      if (endpoint === currentEndpoint) {
        setSubscribed(false);
        setCurrentEndpoint(null);
      }
      qc.invalidateQueries({ queryKey: ["admin-push-subs"] });
    },
    onError: (e: any) => toast.error(e.message ?? "Failed to revoke"),
  });

  const subsList: any[] = subs ?? [];
  const enabledCategoryCount = prefs
    ? (["access", "business", "system"] as Category[]).filter((c) => prefs[c]).length
    : 3;
  const lastActivityIso = subsList
    .map((s) => s.last_used_at)
    .filter(Boolean)
    .sort()
    .pop() as string | undefined;
  const isIOS = typeof navigator !== "undefined" && /iPhone|iPad|iPod/i.test(navigator.userAgent);
  const isStandalone =
    typeof window !== "undefined" &&
    (window.matchMedia?.("(display-mode: standalone)")?.matches ||
      (navigator as any)?.standalone === true);

  return (
    <AdminShell>
      <AdminPageHeader
        className="mb-6"
        eyebrow="Alerts"
        title="Notifications"
        description="Real-time push alerts for orders, security events, and system errors — routed only to admin devices you explicitly enable."
      />

      <div className="mb-6 flex gap-1 border-b border-border">
        {(["settings", "log"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-4 py-2 text-xs uppercase tracking-[0.18em] ${
              tab === t
                ? "border-b-2 border-foreground -mb-px font-semibold"
                : "text-muted-foreground"
            }`}
          >
            {t === "settings" ? "Settings" : "Audit log"}
          </button>
        ))}
      </div>

      {tab === "settings" && (
        <div className="space-y-6">
          {/* Coverage KPI strip */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="border border-border bg-white p-3">
              <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                <Smartphone size={13} /> Devices enrolled
              </p>
              <p className="mt-1.5 text-2xl font-semibold tabular-nums">{subsList.length}</p>
              <p className="mt-0.5 text-[10px] text-muted-foreground">
                across all your browsers
              </p>
            </div>
            <div className="border border-border bg-white p-3">
              <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                <BellRing size={13} /> Categories on
              </p>
              <p className="mt-1.5 text-2xl font-semibold tabular-nums">
                {enabledCategoryCount}
                <span className="text-sm text-muted-foreground">/3</span>
              </p>
              <p className="mt-0.5 text-[10px] text-muted-foreground">
                access · business · system
              </p>
            </div>
            <div className="border border-border bg-white p-3">
              <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                {subscribed ? (
                  <CheckCircle2 size={13} className="text-emerald-700" />
                ) : (
                  <BellOff size={13} className="text-muted-foreground" />
                )}
                This device
              </p>
              <p
                className={`mt-1.5 text-sm font-semibold ${
                  subscribed ? "text-emerald-700" : "text-muted-foreground"
                }`}
              >
                {supported === false
                  ? "Unsupported"
                  : permission === "denied"
                    ? "Blocked"
                    : subscribed
                      ? "Enrolled"
                      : "Not enrolled"}
              </p>
              <p className="mt-0.5 text-[10px] text-muted-foreground">
                Permission {permission ?? "—"}
              </p>
            </div>
            <div className="border border-border bg-white p-3">
              <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                <Zap size={13} /> Last delivery
              </p>
              <p className="mt-1.5 text-sm font-semibold">{relativeTime(lastActivityIso)}</p>
              <p className="mt-0.5 text-[10px] text-muted-foreground">
                to any of your devices
              </p>
            </div>
          </div>

          {/* This device */}
          <section className="border border-border bg-white">
            <header className="flex items-center justify-between border-b border-border px-5 py-3">
              <div>
                <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">
                  This device
                </p>
                <p className="mt-0.5 text-sm font-medium">
                  Enable push on the browser you want to receive real-time alerts on.
                </p>
              </div>
              <span
                className={`inline-flex items-center gap-1 border px-2 py-1 text-[9px] font-semibold uppercase tracking-[0.14em] ${
                  subscribed
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : permission === "denied"
                      ? "border-red-200 bg-red-50 text-red-800"
                      : "border-border bg-neutral-50 text-muted-foreground"
                }`}
              >
                {supported === false
                  ? "unsupported"
                  : permission === "denied"
                    ? "blocked"
                    : subscribed
                      ? "enrolled"
                      : "not enrolled"}
              </span>
            </header>

            <div className="p-5">
              {supported === false && (
                <div className="flex items-start gap-2 border border-border bg-neutral-50 p-3 text-xs">
                  <Info size={14} className="mt-0.5 shrink-0 text-muted-foreground" />
                  <p>
                    This browser doesn't support the Web Push API. Try Chrome, Edge, Firefox, or
                    Safari on a supported device.
                  </p>
                </div>
              )}

              {supported && permission === "denied" && (
                <div className="flex items-start gap-2 border border-red-200 bg-red-50 p-3 text-xs text-red-900">
                  <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                  <div>
                    <p className="font-semibold">Notifications blocked in browser settings</p>
                    <p className="mt-0.5">
                      Click the padlock icon next to the URL, set Notifications to "Allow", then
                      reload this page.
                    </p>
                  </div>
                </div>
              )}

              {supported && isIOS && !isStandalone && (
                <div className="mb-3 flex items-start gap-2 border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  <Info size={14} className="mt-0.5 shrink-0" />
                  <p>
                    <span className="font-semibold">iOS requires "Add to Home Screen".</span>{" "}
                    Web push only works when this site is installed to your home screen. Open in
                    Safari, tap Share → Add to Home Screen, then open the installed app and enable
                    below.
                  </p>
                </div>
              )}

              {supported && (
                <div className="flex flex-wrap gap-3">
                  {!subscribed ? (
                    <button
                      onClick={enable}
                      disabled={busy || permission === "denied"}
                      className="btn-elenorm inline-flex items-center gap-2 disabled:opacity-50"
                    >
                      <BellRing size={14} />
                      {busy ? "Enabling…" : "Enable on this device"}
                    </button>
                  ) : (
                    <button
                      onClick={disable}
                      disabled={busy}
                      className="btn-elenorm-outline inline-flex items-center gap-2"
                    >
                      <BellOff size={14} />
                      {busy ? "Disabling…" : "Disable on this device"}
                    </button>
                  )}
                  <button
                    onClick={() => testMut.mutate()}
                    disabled={testMut.isPending || subsList.length === 0}
                    className="btn-elenorm-outline inline-flex items-center gap-2 disabled:opacity-50"
                    title={
                      subsList.length === 0
                        ? "Enroll at least one device first"
                        : "Send a test push to all your enrolled devices"
                    }
                  >
                    <Send size={14} />
                    {testMut.isPending ? "Sending…" : "Send test push"}
                  </button>
                </div>
              )}
            </div>
          </section>

          {/* Categories */}
          <section className="border border-border bg-white">
            <header className="flex items-center justify-between border-b border-border px-5 py-3">
              <div>
                <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">
                  Categories
                </p>
                <p className="mt-0.5 text-sm font-medium">
                  Choose which event categories notify you. Applies to every device you enroll.
                </p>
              </div>
              <div className="flex gap-1">
                <button
                  onClick={() =>
                    (["access", "business", "system"] as Category[]).forEach((c) =>
                      prefMut.mutate({ category: c, enabled: true }),
                    )
                  }
                  className="border border-border px-2 py-1 text-[10px] uppercase tracking-[0.14em] hover:bg-neutral-50"
                >
                  All on
                </button>
                <button
                  onClick={() =>
                    (["access", "business", "system"] as Category[]).forEach((c) =>
                      prefMut.mutate({ category: c, enabled: false }),
                    )
                  }
                  className="border border-border px-2 py-1 text-[10px] uppercase tracking-[0.14em] hover:bg-neutral-50"
                >
                  All off
                </button>
              </div>
            </header>
            <ul className="divide-y divide-border">
              {(Object.keys(CATEGORY_META) as Category[]).map((cat) => {
                const meta = CATEGORY_META[cat];
                const enabled = prefs ? prefs[cat] : true;
                const Icon = meta.icon;
                return (
                  <li
                    key={cat}
                    className="flex items-start justify-between gap-4 px-5 py-4"
                  >
                    <div className="flex min-w-0 gap-3">
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center border border-border bg-neutral-50 ${meta.accent}`}
                      >
                        <Icon size={16} />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-medium">{meta.label}</p>
                          <CategoryBadge category={cat} />
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">{meta.desc}</p>
                      </div>
                    </div>
                    <label
                      className="inline-flex shrink-0 cursor-pointer select-none items-center gap-2"
                      aria-label={`Toggle ${meta.label}`}
                    >
                      <input
                        type="checkbox"
                        checked={enabled}
                        onChange={(e) =>
                          prefMut.mutate({ category: cat, enabled: e.target.checked })
                        }
                        className="peer sr-only"
                      />
                      <span
                        aria-hidden
                        className="relative block h-5 w-9 border border-border bg-neutral-100 transition peer-checked:border-foreground peer-checked:bg-foreground"
                      >
                        <span className="absolute left-0.5 top-0.5 block h-3.5 w-3.5 bg-white transition peer-checked:translate-x-4" />
                      </span>
                      <span className="w-6 text-[10px] uppercase tracking-[0.14em]">
                        {enabled ? "On" : "Off"}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </section>

          {/* Devices */}
          <section className="border border-border bg-white">
            <header className="flex items-center justify-between border-b border-border px-5 py-3">
              <div>
                <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">
                  Registered devices
                </p>
                <p className="mt-0.5 text-sm font-medium">
                  {subsList.length} enrolled — each row can receive push independently.
                </p>
              </div>
            </header>
            <ul className="divide-y divide-border">
              {subsList.map((s: any) => {
                const info = parseUserAgent(s.user_agent);
                const Icon = info.icon;
                const isThis = s.endpoint && s.endpoint === currentEndpoint;
                const isRevoking =
                  revokeMut.isPending && revokeMut.variables === s.endpoint;
                return (
                  <li key={s.id} className="flex items-start gap-3 px-5 py-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center border border-border bg-neutral-50">
                      <Icon size={16} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-medium">
                          {info.browser} · {info.os}
                        </p>
                        <span className="border border-border px-1.5 py-0.5 text-[9px] uppercase tracking-[0.14em] text-muted-foreground">
                          {info.device}
                        </span>
                        {isThis && (
                          <span className="border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.14em] text-emerald-800">
                            This device
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        Enrolled {relativeTime(s.created_at)} · Last used{" "}
                        {relativeTime(s.last_used_at)}
                      </p>
                      <p
                        className="mt-0.5 truncate font-mono text-[10px] text-muted-foreground"
                        title={s.user_agent ?? ""}
                      >
                        {s.user_agent ?? "Unknown user agent"}
                      </p>
                    </div>
                    <button
                      onClick={() => {
                        if (
                          window.confirm(
                            isThis
                              ? "Revoke push on this device? You can re-enable it later."
                              : `Revoke push on ${info.browser} · ${info.os}? That device will stop receiving alerts.`,
                          )
                        ) {
                          revokeMut.mutate(s.endpoint);
                        }
                      }}
                      disabled={isRevoking}
                      className="inline-flex shrink-0 items-center gap-1 border border-border px-2 py-1 text-[10px] uppercase tracking-[0.14em] text-muted-foreground hover:border-red-300 hover:bg-red-50 hover:text-red-800 disabled:opacity-50"
                      aria-label="Revoke device"
                    >
                      <Trash2 size={11} />
                      {isRevoking ? "…" : "Revoke"}
                    </button>
                  </li>
                );
              })}
              {subsList.length === 0 && (
                <li className="px-5 py-4">
                  <AdminEmptyState
                    icon={<Smartphone size={26} strokeWidth={1.5} />}
                    title="No devices registered"
                    description="Enable push above on each device you want to receive alerts on."
                  />
                </li>
              )}
            </ul>
          </section>
        </div>
      )}


      {tab === "log" && (
        <div className="space-y-5">
          {/* KPI strip — last 24h */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {[
              { label: "Total (24h)", value: logStats.total, tone: "text-foreground" },
              {
                label: "Delivered",
                value: logStats.delivered,
                tone: "text-emerald-700",
                icon: <CheckCircle2 size={14} />,
              },
              {
                label: "Partial",
                value: logStats.partial,
                tone: "text-amber-700",
                icon: <AlertTriangle size={14} />,
              },
              {
                label: "Failed",
                value: logStats.failed,
                tone: "text-red-700",
                icon: <XCircle size={14} />,
              },
              {
                label: "Skipped / debounced",
                value: logStats.skipped,
                tone: "text-muted-foreground",
                icon: <MinusCircle size={14} />,
              },
            ].map((s) => (
              <div key={s.label} className="border border-border bg-white p-3">
                <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                  {s.icon}
                  {s.label}
                </p>
                <p className={`mt-1.5 text-2xl font-semibold tabular-nums ${s.tone}`}>{s.value}</p>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-muted-foreground">
            Devices reached: {logStats.sent_devices} sent · {logStats.failed_devices} failed
            {logStats.total > 0 &&
              ` · Delivery rate ${Math.round(
                ((logStats.delivered + logStats.partial) / logStats.total) * 100,
              )}%`}
          </p>

          {/* Filter bar */}
          <div className="border border-border bg-white p-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[200px] flex-1">
                <Search
                  size={13}
                  className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
                />
                <input
                  value={logSearch}
                  onChange={(e) => setLogSearch(e.target.value)}
                  placeholder="Search title, body, event…"
                  className="h-8 w-full border border-border bg-white pl-8 pr-2 text-xs"
                />
              </div>
              <select
                value={logCategory}
                onChange={(e) => setLogCategory(e.target.value as any)}
                className="h-8 border border-border bg-white px-2 text-[11px] uppercase tracking-[0.12em]"
              >
                <option value="">All categories</option>
                <option value="access">Access</option>
                <option value="business">Business</option>
                <option value="system">System</option>
              </select>
              <select
                value={logStatus}
                onChange={(e) => setLogStatus(e.target.value as any)}
                className="h-8 border border-border bg-white px-2 text-[11px] uppercase tracking-[0.12em]"
              >
                <option value="">Any status</option>
                <option value="delivered">Delivered</option>
                <option value="partial">Partial</option>
                <option value="failed">Failed</option>
                <option value="skipped">Skipped</option>
              </select>
              <select
                value={logEventType}
                onChange={(e) => setLogEventType(e.target.value)}
                className="h-8 max-w-[200px] border border-border bg-white px-2 text-[11px]"
              >
                <option value="">All events</option>
                {eventTypes.map((e) => (
                  <option key={e.event_type} value={e.event_type}>
                    {e.event_type} ({e.count})
                  </option>
                ))}
              </select>
              <select
                value={logSince}
                onChange={(e) => setLogSince(Number(e.target.value))}
                className="h-8 border border-border bg-white px-2 text-[11px] uppercase tracking-[0.12em]"
              >
                <option value={1}>Last hour</option>
                <option value={24}>Last 24h</option>
                <option value={24 * 7}>Last 7 days</option>
                <option value={24 * 30}>Last 30 days</option>
              </select>
              <button
                onClick={() => refetchLog()}
                className="btn-elenorm-outline inline-flex h-8 items-center gap-1.5 px-3 text-[11px] uppercase tracking-[0.12em]"
                aria-label="Refresh"
              >
                <RefreshCw size={12} className={logFetching ? "animate-spin" : ""} />
                Refresh
              </button>
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
                <input
                  type="checkbox"
                  checked={autoRefresh}
                  onChange={(e) => setAutoRefresh(e.target.checked)}
                  className="h-3.5 w-3.5"
                />
                Auto 30s
              </label>
              <button
                onClick={() => exportCsv(logRows)}
                disabled={logRows.length === 0}
                className="btn-elenorm-outline inline-flex h-8 items-center gap-1.5 px-3 text-[11px] uppercase tracking-[0.12em] disabled:opacity-50"
              >
                <Download size={12} />
                CSV
              </button>
              {(logCategory || logStatus || logEventType || debouncedSearch) && (
                <button
                  onClick={() => {
                    setLogCategory("");
                    setLogStatus("");
                    setLogEventType("");
                    setLogSearch("");
                  }}
                  className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground underline"
                >
                  Clear
                </button>
              )}
            </div>
            <p className="mt-2 text-[11px] text-muted-foreground">
              Showing {logRows.length} of {logTotal.toLocaleString()} matching notifications
            </p>
          </div>

          {/* Log list */}
          <div className="border border-border bg-white">
            <div className="hidden grid-cols-[130px_90px_1fr_120px_120px_24px] gap-3 border-b border-border bg-neutral-50 px-4 py-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground sm:grid">
              <div>Time</div>
              <div>Category</div>
              <div>Notification</div>
              <div>Target</div>
              <div className="text-right">Status</div>
              <div />
            </div>
            <ul className="divide-y divide-border">
              {logRows.map((row: any) => {
                const isOpen = expandedId === row.id;
                const status = statusOf(row);
                return (
                  <li key={row.id} className="text-xs">
                    <button
                      onClick={() => setExpandedId(isOpen ? null : row.id)}
                      className="grid w-full grid-cols-[1fr_24px] gap-3 px-4 py-3 text-left hover:bg-neutral-50 sm:grid-cols-[130px_90px_1fr_120px_120px_24px]"
                      aria-expanded={isOpen}
                    >
                      <div className="hidden text-muted-foreground sm:block">
                        {new Date(row.created_at).toLocaleString(undefined, {
                          month: "short",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </div>
                      <div className="hidden sm:block">
                        <CategoryBadge category={row.category} />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 sm:hidden">
                          <CategoryBadge category={row.category} />
                          <span className="text-[10px] text-muted-foreground">
                            {new Date(row.created_at).toLocaleString(undefined, {
                              month: "short",
                              day: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                        </div>
                        <p className="mt-1 truncate font-medium sm:mt-0">{row.title}</p>
                        <p className="mt-0.5 truncate text-muted-foreground">{row.body}</p>
                        <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
                          {row.event_type}
                        </p>
                      </div>
                      <div className="hidden text-muted-foreground sm:block">
                        {row.target_user_id ? (
                          <span title={row.target_user_id}>
                            user · {String(row.target_user_id).slice(0, 8)}
                          </span>
                        ) : (
                          <span>all admins</span>
                        )}
                        <p className="text-[10px]">
                          {(row.meta?.recipients ?? "—")} recipient
                          {row.meta?.recipients === 1 ? "" : "s"}
                        </p>
                      </div>
                      <div className="hidden text-right sm:block">
                        <StatusBadge status={status} />
                        {!row.skipped && (
                          <p className="mt-0.5 text-[10px] text-muted-foreground tabular-nums">
                            {row.delivered_count}/{row.delivered_count + row.failed_count} device
                            {row.delivered_count + row.failed_count === 1 ? "" : "s"}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center justify-end text-muted-foreground">
                        {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                      </div>
                      <div className="col-span-2 mt-1 flex items-center gap-2 sm:hidden">
                        <StatusBadge status={status} />
                        {!row.skipped && (
                          <span className="text-[10px] text-muted-foreground tabular-nums">
                            {row.delivered_count}/{row.delivered_count + row.failed_count}
                          </span>
                        )}
                      </div>
                    </button>
                    {isOpen && (
                      <div className="border-t border-border bg-neutral-50 px-4 py-3 text-[11px]">
                        <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <div>
                            <dt className="font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                              Sent at
                            </dt>
                            <dd className="mt-0.5">
                              {new Date(row.created_at).toLocaleString()}
                            </dd>
                          </div>
                          <div>
                            <dt className="font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                              Delivery
                            </dt>
                            <dd className="mt-0.5">
                              {row.skipped
                                ? "Skipped (no recipients or debounced)"
                                : `${row.delivered_count} delivered · ${row.failed_count} failed`}
                            </dd>
                          </div>
                          <div>
                            <dt className="font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                              Target
                            </dt>
                            <dd className="mt-0.5">
                              {row.target_user_id
                                ? `user ${row.target_user_id}`
                                : `all admins with ${row.category} enabled`}
                            </dd>
                          </div>
                          <div>
                            <dt className="font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                              Event
                            </dt>
                            <dd className="mt-0.5 font-mono">{row.event_type}</dd>
                          </div>
                          {row.url && (
                            <div className="sm:col-span-2">
                              <dt className="font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                                Deep link
                              </dt>
                              <dd className="mt-0.5">
                                <a
                                  href={row.url}
                                  className="inline-flex items-center gap-1 underline"
                                >
                                  {row.url}
                                  <ExternalLink size={11} />
                                </a>
                              </dd>
                            </div>
                          )}
                          <div className="sm:col-span-2">
                            <dt className="font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                              Metadata
                            </dt>
                            <dd className="mt-1">
                              <pre className="overflow-x-auto whitespace-pre-wrap break-words border border-border bg-white p-2 font-mono text-[10px] leading-relaxed">
                                {JSON.stringify(row.meta ?? {}, null, 2)}
                              </pre>
                            </dd>
                          </div>
                        </dl>
                      </div>
                    )}
                  </li>
                );
              })}
              {logRows.length === 0 && (
                <li className="px-4 py-4">
                  <AdminEmptyState
                    icon={<Bell size={26} strokeWidth={1.5} />}
                    title={logFetching ? "Loading…" : "No notifications match these filters"}
                    description="System, business, and access notifications will appear here once triggered."
                  />
                </li>
              )}
            </ul>
            {logRows.length >= logLimit && logRows.length < logTotal && (
              <div className="border-t border-border bg-neutral-50 p-3 text-center">
                <button
                  onClick={() => setLogLimit((n) => Math.min(500, n + 100))}
                  className="btn-elenorm-outline h-8 px-4 text-[11px] uppercase tracking-[0.12em]"
                >
                  Load more
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </AdminShell>
  );
}
