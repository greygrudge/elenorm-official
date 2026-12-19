/**
 * Coming-soon gate page shown when the site is set to 'coming soon' mode in admin settings.
 *
 * This is a route file. TanStack Router picks it up automatically
 * because it lives in src/routes/. The Route export below defines
 * the URL, the page's <head> tags, and the component to render.
 */
import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { z } from "zod";

import { submitAdminGate } from "@/lib/admin-gate.functions";
import { safeRelativePath } from "@/lib/http-security";

const gateSearchSchema = z.object({
  next: z.string().optional(),
});

export const Route = createFileRoute("/gate")({
  validateSearch: gateSearchSchema,
  head: () => ({
    meta: [{ title: "Restricted — ELENORM" }, { name: "robots", content: "noindex, nofollow" }],
  }),
  component: GatePage,
});

function safeNextPath(next: string | undefined): string {
  return safeRelativePath(next, { fallback: "/", blockedPrefixes: ["/gate"] });
}

function GatePage() {
  const { next } = Route.useSearch();
  const router = useRouter();
  const navigate = useNavigate();
  const submit = useServerFn(submitAdminGate);
  const [passphrase, setPassphrase] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const result = await submit({ data: { passphrase } });
      if (result.ok) {
        const target = safeNextPath(next);
        // Full navigation so the gate cookie is attached to subsequent requests.
        window.location.replace(target);
        return;
      }
      if (result.reason === "locked") {
        setError("Too many attempts. Try again later.");
      } else if (result.reason === "misconfigured") {
        setError("Gate not configured. Contact an administrator.");
      } else {
        setError("Incorrect passphrase.");
      }
      // Refresh so any server-side counters reflect in future middleware calls.
      router.invalidate();
    } catch (err) {
      console.error(err);
      setError("Something went wrong. Please try again.");
    } finally {
      setSubmitting(false);
      setPassphrase("");
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-background px-6">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <div className="text-xs uppercase tracking-[0.3em] text-muted-foreground">ELENORM</div>
          <h1 className="mt-3 text-2xl font-medium">Restricted access</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Enter the access passphrase to continue.
          </p>
        </div>
        <form onSubmit={onSubmit} className="space-y-4">
          <input
            type="password"
            name="passphrase"
            autoComplete="off"
            autoFocus
            required
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            className="w-full border border-foreground/20 bg-background px-4 py-3 text-sm outline-none focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
            placeholder="Passphrase"
            disabled={submitting}
          />
          {error && (
            <p className="text-sm text-red-600" role="alert">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={submitting || !passphrase}
            className="w-full bg-foreground text-background py-3 text-sm uppercase tracking-widest disabled:opacity-50"
          >
            {submitting ? "Verifying…" : "Continue"}
          </button>
        </form>
      </div>
    </main>
  );
}
