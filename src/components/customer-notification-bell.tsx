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
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [nudgeDismissed, setNudgeDismissed] = useState(true);
  const [enabling, setEnabling] = useState(false);
  const [enableError, setEnableError] = useState<string | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; width: number; maxBodyHeight: number } | null>(null);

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
      const vh = window.innerHeight;
      const MIN_EDGE = vw < 640 ? 12 : 16;
      const MAX_WIDTH = 400;
      const width = Math.min(MAX_WIDTH, vw - MIN_EDGE * 2);
      let left = rect.right - width;
      if (left < MIN_EDGE) left = MIN_EDGE;
      if (left + width > vw - MIN_EDGE) left = vw - MIN_EDGE - width;
      const top = rect.bottom + 10;
      const maxBodyHeight = Math.max(180, Math.min(460, vh - top - 180));
      setPos({ top, left, width, maxBodyHeight });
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

  const items = listQ.data?.items ?? [];
  const visibleItems = filter === "unread" ? items.filter((n) => !n.read_at) : items;

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((v) => !v)}
        className="motion-press relative inline-flex h-full w-full items-center justify-center rounded-[var(--ap-button-radius)] text-foreground/80 transition-colors hover:bg-muted/80 hover:text-foreground"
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
          <>
            <div
              aria-hidden="true"
              onClick={() => setOpen(false)}
              className="fixed inset-0 z-[79] bg-black/20 backdrop-blur-[1px] sm:bg-black/10 sm:backdrop-blur-none"
            />
            <div
              ref={panelRef}
              role="dialog"
              aria-label="Notifications"
              style={{ position: "fixed", top: pos.top, left: pos.left, width: pos.width }}
              className="z-[80] overflow-hidden rounded-[var(--ap-card-radius)] border border-border bg-background shadow-[0_24px_64px_-16px_rgba(0,0,0,0.28)] animate-in fade-in slide-in-from-top-2 duration-200"
            >
              {/* Header */}
              <div className="relative border-b border-border bg-muted/30 px-4 pb-3 pt-3.5 sm:px-5 sm:pt-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[10px] font-medium uppercase tracking-[0.24em] text-muted-foreground">
                      Elenorm
                    </p>
                    <div className="mt-0.5 flex items-center gap-2">
                      <p className="text-base font-semibold leading-none tracking-tight sm:text-lg">
                        Notifications
                      </p>
                      {unread > 0 && (
                        <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-[var(--ap-badge-radius)] bg-foreground px-1.5 text-[10px] font-semibold tabular-nums leading-none text-background">
                          {unread > 99 ? "99+" : unread}
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="Close notifications"
                    onClick={() => setOpen(false)}
                    className="-mr-1 -mt-1 grid h-8 w-8 place-items-center rounded-[var(--ap-button-radius)] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <X size={15} />
                  </button>
                </div>

                <div className="mt-2.5 flex items-center justify-between gap-2">
                  {items.length > 0 ? (
                    <div className="inline-flex items-center gap-1 rounded-[var(--ap-button-radius)] border border-border bg-background p-0.5">
                      <button
                        type="button"
                        onClick={() => setFilter("all")}
                        className={`rounded-[calc(var(--ap-button-radius)*0.75)] px-2.5 py-1 text-[10px] font-medium uppercase tracking-[0.16em] transition-colors ${
                          filter === "all"
                            ? "bg-foreground text-background"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        All
                      </button>
                      <button
                        type="button"
                        onClick={() => setFilter("unread")}
                        className={`rounded-[calc(var(--ap-button-radius)*0.75)] px-2.5 py-1 text-[10px] font-medium uppercase tracking-[0.16em] transition-colors ${
                          filter === "unread"
                            ? "bg-foreground text-background"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        Unread{unread > 0 ? ` (${unread})` : ""}
                      </button>
                    </div>
                  ) : (
                    <p className="text-[11px] text-muted-foreground">
                      {listQ.isLoading ? (
                        "Loading notifications…"
                      ) : unread > 0 ? (
                        <>
                          <span className="font-medium text-foreground">{unread}</span> unread
                          {unread === 1 ? " message" : " messages"}
                        </>
                      ) : (
                        "You're all caught up"
                      )}
                    </p>
                  )}

                  {unread > 0 && (
                    <button
                      type="button"
                      onClick={handleMarkAll}
                      className="rounded-[var(--ap-button-radius)] px-2 py-1 text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      Mark all read
                    </button>
                  )}
                </div>
              </div>

              {/* Push nudge */}
              {showNudge && (
                <div className="border-b border-border bg-foreground text-background">
                  <div className="flex items-start gap-3 px-4 py-3 sm:px-5">
                    <div className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-[var(--ap-button-radius)] border border-background/20 bg-background/10">
                      <Bell size={14} aria-hidden />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-semibold leading-snug sm:text-sm">
                          Turn on push notifications
                        </p>
                        <button
                          type="button"
                          aria-label="Dismiss push prompt"
                          onClick={dismissNudge}
                          className="-mr-1 -mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-[var(--ap-button-radius)] text-background/60 transition-colors hover:bg-background/10 hover:text-background"
                        >
                          <X size={12} />
                        </button>
                      </div>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-background/70">
                        Order updates, drops, and exclusive offers — delivered instantly.
                      </p>
                      {enableError && (
                        <p className="mt-1.5 text-[11px] leading-relaxed text-red-300">{enableError}</p>
                      )}
                      <div className="mt-2.5 flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={handleEnablePush}
                          disabled={enabling}
                          className="rounded-[var(--ap-button-radius)] bg-background px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
                        >
                          {enabling ? "Enabling…" : "Enable"}
                        </button>
                        <button
                          type="button"
                          onClick={dismissNudge}
                          className="rounded-[var(--ap-button-radius)] px-2.5 py-1.5 text-[10px] font-medium uppercase tracking-[0.18em] text-background/70 transition-colors hover:bg-background/10 hover:text-background"
                        >
                          Not now
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Body */}
              <div style={{ maxHeight: pos.maxBodyHeight }} className="overflow-y-auto">
                {listQ.isLoading && (
                  <div className="space-y-0 divide-y divide-border/60">
                    {[0, 1, 2].map((i) => (
                      <div key={i} className="flex gap-3 px-4 py-3.5 sm:px-5">
                        <div className="h-9 w-9 shrink-0 animate-pulse rounded-[var(--ap-button-radius)] bg-muted" />
                        <div className="flex-1 space-y-2">
                          <div className="h-2.5 w-1/3 animate-pulse rounded bg-muted" />
                          <div className="h-3 w-4/5 animate-pulse rounded bg-muted" />
                          <div className="h-2.5 w-2/3 animate-pulse rounded bg-muted" />
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {listQ.error && (
                  <div className="flex flex-col items-center justify-center gap-2.5 px-6 py-8 text-center">
                    <p className="text-xs text-muted-foreground">Couldn't load notifications.</p>
                    <button
                      type="button"
                      onClick={() => listQ.refetch()}
                      className="rounded-[var(--ap-button-radius)] border border-border px-3 py-1.5 text-[10px] font-medium uppercase tracking-[0.18em] text-foreground transition-colors hover:bg-muted"
                    >
                      Try again
                    </button>
                  </div>
                )}

                {listQ.data && visibleItems.length === 0 && (
                  <div className="flex flex-col items-center justify-center gap-2.5 px-6 py-9 text-center sm:py-10">
                    <div className="grid h-12 w-12 place-items-center rounded-[var(--ap-card-radius)] border border-border bg-muted/70">
                      <Inbox size={18} className="text-muted-foreground" aria-hidden />
                    </div>
                    <div>
                      <p className="text-sm font-medium">
                        {filter === "unread" ? "No unread notifications" : "No notifications yet"}
                      </p>
                      <p className="mt-1 max-w-[26ch] text-[11px] leading-relaxed text-muted-foreground">
                        {filter === "unread"
                          ? "Switch to All to review earlier updates."
                          : "Order updates, drops, and exclusive offers from Elenorm will appear here."}
                      </p>
                    </div>
                  </div>
                )}

                {visibleItems.length > 0 && (
                  <ul className="divide-y divide-border/60">
                    {visibleItems.map((n) => {
                      const unreadItem = !n.read_at;
                      const cat = categoryFor(n.category);
                      const Icon = cat.icon;
                      const inner = (
                        <div
                          className={`group relative flex gap-3 px-4 py-3.5 transition-colors sm:px-5 ${
                            unreadItem ? "bg-muted/60 hover:bg-muted/80" : "hover:bg-muted/50"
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
                              className={`grid h-9 w-9 place-items-center rounded-[var(--ap-button-radius)] transition-colors ${
                                unreadItem
                                  ? "bg-foreground text-background"
                                  : "bg-muted text-foreground"
                              }`}
                            >
                              <Icon size={15} aria-hidden />
                            </div>
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <p className="truncate text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground">
                                {cat.label}
                              </p>
                              <div className="flex shrink-0 items-center gap-1.5">
                                {unreadItem && (
                                  <span
                                    aria-hidden="true"
                                    className="h-1.5 w-1.5 rounded-full bg-foreground"
                                  />
                                )}
                                <p className="text-[10px] tabular-nums text-muted-foreground">
                                  {relTime(n.created_at)}
                                </p>
                              </div>
                            </div>
                            <p
                              className={`mt-1 text-sm leading-snug ${
                                unreadItem ? "font-semibold" : "font-medium"
                              }`}
                            >
                              {n.title}
                            </p>
                            {n.body && (
                              <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                                {n.body}
                              </p>
                            )}
                            {n.deep_link && (
                              <p className="mt-1.5 text-[10px] font-medium uppercase tracking-[0.18em] text-foreground opacity-75 transition-opacity sm:opacity-0 sm:group-hover:opacity-100">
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
                )}
              </div>

              {/* Footer */}
              <div className="grid grid-cols-2 divide-x divide-border border-t border-border bg-muted/40">
                <Link
                  to="/account/notifications"
                  onClick={() => setOpen(false)}
                  className="flex min-h-[42px] items-center justify-center px-4 py-2.5 text-center text-[11px] font-medium uppercase tracking-[0.18em] transition-colors hover:bg-muted"
                >
                  View all
                </Link>
                <Link
                  to="/account/notifications/preferences"
                  onClick={() => setOpen(false)}
                  className="flex min-h-[42px] items-center justify-center px-4 py-2.5 text-center text-[11px] font-medium uppercase tracking-[0.18em] transition-colors hover:bg-muted"
                >
                  Preferences
                </Link>
              </div>
            </div>
          </>,
          document.body,
        )}
    </>
  );
}
