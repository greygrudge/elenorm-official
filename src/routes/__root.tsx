/**
 * The root layout that wraps every page. Sets up the <html>, <head> (title, meta tags, favicons, fonts), global providers (React Query, cart, auth listener), the cookie banner, and renders the current page inside <Outlet/>. If you edit this, every page is affected.
 *
 * This is a route file. TanStack Router picks it up automatically
 * because it lives in src/routes/. The Route export below defines
 * the URL, the page's <head> tags, and the component to render.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  useNavigate,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, useState, lazy, Suspense, type ReactNode } from "react";

import appCss from "../styles.css?url";
// Preload the active typeface weights so the browser starts fetching
// them alongside the initial HTML instead of waiting on CSS parse. Cuts
// LCP/FCP and prevents late weight-500/600 font swaps on cold visits.
import poppins400Url from "@fontsource/poppins/files/poppins-latin-400-normal.woff2?url";
import poppins500Url from "@fontsource/poppins/files/poppins-latin-500-normal.woff2?url";
import poppins600Url from "@fontsource/poppins/files/poppins-latin-600-normal.woff2?url";
import inter400Url from "@fontsource/inter/files/inter-latin-400-normal.woff2?url";
import inter500Url from "@fontsource/inter/files/inter-latin-500-normal.woff2?url";
import inter600Url from "@fontsource/inter/files/inter-latin-600-normal.woff2?url";
import {
  buildAppearanceOverrideCss,
  buildAppearanceStylesheet,
  APPEARANCE_OVERRIDE_STYLE_ELEMENT_ID,
  APPEARANCE_STYLE_ELEMENT_ID,
} from "../lib/appearance/engine";
import { settingsQueryOptions, type ColorMode, type SiteSettings } from "../lib/settings";
import { sanitizeColorMode } from "../lib/appearance/validate";
import type { FeatureFlag } from "../lib/feature-flags.functions";
import { getAppearance } from "../lib/appearance/registry";
import { buildOrganizationJsonLd, safeJsonLdScript } from "../lib/seo/build-seo";
import { reportClientError } from "../lib/client-error-reporting";
import { CartProvider, useCart } from "../lib/cart";
import { campaignBannerQueryOptions } from "../components/campaign-banner";
import { trustBadgesQueryOptions } from "../components/trust-badges";
import { currentIsAdminHost, isAdminHostAllowedPath } from "../lib/admin-host";
import { DeferredMount } from "../components/deferred-mount";
import { MaintenanceBanner } from "../components/maintenance-banner";
import { AnalyticsScripts } from "../components/analytics-scripts";
import { Analytics as VercelAnalytics } from "@vercel/analytics/react";
import { SpeedInsights } from "@vercel/speed-insights/react";

import { ThemeApplier } from "../components/theme-applier";
import { RouteProgress } from "../components/motion/route-progress";
import { ConnectionBanner } from "../components/connection-banner";
import { NotFoundMeta } from "../components/not-found-meta";
import { HairlineSignalLost } from "../components/hairline/figures";

// Non-critical UI: chat widget, PWA prompt, cookie banner, upload overlay, toaster.
// Deferred to idle time so they don't compete with the first paint on mobile.
const SupportChatWidget = lazy(() =>
  import("../components/support-chat-widget").then((m) => ({ default: m.SupportChatWidget })),
);
const BackToTop = lazy(() =>
  import("../components/back-to-top").then((m) => ({ default: m.BackToTop })),
);
const CartDrawer = lazy(() =>
  import("../components/cart-drawer").then((m) => ({ default: m.CartDrawer })),
);
const PWAInstallPrompt = lazy(() =>
  import("../components/pwa-install-prompt").then((m) => ({ default: m.PWAInstallPrompt })),
);
const ExitIntentOffer = lazy(() =>
  import("../components/welcome-offer-modal").then((m) => ({ default: m.ExitIntentOffer })),
);
const CookieConsent = lazy(() =>
  import("../components/cookie-consent").then((m) => ({ default: m.CookieConsent })),
);
const UploadProgressOverlay = lazy(() =>
  import("../components/upload-progress-overlay").then((m) => ({
    default: m.UploadProgressOverlay,
  })),
);
const Toaster = lazy(() => import("sonner").then((m) => ({ default: m.Toaster })));

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <NotFoundMeta />
      <div className="max-w-md text-center">
        <div className="mb-4 flex justify-center">
          <HairlineSignalLost />
        </div>
        <p className="text-xs uppercase tracking-[0.25em] text-muted-foreground">404</p>
        <h1 className="mt-3 text-2xl font-medium">Page not found</h1>
        <p className="mt-3 text-sm text-muted-foreground">
          The page you're looking for may have moved or no longer exists.
        </p>
        <a
          href="/"
          className="btn-elenorm min-h-[44px] inline-flex items-center justify-center px-6 mt-8"
        >
          Back to Home
        </a>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: unknown; reset: () => void }) {
  const router = useRouter();
  const err = error instanceof Error ? error : new Error(String(error ?? "Unknown error"));
  useEffect(() => {
    reportClientError(err, { boundary: "tanstack_root_error_component" });
  }, [err]);
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-medium">Something went wrong</h1>
        <p className="mt-3 text-sm text-muted-foreground">Please try again.</p>
        <div className="mt-6 flex justify-center gap-3">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="btn-elenorm min-h-[44px] inline-flex items-center justify-center px-6"
          >
            Try again
          </button>
          <a
            href="/"
            className="btn-elenorm-outline min-h-[44px] inline-flex items-center justify-center px-6"
          >
            Home
          </a>
        </div>
      </div>
    </div>
  );
}

interface RootLoaderData {
  google_verification: string;
  bing_verification: string;
  fb_domain_verification: string;
  meta_pixel_id?: string;
  meta_tracking_implied?: boolean;
  same_as: string[];
  theme: string;
  preloadFontFamily?: "poppins" | "inter";
  surface: "site" | "admin";
  colorMode: ColorMode;
  appearanceOverrideCss: string;
  siteSettings?: SiteSettings;
  featureFlags?: FeatureFlag[];
  brandName?: string;
  contactEmail?: string;
  contactPhone?: string;
  pwa: {
    app_name: string;
    short_name: string;
    theme_color: string;
    background_color: string;
    apple_status_bar: string;
    apple_touch_url?: string;
    favicon_url?: string;
    icon_16_url?: string;
    icon_32_url?: string;
    icon_48_url?: string;
    icon_192_url?: string;
    icon_512_url?: string;
    icon_svg_url?: string;
    icon_transparent_url?: string;
    manifest_url: string;
  };
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  loader: async ({ context, location }): Promise<RootLoaderData> => {
    // The dedicated Admin Portal ships its own manifest/icons/branding so it
    // installs as a standalone app. Emitting it during SSR (instead of only
    // swapping it after hydration) is what makes the installed Admin PWA
    // launch into /admin instead of the storefront.
    const onAdminHost = typeof window !== "undefined" && currentIsAdminHost();
    const isAdminSurface =
      (typeof location?.pathname === "string" && location.pathname.startsWith("/admin")) ||
      onAdminHost;
    const adminPwa = {
      app_name: "ELENORM Admin",
      short_name: "EN Admin",
      theme_color: "#000000",
      background_color: "#000000",
      apple_status_bar: "black-translucent",
      apple_touch_url: "/admin-apple-touch.png",
      favicon_url: "/admin-icon-192.png",
      icon_16_url: "/favicon-16x16.png",
      icon_32_url: "/favicon-32x32.png",
      icon_48_url: "/favicon-48x48.png",
      icon_192_url: "/admin-icon-192.png",
      icon_512_url: "/admin-icon-512.png",
      icon_svg_url: "/admin-icon.svg",
      icon_transparent_url: "/admin-icon-transparent-512.png",
      manifest_url: "/admin-manifest.webmanifest",
    };
    if (isAdminSurface) {
      let adminTheme = "classic";
      let adminColorMode: ColorMode = "light";
      let adminOverrideCss = "";
      let siteSettings: SiteSettings | undefined;
      try {
        const s = await context.queryClient.ensureQueryData(settingsQueryOptions);
        siteSettings = s as SiteSettings;
        const sLayout = siteSettings?.layout;
        adminTheme = getAppearance(sLayout?.admin_theme).id;
        adminColorMode = sanitizeColorMode(sLayout?.admin_color_mode);
        adminOverrideCss = buildAppearanceOverrideCss(sLayout?.admin_appearance_overrides, {
          surface: "admin",
        });
      } catch {
        /* fallback to classic */
      }
      const adminOverrideFont =
        siteSettings?.layout?.admin_appearance_overrides?.body_font ||
        siteSettings?.layout?.admin_appearance_overrides?.display_font;
      const adminPreloadFont: "poppins" | "inter" =
        adminOverrideFont === "poppins"
          ? "poppins"
          : adminOverrideFont === "inter"
            ? "inter"
            : adminTheme === "classic" || adminTheme === "bold"
              ? "poppins"
              : "inter";
      return {
        google_verification: "",
        bing_verification: "",
        fb_domain_verification: "",
        same_as: [] as string[],
        theme: adminTheme,
        preloadFontFamily: adminPreloadFont,
        surface: "admin",
        colorMode: adminColorMode,
        appearanceOverrideCss: adminOverrideCss,
        siteSettings,
        pwa: adminPwa,
      };
    }

    try {
      const { getPwaSettings } = await import("../lib/pwa.functions");
      const { listFeatureFlags } = await import("../lib/feature-flags.functions");
      const [s, pwa, featureFlags] = await Promise.all([
        context.queryClient.ensureQueryData(settingsQueryOptions),
        context.queryClient.ensureQueryData({
          queryKey: ["pwa-settings"],
          queryFn: () => getPwaSettings(),
          staleTime: 5 * 60_000,
          gcTime: 30 * 60_000,
        }),
        context.queryClient
          .ensureQueryData({
            queryKey: ["feature-flags"],
            queryFn: () => listFeatureFlags(),
            staleTime: 5 * 60_000,
            gcTime: 30 * 60_000,
          })
          .catch(() => undefined),
        context.queryClient.ensureQueryData(campaignBannerQueryOptions).catch(() => null),
        context.queryClient.ensureQueryData(trustBadgesQueryOptions("footer")).catch(() => []),
      ]);
      const socials = (s as any)?.socials ?? {};
      const same_as = [socials.facebook, socials.instagram, socials.tiktok, socials.youtube].filter(
        (u: string) => typeof u === "string" && /^https?:\/\//.test(u),
      );
      const p = (pwa ?? {}) as any;
      const publishedAt = p.last_published_at ?? p.updated_at ?? "";
      const v = publishedAt ? new Date(publishedAt).getTime().toString(36) : "0";
      const withV = (u: string) => (u ? (u.includes("?") ? `${u}&v=${v}` : `${u}?v=${v}`) : "");
      const sLayout = (s as any)?.layout;
      const theme = getAppearance(sLayout?.theme as string | undefined).id;
      const overrideFont =
        sLayout?.appearance_overrides?.body_font || sLayout?.appearance_overrides?.display_font;
      const preloadFontFamily: "poppins" | "inter" =
        overrideFont === "poppins"
          ? "poppins"
          : overrideFont === "inter"
            ? "inter"
            : theme === "classic" || theme === "bold"
              ? "poppins"
              : "inter";
      const colorMode = sanitizeColorMode(sLayout?.color_mode);
      const appearanceOverrideCss = buildAppearanceOverrideCss(sLayout?.appearance_overrides, {
        surface: "site",
      });
      return {
        google_verification: (s as any)?.seo?.google_verification ?? "",
        bing_verification: (s as any)?.seo?.bing_verification ?? "",
        fb_domain_verification: (s as any)?.analytics?.meta_domain_verification ?? "",
        meta_pixel_id: (s as any)?.analytics?.meta_pixel_id ?? "",
        meta_tracking_implied:
          (s as any)?.cookie_consent?.tracking_policy === "implied" ||
          (s as any)?.cookie_consent?.enabled !== true,
        same_as,
        theme,
        preloadFontFamily,
        surface: "site",
        colorMode,
        appearanceOverrideCss,
        siteSettings: s as SiteSettings,
        featureFlags,
        brandName: (s as SiteSettings)?.brand?.name ?? "ELENORM",
        contactEmail: (s as SiteSettings)?.contact?.email ?? "",
        contactPhone: (s as SiteSettings)?.contact?.phone ?? "",

        pwa: {
          app_name: p.app_name ?? "ELENORM",
          short_name: p.short_name ?? "ELENORM",
          theme_color: p.theme_color ?? "#000000",
          background_color: p.background_color ?? "#000000",
          apple_status_bar: p.status_bar_color ? "black-translucent" : "black",
          apple_touch_url: withV(p.apple_touch_url || "/apple-touch-icon.png"),
          favicon_url: withV(p.favicon_url || (s as any)?.seo?.favicon_url || "/favicon.ico"),
          icon_16_url: undefined,
          icon_32_url: undefined,
          icon_48_url: undefined,
          icon_192_url: withV(p.icon_192_url || "/icon-192.png"),
          icon_512_url: withV(p.icon_512_url || "/icon-512.png"),
          icon_svg_url: undefined,
          manifest_url: `/manifest.webmanifest?v=${v}`,
        },
      };
    } catch {
      return {
        google_verification: "",
        bing_verification: "",
        fb_domain_verification: "",
        meta_pixel_id: "",
        meta_tracking_implied: false,
        same_as: [] as string[],
        theme: "classic",
        surface: isAdminSurface ? "admin" : "site",
        colorMode: "light",
        appearanceOverrideCss: "",
        brandName: "ELENORM",
        contactEmail: "",
        contactPhone: "",

        pwa: {
          app_name: "ELENORM",
          short_name: "ELENORM",
          theme_color: "#000000",
          background_color: "#000000",
          apple_status_bar: "black",
          apple_touch_url: "/apple-touch-icon.png",
          favicon_url: "/favicon.ico",
          icon_16_url: undefined,
          icon_32_url: undefined,
          icon_48_url: undefined,
          icon_192_url: "/icon-192.png",
          icon_512_url: "/icon-512.png",
          icon_svg_url: undefined,
          manifest_url: "/manifest.webmanifest",
        },
      };
    }
  },

  head: ({ loaderData }) => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { property: "og:site_name", content: loaderData?.brandName || "ELENORM" },
      // Title, description, og:* and twitter:* tags are owned by leaf routes via buildSeo()
      // so root metadata never overwrites page-specific Twitter/OG tags.
      { name: "twitter:card", content: "summary_large_image" },

      { name: "theme-color", content: loaderData?.pwa?.theme_color ?? "#000000" },
      { name: "background-color", content: loaderData?.pwa?.background_color ?? "#000000" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "mobile-web-app-capable", content: "yes" },
      {
        name: "apple-mobile-web-app-status-bar-style",
        content: loaderData?.pwa?.apple_status_bar ?? "black",
      },
      { name: "apple-mobile-web-app-title", content: loaderData?.pwa?.short_name ?? "ELENORM" },
      { name: "application-name", content: loaderData?.pwa?.short_name ?? "ELENORM" },
      ...(loaderData?.google_verification
        ? [{ name: "google-site-verification", content: loaderData.google_verification }]
        : []),
      ...(loaderData?.bing_verification
        ? [{ name: "msvalidate.01", content: loaderData.bing_verification }]
        : []),
      // Meta Business domain verification. Server-rendered so Meta's crawler
      // sees it without JS and the domain becomes claimable in Events Manager.
      ...(loaderData?.fb_domain_verification
        ? [{ name: "facebook-domain-verification", content: loaderData.fb_domain_verification }]
        : []),
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      ...(loaderData?.preloadFontFamily === "poppins" ||
      (!loaderData?.preloadFontFamily &&
        (loaderData?.theme === "classic" || loaderData?.theme === "bold"))
        ? [
            {
              rel: "preload",
              as: "font",
              type: "font/woff2",
              href: poppins400Url,
              crossOrigin: "anonymous" as const,
            },
            {
              rel: "preload",
              as: "font",
              type: "font/woff2",
              href: poppins500Url,
              crossOrigin: "anonymous" as const,
            },
            {
              rel: "preload",
              as: "font",
              type: "font/woff2",
              href: poppins600Url,
              crossOrigin: "anonymous" as const,
            },
          ]
        : [
            {
              rel: "preload",
              as: "font",
              type: "font/woff2",
              href: inter400Url,
              crossOrigin: "anonymous" as const,
            },
            {
              rel: "preload",
              as: "font",
              type: "font/woff2",
              href: inter500Url,
              crossOrigin: "anonymous" as const,
            },
            {
              rel: "preload",
              as: "font",
              type: "font/woff2",
              href: inter600Url,
              crossOrigin: "anonymous" as const,
            },
          ]),
      { rel: "preconnect", href: "https://assets.elenormbd.shop", crossOrigin: "anonymous" },
      { rel: "dns-prefetch", href: "https://assets.elenormbd.shop" },
      ...(import.meta.env.VITE_SUPABASE_URL
        ? [{ rel: "dns-prefetch", href: import.meta.env.VITE_SUPABASE_URL }]
        : []),
      {
        rel: "manifest",
        href: loaderData?.pwa?.manifest_url ?? "/manifest.webmanifest",
      },
      { rel: "icon", href: loaderData?.pwa?.favicon_url ?? "/favicon.ico" },
      ...(loaderData?.pwa?.icon_svg_url
        ? [{ rel: "icon", type: "image/svg+xml", href: loaderData.pwa.icon_svg_url }]
        : []),
      ...(loaderData?.pwa?.icon_16_url
        ? [{ rel: "icon", type: "image/png", sizes: "16x16", href: loaderData.pwa.icon_16_url }]
        : []),
      ...(loaderData?.pwa?.icon_32_url
        ? [{ rel: "icon", type: "image/png", sizes: "32x32", href: loaderData.pwa.icon_32_url }]
        : []),
      ...(loaderData?.pwa?.icon_48_url
        ? [{ rel: "icon", type: "image/png", sizes: "48x48", href: loaderData.pwa.icon_48_url }]
        : []),
      {
        rel: "icon",
        type: "image/png",
        sizes: "192x192",
        href: loaderData?.pwa?.icon_192_url ?? "/icon-192.png",
      },
      {
        rel: "icon",
        type: "image/png",
        sizes: "512x512",
        href: loaderData?.pwa?.icon_512_url ?? "/icon-512.png",
      },
      {
        rel: "apple-touch-icon",
        sizes: "180x180",
        href: loaderData?.pwa?.apple_touch_url ?? "/apple-touch-icon.png",
      },
      {
        rel: "mask-icon",
        href: loaderData?.pwa?.icon_svg_url ?? "/favicon-512x512.png",
        color: "#000000",
      },
    ],

    scripts: [
      safeJsonLdScript(
        buildOrganizationJsonLd({
          name: loaderData?.brandName || "ELENORM",
          sameAs: loaderData?.same_as,
          email: loaderData?.contactEmail,
          telephone: loaderData?.contactPhone,
        }),
      ),
    ],
  }),

  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  const loaderData = Route.useLoaderData();
  const theme = getAppearance(loaderData?.theme).id;
  const surface = loaderData?.surface ?? "site";
  const colorMode = loaderData?.colorMode ?? "light";
  const appearanceOverrideCss = loaderData?.appearanceOverrideCss ?? "";
  const rawPixelId = loaderData?.meta_pixel_id ?? "";
  const metaPixelId = /^\d{5,30}$/.test(rawPixelId) ? rawPixelId : "";
  const metaBootstrap = metaPixelId
    ? `!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');window.__elenormMetaPixelId='${metaPixelId}';${loaderData?.meta_tracking_implied ? "" : "fbq('consent','revoke');"}fbq('init','${metaPixelId}');var _elnPv='pv.'+((window.crypto&&window.crypto.randomUUID)?window.crypto.randomUUID():Date.now().toString(36)+Math.random().toString(36).slice(2,10));window.__elenormMetaPageViewId=_elnPv;fbq('track','PageView',{},{eventID:_elnPv});`
    : "";
  return (
    <html
      lang="en"
      data-surface={surface}
      data-theme={theme}
      className={colorMode === "dark" ? "dark" : undefined}
      suppressHydrationWarning
    >
      <head>
        <script
          id="elenorm-theme-init"
          dangerouslySetInnerHTML={{
            __html: `try{var isAdmin=location.pathname.indexOf('/admin')===0||location.hostname.indexOf('admin.')===0;var surf=isAdmin?'admin':'site';var d=document.documentElement;d.setAttribute('data-surface',surf);var serverTheme=${JSON.stringify(theme)};var serverMode=${JSON.stringify(colorMode)};var t=isAdmin?(localStorage.getItem('elenorm_admin_theme')||serverTheme):serverTheme;d.setAttribute('data-theme',t||'classic');if(!isAdmin){localStorage.setItem('elenorm_theme',t||'classic');if(sessionStorage.getItem('elenorm_ann_dismissed_v1')==='1'){d.setAttribute('data-ann-dismissed','1');}}var ck=isAdmin?'elenorm_admin_color_mode':'elenorm_color_mode';var dark=serverMode==='dark';if(serverMode==='system'){dark=window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches;}else if(serverMode==='visitor-toggle'){var sv=localStorage.getItem(ck);dark=sv?sv==='dark':(window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches);}d.classList.toggle('dark',!!dark);}catch(e){}`,
          }}
        />
        <HeadContent />
        <style
          id={APPEARANCE_STYLE_ELEMENT_ID}
          dangerouslySetInnerHTML={{ __html: buildAppearanceStylesheet() }}
        />
        <style
          id={APPEARANCE_OVERRIDE_STYLE_ELEMENT_ID}
          dangerouslySetInnerHTML={{ __html: appearanceOverrideCss }}
        />
        {metaBootstrap ? (
          <script id="elenorm-meta-pixel" dangerouslySetInnerHTML={{ __html: metaBootstrap }} />
        ) : null}
        {/* Scroll-reveal safety net: <Reveal> starts hidden and is revealed by
            an IntersectionObserver. Without JS that observer never runs, so
            force every reveal target visible for no-JS visitors and crawlers. */}
        <noscript>
          <style>{`[data-reveal]{opacity:1!important;transform:none!important}`}</style>
        </noscript>
      </head>
      <body>
        {children}
        <VercelAnalytics />
        <SpeedInsights />
        <Scripts />
      </body>
    </html>
  );
}

