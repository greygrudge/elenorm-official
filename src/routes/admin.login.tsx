/**
 * Dedicated Admin Portal sign-in page (/admin/login).
 *
 * Completely independent from the storefront /auth entry: it renders no
 * storefront chrome, allows no sign-up, verifies staff role before granting
 * access and installs as its own PWA (see AdminPwaHead + the admin manifest).
 * The storefront admin entry is unchanged — both lead to the same
 * /admin dashboard and the same session.
 */
import { createFileRoute, useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { z } from "zod";
import { ShieldCheck, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { checkMyCapabilities } from "@/lib/authz.functions";
import { bootstrapOwnership } from "@/lib/ownership.functions";
import { logAuthFailure, logAuthSuccess } from "@/lib/auth-events.functions";
import { signInWithUsername } from "@/lib/username.functions";
import { isEmailLike, normalizeUsername, usernameFormatError } from "@/lib/username";
import {
  clearAdminSession,
  evaluateAdminSession,
  isTrustedDevice,
  startAdminSession,
} from "@/lib/admin-session";
import { AdminPwaHead } from "@/components/admin/admin-pwa-head";

const searchSchema = z.object({ next: z.string().optional() }).partial();

export const Route = createFileRoute("/admin/login")({
  // Client-only: the sign-in form reads the Supabase session from
  // localStorage, and the /_authenticated gate (also ssr:false) redirects here
  // during hydration. With SSR enabled the server emitted markup for the
  // originally requested admin route while the client hydrated the login tree,
  // which React reported as a hydration mismatch on every gated admin URL.
  ssr: false,


  head: () => ({
    meta: [
      { title: "Admin Sign In — ELENORM" },
      { name: "robots", content: "noindex, nofollow" },
      { name: "description", content: "ELENORM administration portal sign-in." },
    ],
  }),
  validateSearch: (s) => searchSchema.parse(s),
  component: AdminLoginPage,
});

function safeNext(next: string | undefined): string {
  if (!next || typeof next !== "string") return "/admin";
  if (!next.startsWith("/admin") || next.startsWith("//")) return "/admin";
  return next;
}

function AdminLoginPage() {
  const navigate = useNavigate();
  const search = useSearch({ from: "/admin/login" });
  const next = safeNext(search.next);

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(true);
  const [trusted, setTrusted] = useState(false);

  const fetchCaps = useServerFn(checkMyCapabilities);
  const claimOwnership = useServerFn(bootstrapOwnership);
  const usernameSignIn = useServerFn(signInWithUsername);

  // Remembered / trusted device: skip the form entirely when the existing
  // session is still valid under the admin session policy.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setTrusted(isTrustedDevice());
      const verdict = evaluateAdminSession();
      const { data } = await supabase.auth.getSession();
      if (cancelled) return;
      if (!data.session) {
        clearAdminSession();
        setChecking(false);
        return;
      }
      if (!verdict.ok) {
        await supabase.auth.signOut();
        clearAdminSession();
        if (!cancelled) {
          setChecking(false);
          toast.info(
            verdict.reason === "expired"
              ? "Your admin session expired. Please sign in again."
              : "Session ended. Please sign in again.",
          );
        }
        return;
      }
      try {
        const caps = await fetchCaps();
        if (cancelled) return;
        if (caps?.isStaff) {
          navigate({ to: next });
          return;
        }
      } catch {
        /* fall through to the form */
      }
      if (!cancelled) setChecking(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [fetchCaps, navigate, next]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const raw = identifier.trim();
      // `auditLabel` is what we log — for username sign-in we never learn (or
      // want) the account's email address on the client.
      const auditLabel = raw;
      if (!isEmailLike(raw)) {
        const u = normalizeUsername(raw);
        if (usernameFormatError(u)) throw new Error("Enter your email or username.");
        const res = await usernameSignIn({ data: { username: u, password } });
        if (!res.session) {
          void logAuthFailure({
            data: { email: `username:${u}`, reason: res.error ?? "invalid_credentials" },
          }).catch(() => {});
          throw new Error(
            res.error === "rate_limited"
              ? "Too many attempts. Try again in a minute."
              : "Invalid username or password.",
          );
        }
        const { error: setErr } = await supabase.auth.setSession(res.session);
        if (setErr) throw setErr;
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: raw,
          password,
        });
        if (error) {
          void logAuthFailure({ data: { email: raw, reason: error.message } }).catch(() => {});
          throw error;
        }
      }

      // Fresh install / remix: the first account ever created in the system is
      // granted ownership (and the internal admin keys are provisioned) so the
      // admin panel is reachable without any manual database work.
      let caps = await fetchCaps().catch(() => null);
      if (!caps?.isStaff) {
        const boot = await claimOwnership().catch(() => null);
        if (boot?.granted) {
          caps = await fetchCaps().catch(() => null);
          if (boot.keysGenerated.length) {
            toast.success("Ownership granted — admin keys generated automatically.");
          }
        }
      }
      if (!caps?.isStaff) {
        await supabase.auth.signOut();
        clearAdminSession();
        void logAuthFailure({ data: { email: auditLabel, reason: "not_staff" } }).catch(() => {});
        throw new Error("Access denied — administrator accounts only.");
      }

      startAdminSession(remember);
      void logAuthSuccess().catch(() => {});
      navigate({ to: next });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    // `admin-panel` + semantic tokens: the page now inherits whichever
    // appearance preset (and per-token customisation) is selected for the
    // admin surface in Settings → Appearance, exactly like the dashboard.
    // ThemeApplier already targets /admin/* — this page just stopped
    // hardcoding black/white so the theme can actually show through.
    <div className="admin-panel flex min-h-screen flex-col bg-background text-foreground">
      <AdminPwaHead />
      <header className="border-b border-border">
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between px-4 py-4 sm:px-6">
          <span className="font-ap-display text-sm uppercase tracking-[0.28em]">ELENORM Admin</span>
          <span className="hidden text-[10px] uppercase tracking-[0.2em] text-muted-foreground sm:inline">
            Administration Portal
          </span>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-12 sm:px-6 sm:py-16">
        <div className="border border-border bg-card p-6 text-card-foreground shadow-ap-card rounded-ap-card sm:p-8">
          <div className="flex items-center gap-2 text-muted-foreground">
            <ShieldCheck size={14} />
            <p className="text-[11px] uppercase tracking-[0.25em]">Restricted access</p>
          </div>
          <h1 className="font-ap-display mt-4 text-3xl font-medium">Admin sign in</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Administrator accounts only. All sign-in attempts are logged.
          </p>

          {checking ? (
            <div className="mt-10 flex items-center gap-3 text-sm text-muted-foreground">
              <Loader2 className="animate-spin" size={16} />
              {trusted ? "Restoring your trusted session…" : "Checking session…"}
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="mt-8 space-y-5">
              <div>
                <label
                  htmlFor="admin-identifier"
                  className="block text-[11px] uppercase tracking-[0.2em] text-muted-foreground"
                >
                  Email or username
                </label>
                <input
                  id="admin-identifier"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  className="mt-2 w-full rounded-ap-input border border-input bg-background px-3 py-3 text-base outline-none transition-colors focus:border-ring focus:ring-2 focus:ring-ring/25"
                />
              </div>

              <div>
                <label
                  htmlFor="admin-password"
                  className="block text-[11px] uppercase tracking-[0.2em] text-muted-foreground"
                >
                  Password
                </label>
                <input
                  id="admin-password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="mt-2 w-full rounded-ap-input border border-input bg-background px-3 py-3 text-base outline-none transition-colors focus:border-ring focus:ring-2 focus:ring-ring/25"
                />
              </div>

              <label className="flex items-start gap-3 text-sm text-foreground/80">
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                  className="mt-1 h-4 w-4 accent-[var(--color-primary)]"
                />
                <span>
                  Remember this device
                  <span className="mt-0.5 block text-[11px] text-muted-foreground">
                    Stay signed in for up to 30 days on this device. Leave unchecked on shared
                    computers — the session then ends when the browser closes.
                  </span>
                </span>
              </label>

              <button
                type="submit"
                disabled={busy}
                className="flex w-full items-center justify-center gap-2 rounded-ap-button bg-primary px-4 py-3 text-sm font-medium uppercase tracking-[0.18em] text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-60"
              >
                {busy && <Loader2 className="animate-spin" size={15} />}
                {busy ? "Signing in" : "Sign in"}
              </button>

              <div className="flex items-center justify-between text-[11px] uppercase tracking-[0.16em] text-muted-foreground">
                <a
                  href="/forgot-password"
                  className="underline underline-offset-4 transition-colors hover:text-foreground"
                >
                  Forgot password
                </a>
                <a
                  href="/"
                  className="underline underline-offset-4 transition-colors hover:text-foreground"
                >
                  Storefront
                </a>
              </div>
            </form>
          )}
        </div>
      </main>

      <footer className="border-t border-border px-4 py-5 text-center text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
        ELENORM — Administration
      </footer>
    </div>
  );
}

