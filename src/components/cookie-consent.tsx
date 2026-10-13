/**
 * Cookie banner shown to first-time visitors so we're compliant. Saves choice in localStorage.
 *
 * UI component. Import it from anywhere with:
 *   import { ... } from "@/components/cookie-consent";
 */
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import {
  settingsQueryOptions,
  type CookieCategoryKey,
  type CookieConsentSettings,
} from "@/lib/settings";
import { ElenormToggle } from "@/components/ui/elenorm-toggle";
import { useFeatureFlag } from "@/hooks/use-feature-flag";

const STORAGE_KEY = "elenorm.cookie-consent.v2";
const OPEN_EVENT = "elenorm:open-cookie-preferences";

type StoredConsent = {
  v: string;
  ts: number;
  id: string;
  categories: Record<CookieCategoryKey, boolean>;
  necessary: true;
};

function readStored(): StoredConsent | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredConsent;
    if (!parsed || typeof parsed !== "object") return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeStored(v: StoredConsent) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(v));
  } catch {
    /* ignore */
  }
}

function anonId(existing?: string) {
  if (existing) return existing;
  try {
    const arr = new Uint8Array(16);
    crypto.getRandomValues(arr);
    return Array.from(arr)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  } catch {
    return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

/** Google Consent Mode v2 signal (safe no-op when gtag is absent). */
function pushConsentMode(cats: Record<CookieCategoryKey, boolean>) {
  try {
    const w = window as unknown as { dataLayer?: unknown[]; gtag?: (...a: unknown[]) => void };
    w.dataLayer = w.dataLayer || [];
    const gtag: (...a: unknown[]) => void = w.gtag ?? ((...a: unknown[]) => w.dataLayer!.push(a));
    gtag("consent", "update", {
      analytics_storage: cats.analytics ? "granted" : "denied",
      ad_storage: cats.marketing ? "granted" : "denied",
      ad_user_data: cats.marketing ? "granted" : "denied",
      ad_personalization: cats.marketing ? "granted" : "denied",
      functionality_storage: cats.functional ? "granted" : "denied",
      personalization_storage: cats.functional ? "granted" : "denied",
    });
  } catch {
    /* ignore */
  }
}

const DEFAULT_CATS: Record<CookieCategoryKey, boolean> = {
  analytics: false,
  marketing: false,
  functional: false,
};

/** Fired whenever the visitor's consent choices change (or are restored on load). */
export const CONSENT_CHANGE_EVENT = "elenorm:cookie-consent-change";

/** Current consent state, or null when the visitor hasn't chosen yet. */
export function getConsentCategories(): Record<CookieCategoryKey, boolean> | null {
  const stored = readStored();
  return stored?.categories ?? null;
}

function emitConsentChange(cats: Record<CookieCategoryKey, boolean>) {
  try {
    window.dispatchEvent(new CustomEvent(CONSENT_CHANGE_EVENT, { detail: cats }));
  } catch {
    /* ignore */
  }
}

/** Global helper — footer link and any other UI can call this to reopen the modal. */
export function openCookiePreferences() {
  try {
    window.dispatchEvent(new Event(OPEN_EVENT));
  } catch {
    /* ignore */
  }
}


export function CookieConsent() {
  const flag = useFeatureFlag("cookie_consent_banner");
  const { data: settings } = useQuery(settingsQueryOptions);
  const config = settings?.cookie_consent;
  const [ready, setReady] = useState(false);
  const [visible, setVisible] = useState(false);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [choices, setChoices] = useState<Record<CookieCategoryKey, boolean>>(DEFAULT_CATS);

  useEffect(() => {
    if (!config?.enabled) return;
    const activate = () => {
      const stored = readStored();
      // Consent expires after `expiration_days` — after that we re-prompt.
      const maxAgeMs = Math.max(1, config.expiration_days ?? 180) * 24 * 60 * 60 * 1000;
      const notExpired = !!stored?.ts && Date.now() - stored.ts < maxAgeMs;
      const versionOk = stored && stored.v === config.version && notExpired;
      if (versionOk) {
        setChoices(stored.categories);
        pushConsentMode(stored.categories);
        emitConsentChange(stored.categories);
      } else {
        setChoices({
          analytics: config.categories.analytics?.enabled ?? false,
          marketing: config.categories.marketing?.enabled ?? false,
          functional: config.categories.functional?.enabled ?? true,
        });
        setVisible(true);
      }
      setReady(true);
    };
    if (typeof window === "undefined") return;
    if (document.readyState === "complete") {
      const t = window.setTimeout(activate, 350);
      return () => window.clearTimeout(t);
    }
    const onReady = () => window.setTimeout(activate, 350);
    window.addEventListener("load", onReady, { once: true });
    return () => window.removeEventListener("load", onReady);
  }, [config?.enabled, config?.version, config?.expiration_days]);

  useEffect(() => {
    const openHandler = () => {
      setPrefsOpen(true);
      setVisible(true);
      const stored = readStored();
      if (stored?.categories) setChoices(stored.categories);
    };
    window.addEventListener(OPEN_EVENT, openHandler);
    return () => window.removeEventListener(OPEN_EVENT, openHandler);
  }, []);

  const positionClass = useMemo(() => {
    switch (config?.position) {
      case "bottom-center":
        return "sm:left-1/2 sm:-translate-x-1/2 sm:right-auto";
      case "bottom-right":
        return "sm:right-6 sm:left-auto";
      case "bottom-left":
      default:
        return "sm:left-6 sm:right-auto";
    }
  }, [config?.position]);

  if (!flag.enabled || !config?.enabled || !ready || !visible) return null;

  function persist(cats: Record<CookieCategoryKey, boolean>) {
    if (!config) return;
    const existing = readStored();
    const out: StoredConsent = {
      v: config.version,
      ts: Date.now(),
      id: anonId(existing?.id),
      categories: cats,
      necessary: true,
    };
    writeStored(out);
    pushConsentMode(cats);
    emitConsentChange(cats);
    setChoices(cats);
    setVisible(false);
    setPrefsOpen(false);
  }

  function acceptAll() {
    persist({ analytics: true, marketing: true, functional: true });
  }
  function rejectNonEssential() {
    persist({ analytics: false, marketing: false, functional: false });
  }
  function saveChoices() {
    persist(choices);
  }

  return (
    <>
      {!prefsOpen && (
        <div
          role="dialog"
          aria-label="Cookies and privacy"
          aria-live="polite"
          className={`fixed bottom-3 left-3 right-3 z-[70] animate-fade-in sm:bottom-8 sm:w-[400px] ${positionClass} pb-[env(safe-area-inset-bottom)]`}
        >
          <div className="relative border border-border bg-background text-foreground shadow-[0_24px_60px_-32px_rgba(0,0,0,0.45)]">
            <div className="px-6 pt-6 pb-5">
              <p className="text-[10px] uppercase tracking-[0.28em] text-muted-foreground">
                Privacy
              </p>
              <h2 className="mt-2.5 text-[15px] font-medium leading-snug tracking-tight">
                We respect your data
              </h2>
              <p className="mt-2 text-[12.5px] leading-relaxed text-muted-foreground">
                Cookies keep your cart, remember your preferences, and help us measure how the store
                performs.
              </p>

              {(config.privacy_url || config.terms_url) && (
                <p className="mt-3 flex items-center gap-3 text-[11px] tracking-wide">
                  {config.privacy_url && (
                    <a
                      href={config.privacy_url}
                      className="text-foreground/70 underline underline-offset-4 decoration-border transition-colors hover:text-foreground hover:decoration-foreground"
                    >
                      Privacy Policy
                    </a>
                  )}
                  {config.privacy_url && config.terms_url && (
                    <span aria-hidden className="h-3 w-px bg-border" />
                  )}
                  {config.terms_url && (
                    <a
                      href={config.terms_url}
                      className="text-foreground/70 underline underline-offset-4 decoration-border transition-colors hover:text-foreground hover:decoration-foreground"
                    >
                      Terms
                    </a>
                  )}
                </p>
              )}

              <div className="mt-6 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={acceptAll}
                  className="min-h-[44px] border border-foreground bg-foreground px-4 text-[11px] uppercase tracking-[0.2em] text-background transition-colors hover:bg-background hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
                >
                  Accept all
                </button>
                <button
                  type="button"
                  onClick={rejectNonEssential}
                  className="min-h-[44px] border border-border px-4 text-[11px] uppercase tracking-[0.2em] transition-colors hover:border-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
                >
                  Reject
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setPrefsOpen(true)}
              className="tap-target w-full border-t border-border px-6 py-3.5 text-left text-[10px] uppercase tracking-[0.24em] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              Manage preferences
            </button>
          </div>
        </div>
      )}



      {prefsOpen && (
        <PreferencesModal
          config={config}
          choices={choices}
          setChoices={setChoices}
          onClose={() => setPrefsOpen(false)}
          onAcceptAll={acceptAll}
          onSave={saveChoices}
          onReject={rejectNonEssential}
        />
      )}
    </>
  );
}




function PreferencesModal({
  config,
  choices,
  setChoices,
  onClose,
  onAcceptAll,
  onSave,
  onReject,
}: {
  config: CookieConsentSettings;
  choices: Record<CookieCategoryKey, boolean>;
  setChoices: (v: Record<CookieCategoryKey, boolean>) => void;
  onClose: () => void;
  onAcceptAll: () => void;
  onSave: () => void;
  onReject: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [onClose]);

  const rows: {
    key: CookieCategoryKey | "necessary";
    label: string;
    description: string;
    locked?: boolean;
  }[] = [
    {
      key: "necessary",
      label: "Strictly Necessary",
      description:
        "Required for sign-in, cart, checkout, security, and fraud prevention. Always active.",
      locked: true,
    },
    {
      key: "functional",
      label: "Functional",
      description:
        config.categories.functional?.description ??
        "Remember your preferences like language, region, and recently viewed items.",
    },
    {
      key: "analytics",
      label: "Analytics",
      description:
        config.categories.analytics?.description ??
        "Help us understand how customers use our site so we can improve it.",
    },
    {
      key: "marketing",
      label: "Marketing",
      description:
        config.categories.marketing?.description ??
        "Show you relevant offers and measure the effectiveness of our campaigns.",
    },
  ];

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-foreground/55 p-0 animate-fade-in sm:items-center sm:p-6"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Cookie preferences"
    >
      <div
        className="relative max-h-[92vh] w-full max-w-lg overflow-hidden border border-border bg-background text-foreground shadow-[0_40px_100px_-40px_rgba(0,0,0,0.7)] animate-scale-in flex flex-col pb-[env(safe-area-inset-bottom)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 px-6 pt-7 pb-6">
          <div>
            <p className="text-[10px] uppercase tracking-[0.28em] text-muted-foreground">Privacy</p>
            <h3 className="mt-2 text-[17px] font-medium leading-snug tracking-tight">
              Cookie preferences
            </h3>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted-foreground">
              Choose which cookies we may use. Essential cookies are always active.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="tap-target -mr-2 -mt-3 border border-transparent p-2 text-muted-foreground transition-colors hover:border-border hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-border border-t border-border">
          {rows.map((row) => {

            const enabled = row.locked ? true : Boolean(choices[row.key as CookieCategoryKey]);
            return (
              <div
                key={row.key}
                className="flex items-start justify-between gap-6 px-6 py-5 transition-colors hover:bg-muted/40"
              >
                <div className="min-w-0">
                  <p className="text-[10px] uppercase tracking-[0.24em] text-muted-foreground">
                    {row.label}
                  </p>
                  <p className="mt-2 text-[12.5px] leading-relaxed text-foreground/75">
                    {row.description}
                  </p>
                </div>
                {row.locked ? (
                  <span className="mt-0.5 shrink-0 border border-border px-2 py-1 text-[9px] uppercase tracking-[0.2em] text-muted-foreground">
                    Always on
                  </span>
                ) : (
                  <ElenormToggle
                    checked={enabled}
                    ariaLabel={`Toggle ${row.label}`}
                    onCheckedChange={(v) => {
                      const k = row.key as CookieCategoryKey;
                      setChoices({ ...choices, [k]: v });
                    }}
                  />
                )}
              </div>
            );
          })}
        </div>

        <div className="border-t border-border p-6">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onAcceptAll}
              className="min-h-[44px] border border-foreground bg-foreground px-4 text-[11px] uppercase tracking-[0.2em] text-background transition-colors hover:bg-background hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
            >
              Accept all
            </button>
            <button
              type="button"
              onClick={onSave}
              className="min-h-[44px] border border-border px-4 text-[11px] uppercase tracking-[0.2em] transition-colors hover:border-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
            >
              Save choices
            </button>
          </div>
          <button
            type="button"
            onClick={onReject}
            className="tap-target mt-3 w-full py-2 text-center text-[10px] uppercase tracking-[0.24em] text-muted-foreground transition-colors hover:text-foreground"
          >
            Reject all
          </button>
        </div>

      </div>
    </div>
  );
}
