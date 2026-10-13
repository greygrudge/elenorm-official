/**
 * Customer Notification Preferences — /account/notifications/preferences
 *
 * Per-category cards. Each category (its "name option") has three channel
 * toggles (In-App, Push, Email) plus a per-category master switch that
 * turns everything off at once. A top-of-page section handles browser
 * push enrollment on this device.
 */
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Header, Footer } from "@/components/site-chrome";
import { supabase } from "@/integrations/supabase/client";
import {
  getMyNotificationPrefs,
  updateMyNotificationPref,
  type NotificationPrefs,
} from "@/lib/customer-notifications.functions";
import { useCustomerPush } from "@/hooks/use-customer-push";
import { ElenormToggle } from "@/components/ui/elenorm-toggle";
import {
  ArrowLeft,
  BellOff,
  BellRing,
  Package,
  Star,
  Tag,
  Percent,
  Sparkles,
  Megaphone,
  ShieldCheck,
  Mail,
  Smartphone,
  Bell,
} from "lucide-react";

type CategoryMeta = {
  key: NotificationPrefs["category"];
  title: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
};

const CATEGORIES: CategoryMeta[] = [
  {
    key: "orders",
    title: "Order updates",
    description: "Confirmations, shipping, delivery, and returns on your orders.",
    icon: Package,
  },
  {
    key: "reviews",
    title: "Review activity",
    description: "When a review you submitted is approved or replied to.",
    icon: Star,
  },
  {
    key: "promotions",
    title: "Offers & promotions",
    description: "Seasonal drops, limited runs, and members-only offers.",
    icon: Tag,
  },
  {
    key: "discounts",
    title: "Discounts",
    description: "Personal coupons and price drops on items you viewed.",
    icon: Percent,
  },
  {
    key: "new_arrivals",
    title: "New arrivals",
    description: "First look when a new collection or restock goes live.",
    icon: Sparkles,
  },
  {
    key: "announcements",
    title: "Announcements",
    description: "Store news, brand stories, and important service updates.",
    icon: Megaphone,
  },
  {
    key: "account_security",
    title: "Account & security",
    description: "Sign-ins, password changes, and account safety alerts. Recommended.",
    icon: ShieldCheck,
  },
];

const CHANNELS = [
  { key: "in_app" as const, label: "In-app", icon: Bell },
  { key: "push" as const, label: "Push", icon: Smartphone },
  { key: "email" as const, label: "Email", icon: Mail },
];