function CartDrawerHost() {
  const { isOpen } = useCart();
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    if (isOpen) setMounted(true);
  }, [isOpen]);
  if (!isOpen && !mounted) return null;
  return (
    <Suspense fallback={null}>
      <CartDrawer />
    </Suspense>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const rootLoaderData = Route.useLoaderData();
  const router = useRouter();
  const navigate = useNavigate();

  // Synchronously seed SSR site-settings & feature-flags into client QueryClient
  // before initial child render so non-suspending header components hydrate with
  // identical data across every route.
  useState(() => {
    if (rootLoaderData?.siteSettings && !queryClient.getQueryData(["site-settings"])) {
      queryClient.setQueryData(["site-settings"], rootLoaderData.siteSettings);
    }
    if (rootLoaderData?.featureFlags && !queryClient.getQueryData(["feature-flags"])) {
      queryClient.setQueryData(["feature-flags"], rootLoaderData.featureFlags);
    }
  });
  useEffect(() => {
    let mounted = true;
    let settledInitial = false;
    let lastUserId: string | null = null;
    let unsub: (() => void) | null = null;
    (async () => {
      const { supabase } = await import("@/integrations/supabase/client");
      if (!mounted) return;
      const { data } = supabase.auth.onAuthStateChange((event, session) => {
        if (event === "INITIAL_SESSION") {
          lastUserId = session?.user?.id ?? null;
          settledInitial = true;
          return;
        }
        if (event === "SIGNED_IN") {
          const nextId = session?.user?.id ?? null;
          if (!settledInitial || nextId === lastUserId) {
            lastUserId = nextId;
            settledInitial = true;
            return;
          }
          lastUserId = nextId;
          router.invalidate();
          queryClient.invalidateQueries();
          return;
        }
        if (event === "SIGNED_OUT") {
          if (!settledInitial && lastUserId === null) {
            settledInitial = true;
            return;
          }
          lastUserId = null;
          settledInitial = true;
          router.invalidate();
          return;
        }
        if (event === "USER_UPDATED") {
          router.invalidate();
          queryClient.invalidateQueries();
        }
      });
      unsub = () => data.subscription.unsubscribe();
    })();
    return () => {
      mounted = false;
      unsub?.();
    };
  }, [queryClient, router]);

  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [adminHost, setAdminHost] = useState(false);
  useEffect(() => {
    setAdminHost(currentIsAdminHost());
  }, []);

  // Admin-host routing: bounce any non-admin path to /admin, apply portal
  // title/favicon. Client-side only (SSR HTML is generic; the host-specific
  // shell settles on hydration).
  useEffect(() => {
    if (!adminHost) return;
    document.title = "ELENORM Admin";
    let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!link) {
      link = document.createElement("link");
      link.rel = "icon";
      document.head.appendChild(link);
    }
    link.type = "image/svg+xml";
    link.href = "/admin-icon.svg";
    const meta = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    if (meta) meta.setAttribute("content", "noindex,nofollow");
    else {
      const m = document.createElement("meta");
      m.name = "robots";
      m.content = "noindex,nofollow";
      document.head.appendChild(m);
    }
  }, [adminHost]);

  useEffect(() => {
    if (!adminHost) return;
    if (!isAdminHostAllowedPath(pathname)) {
      navigate({ to: "/admin", replace: true });
    }
  }, [adminHost, pathname, navigate]);

  const isStorefront =
    !adminHost && !pathname.startsWith("/admin") && !pathname.startsWith("/auth");

  // Meta's <noscript> tracking pixel. The JS pixel is injected by
  // <AnalyticsScripts>; this image fallback is the other half of Meta's
  // official snippet and must be present in the server-rendered HTML so
  // no-JS visitors and Meta's own crawler still register a PageView.
  const metaPixelId = Route.useLoaderData()?.meta_pixel_id;

  // Real-user Core Web Vitals reporting — storefront only, idle-deferred.
  useEffect(() => {
    if (!isStorefront) return;
    if (typeof window === "undefined") return;
    let cancelled = false;
    const kick = () => {
      if (cancelled) return;
      import("../lib/vitals-reporter").then((m) => m.startVitalsReporter()).catch(() => {});
    };
    const w = window as unknown as { requestIdleCallback?: (cb: () => void) => void };
    if (typeof w.requestIdleCallback === "function") w.requestIdleCallback(kick);
    else setTimeout(kick, 2000);
    return () => {
      cancelled = true;
    };
  }, [isStorefront]);

  // Audit page-view tracker — every route change, storefront + auth + admin.
  // Fire-and-forget via sendBeacon; never blocks navigation.
  useEffect(() => {
    if (typeof window === "undefined") return;
    let cancelled = false;
    const kick = () => {
      if (cancelled) return;
      import("../lib/audit/page-view").then((m) => m.trackPageView(pathname)).catch(() => {});
    };
    const w = window as unknown as { requestIdleCallback?: (cb: () => void) => void };
    if (typeof w.requestIdleCallback === "function") w.requestIdleCallback(kick);
    else setTimeout(kick, 0);
    return () => {
      cancelled = true;
    };
  }, [pathname]);

  const isDocumentSurface = /^\/order\/[^/]+\/invoice\/?$/.test(pathname);

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeApplier />
      <RouteProgress />

      <CartProvider>
        {isStorefront && <AnalyticsScripts />}
        {isStorefront && !isDocumentSurface && <CartDrawerHost />}
        <a href="#main-content" className="skip-to-content">
          Skip to content
        </a>
        <ConnectionBanner />
        {isStorefront && <MaintenanceBanner />}
        {isStorefront && metaPixelId ? (
          <noscript>
            <img
              height="1"
              width="1"
              style={{ display: "none" }}
              alt=""
              src={`https://www.facebook.com/tr?id=${encodeURIComponent(metaPixelId)}&ev=PageView&noscript=1`}
            />
          </noscript>
        ) : null}
        <div id="main-content" tabIndex={-1}>
          <Outlet />
        </div>
        <DeferredMount delay={1500}>
          <Suspense fallback={null}>
            {!adminHost && !isDocumentSurface && <CookieConsent />}
            {isStorefront && !isDocumentSurface && <SupportChatWidget />}
            {isStorefront && !isDocumentSurface && <BackToTop />}
            {isStorefront && !isDocumentSurface && <PWAInstallPrompt />}
            {isStorefront && !isDocumentSurface && <ExitIntentOffer />}
            <UploadProgressOverlay />
            <Toaster
              position="bottom-left"
              theme="light"
              duration={4000}
              closeButton
              visibleToasts={3}
              gap={8}
            />
          </Suspense>
        </DeferredMount>
      </CartProvider>
    </QueryClientProvider>
  );
}
