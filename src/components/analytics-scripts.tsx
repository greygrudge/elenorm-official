/**
 * Consent-gated third-party measurement tags.
 *
 * IDs are configured in Admin → Settings → Analytics & Pixels and stored in
 * `site_settings.analytics`. Nothing loads until the visitor has accepted the
 * "analytics" cookie category, and the component re-evaluates whenever the
 * visitor changes their choices.
 */
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import { settingsQueryOptions } from "@/lib/settings";
import { CONSENT_CHANGE_EVENT, getConsentCategories } from "@/components/cookie-consent";
import { mirrorInitialPageView, setAnalyticsTags, trackPageView } from "@/lib/analytics/track";
import { captureAttribution } from "@/lib/analytics/attribution";
import { setProvider } from "@/lib/analytics/diagnostics";
import { useFeatureFlag } from "@/hooks/use-feature-flag";



const loaded = new Set<string>();

function injectScript(id: string, src?: string, inline?: string) {
  if (loaded.has(id) || document.getElementById(id)) return;
  const el = document.createElement("script");
  el.id = id;
  el.async = true;
  if (src) el.src = src;
  if (inline) el.text = inline;
  document.head.appendChild(el);
  loaded.add(id);
}

export function AnalyticsScripts() {
  const { data: settings } = useQuery(settingsQueryOptions);
  const cfg = settings?.analytics;
  const consentMode = settings?.cookie_consent?.google_consent_mode === true;
  const bannerFlag = useFeatureFlag("cookie_consent_banner");
  // The banner is the only thing that can record consent. When it is switched
  // off (settings toggle, category disabled, or feature flag) no visitor can
  // ever accept, so gating on a stored choice would silently kill every tag —
  // which is exactly how a pixel ends up reporting "no website activity".
  const consentRequired =
    settings?.cookie_consent?.enabled === true &&
    settings?.cookie_consent?.categories?.analytics?.enabled === true &&
    bannerFlag.enabled;
  // `implied` measures visitors who have not answered the banner yet; an
  // explicit decline is still honoured. Without this, a shopper who ignores the
  // banner is never measured — and neither is Meta's own pixel checker, which
  // is exactly how Events Manager ends up reporting "no website activity".
  const impliedPolicy = settings?.cookie_consent?.tracking_policy === "implied";
  // `null` = no stored choice yet (undecided), distinct from an explicit "no".
  const [choice, setChoice] = useState<Record<string, boolean> | null>(null);
  const accepted = choice?.analytics === true;
  const undecided = choice === null;
  const granted = consentRequired
    ? accepted || (impliedPolicy && undecided)
    : settings !== undefined;

  useEffect(() => {
    const sync = () => setChoice(getConsentCategories() as Record<string, boolean> | null);
    sync();
    window.addEventListener(CONSENT_CHANGE_EVENT, sync);
    return () => window.removeEventListener(CONSENT_CHANGE_EVENT, sync);
  }, []);



  // Google Consent Mode v2: publish a denied-by-default state as early as
  // possible, then update the signals whenever the visitor changes choices.
  useEffect(() => {
    if (!consentMode) return;
    const w = window as any;
    w.dataLayer = w.dataLayer || [];
    if (!w.gtag) {
      // Google Consent Mode v2 expects native `arguments` objects pushed to `dataLayer`.
      w.gtag = function () {
        // eslint-disable-next-line prefer-rest-params
        w.dataLayer.push(arguments);
      };
    }
    if (!w.__elenormConsentDefault) {
      w.__elenormConsentDefault = true;
      w.gtag("consent", "default", {
        ad_storage: "denied",
        ad_user_data: "denied",
        ad_personalization: "denied",
        analytics_storage: "denied",
        functionality_storage: "denied",
        personalization_storage: "denied",
        security_storage: "granted",
      });
    }
    const push = () => {
      const c = getConsentCategories();
      const yes = (v: boolean | undefined) => (v ? "granted" : "denied");
      w.gtag("consent", "update", {
        analytics_storage: yes(c?.analytics),
        ad_storage: yes(c?.marketing),
        ad_user_data: yes(c?.marketing),
        ad_personalization: yes(c?.marketing),
        functionality_storage: yes(c?.functional),
        personalization_storage: yes(c?.functional),
      });
    };
    push();
    window.addEventListener(CONSENT_CHANGE_EVENT, push);
    return () => window.removeEventListener(CONSENT_CHANGE_EVENT, push);
  }, [consentMode]);

  // Tag injection. This deliberately does NOT wait for consent.
  //
  // A consent-blocked page has no pixel in it at all, so Meta's Event Setup
  // tool / "Check pixel" crawler (which never clicks a cookie banner) reports
  // "A pixel wasn't detected on this website", and Google's tag assistant
  // behaves the same way. The compliant pattern both vendors document is to
  // load the tag in a denied state instead of not loading it: Google Consent
  // Mode v2 defaults everything to `denied`, Meta's pixel starts under
  // `fbq('consent','revoke')`, and TikTok starts with cookies disabled. In that
  // state the SDK is present and detectable, but it stores no cookies and
  // queues events instead of sending them, until `grantConsent()` runs below.
  //
  // Clarity is the exception — session recording is intrusive enough that it
  // stays fully gated behind an accepted choice.
  useEffect(() => {
    if (!cfg) return;
    // Without Google Consent Mode there is no denied-state contract for the
    // Google tags, so those keep the strict gate.
    const googleOk = consentMode || granted;

    if (cfg.gtm_id && googleOk) {
      injectScript(
        "elenorm-gtm",
        undefined,
        `(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${cfg.gtm_id}');`,
      );
    }

    if (cfg.ga4_measurement_id && googleOk) {
      injectScript(
        "elenorm-ga4-src",
        `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(cfg.ga4_measurement_id)}`,
      );
      injectScript(
        "elenorm-ga4",
        undefined,
        `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}window.gtag=window.gtag||gtag;gtag('js',new Date());gtag('config','${cfg.ga4_measurement_id}',{anonymize_ip:true});`,
      );
    }

    // Meta's standard base code is server-rendered in the root <head>. Keeping
    // it out of this deferred client effect makes the Pixel visible to Meta's
    // Event Setup crawler and avoids a second init/PageView during hydration.

    if (cfg.tiktok_pixel_id) {
      const cookieMode = consentRequired && !granted ? "ttq.disableCookie();" : "";
      injectScript(
        "elenorm-tiktok-pixel",
        undefined,
        `!function(w,d,t){w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];ttq.methods=["page","track","identify","instances","debug","on","off","once","ready","alias","group","enableCookie","disableCookie"];ttq.setAndDefer=function(e,n){e[n]=function(){e.push([n].concat(Array.prototype.slice.call(arguments,0)))}};for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);ttq.load=function(e,n){var r="https://analytics.tiktok.com/i18n/pixel/events.js";ttq._i=ttq._i||{};ttq._i[e]=[];ttq._i[e]._u=r;ttq._t=ttq._t||{};ttq._t[e]=+new Date;ttq._o=ttq._o||{};ttq._o[e]=n||{};var o=d.createElement("script");o.type="text/javascript";o.async=!0;o.src=r+"?sdkid="+e+"&lib="+t;var a=d.getElementsByTagName("script")[0];a.parentNode.insertBefore(o,a)};${cookieMode}ttq.load('${cfg.tiktok_pixel_id}');ttq.page()}(window,document,'ttq');`,
      );
    }

    // Session recording is intrusive, so it stays behind an *explicit* yes even
    // under the implied policy.
    if (cfg.clarity_id && (consentRequired ? accepted : granted)) {

      injectScript(
        "elenorm-clarity",
        undefined,
        `(function(c,l,a,r,i,t,y){c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);})(window,document,"clarity","script","${cfg.clarity_id}");`,
      );
    }

    // Script load status for the admin diagnostics panel.
    const probes: Array<[Parameters<typeof setProvider>[0], string]> = [
      ["ga4", "gtag"],
      ["gtm", "google_tag_manager"],
      ["meta", "fbq"],
      ["tiktok", "ttq"],
      ["clarity", "clarity"],
    ];
    const timer = window.setTimeout(() => {
      for (const [dest, global] of probes) {
        setProvider(dest, { loaded: Boolean((window as any)[global]) });
      }
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [cfg, consentMode, consentRequired, granted, accepted]);

  // Consent transitions. Grant lifts the pixel-level revocation (Meta replays
  // the events it queued while revoked) and re-enables TikTok cookies.
  useEffect(() => {
    const w = window as any;
    try {
      if (typeof w.fbq === "function") w.fbq("consent", granted ? "grant" : "revoke");
    } catch {
      /* ignore */
    }
    try {
      if (w.ttq) {
        if (granted) w.ttq.enableCookie();
        else w.ttq.disableCookie();
      }
    } catch {
      /* ignore */
    }
  }, [granted]);

  // Event dispatch stays strictly consent-gated: until the visitor agrees no
  // destination is active, so `track()` buffers rather than sends.
  useEffect(() => {
    if (!granted || !cfg) {
      setAnalyticsTags({});
      return;
    }
    // Campaign context (UTM, gclid, fbclid, ttclid, _fbp/_fbc) must be captured
    // before the first event so attribution survives the whole session.
    captureAttribution();
    // The CAPI mirror rides along with the pixel; the server no-ops without a
    // token.
    setAnalyticsTags({
      ga4: Boolean(cfg.ga4_measurement_id),
      gtm: Boolean(cfg.gtm_id),
      meta: Boolean(cfg.meta_pixel_id),
      tiktok: Boolean(cfg.tiktok_pixel_id),
      clarity: Boolean(cfg.clarity_id),
      capi: Boolean(cfg.meta_pixel_id),
    });
  }, [granted, cfg]);

  // The tag snippets emit the first page view themselves; every client-side
  // navigation after that needs an explicit one.
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const firstPath = useRef<string | null>(null);
  useEffect(() => {
    if (!granted) return;
    if (firstPath.current === null) {
      firstPath.current = pathname;
      // The SSR bootstrap already fired the browser PageView; mirror it
      // server-side so the landing hit survives blocked browser requests.
      mirrorInitialPageView(pathname);
      return;
    }
    if (firstPath.current === pathname) return;
    firstPath.current = pathname;
    trackPageView(pathname);
  }, [granted, pathname]);

  return null;

}
