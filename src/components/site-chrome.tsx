/**
 * Header and Footer components wrapped around every storefront page (logo, nav, cart icon, links).
 *
 * UI component. Import it from anywhere with:
 *   import { ... } from "@/components/site-chrome";
 */
import { Link, useRouterState } from "@tanstack/react-router";
import {
  ShoppingBag,
  Menu,
  X,
  Facebook,
  Instagram,
  Youtube,
  Heart,
  Search,
  MessageCircle,
  HelpCircle,
  ChevronRight,
  User,
  Shield,
  LogIn,
  LogOut,
  UserCog,
  Sun,
  Moon,
  Home,
  Store,
  Info,
  Mail,
  Truck,
  RotateCcw,
  FileText,
  Bell,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useCart } from "@/lib/cart";
import { useWishlist } from "@/lib/wishlist";
import { useFeatureFlag } from "@/hooks/use-feature-flag";
import { settingsQueryOptions, DEFAULT_SETTINGS } from "@/lib/settings";
import { NewsletterForm } from "@/components/newsletter-form";
import { AnnouncementBar } from "@/components/announcement-bar";
import { CampaignBanner } from "@/components/campaign-banner";
import { openCookiePreferences } from "@/components/cookie-consent";
import { TrustBadges } from "@/components/trust-badges";
import { supabase } from "@/integrations/supabase/client";
import { checkMyCapabilities } from "@/lib/authz.functions";
import { submitStaffAccessRequest, getMyStaffAccessRequest } from "@/lib/staff-access.functions";
import { GlobalSearch } from "@/components/global-search";
import { CustomerNotificationBell } from "@/components/customer-notification-bell";

import { toast } from "sonner";

function useSettings() {
  return useQuery(settingsQueryOptions).data ?? DEFAULT_SETTINGS;
}

function ColorModeToggleButton({ className = "" }: { className?: string }) {
  const [isDark, setIsDark] = useState(false);
  useEffect(() => {
    const sync = () => setIsDark(document.documentElement.classList.contains("dark"));
    sync();
    window.addEventListener("elenorm:color-mode", sync);
    return () => window.removeEventListener("elenorm:color-mode", sync);
  }, []);

  function handleToggle() {
    const next = !isDark;
    setIsDark(next);
    try {
      localStorage.setItem("elenorm_color_mode", next ? "dark" : "light");
    } catch {
      /* ignore */
    }
    document.documentElement.classList.toggle("dark", next);
    window.dispatchEvent(new Event("elenorm:color-mode"));
  }

  return (
    <button
      type="button"
      onClick={handleToggle}
      aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
      title={isDark ? "Light mode" : "Dark mode"}
      className={`motion-press inline-flex h-11 w-11 items-center justify-center rounded-[var(--ap-button-radius)] text-foreground/75 transition-colors hover:bg-muted/60 hover:text-foreground ${className}`}
    >
      {isDark ? (
        <Sun size={18} strokeWidth={1.65} aria-hidden="true" />
      ) : (
        <Moon size={18} strokeWidth={1.65} aria-hidden="true" />
      )}
    </button>
  );
}

// Watches auth session and exposes both userId and staff-role flag.
function useAuthSession(): { userId: string | null; isStaff: boolean } {
  const [userId, setUserId] = useState<string | null>(null);
  useEffect(() => {
    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (mounted) setUserId(data.session?.user?.id ?? null);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => {
      setUserId(session?.user?.id ?? null);
    });
    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, []);
  const fetchCaps = useServerFn(checkMyCapabilities);
  const q = useQuery({
    queryKey: ["header-staff-check", userId],
    queryFn: () => fetchCaps(),
    enabled: !!userId,
    staleTime: 60_000,
    retry: false,
  });
  return { userId, isStaff: !!q.data?.isStaff };
}

