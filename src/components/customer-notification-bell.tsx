/**
 * Customer notification bell — Apple-style Notification Center dropdown.
 * Shows unread count as a dot-badge above the bell (no width change) and a rich
 * category-styled list on click.
 */
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Bell,
  X,
  ShoppingBag,
  Star,
  Tag,
  Percent,
  Sparkles,
  Megaphone,
  ShieldCheck,
  Inbox,
} from "lucide-react";
import {
  getMyUnreadCount,
  listMyNotifications,
  markAllRead,
  setNotificationRead,
} from "@/lib/customer-notifications.functions";
import { useCustomerPush } from "@/hooks/use-customer-push";
import { useFeatureFlag } from "@/hooks/use-feature-flag";

const PUSH_NUDGE_KEY = "elenorm.pushNudgeDismissedAt";

function relTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return "Just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d === 1) return "Yesterday";
  if (d < 7) return `${d} days ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

type CategoryStyle = {
  icon: React.ComponentType<{ size?: number; className?: string; "aria-hidden"?: boolean }>;
  label: string;
};

const CATEGORY: Record<string, CategoryStyle> = {
  order: { icon: ShoppingBag, label: "Orders" },
  orders: { icon: ShoppingBag, label: "Orders" },
  review: { icon: Star, label: "Reviews" },
  reviews: { icon: Star, label: "Reviews" },
  promotion: { icon: Tag, label: "Promotions" },
  promotions: { icon: Tag, label: "Promotions" },
  discount: { icon: Percent, label: "Discounts" },
  discounts: { icon: Percent, label: "Discounts" },
  new_arrival: { icon: Sparkles, label: "New Arrivals" },
  new_arrivals: { icon: Sparkles, label: "New Arrivals" },
  announcement: { icon: Megaphone, label: "Announcements" },
  announcements: { icon: Megaphone, label: "Announcements" },
  account: { icon: ShieldCheck, label: "Account" },
  account_security: { icon: ShieldCheck, label: "Account & Security" },
};

function categoryFor(raw: string): CategoryStyle {
  return CATEGORY[raw] ?? CATEGORY[raw.replace(/-/g, "_")] ?? { icon: Bell, label: raw };
}

export function CustomerNotificationBell() {
  const flag = useFeatureFlag("notification_center");
  const unreadFn = useServerFn(getMyUnreadCount);
  const listFn = useServerFn(listMyNotifications);
  const markAllFn = useServerFn(markAllRead);
  const setReadFn = useServerFn(setNotificationRead);
  const qc = useQueryClient();
  const push = useCustomerPush();



  const [open, setOpen] = useState(false);
  const [nudgeDismissed, setNudgeDismissed] = useState(true);
  const [enabling, setEnabling] = useState(false);
  const [enableError, setEnableError] = useState<string | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; width: number } | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const raw = window.localStorage.getItem(PUSH_NUDGE_KEY);
    if (!raw) {
      setNudgeDismissed(false);
      return;
    }
    // Re-show after 30 days
    const ts = Number(raw);
    if (!Number.isFinite(ts) || Date.now() - ts > 30 * 24 * 60 * 60 * 1000) {
      setNudgeDismissed(false);
    }
  }, []);

  const showNudge =
    open &&
    !nudgeDismissed &&
    !push.isSubscribed &&
    (push.state === "default" || push.state === "granted");

  function dismissNudge() {
    try {
      window.localStorage.setItem(PUSH_NUDGE_KEY, String(Date.now()));
    } catch {
      /* ignore */
    }
    setNudgeDismissed(true);
  }

  async function handleEnablePush() {
    setEnabling(true);
    setEnableError(null);
    const res = await push.enable();
    setEnabling(false);
    if (res.ok) {
      dismissNudge();
    } else if (res.error === "denied") {
      setEnableError("Notifications blocked. Enable them in your browser settings.");
    } else if (res.error === "unsupported") {
      setEnableError("Your browser doesn't support push notifications.");
    } else if (res.error === "vapid_missing") {
      setEnableError("Push not configured. Please contact support.");
    } else {
      setEnableError("Couldn't enable notifications. Please try again.");
    }
  }

  const unreadQ = useQuery({
    queryKey: ["customer-notif-unread"],
    queryFn: () => unreadFn(),
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    retry: false,
  });

  const listQ = useQuery({
    queryKey: ["customer-notif-list", "recent"],
    queryFn: () => listFn({ data: { limit: 5 } }),
    enabled: open,
    retry: false,
  });

  const unread = unreadQ.data?.unread ?? 0;

  useLayoutEffect(() => {
    if (!open) return;
    function place() {
      const btn = buttonRef.current;
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      const vw = window.innerWidth;
      const MIN_EDGE = 8;
      const MAX_WIDTH = 400;
      const width = Math.min(MAX_WIDTH, vw - MIN_EDGE * 2);
      let left = rect.right - width;
      if (left < MIN_EDGE) left = MIN_EDGE;
      if (left + width > vw - MIN_EDGE) left = vw - MIN_EDGE - width;
      setPos({ top: rect.bottom + 8, left, width });
    }
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      const t = e.target as Node;
      if (buttonRef.current?.contains(t)) return;
      if (panelRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("mousedown", onClick);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onClick);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function handleMarkAll() {
    await markAllFn().catch(() => null);
    qc.invalidateQueries({ queryKey: ["customer-notif-unread"] });
    qc.invalidateQueries({ queryKey: ["customer-notif-list"] });
  }

  async function handleItemClick(id: string, alreadyRead: boolean) {
    if (!alreadyRead) {
      await setReadFn({ data: { id, read: true } }).catch(() => null);
      qc.invalidateQueries({ queryKey: ["customer-notif-unread"] });
    }
    setOpen(false);
  }

  if (!flag.enabled) return null;

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
        onClick={() => setOpen((v) => !v)}
        className="relative inline-flex h-11 w-10 items-center justify-center"
      >
        <Bell size={20} aria-hidden="true" />
        {unread > 0 && (
          <>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute right-1 top-1 h-[18px] min-w-[18px] rounded-full bg-foreground/30 animate-ping"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute right-1 top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-foreground px-1 text-[10px] font-medium leading-none text-background animate-scale-in"
            >
              {unread > 99 ? "99+" : unread}
            </span>
          </>
        )}
      </button>

      {open &&
        pos &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={panelRef}
            role="dialog"
            aria-label="Notifications"
            style={{ position: "fixed", top: pos.top, left: pos.left, width: pos.width }}
            className="z-[80] overflow-hidden border border-border bg-background shadow-[0_20px_60px_-12px_rgba(0,0,0,0.25)] animate-in fade-in slide-in-from-top-2 duration-200"
          >
            {/* Header */}
            <div className="relative border-b border-border bg-gradient-to-b from-neutral-50 to-background px-5 pb-3 pt-4">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-[10px] font-medium uppercase tracking-[0.24em] text-muted-foreground">
                    Elenorm
                  </p>
                  <p className="mt-0.5 font-serif text-lg leading-none tracking-tight">
                    Notifications
                  </p>
                </div>
                <button
                  aria-label="Close"
                  onClick={() => setOpen(false)}
                  className="-mr-1 -mt-1 grid h-8 w-8 place-items-center text-muted-foreground transition-colors hover:text-foreground"
                >
                  <X size={14} />
                </button>
              </div>
              <div className="mt-2 flex items-center justify-between">
                <p className="text-[11px] text-muted-foreground">
                  {unread > 0 ? (
                    <>
                      <span className="font-medium text-foreground">{unread}</span> unread
                      {unread === 1 ? " message" : " messages"}
                    </>
                  ) : (
                    "You're all caught up"
                  )}
                </p>
                <button
                  type="button"
                  onClick={handleMarkAll}
                  disabled={unread === 0}
                  className="text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground transition-colors hover:text-foreground disabled:cursor-not-allowed disabled:opacity-30"
                >
                  Mark all read
                </button>
              </div>
            </div>

            {/* Push nudge */}
            {showNudge && (
              <div className="border-b border-border bg-foreground text-background">
                <div className="flex items-start gap-3 px-5 py-3.5">
                  <div className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center border border-background/20">
                    <Bell size={14} aria-hidden />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-background/60">
                      Stay in the loop
                    </p>
                    <p className="mt-1 text-sm font-medium leading-snug">
                      Turn on push notifications
                    </p>
                    <p className="mt-1 text-[11px] leading-relaxed text-background/70">
                      Order updates, drops, and exclusive offers — delivered instantly.
                    </p>
                    {enableError && (
                      <p className="mt-2 text-[11px] leading-relaxed text-red-300">
                        {enableError}
                      </p>
                    )}
                    <div className="mt-2.5 flex items-center gap-4">
                      <button
                        type="button"
                        onClick={handleEnablePush}
                        disabled={enabling}
                        className="text-[10px] font-semibold uppercase tracking-[0.22em] underline-offset-4 hover:underline disabled:opacity-50"
                      >
                        {enabling ? "Enabling…" : "Enable"}
                      </button>
                      <button
                        type="button"
                        onClick={dismissNudge}
                        className="text-[10px] font-medium uppercase tracking-[0.22em] text-background/60 hover:text-background"
                      >
                        Not now
                      </button>
                    </div>
                  </div>
                  <button
                    aria-label="Dismiss"
                    onClick={dismissNudge}
                    className="-mr-1 -mt-1 grid h-7 w-7 shrink-0 place-items-center text-background/50 hover:text-background"
                  >
                    <X size={12} />
                  </button>
                </div>
              </div>
            )}

            {/* Body */}
            <div className="max-h-[min(70vh,560px)] overflow-y-auto">
              {listQ.isLoading && (
                <div className="space-y-0 divide-y divide-border/60">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="flex gap-3 px-5 py-4">
                      <div className="h-9 w-9 shrink-0 animate-pulse bg-muted" />
                      <div className="flex-1 space-y-2">
                        <div className="h-2.5 w-1/3 animate-pulse bg-muted" />
                        <div className="h-3 w-4/5 animate-pulse bg-muted" />
                        <div className="h-2.5 w-2/3 animate-pulse bg-muted" />
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {listQ.error && (
                <p className="p-8 text-center text-xs text-muted-foreground">
                  Couldn't load notifications.
                </p>
              )}
              {listQ.data && listQ.data.items.length === 0 && (
                <div className="flex flex-col items-center justify-center gap-3 px-6 py-14 text-center">
                  <div className="grid h-14 w-14 place-items-center border border-border bg-muted">
                    <Inbox size={20} className="text-muted-foreground" aria-hidden />
                  </div>
                  <div>
                    <p className="text-sm font-medium">No notifications yet</p>
                    <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                      Order updates, exclusive offers, and news from Elenorm will appear here.
                    </p>
                  </div>
                </div>
              )}

              <ul className="divide-y divide-border/60">
                {listQ.data?.items.map((n) => {
                  const unreadItem = !n.read_at;
                  const cat = categoryFor(n.category);
                  const Icon = cat.icon;
                  const inner = (
                    <div
                      className={`group relative flex gap-3 px-5 py-4 transition-colors ${
                        unreadItem ? "bg-muted/80 hover:bg-muted/70" : "hover:bg-muted"
                      }`}
                    >
                      {unreadItem && (
                        <span
                          aria-hidden
                          className="absolute left-0 top-0 h-full w-[2px] bg-foreground"
                        />
                      )}
                      <div className="relative shrink-0">
                        <div
                          className={`grid h-10 w-10 place-items-center transition-colors ${
                            unreadItem
                              ? "bg-foreground text-background"
                              : "bg-muted text-foreground"
                          }`}
                        >
                          <Icon size={16} aria-hidden />
                        </div>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <p className="truncate text-[10px] font-medium uppercase tracking-[0.2em] text-muted-foreground">
                            {cat.label}
                          </p>
                          <p className="shrink-0 text-[10px] tabular-nums text-muted-foreground">
                            {relTime(n.created_at)}
                          </p>
                        </div>
                        <p
                          className={`mt-1 text-sm leading-snug ${
                            unreadItem ? "font-semibold" : "font-medium"
                          }`}
                        >
                          {n.title}
                        </p>
                        {n.body && (
                          <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                            {n.body}
                          </p>
                        )}
                        {n.deep_link && (
                          <p className="mt-1.5 text-[10px] font-medium uppercase tracking-[0.18em] text-foreground opacity-0 transition-opacity group-hover:opacity-100">
                            View details →
                          </p>
                        )}
                      </div>
                    </div>
                  );
                  if (n.deep_link) {
                    return (
                      <li key={n.id}>
                        <a
                          href={n.deep_link}
                          onClick={() => handleItemClick(n.id, !unreadItem)}
                          className="block"
                        >
                          {inner}
                        </a>
                      </li>
                    );
                  }
                  return (
                    <li key={n.id}>
                      <button
                        type="button"
                        onClick={() => handleItemClick(n.id, !unreadItem)}
                        className="block w-full text-left"
                      >
                        {inner}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>

            {/* Footer */}
            <div className="grid grid-cols-2 divide-x divide-border border-t border-border bg-muted/50">
              <Link
                to="/account/notifications"
                onClick={() => setOpen(false)}
                className="block px-4 py-3.5 text-center text-[11px] font-medium uppercase tracking-[0.2em] transition-colors hover:bg-muted"
              >
                View all
              </Link>
              <Link
                to="/account/notifications/preferences"
                onClick={() => setOpen(false)}
                className="block px-4 py-3.5 text-center text-[11px] font-medium uppercase tracking-[0.2em] transition-colors hover:bg-muted"
              >
                Preferences
              </Link>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
