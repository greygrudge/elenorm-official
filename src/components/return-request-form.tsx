/**
 * Form the customer fills to request a return, with reason + photos.
 *
 * UI component. Import it from anywhere with:
 *   import { ... } from "@/components/return-request-form";
 */
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  submitReturnRequest,
  listOrderReturnRequests,
  getReturnEligibility,
  getReturnsWindowHours,
} from "@/lib/returns.functions";

function windowLabel(hours: number): string {
  if (!Number.isFinite(hours) || hours <= 0) return "24 hours";
  if (hours % 24 === 0) {
    const days = hours / 24;
    return `${days} day${days === 1 ? "" : "s"}`;
  }
  return `${hours} hour${hours === 1 ? "" : "s"}`;
}

export function ReturnRequestForm({ orderId, eligible }: { orderId: string; eligible: boolean }) {
  const submit = useServerFn(submitReturnRequest);
  const list = useServerFn(listOrderReturnRequests);
  const eligibility = useServerFn(getReturnEligibility);
  const fetchWindow = useServerFn(getReturnsWindowHours);
  const [type, setType] = useState<"return" | "exchange" | "refund">("return");
  const [reason, setReason] = useState("");
  const [contact, setContact] = useState("");
  const [busy, setBusy] = useState(false);
  const [existing, setExisting] = useState<any[] | null>(null);
  const [gate, setGate] = useState<{ eligible: boolean; reason: string | null } | null>(null);
  const [windowHours, setWindowHours] = useState<number>(24);

  function refresh() {
    list({ data: { order_id: orderId } })
      .then(setExisting)
      .catch(() => setExisting([]));
  }
  useEffect(() => {
    refresh();
    fetchWindow()
      .then((r) => setWindowHours(r.hours))
      .catch(() => setWindowHours(24));
    if (eligible) {
      eligibility({ data: { order_id: orderId } })
        .then(setGate)
        .catch(() => setGate({ eligible: false, reason: "Unable to verify eligibility." }));
    } else {
      setGate({ eligible: false, reason: "Returns open once the order is delivered." });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId, eligible]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (contact.trim().length < 3) {
      toast.error("Enter the email or phone used on your order.");
      return;
    }
    if (reason.trim().length < 10) {
      toast.error("Please describe the issue (min 10 characters).");
      return;
    }
    setBusy(true);
    try {
      await submit({
        data: { order_id: orderId, type, reason: reason.trim(), customer_contact: contact.trim() },
      });
      toast.success("Request submitted. We'll be in touch shortly.");
      setReason("");
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Submission failed");
    } finally {
      setBusy(false);
    }
  }

  // Blocked (custom-designed / final-sale / delivery pending / window closed).
  if (gate && !gate.eligible) {
    // Nothing to show for undelivered orders — quieter UX.
    if (!eligible) return null;
    return (
      <div className="mt-8 border border-border p-5">
        <p className="text-xs uppercase tracking-[0.15em] text-muted-foreground">After-sales</p>
        <h2 className="mt-2 text-lg font-medium">Returns unavailable</h2>
        <p className="mt-2 text-sm text-muted-foreground">{gate.reason}</p>
      </div>
    );
  }

  if (!gate) return null;

  return (
    <div className="mt-8 border border-border p-5">
      <p className="text-xs uppercase tracking-[0.15em] text-muted-foreground">After-sales</p>
      <h2 className="mt-2 text-lg font-medium">Return, Exchange or Refund</h2>
      <p className="mt-1 text-xs text-muted-foreground">
        Available within {windowLabel(windowHours)} of delivery. Our team will contact you after
        review.
      </p>
      <ul className="mt-3 space-y-1.5 border-t border-border pt-3 text-xs text-muted-foreground">
        <li className="flex gap-2">
          <span aria-hidden className="mt-2 h-1 w-1 shrink-0 bg-foreground" />
          <span>Non-custom items that arrive damaged, defective, or incorrect qualify.</span>
        </li>
        <li className="flex gap-2">
          <span aria-hidden className="mt-2 h-1 w-1 shrink-0 bg-foreground" />
          <span>Custom-designed pieces are final sale and cannot be returned.</span>
        </li>
        <li className="flex gap-2">
          <span aria-hidden className="mt-2 h-1 w-1 shrink-0 bg-foreground" />
          <span>Keep original tags and packaging. Add clear photos in your message below.</span>
        </li>
      </ul>

      {existing && existing.length > 0 && (
        <div className="mt-4 space-y-2 border-t border-border pt-4">
          <p className="text-xs uppercase tracking-[0.15em] text-muted-foreground">Your requests</p>
          {existing.map((r) => (
            <div key={r.id} className="flex items-start justify-between gap-3 text-sm">
              <div>
                <p className="uppercase tracking-[0.1em] text-xs text-muted-foreground">{r.type}</p>
                <p className="mt-0.5">{r.reason}</p>
                {r.admin_note && (
                  <p className="mt-1 text-xs text-muted-foreground">Note: {r.admin_note}</p>
                )}
              </div>
              <span className="whitespace-nowrap border border-border px-2 py-0.5 text-xs uppercase tracking-[0.1em]">
                {r.status}
              </span>
            </div>
          ))}
        </div>
      )}

      <form onSubmit={handleSubmit} className="mt-4 space-y-3">
        <div className="flex gap-2">
          {(["return", "exchange", "refund"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setType(t)}
              className={`flex-1 border px-3 py-2 text-xs uppercase tracking-[0.15em] transition-colors ${
                type === t
                  ? "border-foreground bg-foreground text-background"
                  : "border-border hover:bg-muted"
              }`}
            >
              {t}
            </button>
          ))}
        </div>
        <input
          value={contact}
          onChange={(e) => setContact(e.target.value)}
          maxLength={120}
          placeholder="Email or phone used on this order"
          className="w-full border border-border bg-card px-3 py-2 text-sm focus:border-foreground focus:outline-none"
        />
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={4}
          maxLength={2000}
          placeholder="Tell us what went wrong — item, size, and reason."
          className="w-full border border-border bg-card px-3 py-2 text-sm focus:border-foreground focus:outline-none"
        />
        <button type="submit" disabled={busy} className="btn-elenorm w-full disabled:opacity-50">
          {busy ? "Submitting…" : "Submit Request"}
        </button>
      </form>
    </div>
  );
}
