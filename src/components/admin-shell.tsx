/**
 * Wrapper layout for every admin page: sidebar nav, top bar, mobile drawer.
 *
 * UI component. Import it from anywhere with:
 *   import { ... } from "@/components/admin-shell";
 */
import { Link, useRouterState, useNavigate } from "@tanstack/react-router";
import {
  LayoutDashboard,
  Package,
  ShoppingBag,
  LogOut,
  Settings,
  Users,
  KeyRound,
  ExternalLink,
  Ticket,
  CreditCard,
  UserRound,
  Star,
  Mail,
  Send,
  Undo2,
  Truck,
  Bell,
  Menu,
  X,
  ShieldCheck,
  Award,
  Layers,
  Sparkles,
  Wand2,
  History,
  DatabaseBackup,
  Flag,
  AlertTriangle,
  Search,
  SearchCode,
  MessagesSquare,
  Zap,
  HardDrive,
  Activity,
  Command,
  ShoppingCart,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useStorefrontUrl } from "@/lib/admin-host";
import { supabase } from "@/integrations/supabase/client";
import { useQueryClient } from "@tanstack/react-query";
import { AdminCapsProvider, useAdminCaps, roleLabel } from "@/hooks/use-admin-caps";
import { useFeatureFlags } from "@/hooks/use-feature-flag";
import { AdminNotificationBell } from "@/components/admin-notification-bell";
import { AdminVersionPill } from "@/components/admin/admin-version-pill";
import {
  AdminCommandPalette,
  pushRecent,
  type PaletteEntry,
} from "@/components/admin-command-palette";
import { AdminBreadcrumbs } from "@/components/admin-breadcrumbs";
import { AdminPwaHead } from "@/components/admin/admin-pwa-head";
import { clearAdminSession } from "@/lib/admin-session";
import { useAdminSessionPolicy } from "@/hooks/use-admin-session-policy";

type AdminPath =
  | "/admin"
  | "/admin/products"
  | "/admin/orders"
  | "/admin/customers"
  | "/admin/messages"
  | "/admin/reviews"
  | "/admin/promo-codes"
  | "/admin/payment-methods"
  | "/admin/settings"
  | "/admin/trust-badges"
  | "/admin/homepage"
  | "/admin/pages"
  | "/admin/admins"
  | "/admin/newsletter"
  | "/admin/waitlist"
  | "/admin/abandoned-carts"
  | "/admin/returns"
  | "/admin/pathao"
  | "/admin/steadfast"
  | "/admin/notifications"
  | "/admin/broadcasts"
  | "/admin/emails"
  | "/admin/account"
  | "/admin/ai/assistant"
  | "/admin/ai/history"
  | "/admin/ai/settings"
  | "/admin/backups"
  | "/admin/features"
  | "/admin/storage"
  | "/admin/errors"
  | "/admin/semantic-search"
  | "/admin/support"
  | "/admin/api-keys"
  | "/admin/search"
  | "/admin/rules"
  | "/admin/pwa"
  | "/admin/platform"
  | "/admin/pixel-events"
  | "/admin/security"
  | "/admin/system/changelog";

type NavItem = {
  to: AdminPath;
  label: string;
  icon: typeof LayoutDashboard;
  area: string; // capability area — hidden if user has no read access
  adminOnly?: boolean; // only visible to admin role
  flag?: string; // feature flag key — hidden when the flag is off
  exact?: boolean;
};

type NavGroup = { label: string; items: NavItem[] };

