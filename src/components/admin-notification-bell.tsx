/**
 * Bell icon in the admin header that shows unread admin notifications (new orders, low stock, etc.).
 *
 * UI component. Import it from anywhere with:
 *   import { ... } from "@/components/admin-notification-bell";
 */
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Bell, Package, Undo2, Star, X } from "lucide-react";
import { getAdminNotifications } from "@/lib/notifications.functions";
import { formatBDT } from "@/lib/format";

type Bucket = "orders" | "returns" | "reviews";

const STORAGE_KEY = "admin_notif_last_seen_v1";

function readLastSeen(): Record<Bucket, string | undefined> {
  if (typeof window === "undefined")
    return { orders: undefined, returns: undefined, reviews: undefined };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { orders: undefined, returns: undefined, reviews: undefined };
    const p = JSON.parse(raw);
    return {
      orders: typeof p.orders === "string" ? p.orders : undefined,
      returns: typeof p.returns === "string" ? p.returns : undefined,
      reviews: typeof p.reviews === "string" ? p.reviews : undefined,
    };
  } catch {
    return { orders: undefined, returns: undefined, reviews: undefined };
  }
}

function writeLastSeen(next: Record<Bucket, string | undefined>) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* best-effort */
  }
}

function relTime(iso: string): string {
  const d = new Date(iso).getTime();
  const diff = Date.now() - d;
  const m = Math.floor(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

export function AdminNotificationBell() {
  const fetchFn = useServerFn(getAdminNotifications);
  const [lastSeen, setLastSeen] = useState<Record<Bucket, string | undefined>>(() =>
    readLastSeen(),
  );
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; width: number } | null>(null);

  const q = useQuery({
    queryKey: ["admin-notifications", lastSeen.orders, lastSeen.returns, lastSeen.reviews],
    queryFn: () => fetchFn({ data: { lastSeen } }),
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    retry: false,
  });

  const total =
    (q.data?.orders.count ?? 0) + (q.data?.returns.count ?? 0) + (q.data?.reviews.count ?? 0);

  // Compute a viewport-clamped fixed position from the button's rect.
  // Anchored to viewport (position: fixed) so an intermediate `overflow-hidden`
  // ancestor or a mis-sized icon row cannot push the panel off-screen.
  useLayoutEffect(() => {
    if (!open) return;
    function place() {
      const btn = buttonRef.current;
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      const vw = window.innerWidth;
      const MIN_EDGE = 8;
      const MAX_WIDTH = 384; // sm
      const width = Math.min(MAX_WIDTH, vw - MIN_EDGE * 2);
      // Prefer right-aligning to the button, then clamp so it never goes past either edge.
      let left = rect.right - width;
      if (left < MIN_EDGE) left = MIN_EDGE;
      if (left + width > vw - MIN_EDGE) left = vw - MIN_EDGE - width;
      const top = rect.bottom + 4;
      setPos({ top, left, width });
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
      const target = e.target as Node;
      if (buttonRef.current?.contains(target)) return;
      if (panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onClick);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onClick);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function markSeen(bucket: Bucket) {
    const next = { ...lastSeen, [bucket]: new Date().toISOString() };
    setLastSeen(next);
    writeLastSeen(next);
  }
  function markAllSeen() {
    const now = new Date().toISOString();
    const next = { orders: now, returns: now, reviews: now };
    setLastSeen(next);
    writeLastSeen(next);
  }

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label="Notifications"
        onClick={() => setOpen((v) => !v)}
        className="relative grid h-10 w-10 shrink-0 place-items-center text-foreground/80 transition-colors hover:bg-neutral-100 hover:text-foreground"
      >
        <Bell size={18} strokeWidth={1.75} aria-hidden="true" />
        {total > 0 && (
          <span className="pointer-events-none absolute right-1.5 top-1.5 grid h-4 min-w-4 place-items-center bg-foreground px-1 text-[9px] font-semibold tabular-nums leading-none text-background">
            {total > 99 ? "99+" : total}
          </span>
        )}
      </button>

      {open &&
        pos &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={panelRef}
            role="dialog"
            style={{ position: "fixed", top: pos.top, left: pos.left, width: pos.width }}
            className="z-[80] border border-border bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em]">Notifications</p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={markAllSeen}
                  disabled={total === 0}
                  className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground hover:text-foreground disabled:opacity-40"
                >
                  Mark all seen
                </button>
                <button
                  aria-label="Close"
                  onClick={() => setOpen(false)}
                  className="text-muted-foreground hover:text-foreground"
                >
                  <X size={14} />
                </button>
              </div>
            </div>

            <div className="max-h-[70vh] overflow-y-auto">
              {q.isLoading && (
                <p className="p-6 text-center text-xs text-muted-foreground">Loading…</p>
              )}
              {q.error && (
                <p className="p-6 text-center text-xs text-muted-foreground">
                  Couldn't load notifications.
                </p>
              )}
              {q.data && total === 0 && (
                <p className="p-8 text-center text-xs text-muted-foreground">
                  You're all caught up.
                </p>
              )}

              {q.data && q.data.orders.count > 0 && (
                <Group
                  icon={<Package size={12} />}
                  label={`New orders (${q.data.orders.count})`}
                  onMarkSeen={() => markSeen("orders")}
                >
                  {q.data.orders.items.map((o) => (
                    <Link
                      key={o.id}
                      to="/admin/orders/$id"
                      params={{ id: o.id }}
                      onClick={() => {
                        markSeen("orders");
                        setOpen(false);
                      }}
                      className="block border-b border-border/60 px-4 py-2.5 text-xs hover:bg-neutral-50"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-medium">
                          {o.order_number} · {o.customer_name}
                        </span>
                        <span className="shrink-0 text-muted-foreground">
                          {formatBDT(o.total_bdt)}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                        {o.status} · {relTime(o.created_at)}
                      </p>
                    </Link>
                  ))}
                  {q.data.orders.count > q.data.orders.items.length && (
                    <Link
                      to="/admin/orders"
                      onClick={() => {
                        markSeen("orders");
                        setOpen(false);
                      }}
                      className="block px-4 py-2 text-center text-[10px] uppercase tracking-[0.15em] text-muted-foreground hover:text-foreground"
                    >
                      View all →
                    </Link>
                  )}
                </Group>
              )}

              {q.data && q.data.returns.count > 0 && (
                <Group
                  icon={<Undo2 size={12} />}
                  label={`Return requests (${q.data.returns.count})`}
                  onMarkSeen={() => markSeen("returns")}
                >
                  {q.data.returns.items.map((r) => (
                    <Link
                      key={r.id}
                      to="/admin/returns"
                      onClick={() => {
                        markSeen("returns");
                        setOpen(false);
                      }}
                      className="block border-b border-border/60 px-4 py-2.5 text-xs hover:bg-neutral-50"
                    >
                      <p className="truncate">{r.reason || "(no reason given)"}</p>
                      <p className="mt-0.5 text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                        {relTime(r.created_at)}
                      </p>
                    </Link>
                  ))}
                </Group>
              )}

              {q.data && q.data.reviews.count > 0 && (
                <Group
                  icon={<Star size={12} />}
                  label={`Pending reviews (${q.data.reviews.count})`}
                  onMarkSeen={() => markSeen("reviews")}
                >
                  {q.data.reviews.items.map((r) => (
                    <Link
                      key={r.id}
                      to="/admin/reviews"
                      onClick={() => {
                        markSeen("reviews");
                        setOpen(false);
                      }}
                      className="block border-b border-border/60 px-4 py-2.5 text-xs hover:bg-neutral-50"
                    >
                      <p className="truncate">
                        <span className="font-medium">{r.customer_name}</span> · {r.rating}★ ·{" "}
                        {r.product_name}
                      </p>
                      <p className="mt-0.5 text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                        {relTime(r.created_at)}
                      </p>
                    </Link>
                  ))}
                </Group>
              )}
            </div>

            <div className="border-t border-border px-4 py-2">
              <Link
                to="/admin/notifications"
                onClick={() => setOpen(false)}
                className="block text-center text-[10px] uppercase tracking-[0.2em] text-muted-foreground hover:text-foreground"
              >
                Push device settings →
              </Link>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

function Group({
  icon,
  label,
  onMarkSeen,
  children,
}: {
  icon: React.ReactNode;
  label: string;
  onMarkSeen: () => void;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="flex items-center justify-between border-b border-border bg-neutral-50 px-4 py-1.5">
        <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.2em]">
          {icon}
          {label}
        </span>
        <button
          type="button"
          onClick={onMarkSeen}
          className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground hover:text-foreground"
        >
          Seen
        </button>
      </div>
      {children}
    </div>
  );
}
