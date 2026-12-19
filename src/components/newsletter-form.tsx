/**
 * Email signup form used in the footer and popups.
 *
 * UI component. Import it from anywhere with:
 *   import { ... } from "@/components/newsletter-form";
 */
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { subscribeNewsletter } from "@/lib/newsletter.functions";

export function NewsletterForm({ source }: { source?: string }) {
  const subscribe = useServerFn(subscribeNewsletter);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim() || busy) return;
    setBusy(true);
    try {
      const res = await subscribe({ data: { email: email.trim(), source } });
      setDone(true);
      toast.success(res.already ? "You're already on the list." : "Subscribed. Thank you.");
      setEmail("");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not subscribe");
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <p className="text-xs uppercase tracking-[0.15em] text-muted-foreground">
        Thank you — you're subscribed.
      </p>
    );
  }

  return (
    <form onSubmit={onSubmit} className="flex w-full max-w-sm items-center gap-2">
      <input
        data-clarity-mask="true"
        type="email"
        required
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder="Your email"
        aria-label="Email address for newsletter"
        autoComplete="email"
        spellCheck={false}
        maxLength={200}
        className="uiverse-input min-h-[44px] sm:min-h-0 w-full border border-border bg-card px-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
      />
      <button
        type="submit"
        disabled={busy}
        className="uiverse-btn-primary min-h-[44px] sm:min-h-0 border border-foreground bg-foreground px-4 py-2 text-[11px] uppercase tracking-[0.15em] text-background transition-opacity hover:opacity-80 disabled:opacity-40"
      >
        {busy ? "…" : "Join"}
      </button>
    </form>
  );
}
