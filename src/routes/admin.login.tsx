/**
 * Dedicated Admin Sign-In page (/admin/login).
 *
 * Elegant, minimalist administration portal entry.
 * Follows ELENORM's monochrome design system with 0px border-radius,
 * clean typography, straightforward copy, and refined user experience.
 */
import { createFileRoute, useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { z } from "zod";
import { Loader2, Eye, EyeOff, ArrowUpRight } from "lucide-react";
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
import { useIsAdminHost } from "@/lib/admin-host";
import { safeRelativePath } from "@/lib/http-security";

const searchSchema = z.object({ next: z.string().optional() }).partial();

export const Route = createFileRoute("/admin/login")({
  ssr: false,

  head: () => ({
    meta: [
      { title: "Sign In — ELENORM Admin" },
      { name: "robots", content: "noindex, nofollow" },
      { name: "description", content: "ELENORM Admin sign-in." },
    ],
  }),
  validateSearch: (s) => searchSchema.parse(s),
  component: AdminLoginPage,
});

function safeNext(next: string | undefined): string {
  return safeRelativePath(next, { fallback: "/admin", requiredPrefix: "/admin" });
}

function AdminLoginPage() {
  const navigate = useNavigate();
  const search = useSearch({ from: "/admin/login" });
  const next = safeNext(search.next);
  const isAdminHost = useIsAdminHost();

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [busyStage, setBusyStage] = useState("");
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchCaps = useServerFn(checkMyCapabilities);
  const claimOwnership = useServerFn(bootstrapOwnership);
  const usernameSignIn = useServerFn(signInWithUsername);

  const storefrontUrl = isAdminHost ? "https://www.elenormbd.shop" : "/";

  // Check existing session
  useEffect(() => {
    let cancelled = false;
    (async () => {
      evaluateAdminSession();
      const { data } = await supabase.auth.getSession();
      if (cancelled) return;
      if (!data.session) {
        clearAdminSession();
        setChecking(false);
        return;
      }
      const verdict = evaluateAdminSession();
      if (!verdict.ok) {
        await supabase.auth.signOut();
        clearAdminSession();
        if (!cancelled) {
          setChecking(false);
          toast.info(
            verdict.reason === "expired"
              ? "Your session expired. Please sign in again."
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

  const handlePasswordKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (typeof e.getModifierState === "function") {
      setCapsLockOn(e.getModifierState("CapsLock"));
    }
  };

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    setBusyStage("Signing in…");

    try {
      const raw = identifier.trim();
      const auditLabel = raw;

      if (!isEmailLike(raw)) {
        const u = normalizeUsername(raw);
        if (usernameFormatError(u)) {
          throw new Error("Enter a valid email or username.");
        }
        const res = await usernameSignIn({ data: { username: u, password } });
        if (!res.session) {
          void logAuthFailure({
            data: { email: `username:${u}`, reason: res.error ?? "invalid_credentials" },
          }).catch(() => {});
          throw new Error(
            res.error === "rate_limited"
              ? "Too many sign-in attempts. Please wait a minute."
              : "Incorrect username or password.",
          );
        }
        const { error: setErr } = await supabase.auth.setSession(res.session);
        if (setErr) throw setErr;
      } else {
        const { error: signInErr } = await supabase.auth.signInWithPassword({
          email: raw,
          password,
        });
        if (signInErr) {
          void logAuthFailure({ data: { email: raw, reason: signInErr.message } }).catch(() => {});
          throw new Error("Incorrect email or password.");
        }
      }

      setBusyStage("Checking access…");

      let caps = await fetchCaps().catch(() => null);
      if (!caps?.isStaff) {
        const boot = await claimOwnership().catch(() => null);
        if (boot?.granted) {
          caps = await fetchCaps().catch(() => null);
          if (boot.keysGenerated.length) {
            toast.success("Administrator setup complete.");
          }
        }
      }

      if (!caps?.isStaff) {
        await supabase.auth.signOut();
        clearAdminSession();
        void logAuthFailure({ data: { email: auditLabel, reason: "not_staff" } }).catch(() => {});
        throw new Error("Access restricted. Staff accounts only.");
      }

      setBusyStage("Opening dashboard…");
      startAdminSession(remember);
      void logAuthSuccess().catch(() => {});
      navigate({ to: next });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unable to sign in.";
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
      setBusyStage("");
    }
  }

  return (
    <div className="admin-panel flex min-h-screen flex-col justify-between bg-background text-foreground antialiased selection:bg-foreground selection:text-background font-sans">
      <AdminPwaHead />

      {/* Top Header */}
      <header className="w-full">
        <div className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between px-6 sm:px-10">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold tracking-[0.24em] uppercase text-foreground">
              ELENORM
            </span>
            <span className="text-xs text-muted-foreground/40 font-light">/</span>
            <span className="text-[11px] uppercase tracking-[0.16em] text-muted-foreground">
              Admin
            </span>
          </div>

          <a
            href={storefrontUrl}
            className="group flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors tracking-wide"
          >
            <span>Store</span>
            <ArrowUpRight
              size={13}
              className="transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
            />
          </a>
        </div>
      </header>

      {/* Center Sign In */}
      <main className="flex flex-1 flex-col items-center justify-center px-4 py-12 sm:px-6">
        <div className="w-full max-w-[360px]">
          {/* Headline */}
          <div className="mb-8">
            <h1 className="text-2xl font-medium tracking-tight text-foreground">Sign in</h1>
            <p className="mt-1.5 text-xs text-muted-foreground leading-relaxed">
              Enter your details to manage your store.
            </p>
          </div>

          {checking ? (
            <div className="py-12 flex items-center justify-center gap-2.5 text-xs text-muted-foreground">
              <Loader2 className="animate-spin text-foreground" size={14} />
              <span>Loading…</span>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Inline Error Notice */}
              {error && (
                <div className="border-l-2 border-foreground bg-muted/30 px-3.5 py-2.5 text-xs text-foreground animate-in fade-in duration-150">
                  {error}
                </div>
              )}

              {/* Email / Username */}
              <div className="space-y-1.5">
                <label
                  htmlFor="admin-identifier"
                  className="block text-xs font-medium text-foreground"
                >
                  Email or username
                </label>
                <input
                  id="admin-identifier"
                  type="text"
                  autoFocus
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  value={identifier}
                  onChange={(e) => {
                    setIdentifier(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="admin@elenormbd.shop"
                  className="w-full rounded-none border border-border bg-background px-3.5 py-2.5 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground/40 focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
                />
              </div>

              {/* Password */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="admin-password"
                    className="block text-xs font-medium text-foreground"
                  >
                    Password
                  </label>
                  <a
                    href="/forgot-password"
                    className="text-xs text-muted-foreground hover:text-foreground transition-colors"
                  >
                    Forgot password?
                  </a>
                </div>
                <div className="relative">
                  <input
                    id="admin-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (error) setError(null);
                    }}
                    onKeyDown={handlePasswordKey}
                    onKeyUp={handlePasswordKey}
                    onBlur={() => setCapsLockOn(false)}
                    placeholder="••••••••••••"
                    className="w-full rounded-none border border-border bg-background px-3.5 py-2.5 pr-10 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground/40 focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
                  />
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-muted-foreground/60 hover:text-foreground transition-colors"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>

                {capsLockOn && (
                  <p className="text-[11px] text-amber-600 dark:text-amber-400 animate-in fade-in duration-100">
                    Caps Lock is on
                  </p>
                )}
              </div>

              {/* Keep signed in */}
              <div className="pt-0.5">
                <label className="flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={remember}
                    onChange={(e) => setRemember(e.target.checked)}
                    className="h-3.5 w-3.5 rounded-none border border-border accent-foreground cursor-pointer"
                  />
                  <span className="text-xs text-muted-foreground hover:text-foreground transition-colors">
                    Keep me signed in
                  </span>
                </label>
              </div>

              {/* Submit */}
              <button
                type="submit"
                disabled={busy}
                className="mt-3 flex w-full items-center justify-center gap-2 rounded-none bg-foreground py-3 text-xs font-medium uppercase tracking-[0.18em] text-background transition-opacity hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                {busy ? (
                  <>
                    <Loader2 className="animate-spin" size={13} />
                    <span>{busyStage || "Signing in…"}</span>
                  </>
                ) : (
                  <span>Sign in</span>
                )}
              </button>
            </form>
          )}
        </div>
      </main>

      {/* Minimal Footer */}
      <footer className="w-full">
        <div className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between px-6 sm:px-10 text-xs text-muted-foreground/60">
          <span>ELENORM</span>
          <span className="text-[11px] tracking-wider uppercase">
            {isAdminHost ? "admin.elenormbd.shop" : "Admin"}
          </span>
        </div>
      </footer>
    </div>
  );
}
