/**
 * Exit-intent / welcome-offer modal.
 *
 * Two feature flags drive this component and each one works on its own:
 *
 *  - `welcome_discount`  → resolves a real, checkout-valid promo code through
 *                          `getWelcomeOffer` and shows it (code + copy button).
 *  - `exit_intent_popup` → adds the exit-intent trigger (pointer leaving the
 *                          viewport on desktop, hard scroll-up on touch).
 *
 * With only the welcome flag on, the panel appears once after a dwell delay.
 * With only the exit flag on, it appears on exit intent as a newsletter save.
 * With neither flag on, nothing renders and no listeners are attached.
 *
 * Frequency: at most once per 7 days per browser, never on checkout/cart-exit
 * paths, never for a visitor who already subscribed or claimed the code.
 */
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useRouterState } from "@tanstack/react-router";
import { Copy, Check, X } from "lucide-react";
import { toast } from "sonner";
import { NewsletterForm } from "@/components/newsletter-form";
import { useFeatureFlag } from "@/hooks/use-feature-flag";
import { getWelcomeOffer } from "@/lib/welcome-offer.functions";

const SEEN_KEY = "elenorm.offer.seen";
const CLAIMED_KEY = "elenorm.offer.claimed";
const COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;
/** Routes where an interruption would hurt conversion. */
const BLOCKED = ["/checkout", "/order", "/admin", "/auth", "/gate"];

function recentlySeen(): boolean {
  try {
    if (window.localStorage.getItem(CLAIMED_KEY)) return true;
    const raw = window.localStorage.getItem(SEEN_KEY);
    if (!raw) return false;
    return Date.now() - Number(raw) < COOLDOWN_MS;
  } catch {
    return true;
  }
}

function markSeen() {
  try {
    window.localStorage.setItem(SEEN_KEY, String(Date.now()));
  } catch {
    /* storage blocked — modal simply may reappear next session */
  }
}

export function ExitIntentOffer() {
  const exitEnabled = useFeatureFlag("exit_intent_popup").enabled;
  const welcomeEnabled = useFeatureFlag("welcome_discount").enabled;
  const active = exitEnabled || welcomeEnabled;

  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const blocked = BLOCKED.some((p) => pathname.startsWith(p));

  const fetchOffer = useServerFn(getWelcomeOffer);
  const offerQ = useQuery({
    queryKey: ["welcome-offer"],
    queryFn: () => fetchOffer(),
    enabled: welcomeEnabled && !blocked,
    staleTime: 10 * 60_000,
    refetchOnWindowFocus: false,
  });
  const offer = offerQ.data?.enabled ? offerQ.data : null;

  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const armed = useRef(false);

  useEffect(() => {
    if (!active || blocked || typeof window === "undefined") return;
    if (armed.current || recentlySeen()) return;
    // Nothing to say yet: welcome-only mode waits for a resolved offer.
    if (!exitEnabled && !offer) return;

    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastY = window.scrollY;

    const fire = () => {
      if (armed.current) return;
      armed.current = true;
      markSeen();
      setOpen(true);
      cleanup();
    };

    const onMouseOut = (e: MouseEvent) => {
      // Pointer left through the top edge of the viewport → leaving the tab.
      if (e.relatedTarget || (e as MouseEvent & { toElement?: unknown }).toElement) return;
      if (e.clientY > 8) return;
      fire();
    };

    const onScroll = () => {
      // Touch heuristic: a fast upward flick near the top of the document.
      const y = window.scrollY;
      if (lastY - y > 220 && y < 320) fire();
      lastY = y;
    };

    const isTouch = window.matchMedia("(pointer: coarse)").matches;
    if (exitEnabled) {
      if (isTouch) window.addEventListener("scroll", onScroll, { passive: true });
      else document.addEventListener("mouseout", onMouseOut);
    }
    if (offer) {
      // Dwell fallback so the offer is still delivered to engaged visitors.
      timer = setTimeout(fire, exitEnabled ? 60_000 : 25_000);
    }

    function cleanup() {
      document.removeEventListener("mouseout", onMouseOut);
      window.removeEventListener("scroll", onScroll);
      if (timer) clearTimeout(timer);
    }
    return cleanup;
  }, [active, blocked, exitEnabled, offer]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  if (!active || !open) return null;

  async function copyCode() {
    if (!offer?.code) return;
    try {
      await navigator.clipboard.writeText(offer.code);
      setCopied(true);
      try {
        window.localStorage.setItem(CLAIMED_KEY, offer.code);
      } catch {
        /* ignore */
      }
      toast.success("Code copied — apply it at checkout.");
    } catch {
      toast.error("Could not copy. Note the code down instead.");
    }
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center bg-foreground/40 p-0 backdrop-blur-[2px] sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={offer ? "Welcome offer" : "Stay in touch"}
      onClick={() => setOpen(false)}
    >
      <div
        className="relative w-full max-w-md border border-border bg-background p-6 shadow-lg sm:p-8"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label="Close"
          className="absolute right-3 top-3 grid h-11 w-11 place-items-center text-muted-foreground transition-colors hover:text-foreground"
        >
          <X size={18} strokeWidth={1.6} />
        </button>

        <p className="text-[10px] uppercase tracking-[0.3em] text-muted-foreground">
          {offer ? "Welcome to ELENORM" : "Before you go"}
        </p>
        <h2 className="mt-3 text-2xl font-medium leading-snug">
          {offer ? offer.headline : "Keep the good pieces in sight."}
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">
          {offer
            ? offer.subline
            : "Join the list for new drops and restocks. No spam, unsubscribe anytime."}
        </p>

        {offer?.code && (
          <div className="mt-5 border border-border">
            <button
              type="button"
              onClick={copyCode}
              className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-muted"
            >
              <span className="font-mono text-lg tracking-[0.2em]">{offer.code}</span>
              <span className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                {copied ? <Check size={14} /> : <Copy size={14} />}
                {copied ? "Copied" : "Copy"}
              </span>
            </button>
            {(offer.min_order_bdt || offer.ends_at) && (
              <p className="border-t border-border px-4 py-2 text-[11px] text-muted-foreground">
                {offer.min_order_bdt ? `Minimum order ৳${offer.min_order_bdt}.` : ""}
                {offer.min_order_bdt && offer.ends_at ? " " : ""}
                {offer.ends_at
                  ? `Valid until ${new Date(offer.ends_at).toLocaleDateString("en-GB")}.`
                  : ""}
              </p>
            )}
          </div>
        )}

        <div className="mt-6">
          <NewsletterForm source={offer ? "welcome_discount" : "exit_intent"} />
        </div>
      </div>
    </div>
  );
}