const groups: NavGroup[] = [
  {
    label: "Overview",
    items: [
      { to: "/admin", label: "Dashboard", icon: LayoutDashboard, area: "dashboard", exact: true },
    ],
  },
  {
    label: "Catalog",
    items: [
      { to: "/admin/products", label: "Products", icon: Package, area: "products" },
      { to: "/admin/homepage", label: "Homepage", icon: LayoutDashboard, area: "settings" },
      { to: "/admin/pages", label: "Pages (CMS)", icon: LayoutDashboard, area: "homepage" },
    ],
  },

  {
    label: "Sales",
    items: [
      { to: "/admin/orders", label: "Orders", icon: ShoppingBag, area: "orders" },
      { to: "/admin/returns", label: "Returns", icon: Undo2, area: "returns" },
      {
        to: "/admin/pathao",
        label: "Pathao",
        icon: Truck,
        area: "pathao",
        flag: "admin_pathao_dispatch",
      },
      {
        to: "/admin/steadfast",
        label: "Steadfast",
        icon: Truck,
        area: "pathao",
      },
    ],
  },
  {
    label: "Customers",
    items: [
      { to: "/admin/customers", label: "Customers", icon: UserRound, area: "customers" },
      { to: "/admin/messages", label: "Messages", icon: Mail, area: "customers" },
      {
        to: "/admin/reviews",
        label: "Reviews",
        icon: Star,
        area: "reviews",
        flag: "admin_reviews_moderation",
      },
    ],
  },
  {
    label: "Marketing",
    items: [
      {
        to: "/admin/promo-codes",
        label: "Promo Codes",
        icon: Ticket,
        area: "promos",
        flag: "promo_codes",
      },
      {
        to: "/admin/newsletter",
        label: "Newsletter",
        icon: Mail,
        area: "newsletter",
      },
      {
        to: "/admin/waitlist",
        label: "Restock Waitlist",
        icon: Bell,
        area: "newsletter",
        flag: "back_in_stock_notify",
      },
      {
        to: "/admin/abandoned-carts",
        label: "Abandoned Carts",
        icon: ShoppingCart,
        area: "newsletter",
        flag: "abandoned_cart_email",
      },
      { to: "/admin/emails", label: "Emails", icon: Send, area: "emails" },
      { to: "/admin/notifications", label: "Notifications", icon: Bell, area: "notifications" },
      {
        to: "/admin/broadcasts",
        label: "Broadcasts",
        icon: Bell,
        area: "notifications",
        flag: "admin_notifications_broadcast",
      },
    ],
  },
  {
    label: "AI Studio",
    items: [
      { to: "/admin/ai/assistant", label: "Product Assistant", icon: Wand2, area: "products" },
      { to: "/admin/ai/history", label: "AI History", icon: History, area: "settings" },
      {
        to: "/admin/semantic-search",
        label: "Semantic Search",
        icon: SearchCode,
        area: "settings",
      },
      {
        to: "/admin/support",
        label: "Support Chat",
        icon: MessagesSquare,
        area: "customers",
      },
      { to: "/admin/ai/settings", label: "AI Settings", icon: Sparkles, area: "settings" },
    ],
  },
  {
    label: "Automation",
    items: [
      {
        to: "/admin/rules",
        label: "Custom Rules",
        icon: Zap,
        area: "products",
        flag: "automation_rules",
      },
      { to: "/admin/search", label: "Search Engine", icon: SearchCode, area: "settings" },
      {
        to: "/admin/pixel-events",
        label: "Pixel Events",
        icon: Activity,
        area: "settings",
        adminOnly: true,
      },
    ],
  },
  {
    label: "System",
    items: [
      {
        to: "/admin/system/changelog",
        label: "Version Log",
        icon: History,
        area: "dashboard",
      },
      { to: "/admin/settings", label: "Site Settings", icon: Settings, area: "settings" },
      { to: "/admin/pwa", label: "PWA", icon: Settings, area: "settings" },
      { to: "/admin/trust-badges", label: "Trust Badges", icon: Award, area: "settings" },
      {
        to: "/admin/payment-methods",
        label: "Payment Methods",
        icon: CreditCard,
        area: "payment_methods",
      },

      { to: "/admin/admins", label: "Staff", icon: Users, area: "roles", adminOnly: true },
      {
        to: "/admin/features",
        label: "Feature Flags",
        icon: Flag,
        area: "settings",
        adminOnly: true,
      },
      {
        to: "/admin/errors",
        label: "Errors",
        icon: AlertTriangle,
        area: "settings",
        adminOnly: true,
      },
      {
        to: "/admin/api-keys",
        label: "API Keys",
        icon: KeyRound,
        // Admins and the owner role both hold api_keys access; the capability
        // map is authoritative so no adminOnly flag here.
        area: "api_keys",
      },
      {
        to: "/admin/backups",
        label: "Backup Center",
        icon: DatabaseBackup,
        area: "settings",
        adminOnly: true,
      },
      {
        to: "/admin/storage",
        label: "Storage",
        icon: HardDrive,
        area: "settings",
        adminOnly: true,
      },

      {
        to: "/admin/platform",
        label: "Platform",
        icon: Activity,
        area: "settings",
        adminOnly: true,
      },
      {
        to: "/admin/security",
        label: "Security",
        icon: ShieldCheck,
        area: "settings",
        adminOnly: true,
        flag: "admin_security_dashboard",
      },

      { to: "/admin/account", label: "Account", icon: KeyRound, area: "dashboard" },
    ],
  },
];

