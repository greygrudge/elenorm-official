/**
 * Contact page — channels, server-backed enquiry form (contact_messages),
 * conditional business identity block, quick help links, hours, and map.
 */
import { RouteErrorFallback, RouteNotFoundFallback } from "@/components/route-fallbacks";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Header, Footer } from "@/components/site-chrome";
import {
  settingsQueryOptions,
  shippingZonesQueryOptions,
  type SiteSettings,
} from "@/lib/settings";
import {
  formatPolicyReturnText,
  formatReturnWindowLabel,
  normalizePolicies,
  resolveZoneRates,
} from "@/lib/policies";
import { CONTACT_TOPICS } from "@/lib/contact";
import { submitContactMessage } from "@/lib/contact.functions";
import { breadcrumbJsonLd } from "@/lib/seo/jsonld";
import {
  Mail,
  Phone,
  MessageCircle,
  MapPin,
  Clock,
  Truck,
  ShieldCheck,
  HelpCircle,
  Send,
} from "lucide-react";
import { buildSeo, safeJsonLdScript } from "@/lib/seo/build-seo";

export const Route = createFileRoute("/contact")({
  head: ({ loaderData }) => {
    const s: Partial<SiteSettings> = loaderData ?? {};
    const c = s.contact ?? ({} as Partial<SiteSettings["contact"]>);
    const brandName = s.brand?.name || "ELENORM";
    const seo = buildSeo({
      title: "Contact",
      description: `Get in touch with ${brandName}. Email, phone, and WhatsApp support for orders, returns, and product questions. Typical reply within one business day.`,
      path: "/contact",
      brandName,
      image: s.seo?.og_image_url || null,
      imageAlt: `Contact — ${brandName}`,
    });
    const localBusiness: Record<string, unknown> = {
      "@context": "https://schema.org",
      "@type": "LocalBusiness",
      name: brandName,
      url: "https://www.elenormbd.shop/contact",
      image: "https://www.elenormbd.shop/icon-512.png",
    };
    if (c.email) localBusiness.email = c.email;
    if (c.phone) localBusiness.telephone = c.phone;
    if (c.address)
      localBusiness.address = {
        "@type": "PostalAddress",
        streetAddress: c.address,
        addressCountry: "BD",
      };
    if (c.hours) localBusiness.openingHours = c.hours;
    return {
      meta: seo.meta,
      links: seo.links,
      scripts: [
        safeJsonLdScript(localBusiness),
        breadcrumbJsonLd([
          { name: "Home", path: "/" },
          { name: "Contact", path: "/contact" },
        ]),
      ],
    };
  },
  loader: async ({ context }) => {
    const [settings, zones] = await Promise.all([
      context.queryClient.ensureQueryData(settingsQueryOptions),
      context.queryClient.ensureQueryData(shippingZonesQueryOptions),
    ]);
    return settings;
  },
  errorComponent: ({ error, reset }) => <RouteErrorFallback error={error} reset={reset} />,
  notFoundComponent: () => <RouteNotFoundFallback />,
  component: ContactPage,
});

