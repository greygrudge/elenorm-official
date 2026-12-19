/**
 * Back-in-stock waitlist form shown on the PDP when the selected option is
 * sold out. Gated by the `back_in_stock_notify` feature flag (server-side too).
 */
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { BellRing, Check } from "lucide-react";
import { subscribeBackInStock } from "@/lib/back-in-stock.functions";
import { useFeatureFlag } from "@/hooks/use-feature-flag";

type Props = {
  productId: string;
  variantId: string | null;
  variantLabel?: string | null;
};

export function BackInStockForm({ productId, variantId, variantLabel }: Props) {
  const { enabled } = useFeatureFlag("back_in_stock_notify");
  const subscribe = useServerFn(subscribeBackInStock);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  if (!enabled) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const value = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      toast.error("Enter a valid email address.");
      return;
    }
    setBusy(true);
    try {
      const res = await subscribe({
        data: { productId, variantId: variantId ?? null, email: value, source: "pdp" },
      });
      if (res.alreadyInStock) {
        toast.success("Good news — this option is available right now.");
      } else {
        setDone(true);
        toast.success(
          res.already ? "You're already on the waitlist." : "We'll email you when it's back.",
        );
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save your alert.");
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="mt-6 border border-border bg-muted/40 p-4">
        <p className="inline-flex items-center gap-2 text-xs uppercase tracking-[0.15em]">
          <Check size={14} aria-hidden="true" /> You're on the waitlist
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          We'll email you once{variantLabel ? ` ${variantLabel}` : " this item"} is back in stock.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="mt-6 border border-border p-4">
      <p className="inline-flex items-center gap-2 text-xs uppercase tracking-[0.15em]">
        <BellRing size={14} aria-hidden="true" /> Notify me when back in stock
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        One email{variantLabel ? ` about ${variantLabel}` : ""}. No marketing, no follow-ups.
      </p>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <label htmlFor="bis-email" className="sr-only">
          Email address
        </label>
        <input
          id="bis-email"
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
          className="uiverse-input min-h-[44px] flex-1 border border-border bg-background px-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
        />
        <button
          type="submit"
          disabled={busy}
          className="uiverse-btn-outline motion-press motion-focus-ring min-h-[44px] border border-foreground px-5 text-xs font-medium uppercase tracking-[0.2em] transition-opacity hover:opacity-80 disabled:opacity-40"
        >
          {busy ? "Saving…" : "Notify me"}
        </button>
      </div>
    </form>
  );
}