function whatsappHref(raw: string): string | null {
  const v = (raw || "").trim();
  if (!v) return null;
  if (/^https?:\/\//i.test(v)) return v;
  const digits = v.replace(/[^\d]/g, "");
  if (digits.length < 7) return null;
  return `https://wa.me/${digits}`;
}

export function Header() {
  const { count, openCart } = useCart();
  const { count: wishCount } = useWishlist();
  const wishlistEnabled = useFeatureFlag("wishlist").enabled;
  const notificationCenterEnabled = useFeatureFlag("notification_center").enabled;
  const { userId, isStaff } = useAuthSession();
  const signedIn = !!userId;

  const [open, setOpen] = useState(false);
  // `closing` keeps the drawer mounted for the length of its exit animation.
  // Without it the panel vanishes instantly on close, which reads as a glitch
  // next to its animated entrance.
  const [closing, setClosing] = useState(false);
  const closeTimer = useRef<number | null>(null);
  const drawerRef = useRef<HTMLElement | null>(null);
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);

  function closeMenu() {
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
    setClosing(true);
    closeTimer.current = window.setTimeout(() => {
      setOpen(false);
      setClosing(false);
      closeTimer.current = null;
    }, 180);
  }
  function openMenu() {
    if (closeTimer.current) {
      window.clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
    setClosing(false);
    setOpen(true);
  }
  useEffect(
    () => () => {
      if (closeTimer.current) window.clearTimeout(closeTimer.current);
    },
    [],
  );

  const [staffModalOpen, setStaffModalOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [shortcutMod, setShortcutMod] = useState("Ctrl");
  const [scrolled, setScrolled] = useState(false);
  const [headerHidden, setHeaderHidden] = useState(false);
  const lastScrollY = useRef(0);
  const pathname = useRouterState({ select: (st) => st.location.pathname });

  useEffect(() => {
    if (/(Mac|iPhone|iPad|iPod)/i.test(navigator.platform || navigator.userAgent)) {
      setShortcutMod("⌘");
    }
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === "k" || e.key === "K") && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setSearchOpen(true);
      } else if (
        e.key === "/" &&
        (document.activeElement?.tagName ?? "").toLowerCase() !== "input" &&
        (document.activeElement?.tagName ?? "").toLowerCase() !== "textarea"
      ) {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY;
      setScrolled(y > 8);
      if (y > 96 && y > lastScrollY.current + 6) {
        setHeaderHidden(true);
      } else if (y < lastScrollY.current - 6 || y <= 40) {
        setHeaderHidden(false);
      }
      lastScrollY.current = y;
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    // Move focus into the dialog so screen-reader and keyboard users land
    // inside it, and keep Tab cycling within it while it is open.
    const opener = document.activeElement as HTMLElement | null;
    const focusables = () =>
      Array.from(
        drawerRef.current?.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      ).filter((el) => el.offsetParent !== null);
    const raf = window.requestAnimationFrame(() => {
      (focusables()[0] ?? drawerRef.current)?.focus?.();
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        closeMenu();
        return;
      }
      if (e.key !== "Tab") return;
      const items = focusables();
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey && (active === first || !drawerRef.current?.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKey);
      // Return focus where the user left it (falls back to the menu button).
      (menuButtonRef.current ?? opener)?.focus?.();
    };
  }, [open]);

  const s = useSettings();
  const storefrontCfg = {
    ...DEFAULT_SETTINGS.layout.storefront,
    ...(s.layout?.storefront ?? {}),
  };
  const showVisitorColorToggle = s.layout?.color_mode === "visitor-toggle";
  const headerBehavior = storefrontCfg.header_behavior ?? "sticky";
  const headerSurface = storefrontCfg.header_surface ?? "solid";
  const headerLayout = storefrontCfg.header_layout ?? "center-logo";
  const isHomeHero = pathname === "/";

  const positionClass =
    headerBehavior === "static"
      ? "relative z-50"
      : headerBehavior === "hide-on-scroll"
        ? `sticky top-0 z-50 transition-transform duration-200 ${headerHidden && !open ? "-translate-y-full" : "translate-y-0"}`
        : "sticky top-0 z-50";

  const surfaceClass =
    headerSurface === "frosted"
      ? "bg-background/85 backdrop-blur-md"
      : headerSurface === "transparent-hero" && isHomeHero && !scrolled
        ? "bg-transparent border-transparent"
        : headerSurface === "transparent-hero"
          ? "bg-background/90 backdrop-blur-md"
          : "bg-background";

  const wa = whatsappHref(s.socials.whatsapp);

  const navLinks = [
    { to: "/", label: "Home" },
    { to: "/shop", label: "Shop" },
    { to: "/about", label: "About" },
    { to: "/contact", label: "Contact" },
  ] as const;

  async function handleSignOut() {
    setOpen(false);
    try {
      // scope: 'local' avoids a hard failure if the server-side token is
      // already invalid/expired — we still clear the local session.
      await supabase.auth.signOut({ scope: "local" });
    } catch {
      // ignore — we force-clear below
    }
    try {
      // Belt-and-braces: nuke any lingering supabase auth keys.
      Object.keys(localStorage)
        .filter((k) => k.startsWith("sb-") || k.includes("supabase"))
        .forEach((k) => localStorage.removeItem(k));
    } catch {
      /* ignore */
    }
    toast.success("Signed out");
    // Hard redirect guarantees every in-memory cache / loader is reset.
    window.location.assign("/");
  }

  return (
    <>
      {storefrontCfg.show_announcement_bar !== false && (
        <AnnouncementBar announcement={s.announcement} />
      )}
      <CampaignBanner />
      <header
        data-scrolled={scrolled ? "true" : "false"}
        data-header-surface={headerSurface}
        className={`${positionClass} ${surfaceClass} isolate transition-[background-color,border-color,transform] duration-200 ${
          scrolled
            ? "border-b border-border/80 shadow-[0_1px_3px_rgba(0,0,0,0.04)]"
            : headerSurface === "transparent-hero" && isHomeHero
              ? "border-b border-transparent"
              : "border-b border-border/60"
        }`}
      >
        {/*
          Storefront header supports centered-wordmark (3-col grid) and
          left-logo flex layouts, driven by Admin → Settings → Appearance.
        */}
        <div
          className={`mx-auto h-16 sm:h-[72px] w-full max-w-[var(--ap-container-max)] items-center gap-1.5 sm:gap-2 px-3 sm:px-6 lg:px-8 ${
            headerLayout === "left-logo"
              ? "flex justify-between"
              : "grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]"
          }`}
        >
          {/* Left: symmetrical mobile menu + search / clean desktop nav */}
          <div className="flex min-w-0 items-center justify-start gap-0.5">
            <button
              type="button"
              ref={menuButtonRef}
              aria-label="Open navigation menu"
              title="Menu"
              aria-expanded={open}
              aria-haspopup="dialog"
              className="motion-press -ml-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--ap-button-radius)] text-foreground/80 hover:bg-muted/60 hover:text-foreground transition-colors md:hidden"
              onClick={openMenu}
            >
              <Menu size={19} strokeWidth={1.65} aria-hidden="true" />
            </button>

            {headerLayout !== "left-logo" && (
              <button
                type="button"
                aria-label="Search"
                title={`Search (${shortcutMod} K)`}
                onClick={() => setSearchOpen(true)}
                className="motion-press inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--ap-button-radius)] text-foreground/75 transition-colors hover:bg-muted/60 hover:text-foreground md:hidden"
              >
                <Search size={18} strokeWidth={1.65} aria-hidden="true" />
              </button>
            )}

            {headerLayout === "left-logo" && (
              <Link
                to="/"
                className="mr-4 sm:mr-6 lg:mr-8 text-[15px] sm:text-[18px] md:text-[19px] font-semibold tracking-[0.22em] sm:tracking-[0.28em] whitespace-nowrap"
              >
                {s.brand.logo_text || s.brand.name}
              </Link>
            )}

            <nav
              aria-label="Primary navigation"
              className="uiverse-nav hidden items-center gap-5 md:flex lg:gap-8"
            >
              {navLinks.map((l) => (
                <Link
                  key={l.to}
                  to={l.to}
                  activeOptions={{ exact: l.to === "/" }}
                  className="uiverse-nav-link motion-link-underline relative whitespace-nowrap py-1 text-[11px] font-medium uppercase tracking-[0.18em] text-foreground/65 transition-colors duration-160 hover:text-foreground"
                  activeProps={{
                    className:
                      "uiverse-nav-link motion-link-underline relative whitespace-nowrap py-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-foreground",
                  }}
                >
                  {l.label}
                </Link>
              ))}
            </nav>
          </div>

          {/* Center: wordmark (only in center-logo layout) */}
          {headerLayout !== "left-logo" && (
            <Link
              to="/"
              className="justify-self-center text-[15px] sm:text-[18px] md:text-[19px] font-semibold tracking-[0.22em] mr-[-0.22em] sm:tracking-[0.26em] sm:mr-[-0.26em] md:tracking-[0.28em] md:mr-[-0.28em] whitespace-nowrap"
            >
              {s.brand.logo_text || s.brand.name}
            </Link>
          )}

          {/* Right: uniform utility icon cluster (symmetrical 2+2 on mobile) */}
          <div className="flex items-center justify-end gap-0.5 lg:gap-1 -mr-2">
            <button
              type="button"
              aria-label="Search"
              title={`Search (${shortcutMod} K)`}
              onClick={() => setSearchOpen(true)}
              className={`motion-press h-11 w-11 shrink-0 items-center justify-center rounded-[var(--ap-button-radius)] text-foreground/75 transition-colors hover:bg-muted/60 hover:text-foreground ${
                headerLayout !== "left-logo" ? "hidden md:inline-flex" : "inline-flex"
              }`}
            >
              <Search size={18} strokeWidth={1.65} aria-hidden="true" />
            </button>
            {showVisitorColorToggle && (
              <ColorModeToggleButton className="hidden sm:inline-flex shrink-0" />
            )}
            {wishlistEnabled && (
              <Link
                to="/wishlist"
                className="motion-press relative hidden sm:inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--ap-button-radius)] text-foreground/75 hover:bg-muted/60 hover:text-foreground transition-colors"
                aria-label={
                  wishCount > 0
                    ? `Wishlist, ${wishCount} saved item${wishCount === 1 ? "" : "s"}`
                    : "Wishlist"
                }
              >
                <Heart size={18} strokeWidth={1.65} aria-hidden="true" />
                {wishCount > 0 && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute right-1.5 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-[var(--ap-badge-radius)] bg-foreground px-1 text-[9px] font-semibold tabular-nums leading-none text-background"
                  >
                    {wishCount}
                  </span>
                )}
              </Link>
            )}
            {notificationCenterEnabled && signedIn && (
              <span className="hidden sm:inline-flex h-11 w-11 shrink-0 items-center justify-center">
                <CustomerNotificationBell />
              </span>
            )}
            <Link
              to="/account"
              className="motion-press inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--ap-button-radius)] text-foreground/75 hover:bg-muted/60 hover:text-foreground transition-colors"
              aria-label="Account"
            >
              <User size={18} strokeWidth={1.65} aria-hidden="true" />
            </Link>
            <button
              type="button"
              onClick={() => openCart()}
              className="motion-press relative inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--ap-button-radius)] text-foreground/85 hover:bg-muted/60 hover:text-foreground transition-colors"
              aria-label={
                count > 0 ? `Shopping Bag, ${count} item${count === 1 ? "" : "s"}` : "Shopping Bag"
              }
            >
              <ShoppingBag size={18} strokeWidth={1.65} aria-hidden="true" />
              {count > 0 && (
                // Keyed on the count so every change remounts the badge and
                // replays the bump — otherwise the entrance animation only
                // ever runs for the first item added.
                <span
                  key={count}
                  aria-hidden="true"
                  className="motion-bump pointer-events-none absolute right-1.5 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-[var(--ap-badge-radius)] bg-foreground px-1 text-[9px] font-semibold tabular-nums leading-none text-background"
                >
                  {count}
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Slide-in drawer */}
      {open && (
        <>
          <button
            type="button"
            aria-label="Close menu"
            tabIndex={-1}
            className={`fixed inset-0 z-[60] rounded-none bg-black/50 ${closing ? "animate-out fade-out duration-150" : "animate-in fade-in duration-200"}`}
            onClick={closeMenu}
          />
          <aside
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="Site menu"
            tabIndex={-1}
            className={`uiverse-drawer-panel fixed left-0 top-0 z-[61] flex h-full w-[74%] max-w-[280px] flex-col bg-background shadow-2xl outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-foreground ${closing ? "animate-out slide-out-to-left duration-150" : "animate-in slide-in-from-left duration-200"}`}
          >
            <div className="flex h-14 items-center justify-between border-b border-border px-4">
              <span className="text-[13px] font-semibold tracking-[0.22em]">
                {s.brand.logo_text || s.brand.name}
              </span>
              <button
                type="button"
                aria-label="Close menu"
                onClick={closeMenu}
                className="motion-press -mr-2 inline-flex h-11 w-11 items-center justify-center hover:bg-muted"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <nav className="flex-1 overflow-y-auto px-2 py-3">
              <DrawerGroup label="Browse">
                {navLinks.map((l) => {
                  const icon =
                    l.to === "/" ? (
                      <Home size={14} />
                    ) : l.to === "/shop" ? (
                      <Store size={14} />
                    ) : l.to === "/about" ? (
                      <Info size={14} />
                    ) : (
                      <Mail size={14} />
                    );
                  const active = l.to === "/" ? pathname === "/" : pathname.startsWith(l.to);
                  return (
                    <DrawerLink
                      key={l.to}
                      to={l.to}
                      onClose={() => closeMenu()}
                      icon={icon}
                      active={active}
                    >
                      {l.label}
                    </DrawerLink>
                  );
                })}
                <DrawerLink
                  to="/search"
                  onClose={() => closeMenu()}
                  icon={<Search size={14} />}
                  active={pathname.startsWith("/search")}
                >
                  Search
                </DrawerLink>
                {wishlistEnabled && (
                  <DrawerLink
                    to="/wishlist"
                    onClose={() => closeMenu()}
                    icon={<Heart size={14} />}
                    badge={wishCount > 0 ? wishCount : undefined}
                    active={pathname.startsWith("/wishlist")}
                  >
                    Wishlist
                  </DrawerLink>
                )}
              </DrawerGroup>

              <DrawerGroup label="Account" icon={<User size={11} />} divided>
                {signedIn ? (
                  <>
                    <DrawerLink
                      to="/account"
                      onClose={() => closeMenu()}
                      icon={<UserCog size={14} />}
                      active={pathname === "/account"}
                    >
                      My account
                    </DrawerLink>
                    {notificationCenterEnabled && (
                      <DrawerLink
                        to="/account/notifications"
                        onClose={() => closeMenu()}
                        icon={<Bell size={14} />}
                        active={pathname.startsWith("/account/notifications")}
                      >
                        Notifications
                      </DrawerLink>
                    )}
                    <DrawerLink
                      to="/track-order"
                      onClose={() => closeMenu()}
                      icon={<Truck size={14} />}
                      active={pathname.startsWith("/track-order")}
                    >
                      Track order
                    </DrawerLink>
                    <DrawerLink
                      to="/cart"
                      onClose={() => closeMenu()}
                      icon={<ShoppingBag size={14} />}
                      badge={count > 0 ? count : undefined}
                      active={pathname.startsWith("/cart")}
                    >
                      Cart
                    </DrawerLink>
                    {!isStaff && (
                      <DrawerAction
                        icon={<Shield size={14} />}
                        onClick={() => {
                          closeMenu();
                          setStaffModalOpen(true);
                        }}
                      >
                        Request staff access
                      </DrawerAction>
                    )}
                    {isStaff && (
                      <DrawerLink
                        to="/admin"
                        onClose={() => closeMenu()}
                        icon={<Shield size={14} />}
                        active={pathname.startsWith("/admin")}
                      >
                        Admin panel
                      </DrawerLink>
                    )}
                    <DrawerAction icon={<LogOut size={14} />} onClick={handleSignOut}>
                      Sign out
                    </DrawerAction>
                  </>
                ) : (
                  <>
                    <DrawerLink
                      to="/auth"
                      onClose={() => closeMenu()}
                      icon={<LogIn size={14} />}
                      active={pathname.startsWith("/auth")}
                    >
                      Sign in
                    </DrawerLink>
                    <DrawerLink
                      to="/track-order"
                      onClose={() => closeMenu()}
                      icon={<Truck size={14} />}
                      active={pathname.startsWith("/track-order")}
                    >
                      Track order
                    </DrawerLink>
                    <DrawerLink
                      to="/cart"
                      onClose={() => closeMenu()}
                      icon={<ShoppingBag size={14} />}
                      badge={count > 0 ? count : undefined}
                      active={pathname.startsWith("/cart")}
                    >
                      Cart
                    </DrawerLink>
                  </>
                )}
              </DrawerGroup>

              <DrawerGroup label="Help" icon={<HelpCircle size={11} />} divided>
                <DrawerLink
                  to="/shipping"
                  onClose={() => closeMenu()}
                  icon={<RotateCcw size={14} />}
                  active={pathname.startsWith("/shipping")}
                >
                  Shipping &amp; returns
                </DrawerLink>
                <DrawerLink
                  to="/privacy"
                  onClose={() => closeMenu()}
                  icon={<FileText size={14} />}
                  active={pathname.startsWith("/privacy")}
                >
                  Privacy
                </DrawerLink>
                <DrawerLink
                  to="/terms"
                  onClose={() => closeMenu()}
                  icon={<FileText size={14} />}
                  active={pathname.startsWith("/terms")}
                >
                  Terms
                </DrawerLink>
              </DrawerGroup>

              <DrawerGroup label="Connect" divided>
                <div className="flex flex-wrap gap-2 px-3 py-1.5">
                  {s.socials.facebook && (
                    <SocialIcon href={s.socials.facebook} label="Facebook">
                      <Facebook size={14} />
                    </SocialIcon>
                  )}
                  {s.socials.instagram && (
                    <SocialIcon href={s.socials.instagram} label="Instagram">
                      <Instagram size={14} />
                    </SocialIcon>
                  )}
                  {s.socials.youtube && (
                    <SocialIcon href={s.socials.youtube} label="YouTube">
                      <Youtube size={14} />
                    </SocialIcon>
                  )}
                  {s.socials.tiktok && (
                    <SocialIcon href={s.socials.tiktok} label="TikTok">
                      <TikTokIcon size={14} />
                    </SocialIcon>
                  )}
                  {wa && (
                    <SocialIcon href={wa} label="WhatsApp">
                      <MessageCircle size={14} />
                    </SocialIcon>
                  )}
                </div>
              </DrawerGroup>
            </nav>
          </aside>
        </>
      )}

      <GlobalSearch open={searchOpen} onClose={() => setSearchOpen(false)} />
      {staffModalOpen && <RequestStaffAccessModal onClose={() => setStaffModalOpen(false)} />}
    </>
  );
}

function DrawerGroup({
  label,
  icon,
  divided,
  children,
}: {
  label: string;
  icon?: React.ReactNode;
  divided?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={divided ? "mt-2 border-t border-border/60 pt-1" : "mb-1"}>
      <p className="flex items-center gap-1.5 px-3 pb-1.5 pt-2.5 text-[9px] font-medium uppercase tracking-[0.25em] text-muted-foreground">
        {icon}
        {label}
      </p>
      <div className="flex flex-col gap-0.5">{children}</div>
    </div>
  );
}

function DrawerLink({
  to,
  onClose,
  children,
  icon,
  badge,
  active,
}: {
  to: string;
  onClose: () => void;
  children: React.ReactNode;
  icon?: React.ReactNode;
  badge?: number;
  active?: boolean;
}) {
  return (
    <Link
      to={to}
      onClick={onClose}
      aria-current={active ? "page" : undefined}
      className={`uiverse-drawer-link group flex min-h-[42px] w-full items-center justify-between gap-2 px-3 py-2 text-[12px] uppercase tracking-[0.14em] transition-colors ${
        active ? "bg-muted font-medium text-foreground" : "hover:bg-muted/80"
      }`}
    >
      <span className="flex items-center gap-2.5">
        {icon && (
          <span className={`w-4 shrink-0 ${active ? "text-foreground" : "text-muted-foreground"}`}>
            {icon}
          </span>
        )}
        <span>{children}</span>
      </span>
      <span className="flex items-center gap-1.5">
        {badge !== undefined && (
          <span className="flex h-4 min-w-4 items-center justify-center rounded-[var(--ap-badge-radius)] bg-foreground px-1.5 text-[9px] font-medium text-background tabular-nums">
            {badge}
          </span>
        )}
        <ChevronRight
          size={12}
          className={`transition-transform group-hover:translate-x-0.5 ${
            active ? "text-foreground" : "text-muted-foreground/60"
          }`}
        />
      </span>
    </Link>
  );
}

function DrawerAction({
  onClick,
  children,
  icon,
}: {
  onClick: () => void;
  children: React.ReactNode;
  icon?: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="uiverse-drawer-link group flex min-h-[42px] w-full items-center justify-between gap-2 px-3 py-2 text-left text-[12px] uppercase tracking-[0.14em] transition-colors hover:bg-muted/80"
    >
      <span className="flex items-center gap-2.5">
        {icon && <span className="w-4 shrink-0 text-muted-foreground">{icon}</span>}
        <span>{children}</span>
      </span>
      <ChevronRight
        size={12}
        className="text-muted-foreground/60 transition-transform group-hover:translate-x-0.5"
      />
    </button>
  );
}

function RequestStaffAccessModal({ onClose }: { onClose: () => void }) {
  const submit = useServerFn(submitStaffAccessRequest);
  const getMine = useServerFn(getMyStaffAccessRequest);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const existing = useQuery({
    queryKey: ["my-staff-access-request"],
    queryFn: () => getMine(),
    staleTime: 0,
  });

  const pending = existing.data?.status === "pending";

  async function send() {
    setBusy(true);
    try {
      await submit({ data: { note: note.trim() } });
      toast.success("Request sent — an admin will review it.");
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't send request");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md border border-border bg-background"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <p className="text-xs font-semibold uppercase tracking-[0.2em]">Request staff access</p>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center -mr-2 text-muted-foreground hover:text-foreground touch-manipulation"
          >
            <X size={16} />
          </button>
        </div>
        <div className="p-4 space-y-3">
          <p className="text-xs text-muted-foreground">
            Submitting this doesn't grant any access. An admin will review your request and, if
            approved, assign a role to your account.
          </p>
          {existing.isLoading ? (
            <p className="text-xs text-muted-foreground">Checking existing requests…</p>
          ) : pending ? (
            <div className="border border-border bg-muted p-3 text-xs">
              You already have a pending request. Please wait for an admin to review it.
            </div>
          ) : (
            <>
              <label className="block">
                <span className="mb-1 block text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                  Why do you need access? (optional)
                </span>
                <textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  rows={4}
                  maxLength={1000}
                  placeholder="E.g. I help manage orders / I'm on the fulfillment team."
                  className="w-full border border-border bg-card px-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
                />
              </label>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[44px] border border-border px-4 py-2 text-xs uppercase tracking-[0.15em] hover:bg-muted sm:min-h-0"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={send}
                  disabled={busy}
                  className="btn-elenorm min-h-[44px] disabled:opacity-50 sm:min-h-0"
                >
                  {busy ? "Sending…" : "Send request"}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function TikTokIcon({ size = 15 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9 12a4 4 0 1 0 4 4V4a5 5 0 0 0 5 5" />
    </svg>
  );
}

function SocialIcon({
  href,
  label,
  children,
}: {
  href: string;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label}
      className="uiverse-chip grid h-11 w-11 min-h-[44px] min-w-[44px] place-items-center rounded-[var(--ap-button-radius)] border border-border bg-card text-foreground/80 transition-colors hover:border-foreground hover:bg-foreground hover:text-background sm:h-9 sm:w-9 sm:min-h-0 sm:min-w-0"
    >
      {children}
    </a>
  );
}

/**
 * `deferred_footer` ON: use native CSS `content-visibility: auto` so the real
 * SSR footer HTML is present from byte 0 (zero placeholder-height swap or
 * `-109px` collapse) while the browser skips off-screen paint work until near
 * the viewport.
 */
export function Footer() {
  const deferred = useFeatureFlag("deferred_footer").enabled;
  return <FooterContent deferred={deferred} />;
}

function FooterContent({ deferred = false }: { deferred?: boolean }) {
  const s = useSettings();
  const newsletterEnabled = useFeatureFlag("newsletter").enabled;
  const storefrontCfg = {
    ...DEFAULT_SETTINGS.layout.storefront,
    ...(s.layout?.storefront ?? {}),
  };
  const showVisitorColorToggle = s.layout?.color_mode === "visitor-toggle";
  const isMinimal = storefrontCfg.footer_layout === "minimal";
  const wa = whatsappHref(s.socials.whatsapp);
  const year = new Date().getFullYear();
  return (
    <footer
      className={`mt-24 border-t border-border bg-background ${
        deferred ? "[content-visibility:auto] [contain-intrinsic-size:auto_340px]" : ""
      }`}
    >
      <TrustBadges location="footer" className="border-t-0 border-b border-border" />
      {isMinimal ? (
        <div className="mx-auto flex w-full max-w-[var(--ap-container-max)] flex-col items-center justify-between gap-4 px-4 py-10 text-center sm:flex-row sm:px-6 sm:text-left">
          <div>
            <p className="text-base font-semibold tracking-[0.25em]">
              {s.brand.logo_text || s.brand.name}
            </p>
            {s.footer.tagline && (
              <p className="mt-1 text-xs text-muted-foreground">{s.footer.tagline}</p>
            )}
          </div>
          <nav className="flex flex-wrap items-center justify-center gap-5 text-xs uppercase tracking-[0.15em] text-muted-foreground">
            <Link to="/shipping" className="hover:text-foreground">
              Shipping &amp; Returns
            </Link>
            <Link to="/privacy" className="hover:text-foreground">
              Privacy
            </Link>
            <Link to="/terms" className="hover:text-foreground">
              Terms
            </Link>
            <Link to="/contact" className="hover:text-foreground">
              Contact
            </Link>
          </nav>
        </div>
      ) : (
        <div className="mx-auto grid w-full max-w-[var(--ap-container-max)] grid-cols-2 gap-x-6 gap-y-7 px-4 py-8 sm:grid-cols-3 sm:px-6 sm:py-12 lg:grid-cols-12 lg:gap-8">
          <div className="col-span-2 sm:col-span-3 lg:col-span-5">
            <p className="text-base font-semibold tracking-[0.25em]">
              {s.brand.logo_text || s.brand.name}
            </p>
            {s.footer.about && (
              <p className="mt-2.5 max-w-sm text-xs leading-relaxed text-muted-foreground sm:mt-3 sm:text-sm">
                {s.footer.about}
              </p>
            )}
            {s.contact?.showOnFooter &&
              (s.contact.legalName ||
                s.contact.tradeLicenseNo ||
                s.contact.tinOrBin ||
                s.contact.registeredAddress ||
                s.contact.physicalAddress) && (
                <div className="mt-3 max-w-sm space-y-0.5 text-[11px] leading-relaxed text-muted-foreground">
                  {s.contact.legalName && <p className="text-foreground">{s.contact.legalName}</p>}
                  {(s.contact.physicalAddress || s.contact.registeredAddress) && (
                    <p>{s.contact.physicalAddress || s.contact.registeredAddress}</p>
                  )}
                  {(s.contact.tradeLicenseNo || s.contact.tinOrBin) && (
                    <p>
                      {[
                        s.contact.tradeLicenseNo
                          ? `Trade Licence: ${s.contact.tradeLicenseNo}`
                          : null,
                        s.contact.tinOrBin ? `TIN/BIN: ${s.contact.tinOrBin}` : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  )}
                </div>
              )}
            {(s.socials.facebook ||
              s.socials.instagram ||
              s.socials.youtube ||
              s.socials.tiktok ||
              wa) && (
              <div className="mt-4 flex flex-wrap gap-2 sm:mt-5">
                {s.socials.facebook && (
                  <SocialIcon href={s.socials.facebook} label="Facebook">
                    <Facebook size={15} />
                  </SocialIcon>
                )}
                {s.socials.instagram && (
                  <SocialIcon href={s.socials.instagram} label="Instagram">
                    <Instagram size={15} />
                  </SocialIcon>
                )}
                {s.socials.youtube && (
                  <SocialIcon href={s.socials.youtube} label="YouTube">
                    <Youtube size={15} />
                  </SocialIcon>
                )}
                {s.socials.tiktok && (
                  <SocialIcon href={s.socials.tiktok} label="TikTok">
                    <TikTokIcon size={15} />
                  </SocialIcon>
                )}
                {wa && (
                  <SocialIcon href={wa} label="WhatsApp">
                    <MessageCircle size={15} />
                  </SocialIcon>
                )}
              </div>
            )}
            {newsletterEnabled && (
              <div className="mt-6 max-w-sm">
                <p className="text-[11px] font-medium uppercase tracking-[0.2em]">Newsletter</p>
                <p className="mt-1.5 text-xs text-muted-foreground">
                  New drops, restocks, and quiet updates.
                </p>
                <div className="mt-3">
                  <NewsletterForm source="footer" />
                </div>
              </div>
            )}
          </div>

          <div className="col-span-1 lg:col-span-2 lg:col-start-7">
            <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-foreground">
              Shop
            </p>
            <ul className="mt-2.5 space-y-0.5 text-xs text-muted-foreground sm:mt-4 sm:space-y-2.5 sm:text-sm">
              <li>
                <Link
                  to="/shop"
                  className="inline-flex min-h-[36px] items-center transition-colors hover:text-foreground sm:min-h-0"
                >
                  All Products
                </Link>
              </li>
              <li>
                <Link
                  to="/search"
                  search={{ q: "", type: "all", page: 1 }}
                  className="inline-flex min-h-[36px] items-center transition-colors hover:text-foreground sm:min-h-0"
                >
                  Search
                </Link>
              </li>
              <li>
                <Link
                  to="/wishlist"
                  className="inline-flex min-h-[36px] items-center transition-colors hover:text-foreground sm:min-h-0"
                >
                  Wishlist
                </Link>
              </li>
              <li>
                <Link
                  to="/about"
                  className="inline-flex min-h-[36px] items-center transition-colors hover:text-foreground sm:min-h-0"
                >
                  Our Story
                </Link>
              </li>
            </ul>
          </div>

          <div className="col-span-1 lg:col-span-2">
            <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-foreground">
              Support
            </p>
            <ul className="mt-2.5 space-y-0.5 text-xs text-muted-foreground sm:mt-4 sm:space-y-2.5 sm:text-sm">
              <li>
                <Link
                  to="/account"
                  className="inline-flex min-h-[36px] items-center transition-colors hover:text-foreground sm:min-h-0"
                >
                  My Account
                </Link>
              </li>
              <li>
                <Link
                  to="/track-order"
                  className="inline-flex min-h-[36px] items-center transition-colors hover:text-foreground sm:min-h-0"
                >
                  Track Order
                </Link>
              </li>
              <li>
                <Link
                  to="/cart"
                  className="inline-flex min-h-[36px] items-center transition-colors hover:text-foreground sm:min-h-0"
                >
                  Shopping Bag
                </Link>
              </li>
              <li>
                <Link
                  to="/contact"
                  className="inline-flex min-h-[36px] items-center transition-colors hover:text-foreground sm:min-h-0"
                >
                  Contact Us
                </Link>
              </li>
            </ul>
          </div>

          <div className="col-span-2 sm:col-span-1 lg:col-span-2">
            <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-foreground">
              Legal
            </p>
            <ul className="mt-2.5 flex flex-wrap gap-x-5 gap-y-0.5 text-xs text-muted-foreground sm:mt-4 sm:block sm:space-y-2.5 sm:text-sm">
              <li>
                <Link
                  to="/shipping"
                  className="inline-flex min-h-[36px] items-center transition-colors hover:text-foreground sm:min-h-0"
                >
                  Shipping &amp; Returns
                </Link>
              </li>
              <li>
                <Link
                  to="/privacy"
                  className="inline-flex min-h-[36px] items-center transition-colors hover:text-foreground sm:min-h-0"
                >
                  Privacy Policy
                </Link>
              </li>
              <li>
                <Link
                  to="/terms"
                  className="inline-flex min-h-[36px] items-center transition-colors hover:text-foreground sm:min-h-0"
                >
                  Terms of Service
                </Link>
              </li>
            </ul>
          </div>
        </div>
      )}
      <div className="border-t border-border">
        <div className="mx-auto flex max-w-[var(--ap-container-max)] flex-col items-center justify-between gap-2 px-4 py-6 text-xs text-muted-foreground sm:flex-row sm:px-6">
          <span>
            © {year} {s.footer.copyright.replace(/^©\s*/, "").replace(/^\d{4}\s*/, "")}
          </span>
          <div className="flex items-center gap-4">
            {showVisitorColorToggle && <ColorModeToggleButton />}
            <button
              type="button"
              onClick={openCookiePreferences}
              className="inline-flex min-h-[44px] items-center uppercase tracking-[0.15em] hover:text-foreground sm:min-h-0"
            >
              Cookie Preferences
            </button>
            <span>{s.footer.tagline || s.brand.tagline}</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