function ContactPage() {
  const { data: s } = useSuspenseQuery(settingsQueryOptions);
  const zonesQ = useSuspenseQuery(shippingZonesQueryOptions);
  const c = s.contact;
  const policies = normalizePolicies(s.policies);
  const zoneRates = resolveZoneRates(zonesQ.data ?? [], s.delivery);

  const [topic, setTopic] = useState<string>(CONTACT_TOPICS[0]);
  const [orderId, setOrderId] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [message, setMessage] = useState("");
  const [companyWebsite, setCompanyWebsite] = useState("");
  const mountedAtRef = useRef<number>(0);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);

  useEffect(() => {
    mountedAtRef.current = Date.now();
  }, []);

  const waHref = c.whatsapp
    ? `https://wa.me/${String(c.whatsapp).replace(/[^\d]/g, "")}?text=${encodeURIComponent(
        `Hi ELENORM, I need help with: ${topic}${orderId ? ` (Order #${orderId})` : ""}.`,
      )}`
    : null;

  const hasBusinessIdentity = Boolean(
    c.legalName || c.tradeLicenseNo || c.tinOrBin || c.registeredAddress || c.physicalAddress,
  );
  const canSend =
    name.trim().length > 0 && email.trim().length > 0 && message.trim().length >= 10 && !submitting;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitError(null);
    setSubmitting(true);
    try {
      const res = await submitContactMessage({
        data: {
          name: name.trim(),
          email: email.trim(),
          phone: phone.trim() || null,
          topic: topic as (typeof CONTACT_TOPICS)[number],
          orderRef: orderId.trim() || null,
          message: message.trim(),
          companyWebsite,
          formStartedAt: mountedAtRef.current || undefined,
        },
      });
      setSubmittedRef(res.id);
      setMessage("");
      setOrderId("");
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Could not send message. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <Header />
      <main className="flex-1">
        {/* Hero */}
        <section className="border-b border-border">
          <div className="mx-auto w-full max-w-6xl px-4 py-14 sm:px-6 md:py-20">
            <p className="text-[11px] uppercase tracking-[0.28em] text-muted-foreground">
              Customer Care
            </p>
            <h1 className="mt-3 max-w-3xl text-3xl font-medium leading-tight md:text-5xl">
              We're here to help.
            </h1>
            <p className="mt-4 max-w-2xl text-sm text-muted-foreground md:text-base">
              Questions about an order, sizing, returns, or a piece you have your eye on? Reach out
              and a real person from our team will reply — typically within one business day.
            </p>
          </div>
        </section>

        {/* Channels */}
        <section className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6 md:py-16">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <ChannelCard
              icon={<Mail className="h-5 w-5" aria-hidden />}
              label="Email"
              primary={c.email}
              href={c.email ? `mailto:${c.email}` : undefined}
              hint="Best for order details & attachments"
            />
            <ChannelCard
              icon={<Phone className="h-5 w-5" aria-hidden />}
              label="Phone"
              primary={c.phone}
              href={c.phone ? `tel:${String(c.phone).replace(/\s/g, "")}` : undefined}
              hint="Fastest during store hours"
            />
            <ChannelCard
              icon={<MessageCircle className="h-5 w-5" aria-hidden />}
              label="WhatsApp"
              primary={c.whatsapp}
              href={waHref ?? undefined}
              hint="Chat with our team on the go"
              external
            />
            <ChannelCard
              icon={<Clock className="h-5 w-5" aria-hidden />}
              label="Hours"
              primary={c.hours || "Sat–Thu · 10:00–20:00"}
              hint="Bangladesh Standard Time (GMT+6)"
            />
          </div>

          {/* Trust strip */}
          <div className="mt-8 grid gap-3 border border-border p-5 sm:grid-cols-3 sm:gap-6 sm:p-6">
            <TrustItem
              icon={<Clock className="h-4 w-4" aria-hidden />}
              title="Reply within 1 business day"
              body="Most emails answered the same day during store hours."
            />
            <TrustItem
              icon={<Truck className="h-4 w-4" aria-hidden />}
              title="Delivery help"
              body={`Dhaka ৳${zoneRates.dhakaFee} (${policies.delivery.dhaka.etaText}) · Outside ৳${zoneRates.outsideFee} (${policies.delivery.outside.etaText}) · COD`}
            />
            <TrustItem
              icon={<ShieldCheck className="h-4 w-4" aria-hidden />}
              title={`${policies.returns.windowHours}-hour return window`}
              body={`${formatPolicyReturnText(policies.returns.summaryShort, policies.returns.windowHours)}. ${policies.returns.finalSaleText}`}
            />
          </div>
        </section>

        {/* Message composer + sidebar */}
        <section className="border-t border-border bg-muted/30">
          <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-5 md:py-20">
            <div className="md:col-span-3">
              <p className="text-[11px] uppercase tracking-[0.28em] text-muted-foreground">
                Send a message
              </p>
              <h2 className="mt-3 text-2xl font-medium md:text-3xl">Tell us what you need.</h2>
              <p className="mt-3 max-w-xl text-sm text-muted-foreground">
                Submit your enquiry below and our customer care team will reply to your email —
                typically within one business day. Prefer chat? Use WhatsApp for a faster
                back-and-forth.
              </p>

              <div aria-live="polite" className="mt-6">
                {submittedRef && (
                  <div className="mb-5 border border-foreground bg-background p-4 text-sm text-foreground">
                    <p className="font-medium">Message received — thank you.</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Reference: <span className="font-mono">{submittedRef.slice(0, 8)}</span>. We
                      have sent a confirmation email and will respond within one business day.
                    </p>
                  </div>
                )}
                {submitError && (
                  <div
                    id="contact-form-error"
                    role="alert"
                    className="mb-5 border border-foreground bg-background p-4 text-sm text-foreground"
                  >
                    {submitError}
                  </div>
                )}
              </div>

              <form data-clarity-mask="true" className="mt-6 space-y-5" onSubmit={handleSubmit} noValidate>
                <div className="hidden" aria-hidden="true">
                  <label htmlFor="contact-company-website">Company Website</label>
                  <input
                    id="contact-company-website"
                    type="text"
                    tabIndex={-1}
                    autoComplete="off"
                    value={companyWebsite}
                    onChange={(e) => setCompanyWebsite(e.target.value)}
                  />
                </div>

                <div className="grid gap-5 sm:grid-cols-2">
                  <Field htmlFor="contact-name" label="Your name" required>
                    <input
                      id="contact-name"
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      autoComplete="name"
                      required
                      maxLength={100}
                      aria-describedby={submitError ? "contact-form-error" : undefined}
                      className="min-h-[44px] w-full border border-border bg-background px-3 py-2.5 text-sm outline-none transition-colors focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
                      placeholder="Full name"
                    />
                  </Field>
                  <Field htmlFor="contact-email" label="Email" required>
                    <input
                      id="contact-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      autoComplete="email"
                      required
                      aria-describedby={submitError ? "contact-form-error" : undefined}
                      className="min-h-[44px] w-full border border-border bg-background px-3 py-2.5 text-sm outline-none transition-colors focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
                      placeholder="you@example.com"
                    />
                  </Field>
                </div>

                <div className="grid gap-5 sm:grid-cols-3">
                  <Field htmlFor="contact-phone" label="Phone (optional)">
                    <input
                      id="contact-phone"
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      autoComplete="tel"
                      className="min-h-[44px] w-full border border-border bg-background px-3 py-2.5 text-sm outline-none transition-colors focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
                      placeholder="+88017XXXXXXXX"
                    />
                  </Field>
                  <Field htmlFor="contact-topic" label="Topic">
                    <select
                      id="contact-topic"
                      value={topic}
                      onChange={(e) => setTopic(e.target.value)}
                      className="min-h-[44px] w-full border border-border bg-background px-3 py-2.5 text-sm outline-none transition-colors focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
                    >
                      {CONTACT_TOPICS.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field htmlFor="contact-order" label="Order ID (optional)">
                    <input
                      id="contact-order"
                      type="text"
                      value={orderId}
                      onChange={(e) => setOrderId(e.target.value)}
                      maxLength={40}
                      className="min-h-[44px] w-full border border-border bg-background px-3 py-2.5 text-sm outline-none transition-colors focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
                      placeholder="e.g. ELN-000123"
                    />
                  </Field>
                </div>

                <Field htmlFor="contact-message" label="Message" required>
                  <textarea
                    id="contact-message"
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    required
                    minLength={10}
                    maxLength={2000}
                    rows={6}
                    aria-describedby={submitError ? "contact-form-error" : undefined}
                    className="w-full resize-y border border-border bg-background px-3 py-2.5 text-sm outline-none transition-colors focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
                    placeholder="Share as much detail as you can (minimum 10 characters)."
                  />
                </Field>

                <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                  <button
                    type="submit"
                    disabled={!canSend}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 bg-foreground px-6 text-sm font-medium text-background transition-opacity hover:opacity-90 disabled:opacity-40 touch-manipulation"
                  >
                    <Send className="h-4 w-4" aria-hidden />
                    {submitting ? "Sending…" : "Send message"}
                  </button>
                  {waHref && (
                    <a
                      href={waHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[44px] items-center justify-center gap-2 border border-border px-6 text-sm font-medium transition-colors hover:bg-foreground hover:text-background touch-manipulation"
                    >
                      <MessageCircle className="h-4 w-4" aria-hidden />
                      Chat on WhatsApp
                    </a>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  By contacting us you agree to our{" "}
                  <Link to="/privacy" className="underline underline-offset-2">
                    Privacy Policy
                  </Link>
                  . We only use your details to reply to your enquiry.
                </p>
              </form>
            </div>

            {/* Sidebar */}
            <aside className="md:col-span-2 md:pl-6">
              <div className="border border-border bg-background p-6">
                <p className="text-[11px] uppercase tracking-[0.28em] text-muted-foreground">
                  Quick help
                </p>
                <ul className="mt-4 divide-y divide-border text-sm">
                  <QuickLink
                    to="/shipping"
                    label="Shipping & returns"
                    icon={<Truck className="h-4 w-4" aria-hidden />}
                  />
                  <QuickLink
                    to="/track-order"
                    label="Track my order"
                    icon={<HelpCircle className="h-4 w-4" aria-hidden />}
                  />
                  <QuickLink
                    to="/shipping"
                    label={`Return policy (${formatReturnWindowLabel(policies.returns.windowHours)})`}
                    icon={<ShieldCheck className="h-4 w-4" aria-hidden />}
                  />
                  <QuickLink
                    to="/about"
                    label="About ELENORM"
                    icon={<HelpCircle className="h-4 w-4" aria-hidden />}
                  />
                  <QuickLink
                    to="/privacy"
                    label="Privacy policy"
                    icon={<ShieldCheck className="h-4 w-4" aria-hidden />}
                  />
                </ul>
              </div>

              {(c.address || c.hours || hasBusinessIdentity) && (
                <div className="mt-4 border border-border bg-background p-6">
                  <p className="text-[11px] uppercase tracking-[0.28em] text-muted-foreground">
                    Visit / write to us
                  </p>
                  {c.legalName && <p className="mt-3 text-sm font-medium">{c.legalName}</p>}
                  {(c.physicalAddress || c.address) && (
                    <p className="mt-2 flex items-start gap-2 text-sm">
                      <MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                      <span>{c.physicalAddress || c.address}</span>
                    </p>
                  )}
                  {c.registeredAddress && c.registeredAddress !== (c.physicalAddress || c.address) && (
                    <p className="mt-2 text-xs text-muted-foreground">
                      Registered office: {c.registeredAddress}
                    </p>
                  )}
                  {(c.tradeLicenseNo || c.tinOrBin) && (
                    <div className="mt-3 space-y-1 border-t border-border pt-3 text-xs text-muted-foreground">
                      {c.tradeLicenseNo && <p>Trade Licence: {c.tradeLicenseNo}</p>}
                      {c.tinOrBin && <p>TIN / BIN: {c.tinOrBin}</p>}
                    </div>
                  )}
                  {c.hours && (
                    <p className="mt-2 flex items-start gap-2 text-sm text-muted-foreground">
                      <Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                      <span>{c.hours}</span>
                    </p>
                  )}
                </div>
              )}
            </aside>
          </div>
        </section>

        {/* Map */}
        {c.map_embed_url && (
          <section className="mx-auto w-full max-w-6xl px-4 pb-16 sm:px-6 md:pb-24">
            <div className="aspect-video w-full border border-border">
              <iframe
                src={c.map_embed_url}
                className="h-full w-full"
                loading="lazy"
                title="ELENORM store location"
              />
            </div>
          </section>
        )}
      </main>
      <Footer />
    </div>
  );
}

function ChannelCard({
  icon,
  label,
  primary,
  hint,
  href,
  external,
}: {
  icon: React.ReactNode;
  label: string;
  primary?: string;
  hint?: string;
  href?: string;
  external?: boolean;
}) {
  const inner = (
    <>
      <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
        <span className="text-foreground">{icon}</span>
        {label}
      </div>
      <p className="mt-3 text-sm font-medium">{primary || "—"}</p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </>
  );
  const cls =
    "block border border-border p-5 transition-colors hover:bg-foreground hover:text-background";
  if (href) {
    return (
      <a
        href={href}
        {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
        className={cls}
      >
        {inner}
      </a>
    );
  }
  return (
    <div className={cls.replace(" hover:bg-foreground hover:text-background", "")}>{inner}</div>
  );
}

function TrustItem({ icon, title, body }: { icon: React.ReactNode; title: string; body: string }) {
  return (
    <div className="flex items-start gap-3">
      <span className="mt-0.5 shrink-0 text-foreground">{icon}</span>
      <div>
        <p className="text-sm font-medium">{title}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{body}</p>
      </div>
    </div>
  );
}

function Field({
  htmlFor,
  label,
  required,
  children,
}: {
  htmlFor: string;
  label: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label
        htmlFor={htmlFor}
        className="block text-[11px] uppercase tracking-[0.2em] text-muted-foreground"
      >
        {label}
        {required && <span className="ml-1 text-foreground">*</span>}
      </label>
      <div className="mt-2">{children}</div>
    </div>
  );
}

function QuickLink({ to, label, icon }: { to: string; label: string; icon: React.ReactNode }) {
  return (
    <li>
      <Link
        to={to}
        className="flex min-h-[44px] items-center justify-between gap-3 py-3.5 text-sm transition-colors hover:text-foreground touch-manipulation"
      >
        <span className="flex items-center gap-2">
          {icon}
          {label}
        </span>
        <span aria-hidden>→</span>
      </Link>
    </li>
  );
}