function currentPageTitle(pathname: string): string {
  for (const g of groups) {
    for (const n of g.items) {
      const hit = n.exact ? pathname === n.to : pathname.startsWith(n.to);
      if (hit) return n.label;
    }
  }
  return "Admin";
}

const PINNED_KEY = "admin_pinned_nav";

/** Pinned (favourite) admin destinations, persisted per browser. */
function usePinnedNav() {
  const [pinned, setPinned] = useState<string[]>([]);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(PINNED_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setPinned(parsed.filter((v) => typeof v === "string"));
      }
    } catch {
      /* ignore */
    }
  }, []);
  const toggle = (to: string) => {
    setPinned((prev) => {
      const next = prev.includes(to) ? prev.filter((p) => p !== to) : [...prev, to].slice(0, 8);
      try {
        localStorage.setItem(PINNED_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  };
  return { pinned, toggle };
}

function NavList({
  pathname,
  onNavigate,
  collapsed = false,
}: {
  pathname: string;
  onNavigate?: () => void;
  collapsed?: boolean;
}) {
  const caps = useAdminCaps();
  const flagsQ = useFeatureFlags();
  const navigate = useNavigate();
  const { pinned, toggle } = usePinnedNav();
  const offFlags = new Set(
    (flagsQ.data ?? []).filter((f) => !f.enabled || f.archived).map((f) => f.key),
  );
  const [filter, setFilter] = useState("");
  const q = filter.trim().toLowerCase();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const activeLinkRef = useRef<HTMLAnchorElement | null>(null);

  // Auto-scroll the active route item into view when page loads or route changes
  useEffect(() => {
    const timer = setTimeout(() => {
      activeLinkRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }, 50);
    return () => clearTimeout(timer);
  }, [pathname]);

  // Subtle keyboard shortcut: '/' focuses the menu search filter, 'Esc' clears and blurs
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Do not intercept if modifier keys are active
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === "/" && !collapsed) {
        const target = e.target as HTMLElement | null;
        const tagName = target?.tagName?.toLowerCase();
        const isEditable =
          target?.isContentEditable ||
          tagName === "input" ||
          tagName === "textarea" ||
          tagName === "select";

        if (!isEditable) {
          e.preventDefault();
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        }
      } else if (e.key === "Escape") {
        if (document.activeElement === searchInputRef.current) {
          e.preventDefault();
          setFilter("");
          searchInputRef.current?.blur();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [collapsed]);

  const isVisible = (n: NavItem, groupLabel: string, applyFilter: boolean) => {
    if (n.adminOnly && !caps.isAdmin) return false;
    if (n.flag && offFlags.has(n.flag)) return false;
    if (!caps.loading && (caps.can[n.area] ?? "") === "") return false;
    if (
      applyFilter &&
      q &&
      !n.label.toLowerCase().includes(q) &&
      !groupLabel.toLowerCase().includes(q)
    )
      return false;
    return true;
  };

  // Flattened, permission-filtered list — powers both pinned group and Enter-to-jump.
  const flat = useMemo(() => {
    const out: Array<NavItem & { group: string }> = [];
    for (const g of groups) for (const n of g.items) out.push({ ...n, group: g.label });
    return out;
  }, []);

  const matches = flat.filter((n) => isVisible(n, n.group, true));
  const pinnedItems = q
    ? []
    : pinned
        .map((to) => flat.find((n) => n.to === to))
        .filter((n): n is NavItem & { group: string } => !!n && isVisible(n, n.group, false));

  function renderItem(n: NavItem, groupKey: string) {
    const Icon = n.icon;
    const active = n.exact ? pathname === n.to : pathname.startsWith(n.to);
    const isPinned = pinned.includes(n.to);
    return (
      <div key={`${groupKey}-${n.to}`} className="group relative flex items-stretch">
        <Link
          to={n.to}
          ref={
            active
              ? (el) => {
                  if (el && groupKey !== "pinned") activeLinkRef.current = el;
                  else if (el && !activeLinkRef.current) activeLinkRef.current = el;
                }
              : undefined
          }
          onClick={onNavigate}
          title={collapsed ? n.label : undefined}
          className={`relative flex min-w-0 flex-1 items-center gap-3 px-4 py-2.5 text-xs uppercase tracking-[0.14em] transition-colors ${
            active
              ? "bg-foreground text-background"
              : "text-foreground/80 hover:bg-neutral-100 hover:text-foreground"
          } ${collapsed ? "justify-center px-2" : ""}`}
        >
          {active && !collapsed && (
            <span className="absolute left-0 top-0 h-full w-0.5 bg-background" aria-hidden />
          )}
          <Icon size={15} className="shrink-0" />
          {!collapsed && <span className="truncate">{n.label}</span>}
        </Link>
        {!collapsed && (
          <button
            type="button"
            onClick={() => toggle(n.to)}
            aria-label={isPinned ? `Unpin ${n.label}` : `Pin ${n.label}`}
            title={isPinned ? "Unpin" : "Pin to top"}
            className={`grid w-8 shrink-0 place-items-center transition-opacity ${
              active ? "text-background" : "text-muted-foreground hover:text-foreground"
            } ${isPinned ? "opacity-100" : "opacity-0 focus:opacity-100 group-hover:opacity-100"}`}
          >
            <Star size={12} className={isPinned ? "fill-current" : ""} />
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {!collapsed && (
        <div className="shrink-0 border-b border-border px-3 pb-2 pt-3">
          <div className="relative">
            <input
              ref={searchInputRef}
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && matches.length > 0) {
                  e.preventDefault();
                  setFilter("");
                  onNavigate?.();
                  navigate({ to: matches[0].to });
                }
                if (e.key === "Escape") {
                  e.preventDefault();
                  setFilter("");
                  searchInputRef.current?.blur();
                }
              }}
              placeholder="Filter menu… [/]"
              aria-label="Filter admin menu (Press / to focus, Esc to clear)"
              className="w-full border border-border bg-white px-2 py-1.5 pr-6 text-[11px] tracking-[0.05em] placeholder:text-muted-foreground focus:border-foreground focus:outline-none"
            />
            {!filter ? (
              <kbd className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 border border-border bg-neutral-50 px-1 py-0.5 text-[9px] font-mono text-muted-foreground">
                /
              </kbd>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setFilter("");
                  searchInputRef.current?.focus();
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                aria-label="Clear filter"
              >
                <X size={11} />
              </button>
            )}
          </div>
        </div>
      )}
      <nav className="flex-1 min-h-0 overflow-y-auto overscroll-contain py-3 scrollbar-sleek">
        {pinnedItems.length > 0 && (
          <div className="mb-4">
            {!collapsed && (
              <p className="px-4 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
                Pinned
              </p>
            )}
            {pinnedItems.map((n) => renderItem(n, "pinned"))}
          </div>
        )}
        {groups.map((g) => {
          const visible = g.items.filter((n) => isVisible(n, g.label, true));
          if (!visible.length) return null;
          return (
            <div key={g.label} className="mb-4">
              {!collapsed && (
                <p className="px-4 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
                  {g.label}
                </p>
              )}
              {visible.map((n) => renderItem(n, g.label))}
            </div>
          );
        })}
        {!collapsed && q && (
          <p className="px-4 py-2 text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
            {matches.length === 0
              ? `No menu match for “${filter}”`
              : `${matches.length} match${matches.length === 1 ? "" : "es"} — press Enter to open`}
          </p>
        )}
      </nav>
    </div>
  );
}

function RoleBadge() {
  const { role, loading } = useAdminCaps();
  if (loading || !role) return null;
  return (
    <div className="flex shrink-0 items-center gap-1.5 whitespace-nowrap border border-border px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.16em]">
      <ShieldCheck size={11} />
      {roleLabel(role)}
    </div>
  );
}

/** Shared sign-out used by the desktop shell and the mobile nav drawer. */
async function performAdminSignOut(qc: ReturnType<typeof useQueryClient>) {
  await qc.cancelQueries();
  qc.clear();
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
  // Drop the admin "Remember me" / trusted-device policy too.
  clearAdminSession();
  // Installed admin PWA (scope /admin) must stay inside its own scope.
  window.location.assign(
    typeof window !== "undefined" && window.location.pathname.startsWith("/admin")
      ? "/admin/login"
      : "/auth",
  );
}

/**
 * The admin slide-out navigation drawer, reusable outside AdminShell (used by
 * the Mobile Admin Experience v2 shell so it shares one navigation pattern).
 */
export function AdminMobileNavDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const qc = useQueryClient();
  const storefrontUrl = useStorefrontUrl();
  if (!open) return null;
  return (
    <>
      <button
        type="button"
        aria-label="Close navigation menu"
        className="fixed inset-0 z-[60] bg-black/40 cursor-default focus-visible:outline-none"
        onClick={onClose}
      />
      <aside className="animate-in slide-in-from-left fixed inset-y-0 left-0 z-[61] flex w-72 max-w-[85vw] flex-col border-r border-border bg-white shadow-2xl duration-200">
        <div className="flex shrink-0 items-center justify-between border-b border-border px-4 py-4">
          <Link to="/" className="text-sm font-semibold tracking-[0.25em]" onClick={onClose}>
            ELENORM
          </Link>
          <button
            aria-label="Close menu"
            className="text-muted-foreground hover:text-foreground"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>
        <NavList pathname={pathname} onNavigate={onClose} />
        <div className="mt-auto shrink-0 border-t border-border bg-white p-3">
          <div className="mb-2 flex items-center justify-between">
            <RoleBadge />
            <a
              href={storefrontUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1 text-[10px] uppercase tracking-[0.15em] text-muted-foreground hover:text-foreground"
            >
              <ExternalLink size={11} /> Site
            </a>
          </div>
          <AdminVersionPill className="mb-2 w-full justify-center" />
          <button
            onClick={() => void performAdminSignOut(qc)}
            className="flex w-full items-center gap-2 border border-border px-3 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
          >
            <LogOut size={13} /> Sign out
          </button>
        </div>
      </aside>
    </>
  );
}

function ReadOnlyBanner() {
  const { role, loading } = useAdminCaps();
  if (loading || role !== "viewer") return null;
  return (
    <div className="border-b border-border bg-neutral-100 px-4 py-2 text-center text-[11px] uppercase tracking-[0.16em] text-muted-foreground md:px-8">
      View-only role — editing is disabled
    </div>
  );
}

function AdminShellInner({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const qc = useQueryClient();
  const caps = useAdminCaps();
  const storefrontUrl = useStorefrontUrl();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [desktopCollapsed, setDesktopCollapsed] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const title = currentPageTitle(pathname);

  const paletteEntries = useMemo<PaletteEntry[]>(() => {
    const out: PaletteEntry[] = [];
    for (const g of groups) {
      for (const n of g.items) {
        out.push({
          to: n.to,
          label: n.label,
          group: g.label,
          area: n.area,
          adminOnly: n.adminOnly,
        });
      }
    }
    // Operational direct-action shortcuts
    out.push(
      {
        to: "/admin/orders?status=pending",
        label: "Orders: Pending Dispatch",
        group: "Quick Jump",
        area: "orders",
      },
      {
        to: "/admin/orders?status=confirmed",
        label: "Orders: Confirmed",
        group: "Quick Jump",
        area: "orders",
      },
      {
        to: "/admin/orders?status=shipped",
        label: "Orders: Out for Delivery",
        group: "Quick Jump",
        area: "orders",
      },
      {
        to: "/admin/products?status=low",
        label: "Products: Low Stock",
        group: "Quick Jump",
        area: "products",
      },
      {
        to: "/admin/products?status=out",
        label: "Products: Out of Stock",
        group: "Quick Jump",
        area: "products",
      },
      {
        to: "/admin/returns?status=pending",
        label: "Returns: Pending Review",
        group: "Quick Jump",
        area: "returns",
      },
    );
    return out;
  }, []);

  // hydrate collapsed pref
  useEffect(() => {
    try {
      const v = localStorage.getItem("admin_sidebar_collapsed");
      if (v === "1") setDesktopCollapsed(true);
    } catch {
      /* best-effort */
    }
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem("admin_sidebar_collapsed", desktopCollapsed ? "1" : "0");
    } catch {
      /* best-effort */
    }
  }, [desktopCollapsed]);

  // close drawer + track recent on route change
  useEffect(() => {
    setDrawerOpen(false);
    if (pathname.startsWith("/admin")) pushRecent(pathname);
  }, [pathname]);

  // Cmd/Ctrl+K opens palette
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === "k" || e.key === "K")) {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // redirect non-staff away
  useEffect(() => {
    if (!caps.loading && !caps.isStaff) {
      navigate({ to: "/", replace: true });
    }
  }, [caps.loading, caps.isStaff, navigate]);

  async function signOut() {
    await performAdminSignOut(qc);
  }

  // Admin portal session policy (Remember me / idle + absolute expiry).
  useAdminSessionPolicy();

  const sidebarWidth = desktopCollapsed ? "md:w-16" : "md:w-64";

  return (
    <div className="admin-panel flex min-h-screen bg-background text-foreground">
      <AdminPwaHead />

      {/* Desktop sidebar */}
      <aside
        className={`hidden ${sidebarWidth} shrink-0 border-r border-border bg-white transition-[width] duration-200 md:sticky md:top-0 md:h-screen md:flex md:flex-col z-30`}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-border px-4 py-4">
          {!desktopCollapsed ? (
            <Link to="/" className="text-sm font-semibold tracking-[0.25em]">
              ELENORM
            </Link>
          ) : (
            <Link to="/" className="mx-auto text-[10px] font-semibold tracking-[0.2em]">
              EL
            </Link>
          )}
          <div className="hidden items-center gap-1 md:flex">
            {!desktopCollapsed && caps.isStaff && <AdminNotificationBell />}
            <button
              onClick={() => setDesktopCollapsed((v) => !v)}
              aria-label={desktopCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-expanded={!desktopCollapsed}

              className="text-muted-foreground hover:text-foreground"
              title={desktopCollapsed ? "Expand" : "Collapse"}
            >
              <Menu size={16} />
            </button>
          </div>
        </div>
        <NavList pathname={pathname} collapsed={desktopCollapsed} />
        <div className="mt-auto shrink-0 border-t border-border bg-white p-3">
          {!desktopCollapsed && (
            <div className="mb-2 flex items-center justify-between">
              <RoleBadge />
              <a
                href={storefrontUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1 text-[10px] uppercase tracking-[0.15em] text-muted-foreground hover:text-foreground"
              >
                <ExternalLink size={11} /> Site
              </a>
            </div>
          )}
          {caps.isStaff && !desktopCollapsed && (
            <AdminVersionPill className="mb-2 w-full justify-center" />
          )}
          <button
            onClick={signOut}
            title="Sign out"
            className={`flex w-full items-center gap-2 border border-border px-3 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100 ${
              desktopCollapsed ? "justify-center" : ""
            }`}
          >
            <LogOut size={13} />
            {!desktopCollapsed && "Sign out"}
          </button>
        </div>
      </aside>

      {/* Mobile drawer */}
      {drawerOpen && (
        <>
          <button
            type="button"
            aria-label="Close navigation menu"
            className="fixed inset-0 z-[70] bg-black/40 cursor-default focus-visible:outline-none md:hidden"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="fixed inset-y-0 left-0 z-[75] flex w-72 max-w-[85vw] flex-col border-r border-border bg-white shadow-2xl md:hidden animate-in slide-in-from-left duration-200">
            <div className="flex shrink-0 items-center justify-between border-b border-border px-4 py-4 pt-[calc(1rem+env(safe-area-inset-top,0px))]">
              <Link
                to="/"
                className="text-sm font-semibold tracking-[0.25em]"
                onClick={() => setDrawerOpen(false)}
              >
                ELENORM
              </Link>
              <button
                aria-label="Close menu"
                className="text-muted-foreground hover:text-foreground"
                onClick={() => setDrawerOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            <NavList pathname={pathname} onNavigate={() => setDrawerOpen(false)} />
            <div className="mt-auto shrink-0 border-t border-border bg-white p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]">
              <div className="mb-2 flex items-center justify-between">
                <RoleBadge />
                <a
                  href={storefrontUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1 text-[10px] uppercase tracking-[0.15em] text-muted-foreground hover:text-foreground"
                >
                  <ExternalLink size={11} /> Site
                </a>
              </div>
              {caps.isStaff && <AdminVersionPill className="mb-2 w-full justify-center" />}
              <button
                onClick={signOut}
                className="flex w-full items-center gap-2 border border-border px-3 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
              >
                <LogOut size={13} /> Sign out
              </button>
            </div>
          </aside>
        </>
      )}

      <div className="flex min-h-screen min-w-0 flex-1 flex-col overflow-x-hidden">
        {/* Mobile header with iOS safe area inset support */}
        <header className="sticky top-0 z-30 flex min-h-14 items-center gap-2 border-b border-border bg-white/95 px-2.5 pt-[env(safe-area-inset-top,0px)] backdrop-blur md:hidden">
          <button
            type="button"
            aria-label="Open menu"
            onClick={() => setDrawerOpen(true)}
            className="grid h-10 w-10 shrink-0 place-items-center text-foreground/85 transition-colors hover:bg-neutral-100 hover:text-foreground"
          >
            <Menu size={19} strokeWidth={1.75} aria-hidden="true" />
          </button>
          <p className="min-w-0 flex-1 truncate text-left text-[11px] font-semibold uppercase tracking-[0.2em] text-foreground">
            {title}
          </p>
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              aria-label="Quick jump"
              onClick={() => setPaletteOpen(true)}
              className="grid h-10 w-10 shrink-0 place-items-center text-foreground/80 transition-colors hover:bg-neutral-100 hover:text-foreground"
            >
              <Search size={18} strokeWidth={1.75} aria-hidden="true" />
            </button>
            {caps.isStaff && <AdminNotificationBell />}
            <div className="hidden pl-1 sm:flex">
              <RoleBadge />
            </div>
          </div>
        </header>

        {/* Desktop topbar — breadcrumbs + palette trigger */}
        <div className="sticky top-0 z-20 hidden h-12 shrink-0 items-center justify-between border-b border-border bg-white/95 px-8 backdrop-blur md:flex">
          <AdminBreadcrumbs pathname={pathname} />
          <div className="flex items-center gap-2">
            <button
              onClick={() => setPaletteOpen(true)}
              className="inline-flex items-center gap-2 border border-border bg-neutral-50 px-3 py-1.5 text-[11px] uppercase tracking-[0.15em] text-muted-foreground transition-colors hover:border-foreground hover:text-foreground"
              aria-label="Open command palette (Cmd/Ctrl+K)"
            >
              <Command size={12} />
              Quick jump
              <span className="ml-1 flex items-center gap-0.5">
                <kbd className="border border-border bg-white px-1 py-0.5 text-[9px]">⌘</kbd>
                <kbd className="border border-border bg-white px-1 py-0.5 text-[9px]">K</kbd>
              </span>
            </button>
          </div>
        </div>

        <ReadOnlyBanner />

        <main className="min-w-0 flex-1 animate-fade-in overflow-x-hidden p-4 md:p-8 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))]">
          {children}
        </main>
      </div>

      <AdminCommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        entries={paletteEntries}
      />
    </div>
  );
}

export function AdminShell({ children }: { children: ReactNode }) {
  return (
    <AdminCapsProvider>
      <AdminShellInner>{children}</AdminShellInner>
    </AdminCapsProvider>
  );
}
