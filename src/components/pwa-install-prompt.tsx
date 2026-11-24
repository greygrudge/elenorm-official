/**
 * Lightweight PWA install prompt.
 *
 * Behavior is driven by live Admin → PWA settings when available; falls back
 * to the existing default flow if settings can't be fetched. Zero regression:
 * every previous trigger path (beforeinstallprompt + iOS delayed guidance)
 * still works when the hook returns defaults.
 */
import { useEffect, useState } from "react";
import { Download, Share, X } from "lucide-react";
import { usePwaSettings } from "@/hooks/use-pwa-settings";
import { recordPwaInstallEvent } from "@/lib/pwa.functions";
import { useFeatureFlag } from "@/hooks/use-feature-flag";

const KEY = "pwa_install_dismissed_at";
const VISITED_KEY = "pwa_first_visit_at";
const COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type InstallPromptEvent = any;

function recentlyDismissed(): boolean {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return false;
    const at = Number(raw);
    if (!Number.isFinite(at)) return false;
    return Date.now() - at < COOLDOWN_MS;
  } catch {
    return false;
  }
}

function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const nav = window.navigator as any;
  if (nav.standalone === true) return true;
  return window.matchMedia?.("(display-mode: standalone)").matches ?? false;
}

function isIosSafari(): boolean {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent;
  const iOS = /iphone|ipad|ipod/i.test(ua);
  const webkit = /webkit/i.test(ua) && !/crios|fxios|edgios/i.test(ua);
  return iOS && webkit;
}

export function PWAInstallPrompt() {
  const flag = useFeatureFlag("pwa_install_prompt");
  const { data: settings } = usePwaSettings();
  const [deferred, setDeferred] = useState<InstallPromptEvent | null>(null);
  const [visible, setVisible] = useState(false);
  const [iosMode, setIosMode] = useState(false);

  // Defaults preserve existing behavior when settings unavailable.
  const enabled = flag.enabled && (settings?.install_prompt_enabled ?? true);
  const bannerEnabled = settings?.install_banner_enabled ?? true;
  const appName = settings?.app_name ?? "ELENORM";

  useEffect(() => {
    if (!enabled || !bannerEnabled) return;
    if (isStandalone() || recentlyDismissed()) return;

    // Mark first-visit timestamp for the "auto-prompt after first visit" trigger.
    try {
      if (!localStorage.getItem(VISITED_KEY)) {
        localStorage.setItem(VISITED_KEY, String(Date.now()));
      }
    } catch {
      /* best-effort */
    }

    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferred(e as InstallPromptEvent);
      setVisible(true);
      recordPwaInstallEvent({
        data: { event: "shown", ua: navigator.userAgent.slice(0, 500) },
      }).catch(() => {});
    };
    window.addEventListener("beforeinstallprompt", onPrompt);

    const onInstalled = () => {
      recordPwaInstallEvent({
        data: { event: "installed", ua: navigator.userAgent.slice(0, 500) },
      }).catch(() => {});
    };
    window.addEventListener("appinstalled", onInstalled);

    // iOS Safari never fires beforeinstallprompt — show guidance after a short delay.
    let iosTimer: ReturnType<typeof setTimeout> | null = null;
    if (isIosSafari()) {
      iosTimer = setTimeout(() => {
        setIosMode(true);
        setVisible(true);
        recordPwaInstallEvent({
          data: { event: "shown", ua: navigator.userAgent.slice(0, 500) },
        }).catch(() => {});
      }, 12_000);
    }

    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
      if (iosTimer) clearTimeout(iosTimer);
    };
  }, [enabled, bannerEnabled]);

  function dismiss() {
    try {
      localStorage.setItem(KEY, String(Date.now()));
    } catch {
      /* best-effort */
    }
    setVisible(false);
    recordPwaInstallEvent({
      data: { event: "dismissed", ua: navigator.userAgent.slice(0, 500) },
    }).catch(() => {});
  }

  async function install() {
    if (!deferred) return;
    try {
      await deferred.prompt();
      const choice = await deferred.userChoice;
      recordPwaInstallEvent({
        data: {
          event: choice?.outcome === "accepted" ? "accepted" : "dismissed",
          ua: navigator.userAgent.slice(0, 500),
        },
      }).catch(() => {});
    } catch {
      /* best-effort */
    }
    setVisible(false);
    setDeferred(null);
  }

  if (!visible) return null;

  return (
    <div
      role="dialog"
      aria-label="Install app"
      className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-[70] mx-auto max-w-md border border-border bg-background p-5 shadow-2xl sm:right-4 sm:left-auto sm:bottom-4 sm:inset-x-auto animate-in slide-in-from-bottom-4 duration-300"
    >
      <button
        type="button"
        aria-label="Dismiss"
        onClick={dismiss}
        className="absolute right-2 top-2 min-h-[36px] min-w-[36px] grid place-items-center text-muted-foreground hover:text-foreground transition-colors"
      >
        <X size={14} />
      </button>
      {iosMode ? (
        <>
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em]">Install {appName}</p>
          <p className="mt-2 text-sm text-muted-foreground">
            Tap <Share size={12} className="inline align-[-2px]" /> then{" "}
            <span className="font-medium text-foreground">Add to Home Screen</span> to install the
            app.
          </p>
        </>
      ) : (
        <>
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em]">Install app</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Add {appName} to your home screen for a faster, full-screen experience.
          </p>
          <div className="mt-4 flex items-center gap-2">
            <button
              type="button"
              onClick={install}
              className="btn-elenorm min-h-[44px] px-5 py-2.5 text-xs uppercase tracking-[0.15em] font-medium inline-flex items-center gap-2"
            >
              <Download size={14} aria-hidden="true" />
              Install
            </button>
            <button
              type="button"
              onClick={dismiss}
              className="inline-flex min-h-[44px] items-center px-4 text-xs uppercase tracking-[0.15em] text-muted-foreground hover:text-foreground transition-colors"
            >
              Not now
            </button>
          </div>
        </>
      )}
    </div>
  );
}
