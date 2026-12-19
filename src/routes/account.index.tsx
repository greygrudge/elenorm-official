/**
 * The signed-in customer's account page (/account). Shows saved details, order history, reviewable items, and username management.
 *
 * TanStack Router picks this file up automatically because it lives in
 * src/routes/. The Route export defines URL, <head>, and component.
 */
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Header, Footer } from "@/components/site-chrome";
import { useFeatureFlag } from "@/hooks/use-feature-flag";
import { supabase } from "@/integrations/supabase/client";
import { getMyAccount, updateMyProfile } from "@/lib/account.functions";
import { listReviewableItems, type ReviewableItem } from "@/lib/reviews.functions";
import { checkUsernameAvailable, updateMyUsername } from "@/lib/username.functions";
import { normalizeUsername, usernameFormatError } from "@/lib/username";
import { useWishlist } from "@/lib/wishlist";
import {
  getLocalAccount,
  setLocalAccount,
  clearLocalAccount,
  mergeIntoLocal,
} from "@/lib/account-local";
import { formatBDT } from "@/lib/format";
import {
  AtSign,
  Award,
  Bell,
  ChevronRight,
  Heart,
  LayoutGrid,
  LogOut,
  Mail,
  MapPin,
  Package,
  Phone,
  Save,
  Star,
  Truck,
  User,
} from "lucide-react";

export const Route = createFileRoute("/account/")({
  head: () => ({
    meta: [{ title: "Your Account — ELENORM" }, { name: "robots", content: "noindex,nofollow" }],
  }),
  component: AccountPage,
});

// ----------------------------------------------------------------------------
// helpers
// ----------------------------------------------------------------------------

