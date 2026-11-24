/**
 * Post-purchase reassurance block for the order confirmation page.
 *
 * Two things shoppers ask for most after placing an order: "when will it
 * arrive?" and "how do I reach a human?". This renders an estimated delivery
 * window (derived from the order date + the delivery area) alongside the real
 * contact channels configured in Admin → Settings → Contact. Channels that are
 * not configured are simply not rendered — no dead links.
 */
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CalendarDays, Mail, MessageCircle, PhoneCall } from "lucide-react";
import { settingsQueryOptions } from "@/lib/settings";

/** Working-day span used by the storefront for each delivery area. */
const ETA_DAYS: Record<string, [number, number]> = {
  dhaka: [4, 5],
  outside: [5, 7],
};

function addDays(base: Date, days: number): Date {
  const d = new Date(base.getTime());
  d.setDate(d.getDate() + days);
  return d;
}

function fmt(d: Date): string {
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

function whatsappHref(raw: string): string | null {
  const v = (raw || "").trim();
  if (!v) return null;
  if (/^https?:\/\//i.test(v)) return v;
  const digits = v.replace(/[^\d]/g, "");
  if (digits.length < 7) return null;
  return `https://wa.me/${digits}`;
}

export function OrderHelpCard({
  orderNumber,
  createdAt,
  area,
  delivered,
}: {
  orderNumber: string;
  createdAt: string | null | undefined;
  area: string | null | undefined;
  delivered: boolean;
}) {
  const settingsQ = useQuery(settingsQueryOptions);
  const contact = settingsQ.data?.contact;

  const placed = createdAt ? new Date(createdAt) : null;
  const valid = placed && !Number.isNaN(placed.getTime());
  const [minDays, maxDays] = ETA_DAYS[(area ?? "").toLowerCase()] ?? ETA_DAYS.outside;
  const eta =
    valid && !delivered
      ? `${fmt(addDays(placed!, minDays))} – ${fmt(addDays(placed!, maxDays))}`
      : null;

  const wa = whatsappHref(contact?.whatsapp || "");
  const phone = (contact?.phone || "").trim();
  const email = (contact?.email || "").trim();
  const hours = (contact?.hours || "").trim();

  return (
    <div className="mt-8 grid gap-4 sm:grid-cols-2">
      {eta && (
        <div className="border border-border p-5">
          <p className="text-xs uppercase tracking-[0.15em] text-muted-foreground">
            Estimated delivery
          </p>
          <p className="mt-2 flex items-center gap-2 text-lg font-medium">
            <CalendarDays size={16} strokeWidth={1.6} />
            {eta}
          </p>
          <p className="mt-2 text-xs text-muted-foreground">
            Working days from the day your order is confirmed. We&apos;ll message you if anything
            changes.
          </p>
        </div>
      )}

      <div className={`border border-border p-5 ${eta ? "" : "sm:col-span-2"}`}>
        <p className="text-xs uppercase tracking-[0.15em] text-muted-foreground">Need help?</p>
        <p className="mt-2 text-sm">
          Quote order <span className="font-mono">{orderNumber}</span> and we&apos;ll pick it up
          straight away.
        </p>
        <div className="mt-4 flex flex-wrap gap-2 text-xs uppercase tracking-[0.15em]">
          {wa && (
            <a
              href={wa}
              target="_blank"
              rel="noreferrer"
              className="motion-press motion-focus-ring inline-flex items-center gap-2 border border-border px-3 py-2 transition-colors hover:bg-muted"
            >
              <MessageCircle size={13} strokeWidth={1.6} /> WhatsApp
            </a>
          )}
          {phone && (
            <a
              href={`tel:${phone.replace(/\s+/g, "")}`}
              className="motion-press motion-focus-ring inline-flex items-center gap-2 border border-border px-3 py-2 transition-colors hover:bg-muted"
            >
              <PhoneCall size={13} strokeWidth={1.6} /> Call us
            </a>
          )}
          {email && (
            <a
              href={`mailto:${email}?subject=${encodeURIComponent(`Order ${orderNumber}`)}`}
              className="motion-press motion-focus-ring inline-flex items-center gap-2 border border-border px-3 py-2 transition-colors hover:bg-muted"
            >
              <Mail size={13} strokeWidth={1.6} /> Email
            </a>
          )}
          <Link
            to="/contact"
            className="motion-press motion-focus-ring inline-flex items-center gap-2 border border-border px-3 py-2 transition-colors hover:bg-muted"
          >
            Contact page
          </Link>
        </div>
        {hours && <p className="mt-3 text-xs text-muted-foreground">{hours}</p>}
      </div>
    </div>
  );
}
