/**
 * The checkout page (/checkout). Collects the shipping address (with Pathao city/zone/area picker), lets the customer pick a payment method, applies promo codes, and places the order. Works for guests and signed-in users.
 *
 * This is a route file. TanStack Router picks it up automatically
 * because it lives in src/routes/. The Route export below defines
 * the URL, the page's <head> tags, and the component to render.
 */
import { RouteErrorFallback, RouteNotFoundFallback } from "@/components/route-fallbacks";
import { createFileRoute, useNavigate, useRouter, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import { useSuspenseQuery, useQuery, queryOptions } from "@tanstack/react-query";
import { toast } from "sonner";
import { Header, Footer } from "@/components/site-chrome";
import { CheckoutSteps } from "@/components/checkout-steps";
import { Checkbox } from "@/components/ui/checkbox";
import { ShieldCheck, Truck, RotateCcw, AlertCircle, Check, ShoppingBag } from "lucide-react";
import { BrandLoader } from "@/components/ui/brand-loader";
import {
  PathaoAddressPicker,
  EMPTY_PATHAO_ADDRESS,
  type PathaoAddressValue,
} from "@/components/pathao-address-picker";
import { useCart } from "@/lib/cart";
import { formatBDT, type DeliveryArea } from "@/lib/format";
import { createOrder } from "@/lib/orders.functions";
import { CartIssuesNotice } from "@/components/cart-issues";
import { captureAbandonedCart } from "@/lib/abandoned-cart.functions";
import { subscribeNewsletter } from "@/lib/newsletter.functions";
import { reportDeviceSignals, getDeviceFingerprint } from "@/lib/security/device-signals";

/** Bangladesh phone number sanitization and live validation */
function sanitizeBDPhone(val: string): string {
  let cleaned = val.replace(/[^\d+]/g, "");
  if (cleaned.startsWith("+880")) cleaned = cleaned.slice(3);
  else if (cleaned.startsWith("+88")) cleaned = cleaned.slice(3);
  else if (cleaned.startsWith("880")) cleaned = cleaned.slice(2);
  else if (cleaned.startsWith("+")) cleaned = cleaned.slice(1);
  return cleaned.slice(0, 11);
}

function getBDPhoneValidation(num: string): { isValid: boolean; message?: string } {
  const trimmed = num.trim();
  if (!trimmed) return { isValid: false, message: "Phone number is required." };
  if (!trimmed.startsWith("01")) {
    return { isValid: false, message: "Must start with 01 (e.g. 017XXXXXXXX)" };
  }
  if (trimmed.length < 11) {
    return { isValid: false, message: `Entering BD mobile number: ${trimmed.length}/11 digits` };
  }
  if (trimmed.length === 11) {
    const op = trimmed[2];
    if (!["3", "4", "5", "6", "7", "8", "9"].includes(op)) {
      return {
        isValid: false,
        message: "Invalid mobile prefix: must be 013–019 (GP, Robi, BL, Teletalk)",
      };
    }
    return { isValid: true };
  }
  return { isValid: false, message: "Bangladesh phone numbers have exactly 11 digits" };
}

/** Random per-attempt key used to make order placement idempotent. */
function newSubmissionKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `sk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}
import { getMyAccount, updateMyProfile } from "@/lib/account.functions";
import { getLocalAccount, setLocalAccount } from "@/lib/account-local";
import { supabase } from "@/integrations/supabase/client";

import { settingsQueryOptions } from "@/lib/settings";
import { formatPolicyReturnText, normalizePolicies } from "@/lib/policies";
import { listPaymentMethods, type PaymentMethod } from "@/lib/payments.functions";
import { validatePromoCode, type PromoValidationResult } from "@/lib/promo.functions";
import { readPendingPromo, writePendingPromo } from "@/lib/promo-session";
import { pathaoPublicPrice } from "@/lib/pathao.functions";
import { getDeliveryEta } from "@/lib/free-apis.functions";
import { useFeatureFlag } from "@/hooks/use-feature-flag";
import {
  setUserContext,
  trackBeginCheckout,
  trackAddPaymentInfo,
  trackAddShippingInfo,
  trackCheckoutValidationError,
  trackPurchase,
} from "@/lib/analytics/track";
import { prefersReducedMotion } from "@/lib/motion";

import { z } from "zod";

const paymentsOpts = queryOptions({
  queryKey: ["payment-methods"],
  queryFn: () => listPaymentMethods(),
  staleTime: 60_000,
});

export const Route = createFileRoute("/checkout")({
  validateSearch: z.object({}).passthrough(),
  head: () => ({
    meta: [
      { title: "Checkout — ELENORM" },
      {
        name: "description",
        content:
          "Complete your ELENORM order — enter delivery details, choose a payment method, and confirm with Cash on Delivery across Bangladesh.",
      },
      { name: "robots", content: "noindex,nofollow" },
    ],
  }),
  loader: async ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(settingsQueryOptions),
      context.queryClient.ensureQueryData(paymentsOpts),
    ]),
  errorComponent: ({ error, reset }) => <RouteErrorFallback error={error} reset={reset} />,
  notFoundComponent: () => <RouteNotFoundFallback />,
  component: CheckoutPage,
});

function CheckoutPage() {
  const { items: cartItems, subtotal: cartSubtotal, clear, hydrated } = useCart();
  const navigate = useNavigate();
  const router = useRouter();

  // Pre-warm and prefetch the order confirmation route chunk so navigation after placement is instant
  useEffect(() => {
    try {
      router.preloadRoute({ to: "/order/$id", params: { id: "prefetch" } }).catch(() => {});
    } catch {
      /* best-effort prefetch */
    }
  }, [router]);
  const placeOrder = useServerFn(createOrder);
  const subscribeNewsletterFn = useServerFn(subscribeNewsletter);
  const saveProfileFn = useServerFn(updateMyProfile);
  const validate = useServerFn(validatePromoCode);
  const { data: settings } = useSuspenseQuery(settingsQueryOptions);
  const policies = normalizePolicies(settings.policies);
  const { data: payments } = useSuspenseQuery(paymentsOpts);

  const activeItems = cartItems;
  const subtotal = cartSubtotal;

  const fees = { dhaka: settings.delivery.dhaka_fee, outside: settings.delivery.outside_fee };

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [postal, setPostal] = useState("");
  const [notes, setNotes] = useState("");
  const [pathaoAddr, setPathaoAddr] = useState<PathaoAddressValue>(EMPTY_PATHAO_ADDRESS);
  const [submitting, setSubmitting] = useState(false);
  // One key per checkout attempt. Retrying a failed submit reuses it (so a
  // request that actually landed can't duplicate the order); a successful
  // order or a cart change mints a fresh one.
  const [submissionKey, setSubmissionKey] = useState(newSubmissionKey);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [newsletterOptIn, setNewsletterOptIn] = useState(true);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);

  // Storefront gates
  const guestCheckoutEnabled = useFeatureFlag("guest_checkout").enabled;
  const termsGateEnabled = useFeatureFlag("checkout_terms_gate").enabled;
  const liveShippingEnabled =
    useFeatureFlag("live_shipping_cost").enabled &&
    settings.integrations?.live_shipping_cost !== false;
  const holidayEtaEnabled =
    useFeatureFlag("holiday_eta_hint").enabled &&
    settings.integrations?.holiday_eta !== false;
  const areaAutocompleteEnabled = useFeatureFlag("pathao_area_autocomplete").enabled;
  // `promo_codes` hides the redeem box. The server refuses codes too
  // (validatePromoInternal reads the same flag), so this is cosmetic-safe.
  const promoCodesEnabled = useFeatureFlag("promo_codes").enabled;
  const abandonedCartEnabled = useFeatureFlag("abandoned_cart_email").enabled;
  const newsletterMainEnabled = useFeatureFlag("newsletter").enabled;
  const newsletterSignupEnabled = useFeatureFlag("newsletter_signup").enabled;
  const newsletterEnabled = newsletterMainEnabled && newsletterSignupEnabled;

  // Report device authenticity signals once per session on checkout. Purely
  // for staff fraud review — never blocks or delays the order.
  useEffect(() => {
    void reportDeviceSignals();
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { data } = await supabase.auth.getSession();
      if (!cancelled) setSignedIn(!!data.session);
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  // Sign-in required when guest checkout is switched off in the admin panel.
  const mustSignIn = !guestCheckoutEnabled && signedIn === false;

  /**
   * Abandoned-cart capture. Once a valid email has been typed we snapshot the
   * cart server-side (debounced) so a recovery email can be sent if this
   * checkout is never completed. The row is closed automatically the moment an
   * order is placed with the same address, so converters are never emailed.
   */
  const captureCart = useServerFn(captureAbandonedCart);
  useEffect(() => {
    if (!abandonedCartEnabled || submitting) return;
    const mail = email.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(mail) || activeItems.length === 0) return;
    const t = setTimeout(() => {
      void captureCart({
        data: {
          email: mail,
          name: name.trim() || undefined,
          phone: phone.trim() || undefined,
          source: "checkout",
          items: activeItems.slice(0, 50).map((i) => ({
            productId: i.productId,
            variantId: i.variantId,
            name: i.name,
            slug: i.slug,
            size: i.size,
            color: i.color ?? null,
            qty: i.qty,
            price: Math.round(i.price),
            image: i.image ?? null,
          })),
        },
      }).catch(() => {
        /* recovery capture is best-effort — never block checkout */
      });
    }, 2500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abandonedCartEnabled, email, name, phone, activeItems, submitting]);

  // Instant autofill from localStorage — works for guests and signed-in users alike
  useEffect(() => {
    const local = getLocalAccount();
    if (local.display_name) setName((n) => n || local.display_name!);
    if (local.email) setEmail((e) => e || local.email!);
    if (local.phone) setPhone((v) => v || local.phone!);
    if (local.address) setAddress((v) => v || local.address!);
    if (local.postal_code) setPostal((v) => v || local.postal_code!);
    if (local.pathao_city_id && local.pathao_zone_id) {
      setPathaoAddr((cur) =>
        cur.city_id
          ? cur
          : {
              city_id: local.pathao_city_id!,
              city_name: local.pathao_city_name ?? "",
              zone_id: local.pathao_zone_id!,
              zone_name: local.pathao_zone_name ?? "",
              area_id: local.pathao_area_id ?? null,
              area_name: local.pathao_area_name ?? "",
            },
      );
    }
  }, []);

  // Background: signed-in profile fills any remaining blanks and mirrors to localStorage
  const getAccountFn = useServerFn(getMyAccount);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        if (!data.session) return;
        const acc = await getAccountFn();
        if (cancelled) return;
        const p: any = acc.profile ?? {};
        setName((n) => n || p.display_name || "");
        setEmail((e) => e || acc.email || "");
        setPhone((v) => v || p.phone || "");
        setAddress((v) => v || p.address || "");
        setPostal((v) => v || p.postal_code || "");
        if (p.pathao_city_id && p.pathao_zone_id) {
          setPathaoAddr((cur) =>
            cur.city_id
              ? cur
              : {
                  city_id: p.pathao_city_id,
                  city_name: p.pathao_city_name ?? "",
                  zone_id: p.pathao_zone_id,
                  zone_name: p.pathao_zone_name ?? "",
                  area_id: p.pathao_area_id ?? null,
                  area_name: p.pathao_area_name ?? "",
                },
          );
        }
        // Cache remote into local so next visit is instant
        setLocalAccount({
          display_name: p.display_name ?? undefined,
          email: acc.email ?? undefined,
          phone: p.phone ?? undefined,
          address: p.address ?? undefined,
          postal_code: p.postal_code ?? undefined,
          pathao_city_id: p.pathao_city_id ?? undefined,
          pathao_city_name: p.pathao_city_name ?? undefined,
          pathao_zone_id: p.pathao_zone_id ?? undefined,
          pathao_zone_name: p.pathao_zone_name ?? undefined,
          pathao_area_id: p.pathao_area_id ?? undefined,
          pathao_area_name: p.pathao_area_name ?? undefined,
        });
      } catch {
        /* ignore prefill errors */
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Derive area from city name: only "Dhaka" is inside-Dhaka pricing.
  const area: DeliveryArea =
    pathaoAddr.city_name.trim().toLowerCase() === "dhaka" ? "dhaka" : "outside";

  // Live shipping cost from Pathao (feature-flagged silently — falls back to fixed fees)
  const priceFn = useServerFn(pathaoPublicPrice);
  const livePrice = useQuery({
    queryKey: ["pathao-price", pathaoAddr.city_id, pathaoAddr.zone_id],
    queryFn: () =>
      priceFn({
        data: {
          recipient_city: pathaoAddr.city_id!,
          recipient_zone: pathaoAddr.zone_id!,
        },
      }),
    enabled: liveShippingEnabled && !!pathaoAddr.city_id && !!pathaoAddr.zone_id,
    staleTime: 5 * 60 * 1000,
  });

  // Holiday-aware delivery ETA
  const etaFn = useServerFn(getDeliveryEta);
  const eta = useQuery({
    queryKey: ["delivery-eta", area],
    queryFn: () => etaFn({ data: { area } }),
    enabled: holidayEtaEnabled,
    staleTime: 60 * 60 * 1000,
  });

  // Payment
  const [paymentCode, setPaymentCode] = useState<string>(payments[0]?.code ?? "cod");
  const selectedPayment: PaymentMethod | undefined = payments.find((p) => p.code === paymentCode);
  const [txn, setTxn] = useState("");

  // Inline validation errors, keyed by field. Cleared as the user types.
  const [errors, setErrors] = useState<Record<string, string>>({});
  const clearError = (key: string) =>
    setErrors((prev) => (prev[key] ? { ...prev, [key]: "" } : prev));

  // Promo
  const [promoInput, setPromoInput] = useState("");
  const [promo, setPromo] = useState<PromoValidationResult | null>(null);
  const [promoBusy, setPromoBusy] = useState(false);

  // Hydrate validated promo code carried over from Cart Drawer and re-verify server-side.
  const pendingPromoHydratedRef = useRef(false);
  useEffect(() => {
    if (
      !hydrated ||
      !promoCodesEnabled ||
      pendingPromoHydratedRef.current ||
      activeItems.length === 0
    ) {
      return;
    }
    pendingPromoHydratedRef.current = true;
    const pending = readPendingPromo();
    if (!pending?.code) return;
    setPromoInput(pending.code);
    void validate({
      data: { code: pending.code, subtotal, email: email.trim() || null },
    })
      .then((res) => {
        setPromo(res);
        if (res.ok)
          writePendingPromo({ code: res.code, discount: res.discount, message: res.message });
        else writePendingPromo(null);
      })
      .catch(() => {
        /* user can retry apply manually */
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, promoCodesEnabled, activeItems.length]);

  const freeShipping =
    settings.delivery.free_shipping_threshold > 0 &&
    subtotal >= settings.delivery.free_shipping_threshold;
  const deliveryFee = freeShipping ? 0 : fees[area];
  // A promo applied before the flag was switched off must not silently keep
  // discounting the total — the server would reject the order anyway.
  const discount = promoCodesEnabled && promo?.ok ? Math.min(promo.discount, subtotal) : 0;
  const total = Math.max(0, subtotal - discount + deliveryFee);

  // Funnel: begin_checkout once per checkout visit with a non-empty bag.
  const beganRef = useRef(false);
  useEffect(() => {
    if (beganRef.current || activeItems.length === 0) return;
    beganRef.current = true;
    trackBeginCheckout(activeItems, total);
  }, [activeItems, total]);

  // Meta Advanced Matching & Analytics user context synchronization
  useEffect(() => {
    if (!phone && !email && !name) return;
    const parts = name.trim().split(/\s+/).filter(Boolean);
    setUserContext({
      email: email.trim() || undefined,
      phone: phone.trim() || undefined,
      first_name: parts[0] || undefined,
      last_name: parts.length > 1 ? parts[parts.length - 1] : undefined,
      city: pathaoAddr.city_name?.trim() || undefined,
      country: "bd",
    });
  }, [name, email, phone, pathaoAddr.city_name]);

  // Funnel: add_payment_info whenever the shopper settles on a method.
  const paidRef = useRef<string | null>(null);
  useEffect(() => {
    if (!paymentCode || activeItems.length === 0 || paidRef.current === paymentCode) return;
    paidRef.current = paymentCode;
    trackAddPaymentInfo(activeItems, paymentCode, total);
  }, [paymentCode, activeItems, total]);
  // Funnel: add_shipping_info once the destination is actually known
  // (city + zone picked), keyed by area so a change re-reports at most once.
  const shipRef = useRef<string | null>(null);
  useEffect(() => {
    if (activeItems.length === 0) return;
    if (!pathaoAddr.city_id || !pathaoAddr.zone_id) return;
    const key = `${area}:${pathaoAddr.city_id}:${pathaoAddr.zone_id}`;
    if (shipRef.current === key) return;
    shipRef.current = key;
    trackAddShippingInfo(activeItems, area === "dhaka" ? "Inside Dhaka" : "Outside Dhaka", total);
  }, [activeItems, area, pathaoAddr.city_id, pathaoAddr.zone_id, total]);

  // Minimum order value is admin-configurable (Settings → Store & Invoicing).
  const minOrder = Math.max(0, settings.store?.min_order_bdt ?? 0);
  const belowMinimum = minOrder > 0 && subtotal < minOrder;

  async function applyPromo() {
    if (!promoInput.trim()) return;
    setPromoBusy(true);
    try {
      const res = await validate({
        data: {
          code: promoInput.trim(),
          subtotal,
          email: email.trim() || null,
        },
      });
      setPromo(res);
      if (res.ok) {
        writePendingPromo({ code: res.code, discount: res.discount, message: res.message });
        toast.success(res.message);
      } else {
        writePendingPromo(null);
        toast.error(res.message);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not validate code.");
    } finally {
      setPromoBusy(false);
    }
  }
  function removePromo() {
    setPromo(null);
    setPromoInput("");
    writePendingPromo(null);
  }

  /**
   * Validate, then surface problems *at the field* instead of only as a toast.
   * A toast alone forces the customer to hunt for the offending input; on a
   * long mobile checkout that is the single biggest drop-off point.
   */
  function validateForm(): Record<string, string> {
    const errs: Record<string, string> = {};
    if (termsGateEnabled && !termsAccepted)
      errs.terms = "Please accept the Terms and Shipping & Returns policy to continue.";
    if (name.trim().length < 2) errs.name = "Please enter your full name.";
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) errs.email = "Please enter a valid email address.";
    const phoneCheck = getBDPhoneValidation(phone);
    if (!phoneCheck.isValid) {
      errs.phone =
        phoneCheck.message ||
        "Please enter a valid 11-digit Bangladesh phone number (01XXXXXXXXX).";
    }
    if (address.trim().length < 8) errs.address = "Please enter your full delivery address.";
    if (!pathaoAddr.city_id || !pathaoAddr.zone_id)
      errs.destination = "Please select your delivery city and zone.";
    if (selectedPayment?.requires_txn && !txn.trim())
      errs.txn = `${selectedPayment.name} transaction number is required.`;
    return errs;
  }

  const ERROR_ORDER = ["name", "email", "phone", "address", "destination", "txn", "terms"];

  function focusFirstError(errs: Record<string, string>) {
    const key = ERROR_ORDER.find((k) => errs[k]);
    if (!key || typeof document === "undefined") return;
    const el = document.getElementById(`checkout-${key}`);
    if (!el) return;
    el.scrollIntoView({
      behavior: prefersReducedMotion() ? "auto" : "smooth",
      block: "center",
    });
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      window.setTimeout(() => el.focus({ preventScroll: true }), 250);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return; // Strict idempotency guard against double-clicks
    if (activeItems.length === 0) {
      toast.error("Your cart is empty.");
      return;
    }
    if (mustSignIn) {
      toast.error("Please sign in to complete your order.");
      void navigate({ to: "/auth", search: { redirect: "/checkout" } as never });
      return;
    }

    const errs = validateForm();
    setErrors(errs);
    if (Object.keys(errs).length > 0) {
      trackCheckoutValidationError(Object.keys(errs));
      focusFirstError(errs);
      toast.error(errs[ERROR_ORDER.find((k) => errs[k]) as string]);
      return;
    }

    // Placing an order offline would fail mid-flight and leave the shopper
    // unsure whether it went through. Block it with a clear message instead.
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      toast.error("You're offline. Reconnect to place your order.");
      return;
    }

    setSubmitting(true);
    // Best-effort authenticity stamp; never delays checkout on failure.
    let deviceFingerprint: string | null = null;
    try {
      deviceFingerprint = await getDeviceFingerprint();
    } catch {
      deviceFingerprint = null;
    }

    try {
      const res = await placeOrder({
        data: {
          customer_name: name.trim(),
          email: email.trim(),
          phone: phone.trim(),
          address: address.trim(),
          area,
          district: pathaoAddr.city_name || undefined,
          postal_code: postal.trim() || undefined,
          notes: (() => {
            const itemNotes = activeItems
              .map((i) =>
                i.note ? `• ${i.name} (${i.size}${i.color ? "/" + i.color : ""}): ${i.note}` : "",
              )
              .filter(Boolean)
              .join("\n");
            const combined = [notes.trim(), itemNotes].filter(Boolean).join("\n\n");
            return combined ? combined.slice(0, 500) : undefined;
          })(),
          payment_method: paymentCode,
          transaction_number: txn.trim() || undefined,
          promo_code: promoCodesEnabled && promo?.ok ? promo.code : undefined,
          submission_key: submissionKey,
          device_fingerprint: deviceFingerprint ?? undefined,

          pathao_city_id: pathaoAddr.city_id,
          pathao_city_name: pathaoAddr.city_name || undefined,
          pathao_zone_id: pathaoAddr.zone_id,
          pathao_zone_name: pathaoAddr.zone_name || undefined,
          pathao_area_id: pathaoAddr.area_id ?? undefined,
          pathao_area_name: pathaoAddr.area_name || undefined,
          items: activeItems.map((i) => ({
            variantId: i.variantId,
            qty: i.qty,
            custom_design_url: i.customDesignUrl ?? undefined,
            custom_design_file_path: i.customDesignFilePath ?? undefined,
          })),
        },
      });

      trackPurchase({
        transactionId: res.id,
        value: total,
        shipping: deliveryFee,
        discount,
        coupon: promoCodesEnabled && promo?.ok ? promo.code : null,
        items: activeItems,
      });

      clear();
      writePendingPromo(null);

      // Always cache delivery details locally so next checkout is instant (guest or signed-in)
      setLocalAccount({
        display_name: name.trim() || null,
        email: email.trim() || null,
        phone: phone.trim() || null,
        address: address.trim() || null,
        area,
        postal_code: postal.trim() || null,
        pathao_city_id: pathaoAddr.city_id ?? null,
        pathao_city_name: pathaoAddr.city_name || null,
        pathao_zone_id: pathaoAddr.zone_id ?? null,
        pathao_zone_name: pathaoAddr.zone_name || null,
        pathao_area_id: pathaoAddr.area_id ?? null,
        pathao_area_name: pathaoAddr.area_name || null,
      });

      // If signed in, also mirror to the profile so it follows them across devices.
      supabase.auth.getSession().then(({ data }) => {
        if (!data.session) return;
        saveProfileFn({
          data: {
            display_name: name.trim() || null,
            phone: phone.trim() || null,
            address: address.trim() || null,
            area,
            postal_code: postal.trim() || null,
            pathao_city_id: pathaoAddr.city_id ?? null,
            pathao_city_name: pathaoAddr.city_name || null,
            pathao_zone_id: pathaoAddr.zone_id ?? null,
            pathao_zone_name: pathaoAddr.zone_name || null,
            pathao_area_id: pathaoAddr.area_id ?? null,
            pathao_area_name: pathaoAddr.area_name || null,
          },
        }).catch(() => {});
      });

      // Optional newsletter opt-in — best effort, never blocks the order.
      if (newsletterEnabled && newsletterOptIn && email.trim()) {
        void subscribeNewsletterFn({
          data: { email: email.trim(), source: "checkout" },
        }).catch(() => {});
      }

      navigate({ to: "/order/$id", params: { id: res.id } });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not place order.");
      setSubmitting(false);
    }
  }

  const empty = hydrated && activeItems.length === 0;
  if (empty) {
    return (
      <div className="flex min-h-screen flex-col bg-background">
        <Header />
        <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-center px-4 py-20 text-center">
          <div className="mb-6 grid h-14 w-14 place-items-center border border-border bg-muted/40">
            <ShoppingBag size={22} strokeWidth={1.6} aria-hidden="true" />
          </div>
          <p className="text-[11px] uppercase tracking-[0.25em] text-muted-foreground">Checkout</p>
          <h1 className="mt-2 text-2xl font-medium tracking-tight sm:text-3xl">
            Your bag is empty
          </h1>
          <p className="mt-2 max-w-sm text-sm text-muted-foreground">
            Add items to your bag before proceeding to checkout.
          </p>
          <Link to="/shop" className="btn-elenorm mt-8">
            Browse shop
          </Link>
          <Link
            to="/track-order"
            className="mt-4 inline-flex min-h-[44px] items-center text-xs uppercase tracking-[0.15em] text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            Track an existing order
          </Link>
        </main>
        <Footer />
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <Header />
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-10 sm:px-6 md:py-16">
        <p className="text-xs uppercase tracking-[0.25em] text-muted-foreground">Checkout</p>
        <h1 className="mt-3 text-3xl font-medium">Delivery details</h1>
        <CheckoutSteps current="details" />

        <CartIssuesNotice
          className="mt-8"
          onResolved={() => setSubmissionKey(newSubmissionKey())}
        />

        <form
          id="checkout-form"
          noValidate
          onSubmit={handleSubmit}
          className="mt-10 grid gap-10 md:grid-cols-3 pb-24 md:pb-0"
        >
          <div className="space-y-5 md:col-span-2">
            <div data-clarity-mask="true" className="grid gap-5 sm:grid-cols-2">
              <Field label="Full name" required error={errors.name} htmlFor="checkout-name">
                <input
                  id="checkout-name"
                  autoComplete="name"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    clearError("name");
                  }}
                  maxLength={120}
                  className="form-input"
                  aria-invalid={!!errors.name}
                  aria-describedby={errors.name ? "checkout-name-error" : undefined}
                  required
                />
              </Field>
              <Field label="Email address" required error={errors.email} htmlFor="checkout-email">
                <input
                  id="checkout-email"
                  type="email"
                  autoComplete="email"
                  inputMode="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    clearError("email");
                  }}
                  maxLength={160}
                  className="form-input"
                  placeholder="you@example.com"
                  aria-invalid={!!errors.email}
                  aria-describedby={errors.email ? "checkout-email-error" : undefined}
                  required
                />
              </Field>
            </div>
            <Field
              label="Phone number (Bangladesh)"
              required
              error={errors.phone}
              htmlFor="checkout-phone"
              helper={
                !errors.phone && phone.length > 0 && !getBDPhoneValidation(phone).isValid ? (
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {getBDPhoneValidation(phone).message}
                  </p>
                ) : undefined
              }
            >
                <div data-clarity-mask="true" className="relative">
                  <input
                    id="checkout-phone"
                  type="tel"
                  autoComplete="tel"
                  value={phone}
                  onChange={(e) => {
                    const formatted = sanitizeBDPhone(e.target.value);
                    setPhone(formatted);
                    clearError("phone");
                  }}
                  inputMode="numeric"
                  maxLength={11}
                  className="form-input pr-24"
                  placeholder="017XXXXXXXX"
                  aria-invalid={!!errors.phone}
                  aria-describedby={errors.phone ? "checkout-phone-error" : undefined}
                  required
                />
                <div className="pointer-events-none absolute inset-y-0 right-3 flex items-center">
                  {phone.length === 11 && getBDPhoneValidation(phone).isValid ? (
                    <span className="uiverse-badge flex items-center gap-1 border border-foreground bg-muted px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-[0.1em] text-foreground">
                      <Check size={10} strokeWidth={2.5} /> Valid BD
                    </span>
                  ) : phone.length > 0 ? (
                    <span className="text-[10px] tabular-nums text-muted-foreground">
                      {phone.length}/11 digits
                    </span>
                  ) : null}
                </div>
              </div>
            </Field>
            <div data-clarity-mask="true">
              <Field label="Full address" required error={errors.address} htmlFor="checkout-address">
                <textarea
                  id="checkout-address"
                  autoComplete="street-address"
                  value={address}
                  onChange={(e) => {
                    setAddress(e.target.value);
                    clearError("address");
                  }}
                  maxLength={500}
                  rows={3}
                  className="form-input"
                  aria-invalid={!!errors.address}
                  aria-describedby={errors.address ? "checkout-address-error" : undefined}
                  required
                />
              </Field>
            </div>
            <div id="checkout-destination">
              <p data-clarity-unmask="true" className="text-xs uppercase tracking-[0.15em]">
                Delivery destination
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Pick your Pathao city, zone and area — we use these to dispatch your order.
              </p>
              <div data-clarity-mask="true" className="mt-3">
                <PathaoAddressPicker
                  value={pathaoAddr}
                  onChange={(v) => {
                    setPathaoAddr(v);
                    clearError("destination");
                  }}
                  showArea={areaAutocompleteEnabled}
                />
              </div>
              {errors.destination && (
                <FieldError id="checkout-destination-error" message={errors.destination} />
              )}

              <div data-clarity-mask="true" className="mt-3 grid gap-3 sm:grid-cols-2">
                <Field label="Postal code">
                  <input
                    autoComplete="postal-code"
                    inputMode="numeric"
                    value={postal}
                    onChange={(e) => setPostal(e.target.value)}
                    maxLength={20}
                    className="form-input"
                    placeholder="1212"
                  />
                </Field>
                <div>
                  <p className="text-xs uppercase tracking-[0.15em]">Delivery area</p>
                  <p className="mt-2 border border-border px-3 py-2 text-sm">
                    {pathaoAddr.city_id
                      ? area === "dhaka"
                        ? "Inside Dhaka"
                        : "Outside Dhaka"
                      : "Select city first"}
                  </p>
                </div>
              </div>
              {eta.data && (
                <p className="mt-3 text-xs text-muted-foreground">
                  Estimated delivery by{" "}
                  <span className="text-foreground">{eta.data.eta_label}</span> (business days only,
                  BD holidays skipped)
                </p>
              )}
            </div>

            {/* Payment method */}
            <div>
              <p data-clarity-unmask="true" className="text-xs uppercase tracking-[0.15em]">
                Payment method
              </p>
              {payments.length === 0 && (
                <p className="mt-3 border border-border p-4 text-sm text-muted-foreground">
                  No payment method is available right now. Please contact support to complete your
                  order.
                </p>
              )}
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                {payments.map((m) => {
                  const active = paymentCode === m.code;
                  return (
                    <label
                      key={m.id}
                      className={`relative flex cursor-pointer flex-col justify-between border p-4 transition-colors ${
                        active
                          ? "border-foreground bg-muted ring-1 ring-foreground"
                          : "border-border bg-card hover:border-foreground/50 hover:bg-muted/50"
                      }`}
                    >
                      <input
                        type="radio"
                        name="payment"
                        value={m.code}
                        checked={active}
                        onChange={() => {
                          setPaymentCode(m.code);
                          setTxn("");
                        }}
                        className="sr-only"
                      />
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-medium">{m.name}</span>
                          <span
                            className={`flex size-4 shrink-0 items-center justify-center border transition-colors ${
                              active
                                ? "border-foreground bg-foreground"
                                : "border-border bg-background"
                            }`}
                          >
                            {active && <span className="size-1.5 bg-background" />}
                          </span>
                        </div>
                        {m.code === "cod" && (
                          <div className="mt-2.5 space-y-1">
                            <span className="inline-block border border-border bg-background px-2 py-0.5 text-[9px] uppercase tracking-[0.15em] text-foreground">
                              Inspect on delivery before paying
                            </span>
                            <p className="text-[11px] text-muted-foreground">
                              Zero advance payment. Pay in cash to the courier at your doorstep.
                            </p>
                          </div>
                        )}
                        {(m.code === "bkash" || m.code === "nagad") && (
                          <div className="mt-2.5 space-y-1">
                            <span className="inline-block border border-border bg-background px-2 py-0.5 text-[9px] uppercase tracking-[0.15em] text-foreground">
                              Mobile Banking Transfer
                            </span>
                            <p className="text-[11px] text-muted-foreground">
                              Send money to merchant number &amp; enter Transaction ID below.
                            </p>
                          </div>
                        )}
                      </div>

                      {m.recommended && (
                        <div className="mt-3 border-t border-border/60 pt-2">
                          <span className="uiverse-badge inline-block text-[10px] font-medium uppercase tracking-[0.18em] text-foreground">
                            ★ Recommended
                          </span>
                        </div>
                      )}
                    </label>
                  );
                })}
              </div>

              {selectedPayment &&
                (selectedPayment.instructions ||
                  selectedPayment.account_number ||
                  selectedPayment.qr_image_url ||
                  selectedPayment.requires_txn) && (
                  <div className="mt-4 border border-border bg-muted p-4">
                    {selectedPayment.account_number && (
                      <p className="text-sm">
                        <span className="text-xs uppercase tracking-[0.15em] text-muted-foreground">
                          {selectedPayment.account_type || "Account"}:&nbsp;
                        </span>
                        <span className="font-medium">{selectedPayment.account_number}</span>
                      </p>
                    )}
                    {selectedPayment.qr_image_url && (
                      <img
                        src={selectedPayment.qr_image_url}
                        alt={`${selectedPayment.name} QR`}
                        loading="lazy"
                        decoding="async"
                        width={128}
                        height={128}
                        className="mt-3 h-32 w-32 border border-border bg-card object-contain p-2"
                      />
                    )}
                    {selectedPayment.instructions && (
                      <p className="mt-3 whitespace-pre-line text-xs leading-relaxed text-muted-foreground">
                        {selectedPayment.instructions}
                      </p>
                    )}
                    {selectedPayment.requires_txn && (
                      <Field
                        label={`${selectedPayment.name} Transaction ID`}
                        required
                        error={errors.txn}
                        htmlFor="checkout-txn"
                      >
                        <input
                          id="checkout-txn"
                          data-clarity-mask="true"
                          value={txn}
                          onChange={(e) => {
                            setTxn(e.target.value);
                            clearError("txn");
                          }}
                          maxLength={80}
                          className="form-input"
                          placeholder="e.g. 9A2B7CXYZ"
                          aria-invalid={!!errors.txn}
                          aria-describedby={errors.txn ? "checkout-txn-error" : undefined}
                          required
                        />
                      </Field>
                    )}
                  </div>
                )}
            </div>

            <div data-clarity-mask="true">
              <Field label="Notes (optional)">
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  maxLength={500}
                  rows={2}
                  className="form-input"
                />
              </Field>
            </div>
          </div>

          {/* Summary */}
          <aside className="border border-border p-6 md:sticky md:top-24 md:self-start">
            <p data-clarity-unmask="true" className="text-xs uppercase tracking-[0.15em]">
              Order Summary
            </p>
            <ul data-clarity-unmask="true" className="mt-5 space-y-3 text-sm">
              {activeItems.map((i) => (
                <li key={i.variantId} className="flex justify-between gap-2">
                  <span className="truncate">
                    {i.name} · {i.size}
                    {i.color ? ` · ${i.color}` : ""} × {i.qty}
                  </span>
                  <span>{formatBDT(i.price * i.qty)}</span>
                </li>
              ))}
            </ul>

            {/* Promo */}
            {promoCodesEnabled && (
              <div className="mt-6 border-t border-border pt-4" aria-live="polite">
                {promo?.ok ? (
                  <div
                    className="motion-swap flex items-center justify-between text-sm"
                    role="status"
                  >
                    <div>
                      <p className="flex items-center gap-1.5 font-medium">
                        <Check size={13} strokeWidth={2.2} />
                        {promo.code}
                      </p>
                      <p className="text-xs text-muted-foreground">{promo.message}</p>
                    </div>
                    <button
                      type="button"
                      onClick={removePromo}
                      className="motion-press motion-focus-ring inline-flex min-h-[44px] items-center text-xs uppercase tracking-[0.15em] text-muted-foreground hover:text-foreground sm:min-h-0"
                    >
                      Remove
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="flex gap-2">
                      <input
                        value={promoInput}
                        onChange={(e) => {
                          setPromoInput(e.target.value.toUpperCase());
                          if (promo && !promo.ok) setPromo(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            void applyPromo();
                          }
                        }}
                        placeholder="Promo code"
                        aria-invalid={promo ? !promo.ok : undefined}
                        className="form-input flex-1"
                        maxLength={60}
                      />
                      <button
                        type="button"
                        onClick={applyPromo}
                        disabled={promoBusy || !promoInput.trim()}
                        aria-busy={promoBusy}
                        className="uiverse-btn-outline motion-press motion-focus-ring flex min-h-[44px] items-center gap-1.5 border border-foreground px-4 text-xs uppercase tracking-[0.15em] disabled:opacity-40"
                      >
                        {promoBusy && <BrandLoader size="sm" />}
                        {promoBusy ? "Checking" : "Apply"}
                      </button>
                    </div>
                    {promo && !promo.ok && <FieldError message={promo.message} />}
                  </>
                )}
              </div>
            )}

            <div className="mt-6 space-y-2 border-t border-border pt-4 text-sm">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span>{formatBDT(subtotal)}</span>
              </div>
              {discount > 0 && (
                <div className="flex justify-between text-foreground">
                  <span>Discount</span>
                  <span>−{formatBDT(discount)}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span>
                  Delivery
                  {livePrice.data?.price != null && (
                    <span className="ml-1 text-xs text-muted-foreground">(Pathao live)</span>
                  )}
                </span>
                <span>{formatBDT(deliveryFee)}</span>
              </div>
            </div>
            <div className="mt-3 flex justify-between border-t border-border pt-3 text-base font-medium">
              <span>Total</span>
              <span>{formatBDT(total)}</span>
            </div>

            <p className="mt-4 border border-border p-3 text-center text-xs uppercase tracking-[0.15em]">
              {selectedPayment?.name ?? "Cash on Delivery"}
            </p>

            {settings.delivery.cod_note && paymentCode === "cod" && (
              <p className="mt-3 text-xs text-muted-foreground">{settings.delivery.cod_note}</p>
            )}

            {newsletterEnabled && (
              <label
                htmlFor="checkout-newsletter"
                className="mt-5 flex min-h-[44px] cursor-pointer items-start gap-2.5 py-1 text-xs text-muted-foreground"
              >
                <Checkbox
                  id="checkout-newsletter"
                  checked={newsletterOptIn}
                  onCheckedChange={(v) => setNewsletterOptIn(v === true)}
                  className="mt-0.5 shrink-0"
                />
                <span>
                  Subscribe me to the ELENORM newsletter for exclusive discounts, early access and
                  new arrivals. You can unsubscribe anytime.
                </span>
              </label>
            )}

            {termsGateEnabled && (
              <div id="checkout-terms">
                <label
                  htmlFor="checkout-terms-cb"
                  className="gl-checkbox mt-5 min-h-[44px] py-1"
                >
                  <input
                    id="checkout-terms-cb"
                    type="checkbox"
                    checked={termsAccepted}
                    onChange={(e) => {
                      setTermsAccepted(e.target.checked);
                      clearError("terms");
                    }}
                    aria-invalid={!!errors.terms}
                    className="gl-checkbox__input"
                  />
                  <span className="gl-checkbox__box" aria-hidden="true">
                    <svg
                      className="gl-checkbox__check"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={3}
                    >
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  </span>
                  <span className="gl-checkbox__label">
                    I agree to the{" "}
                    <Link to="/terms" className="underline underline-offset-2">
                      Terms
                    </Link>{" "}
                    and{" "}
                    <Link to="/shipping" className="underline underline-offset-2">
                      Shipping &amp; Returns
                    </Link>
                    .
                  </span>
                </label>
                {errors.terms && <FieldError id="checkout-terms-error" message={errors.terms} />}
              </div>
            )}

            {mustSignIn && (
              <p className="mt-4 border border-border p-3 text-xs text-muted-foreground">
                Guest checkout is currently unavailable. Please sign in to place your order.
              </p>
            )}

            {belowMinimum && (
              <p className="mt-4 border border-border p-3 text-xs text-muted-foreground">
                Minimum order value is {formatBDT(minOrder)}. Add {formatBDT(minOrder - subtotal)}{" "}
                more to continue.
              </p>
            )}

            <button
              type="submit"
              data-clarity-unmask="true"
              disabled={
                submitting || mustSignIn || belowMinimum || (termsGateEnabled && !termsAccepted)
              }
              aria-busy={submitting}
              className="btn-elenorm motion-press motion-focus-ring mt-6 hidden w-full items-center justify-center gap-2 disabled:opacity-50 md:flex min-h-[48px]"
            >
              {submitting && <BrandLoader size="sm" />}
              {submitting ? "Securing your order…" : "Place Order"}
            </button>

            <ul className="mt-6 space-y-2.5 border-t border-border pt-5 text-xs text-muted-foreground">
              <li className="flex items-center gap-2">
                <Truck size={13} className="shrink-0" strokeWidth={1.6} />
                <span>{policies.delivery.processingText}</span>
              </li>
              <li className="flex items-center gap-2">
                <ShieldCheck size={13} className="shrink-0" strokeWidth={1.6} />
                <span>Secure checkout — inspect before you pay on COD.</span>
              </li>
              <li className="flex items-center gap-2">
                <RotateCcw size={13} className="shrink-0" strokeWidth={1.6} />
                <span>
                  {formatPolicyReturnText(
                    policies.returns.summaryShort,
                    policies.returns.windowHours,
                  )}
                  .
                </span>
              </li>
            </ul>
          </aside>
        </form>

        {/* Mobile sticky submit bar */}
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] backdrop-blur md:hidden">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
            <div>
              <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">Total</p>
              <p className="text-base font-medium tabular-nums">{formatBDT(total)}</p>
            </div>
            <button
              type="submit"
              form="checkout-form"
              data-clarity-unmask="true"
              disabled={
                submitting || mustSignIn || belowMinimum || (termsGateEnabled && !termsAccepted)
              }
              aria-busy={submitting}
              className="btn-elenorm motion-press motion-focus-ring flex flex-1 items-center justify-center gap-2 disabled:opacity-50 min-h-[48px]"
            >
              {submitting && <BrandLoader size="sm" />}
              {submitting ? "Securing…" : "Place Order"}
            </button>
          </div>
        </div>

        {/* Reassuring Order Placement Processing Modal */}
        {submitting && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="processing-modal-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--ap-overlay-bg)] p-4 backdrop-blur-sm"
          >
            <div className="w-full max-w-md rounded-[var(--ap-modal-radius)] border border-border bg-card p-8 text-center text-foreground shadow-[var(--ap-modal-shadow)]">
              <div className="mx-auto flex size-12 items-center justify-center rounded-[var(--ap-radius-sm)] border border-border bg-muted">
                <BrandLoader size="md" className="text-foreground" />
              </div>
              <h2 id="processing-modal-title" className="mt-5 text-xl font-medium tracking-tight">
                Securing your order…
              </h2>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                Reserving items from inventory and finalizing your order confirmation. Please do not
                refresh or close this window.
              </p>
              <div className="mt-6 border-t border-border pt-4">
                <div className="flex items-center justify-center gap-2 text-[11px] uppercase tracking-[0.15em] text-muted-foreground">
                  <span className="size-2 animate-ping motion-reduce:animate-none rounded-[var(--ap-radius-pill)] bg-foreground" />
                  <span>Submitting order details…</span>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>
      <Footer />
      <style>{`
        .form-input {
          width: 100%;
          border: 1px solid var(--color-border);
          /* Themed surface: a hardcoded white broke dark/appearance presets. */
          background: var(--color-card);
          padding: 0.75rem 0.875rem;
          font-size: 0.875rem;
          color: var(--color-foreground);
          transition: border-color 180ms ease;
        }
        .form-input:focus:not(:focus-visible) { outline: none; }
        .form-input:focus { border-color: var(--color-foreground); }
        /* iOS zooms the viewport when a focused input is under 16px, which
           throws the checkout layout off. Phone widths get 16px text and a
           44px minimum hit height. */
        @media (max-width: 640px) {
          .form-input { font-size: 1rem; min-height: 2.75rem; }
          textarea.form-input { min-height: 5.5rem; }
        }
      `}</style>
    </div>
  );
}

function Field({
  label,
  children,
  required,
  error,
  helper,
  htmlFor,
}: {
  label: string;
  children: React.ReactNode;
  required?: boolean;
  /** Inline validation message rendered under the control. */
  error?: string;
  /** Optional helper text rendered outside the input wrapper. */
  helper?: React.ReactNode;
  /** id of the control, so the error can be associated with it. */
  htmlFor?: string;
}) {
  return (
    <label className="uiverse-field block">
      <span className="uiverse-field-label text-xs uppercase tracking-[0.15em]">
        {label}
        {required && " *"}
      </span>
      <div
        className={`uiverse-field-wrap mt-2 ${error ? "[&_.form-input]:border-foreground" : ""}`}
      >
        {children}
      </div>
      {helper}
      {error && <FieldError id={htmlFor ? `${htmlFor}-error` : undefined} message={error} />}
    </label>
  );
}

/**
 * A single inline validation message. Announced politely so screen-reader
 * users hear the problem without the focus jump stealing the announcement.
 */
function FieldError({ id, message }: { id?: string; message: string }) {
  return (
    <p
      id={id}
      role="alert"
      className="motion-swap mt-2 flex items-start gap-1.5 text-xs leading-snug text-foreground"
    >
      <AlertCircle size={13} strokeWidth={1.8} className="mt-px shrink-0" />
      <span>{message}</span>
    </p>
  );
}
