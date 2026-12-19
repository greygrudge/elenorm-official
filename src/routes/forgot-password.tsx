/**
 * Forgot-password page. Sends a reset email through Supabase Auth.
 *
 * This is a route file. TanStack Router picks it up automatically
 * because it lives in src/routes/. The Route export below defines
 * the URL, the page's <head> tags, and the component to render.
 */
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { Header, Footer } from "@/components/site-chrome";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/forgot-password")({
  head: () => ({
    meta: [{ title: "Forgot Password — ELENORM" }, { name: "robots", content: "noindex" }],
  }),
  component: ForgotPasswordPage,
});

function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: window.location.origin + "/reset-password",
      });
      if (error) throw error;
      setSent(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send reset email.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <Header />
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-16 sm:px-6">
        <p className="text-xs uppercase tracking-[0.25em] text-muted-foreground">Your Account</p>
        <h1 className="mt-3 text-3xl font-medium">Reset your password</h1>

        {sent ? (
          <div className="mt-6 border border-border bg-muted p-6 text-sm">
            <p>
              If an account exists for <span className="font-medium">{email}</span>, we've sent a
              password reset link. Check your inbox (and spam folder).
            </p>
            <Link to="/auth" className="btn-elenorm mt-6 inline-flex">
              Back to sign in
            </Link>
          </div>
        ) : (
          <>
            <p className="mt-2 text-sm text-muted-foreground">
              Enter the email you signed up with and we'll send you a link to set a new password.
            </p>
            <form data-clarity-mask="true" onSubmit={handleSubmit} className="mt-6 space-y-4">
              <label className="block">
                <span className="text-xs uppercase tracking-[0.15em]">Email</span>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="mt-2 w-full border border-border bg-card px-3 py-3 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
                />
              </label>
              <button
                type="submit"
                disabled={busy}
                className="btn-elenorm w-full disabled:opacity-50"
              >
                {busy ? "Sending…" : "Send reset link"}
              </button>
            </form>
            <Link
              to="/auth"
              className="mt-6 inline-block text-xs uppercase tracking-[0.15em] text-muted-foreground hover:text-foreground"
            >
              ← Back to sign in
            </Link>
          </>
        )}
      </main>
      <Footer />
    </div>
  );
}