export const Route = createFileRoute("/account/notifications/preferences")({
  head: () => ({
    meta: [
      { title: "Notification Preferences — ELENORM" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: PreferencesPage,
});

function PreferencesPage() {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [prefs, setPrefs] = useState<NotificationPrefs[]>([]);
  const [loading, setLoading] = useState(true);

  const get = useServerFn(getMyNotificationPrefs);
  const update = useServerFn(updateMyNotificationPref);
  const push = useCustomerPush();

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSignedIn(!!data.session));
  }, []);

  useEffect(() => {
    if (!signedIn) return;
    get()
      .then((rows) => setPrefs(rows))
      .catch((e) => toast.error((e as Error).message))
      .finally(() => setLoading(false));
  }, [signedIn, get]);

  const prefByCat = useMemo(() => {
    const m = new Map<string, NotificationPrefs>();
    for (const p of prefs) m.set(p.category, p);
    return m;
  }, [prefs]);

  const save = async (next: NotificationPrefs) => {
    const prev = prefs;
    setPrefs((rows) =>
      rows.some((r) => r.category === next.category)
        ? rows.map((r) => (r.category === next.category ? next : r))
        : [...rows, next],
    );
    try {
      await update({ data: next });
    } catch (e) {
      setPrefs(prev);
      toast.error((e as Error).message);
    }
  };

  const toggleChannel = (
    p: NotificationPrefs,
    field: "in_app" | "push" | "email",
    value: boolean,
  ) => save({ ...p, [field]: value });

  const setAllForCategory = (p: NotificationPrefs, value: boolean) =>
    save({ ...p, in_app: value, push: value, email: value });

  const setChannelForAll = async (
    field: "in_app" | "push" | "email",
    value: boolean,
  ) => {
    const targets = CATEGORIES.map(
      (c) =>
        prefByCat.get(c.key) ?? {
          category: c.key,
          in_app: true,
          push: true,
          email: true,
        },
    );
    setPrefs(targets.map((p) => ({ ...p, [field]: value })));
    try {
      await Promise.all(targets.map((p) => update({ data: { ...p, [field]: value } })));
      toast.success(`${value ? "Enabled" : "Disabled"} ${field.replace("_", "-")} everywhere`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  if (signedIn === false) {
    return (
      <div className="flex min-h-screen flex-col bg-background">
        <Header />
        <main className="mx-auto w-full max-w-md flex-1 px-4 py-16 sm:px-6">
          <p className="text-xs uppercase tracking-[0.25em] text-muted-foreground">
            Your Account
          </p>
          <h1 className="mt-3 text-3xl font-medium">Sign in first</h1>
          <p className="mt-3 text-sm text-muted-foreground">
            You need to be signed in to manage notification preferences.
          </p>
          <Link
            to="/auth"
            search={{ next: "/account/notifications/preferences" }}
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
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-10 sm:px-6">
        <Link
          to="/account/notifications"
          className="inline-flex items-center gap-1 text-xs uppercase tracking-[0.15em] text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to notifications
        </Link>
        <div className="mt-4 flex items-end justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-[0.25em] text-muted-foreground">
              Notifications
            </p>
            <h1 className="mt-2 text-3xl font-medium">Preferences</h1>
            <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
              Choose exactly what you want to hear about and how you want to hear about it.
              Changes save the moment you tap.
            </p>
          </div>
        </div>

        {/* Device push section */}
        <section className="mt-8 border border-border bg-card p-4 sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <h2 className="text-sm font-medium">Browser push on this device</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                {push.state === "unsupported"
                  ? "Your browser doesn't support push notifications."
                  : push.state === "denied"
                    ? "Push is blocked. Enable it in your browser site settings, then reload."
                    : push.isSubscribed
                      ? "This device is registered to receive push notifications."
                      : "Enable browser push to be notified in real time on this device."}
              </p>
            </div>
            {push.state !== "unsupported" &&
              (push.isSubscribed ? (
                <button
                  onClick={async () => {
                    await push.disable();
                    toast.success("Push disabled on this device");
                  }}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 border border-border px-4 py-2 text-xs uppercase tracking-[0.15em] hover:bg-muted"
                >
                  <BellOff className="h-3.5 w-3.5" /> Disable on this device
                </button>
              ) : (
                <button
                  onClick={async () => {
                    const r = await push.enable();
                    if (r.ok) toast.success("Push enabled on this device");
                    else toast.error(r.error ?? "Failed to enable push");
                  }}
                  className="btn-elenorm inline-flex shrink-0 items-center gap-1.5"
                >
                  <BellRing className="h-3.5 w-3.5" /> Enable on this device
                </button>
              ))}
          </div>
        </section>

        {/* Global channel switches */}
        <section className="mt-6 border border-border bg-card p-4 sm:p-5">
          <h2 className="text-xs uppercase tracking-[0.25em] text-muted-foreground">
            Turn a channel off everywhere
          </h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {CHANNELS.map((c) => {
              const Icon = c.icon;
              return (
                <div
                  key={c.key}
                  className="inline-flex items-center gap-2 border border-border bg-card px-3 py-2"
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span className="text-xs uppercase tracking-[0.1em]">{c.label}</span>
                  <button
                    onClick={() => setChannelForAll(c.key, true)}
                    className="ml-2 border border-border px-2 py-1 text-[10px] uppercase tracking-[0.1em] hover:bg-muted"
                  >
                    All on
                  </button>
                  <button
                    onClick={() => setChannelForAll(c.key, false)}
                    className="border border-border px-2 py-1 text-[10px] uppercase tracking-[0.1em] hover:bg-muted"
                  >
                    All off
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {/* Category cards */}
        <section className="mt-6">
          {loading ? (
            <p className="text-sm text-muted-foreground">Loading your preferences…</p>
          ) : (
            <ul className="grid grid-cols-1 gap-3">
              {CATEGORIES.map((cat) => {
                const p =
                  prefByCat.get(cat.key) ??
                  ({
                    category: cat.key,
                    in_app: true,
                    push: true,
                    email: true,
                  } as NotificationPrefs);
                const Icon = cat.icon;
                const anyOn = p.in_app || p.push || p.email;
                return (
                  <li
                    key={cat.key}
                    className="border border-border bg-card p-4 sm:p-5"
                  >
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                      <div className="flex min-w-0 items-start gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center border border-border">
                          <Icon className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-sm font-medium">{cat.title}</h3>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {cat.description}
                          </p>
                        </div>
                      </div>
                      <div className="inline-flex shrink-0 items-center gap-3">
                        <span className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
                          {anyOn ? "On" : "Off"}
                        </span>
                        <ElenormToggle
                          checked={anyOn}
                          onCheckedChange={(v) => setAllForCategory(p, v)}
                          ariaLabel={`Turn ${cat.title} ${anyOn ? "off" : "on"}`}
                        />
                      </div>
                    </div>

                    <div className="mt-4 grid grid-cols-1 gap-2 border-t border-border pt-4 sm:grid-cols-3">
                      {CHANNELS.map((c) => {
                        const ChIcon = c.icon;
                        const val = p[c.key];
                        return (
                          <button
                            key={c.key}
                            type="button"
                            role="switch"
                            aria-checked={val}
                            onClick={() => toggleChannel(p, c.key, !val)}
                            className={`group flex items-center justify-between gap-2 border px-3 py-2.5 transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-background active:scale-[0.98] ${
                              val
                                ? "border-foreground bg-foreground text-background"
                                : "border-border bg-background text-foreground hover:border-foreground"
                            }`}
                          >
                            <span className="inline-flex items-center gap-2 text-[11px] uppercase tracking-[0.15em]">
                              <ChIcon className="h-3.5 w-3.5" />
                              {c.label}
                            </span>
                            <span
                              className={`inline-flex h-4 w-4 items-center justify-center border transition-colors ${
                                val
                                  ? "border-background bg-background"
                                  : "border-border bg-background"
                              }`}
                              aria-hidden
                            >
                              {val && (
                                <span className="block h-2 w-2 bg-foreground" />
                              )}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <p className="mt-8 text-xs text-muted-foreground">
          Security alerts about your account are always delivered by email regardless of these
          settings, to keep your account safe.
        </p>
      </main>
      <Footer />
    </div>
  );
}