function statusLabel(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function statusTone(s: string): string {
  switch ((s || "").toLowerCase()) {
    case "delivered":
      return "border-emerald-700/40 text-emerald-700 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300";
    case "shipped":
    case "out_for_delivery":
    case "in_transit":
      return "border-blue-700/40 text-blue-700 bg-blue-50 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300";
    case "confirmed":
    case "processing":
      return "border-amber-700/40 text-amber-700 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300";
    case "cancelled":
    case "returned":
    case "failed":
      return "border-red-600/40 text-red-600 bg-red-50 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300";
    default:
      return "border-border text-muted-foreground bg-muted";
  }
}

function formatOrderDate(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatLocationLine(area?: string, district?: string, postalCode?: string) {
  const parts: string[] = [];
  const cleanArea = area?.trim();
  const cleanDistrict = district?.trim();
  const cleanPostal = postalCode?.trim();
  if (cleanArea) {
    const capArea = cleanArea.charAt(0).toUpperCase() + cleanArea.slice(1);
    if (!cleanDistrict || cleanArea.toLowerCase() !== cleanDistrict.toLowerCase()) {
      parts.push(capArea);
    }
  }
  if (cleanDistrict) parts.push(cleanDistrict);
  if (cleanPostal) parts.push(cleanPostal);
  return parts.join(", ");
}

function initialsFrom(name: string | null | undefined, email: string | null | undefined) {
  const src = (name || email || "").trim();
  if (!src) return "·";
  const parts = src.split(/[\s.@_-]+/).filter(Boolean);
  const chars = parts.slice(0, 2).map((p) => p[0]?.toUpperCase() ?? "");
  return chars.join("") || src[0]?.toUpperCase() || "·";
}

// ----------------------------------------------------------------------------
// gate
// ----------------------------------------------------------------------------

function AccountPage() {
  const navigate = useNavigate();
  const [checked, setChecked] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  // Admin flag: turning `account_dashboard` off hides the self-service account area.
  const accountEnabled = useFeatureFlag("account_dashboard").enabled;

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSignedIn(!!data.session);
      setChecked(true);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_ev, session) => {
      setSignedIn(!!session);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  if (!accountEnabled) {
    return (
      <div className="flex min-h-screen flex-col bg-background">
        <Header />
        <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-24 text-center sm:px-6">
          <h1 className="text-xl font-semibold">Account is temporarily unavailable</h1>
          <p className="mt-3 text-sm text-muted-foreground">
            We're doing some maintenance. Please check back shortly — you can still track an order
            from the Track Order page.
          </p>
        </main>
        <Footer />
      </div>
    );
  }

  if (!checked) {
    return (
      <div className="flex min-h-screen flex-col bg-background">
        <Header />
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-16 sm:px-6">
          <div className="h-6 w-40 animate-pulse bg-border" />
          <div className="mt-6 h-24 animate-pulse bg-muted" />
        </main>
        <Footer />
      </div>
    );
  }

  if (!signedIn) {
    return (
      <div className="flex min-h-screen flex-col bg-background">
        <Header />
        <main className="mx-auto w-full max-w-md flex-1 px-4 py-16 sm:px-6">
          <p className="text-xs uppercase tracking-[0.25em] text-muted-foreground">Your Account</p>
          <h1 className="mt-3 text-3xl font-medium">Sign in</h1>
          <p className="mt-3 text-sm text-muted-foreground">
            Sign in to see all your past orders in one place and skip re-typing your delivery
            details.
          </p>
          <Link to="/auth" search={{ next: "/account" }} className="btn-elenorm mt-6 inline-flex">
            Sign in or create account
          </Link>
          <p className="mt-6 text-xs text-muted-foreground">
            Guest checkout still works — you can also{" "}
            <Link to="/track-order" className="underline">
              track an order
            </Link>{" "}
            without signing in.
          </p>
        </main>
        <Footer />
      </div>
    );
  }

  return <AccountBody navigate={navigate} />;
}

// ----------------------------------------------------------------------------
// body
// ----------------------------------------------------------------------------

type Tab = "overview" | "orders" | "details" | "reviews";

function AccountBody({ navigate: _navigate }: { navigate: ReturnType<typeof useNavigate> }) {
  const getAccount = useServerFn(getMyAccount);
  const updateProfile = useServerFn(updateMyProfile);
  const { count: wishCount } = useWishlist();

  const [data, setData] = useState<Awaited<ReturnType<typeof getMyAccount>> | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState<Tab>("overview");
  const [form, setForm] = useState({
    display_name: "",
    phone: "",
    address: "",
    district: "",
    area: "",
    postal_code: "",
  });

  // Hydrate from localStorage instantly
  useEffect(() => {
    const local = getLocalAccount();
    setForm((f) => ({
      display_name: local.display_name ?? f.display_name,
      phone: local.phone ?? f.phone,
      address: local.address ?? f.address,
      district: local.district ?? f.district,
      area: local.area ?? f.area,
      postal_code: local.postal_code ?? f.postal_code,
    }));
  }, []);

  const loadRemote = () => {
    setLoadError(null);
    return getAccount()
      .then((res) => {
        setData(res);
        const p: any = res.profile ?? {};
        const merged = mergeIntoLocal({
          display_name: p.display_name,
          email: res.email,
          phone: p.phone,
          address: p.address,
          district: p.district,
          area: p.area,
          postal_code: p.postal_code,
          pathao_city_id: p.pathao_city_id,
          pathao_city_name: p.pathao_city_name,
          pathao_zone_id: p.pathao_zone_id,
          pathao_zone_name: p.pathao_zone_name,
          pathao_area_id: p.pathao_area_id,
          pathao_area_name: p.pathao_area_name,
        });
        setForm((f) => ({
          display_name: f.display_name || merged.display_name || "",
          phone: f.phone || merged.phone || "",
          address: f.address || merged.address || "",
          district: f.district || merged.district || "",
          area: f.area || merged.area || "",
          postal_code: f.postal_code || merged.postal_code || "",
        }));
        if (res.attached > 0)
          toast.success(
            `${res.attached} past order${res.attached === 1 ? "" : "s"} linked to your account.`,
          );
      })
      .catch((e) => {
        const msg = e?.message ?? "Failed to load account";
        setLoadError(msg);
        toast.error(msg);
      });
  };
  useEffect(() => {
    loadRemote();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setLocalAccount(form);
    toast.success("Saved to this browser");
    try {
      await updateProfile({ data: form });
    } catch (e: any) {
      toast.error(
        e?.message
          ? `Synced locally, but server save failed: ${e.message}`
          : "Server sync failed — your details are still saved on this device.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleSignOut() {
    clearLocalAccount();
    try {
      await supabase.auth.signOut({ scope: "local" });
    } catch {
      /* ignore */
    }
    try {
      Object.keys(localStorage)
        .filter((k) => k.startsWith("sb-") || k.includes("supabase"))
        .forEach((k) => localStorage.removeItem(k));
    } catch {
      /* ignore */
    }
    toast.success("Signed out");
    window.location.assign("/");
  }

  const orders = data?.orders ?? [];
  const stats = useMemo(() => {
    const total = orders.reduce((sum: number, o: any) => sum + (Number(o.total_bdt) || 0), 0);
    const inTransit = orders.filter((o: any) =>
      ["confirmed", "processing", "shipped", "out_for_delivery", "in_transit"].includes(
        (o.status || "").toLowerCase(),
      ),
    ).length;
    const delivered = orders.filter((o: any) => o.status === "delivered").length;
    return { count: orders.length, total, inTransit, delivered };
  }, [orders]);

  const memberSince = data?.orders?.length
    ? new Date(data.orders[data.orders.length - 1].created_at)
    : null;

  const email = data?.email ?? "";
  const displayName = form.display_name || email.split("@")[0] || "Your account";
  const initials = initialsFrom(form.display_name, email);
  const hasAddress = !!form.address && !!(form.area || form.district);

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Header />
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 sm:py-10">
        {/* ------- welcome header ------- */}
        <section className="flex flex-col gap-4 border-b border-border pb-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <div
              aria-hidden
              className="flex h-14 w-14 shrink-0 items-center justify-center rounded-[var(--ap-card-radius)] bg-foreground text-lg font-medium text-background shadow-[var(--ap-card-shadow)] sm:h-16 sm:w-16"
            >
              {initials}
            </div>
            <div data-clarity-mask="true" className="min-w-0">
              <p className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
                Welcome back
              </p>
              <h1 className="mt-1 truncate text-2xl font-medium sm:text-3xl">{displayName}</h1>
              {email && (
                <p className="mt-0.5 truncate text-xs text-muted-foreground sm:text-sm">
                  {email}
                  {memberSince && (
                    <>
                      <span className="mx-2 text-muted-foreground/60">·</span>
                      Customer since{" "}
                      {memberSince.toLocaleDateString(undefined, {
                        month: "short",
                        year: "numeric",
                      })}
                    </>
                  )}
                </p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/account/notifications"
              className="inline-flex min-h-[42px] items-center gap-2 rounded-[var(--ap-button-radius)] border border-border bg-card px-3.5 text-xs uppercase tracking-[0.15em] transition-colors hover:bg-muted"
            >
              <Bell size={13} /> Inbox
            </Link>
            <button
              type="button"
              onClick={handleSignOut}
              aria-label="Sign out"
              title="Sign out"
              className="uiverse-logout-btn"
            >
              <span className="uiverse-logout-sign" aria-hidden="true">
                <svg viewBox="0 0 512 512">
                  <path d="M377.9 105.9L500.7 228.7c7.2 7.2 11.3 17.1 11.3 27.3s-4.1 20.1-11.3 27.3L377.9 406.1c-6.4 6.4-15 9.9-24 9.9c-18.7 0-33.9-15.2-33.9-33.9l0-62.1-128 0c-17.7 0-32-14.3-32-32l0-64c0-17.7 14.3-32 32-32l128 0 0-62.1c0-18.7 15.2-33.9 33.9-33.9c9 0 17.6 3.6 24 9.9zM160 96L96 96c-17.7 0-32 14.3-32 32l0 256c0 17.7 14.3 32 32 32l64 0c17.7 0 32 14.3 32 32s-14.3 32-32 32l-64 0c-53 0-96-43-96-96L0 128C0 75 43 32 96 32l64 0c17.7 0 32 14.3 32 32s-14.3 32-32 32z" />
                </svg>
              </span>
              <span className="uiverse-logout-text">Logout</span>
            </button>
          </div>
        </section>

        {/* ------- stats ------- */}
        <section className="mt-6 grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
          <StatCard
            icon={<Package size={12} />}
            label="Orders"
            value={data ? String(stats.count) : "—"}
            hint={stats.delivered ? `${stats.delivered} delivered` : "Lifetime"}
          />
          <StatCard
            icon={<Truck size={12} />}
            label="In transit"
            value={data ? String(stats.inTransit) : "—"}
            hint={stats.inTransit ? "Being delivered" : "Nothing on the way"}
            emphasize={stats.inTransit > 0}
          />
          <StatCard
            icon={<Star size={12} />}
            label="Total spent"
            value={data ? formatBDT(stats.total) : "—"}
            hint="On this account"
          />
          <StatCard
            icon={<Heart size={12} />}
            label="Wishlist"
            value={String(wishCount)}
            hint={
              wishCount === 1
                ? "1 saved item →"
                : wishCount > 1
                  ? `${wishCount} saved items →`
                  : "View saved items →"
            }
            to="/wishlist"
          />
        </section>

        {/* ------- member loyalty tier ------- */}
        {data && (() => {
          const placed = stats.count;
          const tiers = [
            { id: "new", label: "New Member", min: 0, nextMin: 2, nextLabel: "Returning Member" },
            { id: "returning", label: "Returning Member", min: 2, nextMin: 4, nextLabel: "Frequent Member" },
            { id: "frequent", label: "Frequent Member", min: 4, nextMin: 10, nextLabel: "VIP Member" },
            { id: "vip", label: "VIP Member", min: 10, nextMin: null, nextLabel: null },
          ] as const;
          const current =
            placed >= 10 ? tiers[3] : placed >= 4 ? tiers[2] : placed >= 2 ? tiers[1] : tiers[0];
          const remaining = current.nextMin ? Math.max(0, current.nextMin - placed) : 0;
          const pct = current.nextMin
            ? Math.min(100, Math.round(((placed - current.min) / (current.nextMin - current.min)) * 100))
            : 100;
          return (
            <section
              aria-label="ELENORM Member Tier"
              className="mt-3 rounded-[var(--ap-card-radius)] border border-[var(--ap-card-border)] bg-[var(--ap-card-bg)] px-4 py-3.5 shadow-[var(--ap-card-shadow)]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <Award size={14} className="shrink-0 text-foreground" aria-hidden="true" />
                  <span className="font-medium uppercase tracking-[0.16em] text-foreground">
                    {current.label}
                  </span>
                </div>
                <span className="tabular-nums text-muted-foreground">
                  {current.nextLabel
                    ? `${remaining} more order${remaining === 1 ? "" : "s"} to unlock ${current.nextLabel}`
                    : `${placed} lifetime orders · Top tier unlocked`}
                </span>
              </div>
              <div
                className="mt-2.5 h-[2px] w-full bg-border"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={pct}
                aria-label="Progress to next member tier"
              >
                <div
                  className="h-full bg-foreground transition-[width] duration-300"
                  style={{ width: `${pct}%` }}
                />
              </div>
            </section>
          );
        })()}

        {/* ------- tabs ------- */}
        <nav
          role="tablist"
          aria-label="Account sections"
          className="mt-8 flex gap-1 overflow-x-auto border-b border-border text-xs uppercase tracking-[0.15em] sm:gap-2"
        >
          {(
            [
              { id: "overview", label: "Overview", icon: <LayoutGrid size={13} /> },
              {
                id: "orders",
                label: `Orders${stats.count ? ` (${stats.count})` : ""}`,
                icon: <Package size={13} />,
              },
              { id: "details", label: "Delivery details", icon: <MapPin size={13} /> },
              { id: "reviews", label: "Reviews", icon: <Star size={13} /> },
            ] as { id: Tab; label: string; icon: React.ReactNode }[]
          ).map((t) => (
            <button
              key={t.id}
              role="tab"
              type="button"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`!rounded-none inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap border-b-2 px-3.5 transition-colors sm:px-4 ${
                tab === t.id
                  ? "border-foreground font-medium text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              {t.icon}
              {t.label}
            </button>
          ))}
        </nav>

        {/* ------- panels ------- */}
        {tab === "overview" && (
          <div className="mt-8 grid gap-8 lg:grid-cols-2">
            <RecentOrdersCard
              orders={orders.slice(0, 3)}
              loading={data === null && !loadError}
              onViewAll={() => setTab("orders")}
            />
            <SavedAddressCard
              form={form}
              hasAddress={hasAddress}
              email={email}
              onEdit={() => setTab("details")}
            />
          </div>
        )}

        {tab === "orders" && (
          <div className="mt-8">
            <OrdersPanel
              orders={orders}
              loading={data === null && !loadError}
              loadError={loadError}
              onRetry={loadRemote}
            />
          </div>
        )}

        {tab === "details" && (
          <div className="mt-8 grid gap-6">
            <section className="rounded-[var(--ap-card-radius)] border border-[var(--ap-card-border)] bg-[var(--ap-card-bg)] p-5 shadow-[var(--ap-card-shadow)] sm:p-6">
              <h2 className="flex items-center gap-2 text-xs uppercase tracking-[0.25em] text-muted-foreground">
                <User size={12} /> Delivery details
              </h2>
              <p className="mt-2 text-sm text-muted-foreground">
                These auto-fill at checkout on this device and follow you across devices when you're
                signed in.
              </p>
              <form
                data-clarity-mask="true"
                onSubmit={handleSave}
                className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2"
              >
                <Field label="Full name">
                  <input
                    value={form.display_name}
                    onChange={(e) => setForm({ ...form, display_name: e.target.value })}
                    className={inputCls}
                    maxLength={120}
                    autoComplete="name"
                  />
                </Field>
                <Field label="Phone">
                  <input
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    className={inputCls}
                    maxLength={20}
                    autoComplete="tel"
                    inputMode="tel"
                  />
                </Field>
                <Field label="Address" full>
                  <input
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                    className={inputCls}
                    maxLength={500}
                    autoComplete="street-address"
                  />
                </Field>
                <Field label="Area">
                  <input
                    value={form.area}
                    onChange={(e) => setForm({ ...form, area: e.target.value })}
                    className={inputCls}
                    maxLength={40}
                    placeholder="dhaka / outside"
                  />
                </Field>
                <Field label="District">
                  <input
                    value={form.district}
                    onChange={(e) => setForm({ ...form, district: e.target.value })}
                    className={inputCls}
                    maxLength={80}
                    autoComplete="address-level1"
                  />
                </Field>
                <Field label="Postal code">
                  <input
                    value={form.postal_code}
                    onChange={(e) => setForm({ ...form, postal_code: e.target.value })}
                    className={inputCls}
                    maxLength={20}
                    autoComplete="postal-code"
                    inputMode="numeric"
                  />
                </Field>
                <div className="sm:col-span-2 pt-2">
                  <button
                    type="submit"
                    disabled={saving}
                    className="btn-elenorm inline-flex min-h-[44px] items-center gap-2 px-6 disabled:opacity-50"
                  >
                    <Save size={14} /> {saving ? "Saving…" : "Save details"}
                  </button>
                </div>
              </form>
            </section>

            <div className="grid gap-6 lg:grid-cols-2">
              <UsernameSection
                currentUsername={(data as any)?.profile?.username ?? null}
                onSaved={(u) =>
                  setData((d: any) => (d ? { ...d, profile: { ...d.profile, username: u } } : d))
                }
              />

              <section className="rounded-[var(--ap-card-radius)] border border-[var(--ap-card-border)] bg-[var(--ap-card-bg)] p-5 shadow-[var(--ap-card-shadow)] sm:p-6">
                <h2 className="flex items-center gap-2 text-xs uppercase tracking-[0.25em] text-muted-foreground">
                  <Bell size={12} /> Notifications
                </h2>
                <p className="mt-2 text-sm text-muted-foreground">
                  Manage order updates, restock alerts, and how we reach you.
                </p>
                <div className="mt-5 flex flex-wrap gap-2">
                  <Link
                    to="/account/notifications"
                    className="inline-flex min-h-[42px] items-center gap-2 rounded-[var(--ap-button-radius)] border border-border bg-card px-3.5 text-xs uppercase tracking-[0.15em] transition-colors hover:bg-muted"
                  >
                    <Bell size={12} /> Inbox
                  </Link>
                  <Link
                    to="/account/notifications/preferences"
                    className="inline-flex min-h-[42px] items-center gap-2 rounded-[var(--ap-button-radius)] border border-border bg-card px-3.5 text-xs uppercase tracking-[0.15em] transition-colors hover:bg-muted"
                  >
                    <Bell size={12} /> Preferences
                  </Link>
                </div>
              </section>
            </div>
          </div>
        )}

        {tab === "reviews" && (
          <div className="mt-8">
            <ReviewableItemsSection />
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}

// ----------------------------------------------------------------------------
// pieces
// ----------------------------------------------------------------------------

function StatCard({
  icon,
  label,
  value,
  hint,
  to,
  emphasize,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  hint?: string;
  to?: string;
  emphasize?: boolean;
}) {
  const inner = (
    <>
      <div className="flex items-center gap-2 text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
        {icon} {label}
      </div>
      <p
        className={`mt-3 text-xl font-medium tabular-nums sm:text-2xl ${
          emphasize ? "text-foreground" : ""
        }`}
      >
        {value}
      </p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </>
  );
  const cls =
    "block rounded-[var(--ap-card-radius)] border border-[var(--ap-card-border)] bg-[var(--ap-card-bg)] p-4 shadow-[var(--ap-card-shadow)] transition-colors hover:bg-muted/70 sm:p-5";
  return to ? (
    <Link to={to} className={cls}>
      {inner}
    </Link>
  ) : (
    <div className={cls}>{inner}</div>
  );
}

function RecentOrdersCard({
  orders,
  loading,
  onViewAll,
}: {
  orders: any[];
  loading: boolean;
  onViewAll: () => void;
}) {
  return (
    <section className="rounded-[var(--ap-card-radius)] border border-[var(--ap-card-border)] bg-[var(--ap-card-bg)] p-5 shadow-[var(--ap-card-shadow)] sm:p-6">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-xs uppercase tracking-[0.25em] text-muted-foreground">
          <Package size={12} /> Recent orders
        </h2>
        {orders.length > 0 && (
          <button
            type="button"
            onClick={onViewAll}
            className="inline-flex items-center gap-1 text-xs uppercase tracking-[0.15em] hover:underline"
          >
            View all <ChevronRight size={12} />
          </button>
        )}
      </div>
      {loading ? (
        <div className="mt-4 space-y-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-14 animate-pulse rounded-[var(--ap-radius)] bg-muted" />
          ))}
        </div>
      ) : orders.length === 0 ? (
        <div className="mt-4">
          <p className="text-sm text-muted-foreground">No orders yet.</p>
          <Link to="/shop" className="btn-elenorm mt-4 inline-flex">
            Browse the shop
          </Link>
        </div>
      ) : (
        <ul data-clarity-mask="true" className="mt-4 divide-y divide-border">
          {orders.map((o) => (
            <li key={o.id}>
              <Link
                to="/order/$id"
                params={{ id: o.id }}
                className="group -mx-2 flex items-center justify-between gap-3 rounded-[var(--ap-radius)] px-2.5 py-3 transition-colors hover:bg-muted/70"
              >
                <div className="min-w-0">
                  <p className="truncate font-mono text-xs font-medium">{o.order_number}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                    {formatOrderDate(o.created_at)} ·{" "}
                    <span className="font-medium text-foreground">{formatBDT(o.total_bdt)}</span>
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span
                    className={`inline-block rounded-[var(--ap-badge-radius)] border px-2.5 py-0.5 text-[10px] font-medium uppercase tracking-[0.1em] ${statusTone(
                      o.status,
                    )}`}
                  >
                    {statusLabel(o.status)}
                  </span>
                  <ChevronRight
                    size={14}
                    className="text-muted-foreground/50 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
                  />
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function SavedAddressCard({
  form,
  hasAddress,
  email,
  onEdit,
}: {
  form: {
    display_name: string;
    phone: string;
    address: string;
    area: string;
    district: string;
    postal_code: string;
  };
  hasAddress: boolean;
  email: string;
  onEdit: () => void;
}) {
  const locationLine = formatLocationLine(form.area, form.district, form.postal_code);
  return (
    <section className="rounded-[var(--ap-card-radius)] border border-[var(--ap-card-border)] bg-[var(--ap-card-bg)] p-5 shadow-[var(--ap-card-shadow)] sm:p-6">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-xs uppercase tracking-[0.25em] text-muted-foreground">
          <MapPin size={12} /> Delivery details
        </h2>
        <button
          type="button"
          onClick={onEdit}
          className="text-xs uppercase tracking-[0.15em] hover:underline"
        >
          Edit
        </button>
      </div>
      {hasAddress ? (
        <address className="mt-4 space-y-3 not-italic text-sm leading-relaxed">
          <div className="space-y-1">
            <p className="font-medium text-foreground">{form.display_name || "—"}</p>
            {form.phone && (
              <p className="flex items-center gap-2 text-xs text-muted-foreground">
                <Phone size={12} className="shrink-0" />
                <span>{form.phone}</span>
              </p>
            )}
            {email && (
              <p className="flex items-center gap-2 text-xs text-muted-foreground">
                <Mail size={12} className="shrink-0" />
                <span className="truncate">{email}</span>
              </p>
            )}
          </div>
          <div className="border-t border-border pt-3">
            <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
              Default shipping address
            </p>
            <p className="mt-1 text-foreground">{form.address}</p>
            {locationLine && <p className="text-xs text-muted-foreground">{locationLine}</p>}
          </div>
        </address>
      ) : (
        <div className="mt-4">
          <p className="text-sm text-muted-foreground">
            You haven't saved a delivery address yet. Add one now to skip typing at checkout.
          </p>
          <button
            type="button"
            onClick={onEdit}
            className="btn-elenorm mt-4 inline-flex items-center gap-2"
          >
            <Save size={14} /> Add details
          </button>
        </div>
      )}
    </section>
  );
}

function OrdersPanel({
  orders,
  loading,
  loadError,
  onRetry,
}: {
  orders: any[];
  loading: boolean;
  loadError: string | null;
  onRetry: () => void;
}) {
  if (loadError) {
    return (
      <div className="border border-red-600 bg-red-50 p-4 text-sm text-red-800">
        <p className="font-medium">Couldn't load your orders.</p>
        <p className="mt-1 text-xs">{loadError}</p>
        <button
          type="button"
          onClick={onRetry}
          className="mt-3 border border-red-700 px-3 py-1.5 text-xs uppercase tracking-[0.15em] hover:bg-red-100"
        >
          Retry
        </button>
      </div>
    );
  }
  if (loading) {
    return (
      <div className="space-y-2">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-16 animate-pulse bg-muted" />
        ))}
      </div>
    );
  }
  if (orders.length === 0) {
    return (
      <div className="rounded-[var(--ap-card-radius)] border border-[var(--ap-card-border)] bg-[var(--ap-card-bg)] p-8 text-center shadow-[var(--ap-card-shadow)]">
        <Package className="mx-auto text-muted-foreground" size={28} />
        <p className="mt-3 text-sm font-medium">No orders yet</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Once you place an order, it'll appear here.
        </p>
        <Link to="/shop" className="btn-elenorm mt-5 inline-flex">
          Browse the shop
        </Link>
      </div>
    );
  }
  return (
    <>
      {/* mobile cards */}
      <ul className="grid gap-2.5 sm:hidden">
        {orders.map((o) => (
          <li key={o.id}>
            <Link
              to="/order/$id"
              params={{ id: o.id }}
              className="block rounded-[var(--ap-card-radius)] border border-[var(--ap-card-border)] bg-[var(--ap-card-bg)] p-4 shadow-[var(--ap-card-shadow)] transition-colors hover:bg-muted/70"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-medium">{o.order_number}</span>
                <span
                  className={`inline-block rounded-[var(--ap-badge-radius)] border px-2.5 py-0.5 text-[10px] font-medium uppercase tracking-[0.1em] ${statusTone(
                    o.status,
                  )}`}
                >
                  {statusLabel(o.status)}
                </span>
              </div>
              <div className="mt-2 flex items-center justify-between text-xs text-muted-foreground">
                <span>{formatOrderDate(o.created_at)}</span>
                <span className="font-medium text-foreground tabular-nums">
                  {formatBDT(o.total_bdt)}
                </span>
              </div>
            </Link>
          </li>
        ))}
      </ul>
      {/* desktop table */}
      <div className="hidden overflow-x-auto rounded-[var(--ap-card-radius)] border border-[var(--ap-card-border)] bg-[var(--ap-card-bg)] shadow-[var(--ap-card-shadow)] sm:block">
        <table className="w-full text-sm">
          <thead className="border-b border-border bg-muted/60 text-left text-xs uppercase tracking-[0.1em] text-muted-foreground">
            <tr>
              <th className="p-3.5">Order</th>
              <th className="p-3.5">Date</th>
              <th className="p-3.5">Total</th>
              <th className="p-3.5">Status</th>
              <th className="p-3.5"></th>
            </tr>
          </thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.id} className="border-b border-border last:border-0 hover:bg-muted/50">
                <td className="p-3.5 font-mono text-xs font-medium">{o.order_number}</td>
                <td className="p-3.5 text-xs text-muted-foreground">
                  {formatOrderDate(o.created_at)}
                </td>
                <td className="p-3.5 font-medium tabular-nums">{formatBDT(o.total_bdt)}</td>
                <td className="p-3.5">
                  <span
                    className={`inline-block rounded-[var(--ap-badge-radius)] border px-2.5 py-0.5 text-[10px] font-medium uppercase tracking-[0.1em] ${statusTone(
                      o.status,
                    )}`}
                  >
                    {statusLabel(o.status)}
                  </span>
                </td>
                <td className="p-3.5 text-right">
                  <Link
                    to="/order/$id"
                    params={{ id: o.id }}
                    className="inline-flex items-center gap-1 text-xs uppercase tracking-[0.15em] hover:underline"
                  >
                    View <ChevronRight size={12} />
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function ReviewableItemsSection() {
  const load = useServerFn(listReviewableItems);
  const [items, setItems] = useState<ReviewableItem[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    load()
      .then((rows) => setItems(rows))
      .catch((e) => setErr(e?.message ?? "Failed to load"));
  }, [load]);

  if (err) {
    return (
      <div className="border border-border bg-card p-6 text-sm text-muted-foreground">
        Couldn't load review items. Try refreshing the page.
      </div>
    );
  }
  if (!items) {
    return (
      <div className="space-y-2">
        {[0, 1].map((i) => (
          <div key={i} className="h-20 animate-pulse bg-muted" />
        ))}
      </div>
    );
  }

  const pending = items.filter((it) => !it.review_id);
  const submitted = items.filter((it) => it.review_id);

  if (pending.length === 0 && submitted.length === 0) {
    return (
      <div className="rounded-[var(--ap-card-radius)] border border-[var(--ap-card-border)] bg-[var(--ap-card-bg)] p-8 text-center shadow-[var(--ap-card-shadow)]">
        <Star className="mx-auto text-muted-foreground" size={28} />
        <p className="mt-3 text-sm font-medium">Nothing to review yet</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Once an order is delivered, you'll be able to review the items here.
        </p>
      </div>
    );
  }

  return (
    <section>
      <h2 className="flex items-center gap-2 text-xs uppercase tracking-[0.25em] text-muted-foreground">
        <Star size={12} /> Ready to review
      </h2>
      {pending.length > 0 ? (
        <div className="mt-4 grid gap-3">
          {pending.map((it) => (
            <div
              key={`${it.order_id}-${it.product_id}`}
              className="flex items-center gap-4 rounded-[var(--ap-card-radius)] border border-[var(--ap-card-border)] bg-[var(--ap-card-bg)] p-3.5 shadow-[var(--ap-card-shadow)]"
            >
              {it.image_url ? (
                <img
                  src={it.image_url}
                  alt=""
                  width={56}
                  height={56}
                  loading="lazy"
                  decoding="async"
                  className="h-14 w-14 rounded-[var(--ap-radius)] border border-border object-cover"
                />
              ) : (
                <div className="h-14 w-14 rounded-[var(--ap-radius)] border border-border bg-muted" />
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{it.product_name}</p>
                <p className="text-xs text-muted-foreground">
                  Order <span className="font-mono">#{it.order_number}</span> · Delivered{" "}
                  {formatOrderDate(it.delivered_at)}
                </p>
              </div>
              <Link
                to="/product/$slug"
                params={{ slug: it.product_slug }}
                search={{ review: it.order_id }}
                className="btn-elenorm shrink-0"
              >
                Write review
              </Link>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">
          You've reviewed every delivered item — thank you.
        </p>
      )}

      {submitted.length > 0 && (
        <details className="mt-6 rounded-[var(--ap-card-radius)] border border-[var(--ap-card-border)] bg-[var(--ap-card-bg)] p-4 shadow-[var(--ap-card-shadow)]">
          <summary className="cursor-pointer text-xs uppercase tracking-[0.15em] text-muted-foreground">
            Your submitted reviews ({submitted.length})
          </summary>
          <ul className="mt-3 divide-y divide-border text-sm">
            {submitted.map((it) => (
              <li key={it.review_id} className="flex items-center justify-between gap-3 py-2">
                <span className="truncate">{it.product_name}</span>
                <span className="flex items-center gap-2 text-xs">
                  <span
                    className={`rounded-[var(--ap-badge-radius)] border px-2 py-0.5 uppercase tracking-[0.1em] ${
                      it.review_status === "approved"
                        ? "border-emerald-700/40 text-emerald-700 dark:border-emerald-800 dark:text-emerald-300"
                        : it.review_status === "rejected"
                          ? "border-red-600/40 text-red-600 dark:border-red-800 dark:text-red-300"
                          : "border-border text-muted-foreground"
                    }`}
                  >
                    {it.review_status}
                  </span>
                  {it.review_status === "pending" && (
                    <Link
                      to="/product/$slug"
                      params={{ slug: it.product_slug }}
                      search={{ review: it.order_id }}
                      className="underline"
                    >
                      Edit
                    </Link>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

const inputCls =
  "mt-2 w-full rounded-[var(--ap-input-radius)] border border-[var(--ap-input-border)] bg-[var(--ap-input-bg)] px-3 py-2 text-sm transition-colors focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground";

function Field({
  label,
  children,
  full,
}: {
  label: string;
  children: React.ReactNode;
  full?: boolean;
}) {
  return (
    <label className={`block ${full ? "sm:col-span-2" : ""}`}>
      <span className="text-xs uppercase tracking-[0.15em]">{label}</span>
      {children}
    </label>
  );
}

function UsernameSection({
  currentUsername,
  onSaved,
}: {
  currentUsername: string | null;
  onSaved: (u: string) => void;
}) {
  const check = useServerFn(checkUsernameAvailable);
  const save = useServerFn(updateMyUsername);
  const [value, setValue] = useState("");
  const [state, setState] = useState<{ status: "idle" | "checking" | "ok" | "bad"; msg?: string }>({
    status: "idle",
  });
  const [busy, setBusy] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setValue(currentUsername ?? "");
  }, [currentUsername]);

  useEffect(() => {
    const u = normalizeUsername(value);
    if (!u || u === currentUsername) {
      setState({ status: "idle" });
      return;
    }
    const fmt = usernameFormatError(u);
    if (fmt) {
      setState({ status: "bad", msg: fmt });
      return;
    }
    setState({ status: "checking" });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      try {
        const res = await check({ data: { username: u } });
        setState({ status: res.available ? "ok" : "bad", msg: res.reason ?? undefined });
      } catch (e) {
        setState({ status: "bad", msg: e instanceof Error ? e.message : "Check failed" });
      }
    }, 350);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [value, currentUsername, check]);

  async function handleSave() {
    const u = normalizeUsername(value);
    if (!u || u === currentUsername) return;
    setBusy(true);
    try {
      const res = await save({ data: { username: u } });
      toast.success("Username updated");
      onSaved(res.username);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to update username");
    } finally {
      setBusy(false);
    }
  }

  const changed = normalizeUsername(value) !== (currentUsername ?? "");
  const canSave = changed && state.status === "ok" && !busy;

  return (
    <section className="rounded-[var(--ap-card-radius)] border border-[var(--ap-card-border)] bg-[var(--ap-card-bg)] p-5 shadow-[var(--ap-card-shadow)] sm:p-6">
      <h2 className="flex items-center gap-2 text-xs uppercase tracking-[0.25em] text-muted-foreground">
        <AtSign size={12} /> Username
      </h2>
      <p className="mt-2 text-sm text-muted-foreground">
        You can sign in with your username or your email address.
      </p>
      <div className="mt-4 grid gap-3 sm:max-w-md">
        <div className="flex items-center gap-2">
          <span className="mt-2 text-muted-foreground">@</span>
          <input
            value={value}
            onChange={(e) => setValue(e.target.value.toLowerCase())}
            maxLength={30}
            className={inputCls + " flex-1"}
            placeholder="your.handle"
            autoComplete="username"
          />
        </div>
        {value && changed && (
          <p
            className={`text-xs ${state.status === "ok" ? "text-emerald-700" : state.status === "bad" ? "text-red-600" : "text-muted-foreground"}`}
          >
            {state.status === "checking"
              ? "Checking…"
              : state.status === "ok"
                ? "✓ Available"
                : state.status === "bad"
                  ? (state.msg ?? "Unavailable")
                  : ""}
          </p>
        )}
        <div>
          <button
            type="button"
            disabled={!canSave}
            onClick={handleSave}
            className="btn-elenorm disabled:opacity-40"
          >
            {busy ? "Saving…" : "Update username"}
          </button>
        </div>
      </div>
    </section>
  );
}
