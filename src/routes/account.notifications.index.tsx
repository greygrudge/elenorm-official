/**
 * Customer Notification Center — /account/notifications
 */
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Header, Footer } from "@/components/site-chrome";
import { supabase } from "@/integrations/supabase/client";
import {
  listMyNotifications,
  setNotificationRead,
  markAllRead,
  deleteNotification,
  deleteAllRead,
  type CustomerNotification,
} from "@/lib/customer-notifications.functions";
import { Bell, Check, CheckCheck, Search, Trash2, Settings } from "lucide-react";

const CATEGORIES = [
  { value: "", label: "All" },
  { value: "orders", label: "Orders" },
  { value: "reviews", label: "Reviews" },
  { value: "promotions", label: "Promotions" },
  { value: "discounts", label: "Discounts" },
  { value: "new_arrivals", label: "New Arrivals" },
  { value: "announcements", label: "Announcements" },
  { value: "account_security", label: "Account & Security" },
] as const;

export const Route = createFileRoute("/account/notifications/")({
  head: () => ({
    meta: [{ title: "Notifications — ELENORM" }, { name: "robots", content: "noindex" }],
  }),
  component: NotificationsPage,
});

function NotificationsPage() {
  const navigate = useNavigate();
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [items, setItems] = useState<CustomerNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const [category, setCategory] = useState("");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);

  const list = useServerFn(listMyNotifications);
  const listRef = useRef(list);
  listRef.current = list;
  const setRead = useServerFn(setNotificationRead);
  const readAll = useServerFn(markAllRead);
  const delOne = useServerFn(deleteNotification);
  const delRead = useServerFn(deleteAllRead);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(search), 250);
    return () => window.clearTimeout(t);
  }, [search]);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (active) setSignedIn(!!data.session);
    });
    return () => {
      active = false;
    };
  }, []);

  const load = () => setReloadKey((k) => k + 1);

  useEffect(() => {
    if (!signedIn) return;
    let cancelled = false;
    setLoading(true);
    listRef
      .current({
        data: {
          category: (category || undefined) as any,
          unread_only: unreadOnly,
          search: debouncedSearch.trim() || undefined,
          limit: 100,
        },
      })
      .then((res) => {
        if (cancelled) return;
        setItems(res.items);
        setUnread(res.unread);
      })
      .catch((e) => {
        if (!cancelled) toast.error((e as Error).message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [signedIn, category, unreadOnly, debouncedSearch, reloadKey]);

  if (signedIn === false) {
    return (
      <div className="flex min-h-screen flex-col bg-background">
        <Header />
        <main className="mx-auto w-full max-w-md flex-1 px-4 py-16 sm:px-6">
          <h1 className="text-2xl font-medium">Sign in to see notifications</h1>
          <Link
            to="/auth"
            search={{ next: "/account/notifications" }}
            className="btn-elenorm mt-6 inline-flex"
          >
            Sign in
          </Link>
        </main>
        <Footer />
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Header />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-10 sm:px-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs uppercase tracking-[0.25em] text-muted-foreground">
              Notification Center
            </p>
            <h1 className="mt-2 text-3xl font-medium">
              Notifications{" "}
              {unread > 0 && (
                <span className="ml-2 inline-flex items-center rounded-none bg-foreground px-2 py-0.5 text-xs font-medium text-background">
                  {unread}
                </span>
              )}
            </h1>
          </div>
          <div className="flex gap-2">
            <Link
              to="/account/notifications/preferences"
              className="inline-flex items-center gap-1.5 border border-border px-3 py-2 text-xs font-medium hover:bg-muted"
            >
              <Settings className="h-3.5 w-3.5" />
              Preferences
            </Link>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-2">
          <div className="relative min-w-[180px] flex-1">
            <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search notifications"
              className="w-full border border-border bg-background py-2 pl-9 pr-3 text-sm outline-none focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
            />
          </div>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="border border-border bg-background px-3 py-2 text-sm"
          >
            {CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-1.5 text-xs">
            <input
              type="checkbox"
              checked={unreadOnly}
              onChange={(e) => setUnreadOnly(e.target.checked)}
            />
            Unread only
          </label>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <button
            onClick={async () => {
              await readAll();
              toast.success("Marked all as read");
              load();
            }}
            className="inline-flex items-center gap-1.5 border border-border px-3 py-1.5 text-xs hover:bg-muted"
            disabled={unread === 0}
          >
            <CheckCheck className="h-3.5 w-3.5" />
            Mark all read
          </button>
          <button
            onClick={async () => {
              if (!confirm("Delete all read notifications?")) return;
              await delRead();
              toast.success("Deleted read notifications");
              load();
            }}
            className="inline-flex items-center gap-1.5 border border-border px-3 py-1.5 text-xs hover:bg-muted"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear read
          </button>
        </div>

        <div className="mt-6 space-y-2">
          {loading && <p className="text-sm text-muted-foreground">Loading…</p>}
          {!loading && items.length === 0 && (
            <div className="border border-dashed border-border px-6 py-16 text-center">
              <Bell className="mx-auto h-8 w-8 text-muted-foreground" />
              <p className="mt-3 text-sm text-muted-foreground">No notifications.</p>
            </div>
          )}
          {items.map((n) => (
            <article
              key={n.id}
              className={`flex items-start gap-3 border border-border px-4 py-3 ${
                n.read_at ? "opacity-70" : ""
              }`}
            >
              <div
                className={`mt-1 h-2 w-2 flex-none rounded-full ${
                  n.read_at ? "bg-muted-foreground/30" : "bg-foreground"
                }`}
                aria-hidden
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-sm font-medium">{n.title}</h2>
                  <time className="text-[10px] uppercase tracking-wider text-muted-foreground">
                    {new Date(n.created_at).toLocaleString()}
                  </time>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">{n.body}</p>
                <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px]">
                  <span className="uppercase tracking-wider text-muted-foreground">
                    {n.category.replace("_", " ")}
                  </span>
                  {n.deep_link && (
                    <button
                      onClick={async () => {
                        if (!n.read_at) await setRead({ data: { id: n.id, read: true } });
                        navigate({ to: n.deep_link! });
                      }}
                      className="underline underline-offset-2 hover:text-foreground"
                    >
                      Open
                    </button>
                  )}
                  <button
                    onClick={async () => {
                      await setRead({ data: { id: n.id, read: !n.read_at } });
                      load();
                    }}
                    className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
                  >
                    <Check className="h-3 w-3" />
                    {n.read_at ? "Mark unread" : "Mark read"}
                  </button>
                  <button
                    onClick={async () => {
                      await delOne({ data: { id: n.id } });
                      load();
                    }}
                    className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
                  >
                    <Trash2 className="h-3 w-3" />
                    Delete
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      </main>
      <Footer />
    </div>
  );
}
