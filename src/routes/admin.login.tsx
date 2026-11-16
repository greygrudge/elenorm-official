/**
 * Dedicated Admin Portal sign-in page (/admin/login).
 *
 * Completely independent from the storefront /auth entry: it renders no
 * storefront chrome, allows no sign-up, verifies staff role before granting
 * access, and installs as its own PWA (see AdminPwaHead + admin manifest).
 *
 * Refined with:
 * - 0px border-radius strict monochrome luxury styling.
 * - Password visibility toggle with accessible state and tabIndex bypass.
 * - Real-time Caps Lock detection to prevent lockout from accidental modifier keys.
 * - Hostname-aware escapes (returning cleanly to https://elenormbd.shop from admin host).
 * - Multi-stage authentication progress feedback and inline error recovery.
 * - Trusted workstation recognition badge and explicit session lease policy.
 */
import { createFileRoute, useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { z } from "zod";
import {
  ShieldCheck,
  Loader2,
  Eye,
  EyeOff,
  AlertCircle,
  Lock,
  ArrowLeft,
  CheckCircle2,
  Monitor,
} from "lucide-react";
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

const searchSchema = z.object({ next: z.string().optional() }).partial();

export const Route = createFileRoute("/admin/login")({
  ssr: false,

  head: () => ({
    meta: [
      { title: "Control Center Sign In — ELENORM Admin" },
      { name: "robots", content: "noindex, nofollow" },
      { name: "description", content: "ELENORM Administration Portal & Control Center sign-in." },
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
  const isAdminHost = useIsAdminHost();

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const [busyStage, setBusyStage] = useState("");
  const [checking, setChecking] = useState(true);
  const [trusted, setTrusted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchCaps = useServerFn(checkMyCapabilities);
  const claimOwnership = useServerFn(bootstrapOwnership);
  const usernameSignIn = useServerFn(signInWithUsername);

  const storefrontUrl = isAdminHost ? "https://elenormbd.shop" : "/";

  // Remembered / trusted device: skip the form entirely when the existing
  // session is still valid under the admin session policy.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const isTrusted = isTrustedDevice();
      setTrusted(isTrusted);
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

  const handlePasswordKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (typeof e.getModifierState === "function") {
      setCapsLockOn(e.getModifierState("CapsLock"));
    }
  };

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    setBusyStage("Validating credentials…");

    try {
      const raw = identifier.trim();
      const auditLabel = raw;

      if (!isEmailLike(raw)) {
        const u = normalizeUsername(raw);
        if (usernameFormatError(u)) {
          throw new Error("Enter a valid staff email or username.");
        }
        const res = await usernameSignIn({ data: { username: u, password } });
        if (!res.session) {
          void logAuthFailure({
            data: { email: `username:${u}`, reason: res.error ?? "invalid_credentials" },
          }).catch(() => {});
          throw new Error(
            res.error === "rate_limited"
              ? "Too many sign-in attempts. Please wait 60 seconds."
              : "Invalid staff username or password.",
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
          throw signInErr;
        }
      }

      setBusyStage("Verifying permissions…");

      // Fresh install / bootstrap: the first account ever created in the system is
      // granted ownership so the control center is reachable without manual DB setup.
      let caps = await fetchCaps().catch(() => null);
      if (!caps?.isStaff) {
        const boot = await claimOwnership().catch(() => null);
        if (boot?.granted) {
          caps = await fetchCaps().catch(() => null);
          if (boot.keysGenerated.length) {
            toast.success("Ownership granted — administrator keys provisioned.");
          }
        }
      }

      if (!caps?.isStaff) {
        await supabase.auth.signOut();
        clearAdminSession();
        void logAuthFailure({ data: { email: auditLabel, reason: "not_staff" } }).catch(() => {});
        throw new Error("Access restricted — staff or administrator accounts only.");
      }

      setBusyStage("Securing workstation session…");
      startAdminSession(remember);
      void logAuthSuccess().catch(() => {});
      navigate({ to: next });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Authentication failed.";
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
      setBusyStage("");
    }
  }

  return (
    <div className="admin-panel flex min-h-screen flex-col bg-background text-foreground antialiased selection:bg-foreground selection:text-background">
      <AdminPwaHead />

      {/* Top Navigation & Status Bar */}
      <header className="border-b border-border bg-card/60 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <span className="font-ap-display text-sm font-semibold uppercase tracking-[0.28em] text-foreground">
              ELENORM
            </span>
            <span className="hidden sm:inline text-[10px] uppercase tracking-[0.2em] text-muted-foreground border-l border-border pl-3">
              Control Center
            </span>
          </div>

          <div className="flex items-center gap-4">
            <div className="hidden sm:flex items-center gap-2 text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
              <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
              <span>System Online</span>
            </div>
            <a
              href={storefrontUrl}
              className="group flex items-center gap-1.5 text-[10px] uppercase tracking-[0.18em] text-muted-foreground hover:text-foreground transition-colors"
            >
              <ArrowLeft size={11} className="transition-transform group-hover:-translate-x-0.5" />
              <span>Storefront</span>
            </a>
          </div>
        </div>
      </header>

      {/* Main Authentication Card */}
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-12 sm:px-6 sm:py-16">
        <div className="rounded-none border border-border bg-card p-6 text-card-foreground shadow-none sm:p-8">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-muted-foreground">
              <ShieldCheck size={14} className="text-foreground" />
              <p className="text-[10px] font-semibold uppercase tracking-[0.25em]">
                Restricted Access
              </p>
            </div>
            {trusted && (
              <span className="inline-flex items-center gap-1 border border-border bg-background px-2 py-0.5 text-[9px] uppercase tracking-wider text-muted-foreground">
                <CheckCircle2 size={10} className="text-emerald-500" />
                Trusted Device
              </span>
            )}
          </div>

          <h1 className="font-ap-display mt-4 text-2xl font-medium tracking-tight sm:text-3xl">
            Control Center Sign In
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
            Authorised staff and system administrators only. All sign-in attempts are cryptographically verified and audited.
          </p>

          {checking ? (
            <div className="mt-10 flex items-center gap-3 border border-border/80 bg-muted/20 p-4 text-xs text-muted-foreground">
              <Loader2 className="animate-spin text-foreground" size={16} />
              <span>
                {trusted
                  ? "Restoring trusted administrator session…"
                  : "Checking security session policy…"}
              </span>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="mt-8 space-y-5">
              {/* Inline Error Alert */}
              {error && (
                <div className="rounded-none border border-destructive/40 bg-destructive/10 p-3.5 text-xs text-destructive">
                  <div className="flex items-start gap-2.5">
                    <AlertCircle size={15} className="mt-0.5 shrink-0" />
                    <div className="flex-1">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.14em]">
                        Access Denied
                      </p>
                      <p className="mt-0.5 leading-relaxed text-foreground/90">{error}</p>
                    </div>
                  </div>
                </div>
              )}

              {/* Identifier Input */}
              <div>
                <label
                  htmlFor="admin-identifier"
                  className="block text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground"
                >
                  Email or Username
                </label>
                <input
                  id="admin-identifier"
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
                  placeholder="admin@elenormbd.shop or username"
                  className="mt-2 w-full rounded-none border border-input bg-background px-3.5 py-3 text-sm outline-none transition-colors placeholder:text-muted-foreground/50 focus:border-foreground focus:ring-1 focus:ring-foreground"
                />
              </div>

              {/* Password Input with Reveal & Caps Lock Detection */}
              <div>
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="admin-password"
                    className="block text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground"
                  >
                    Password
                  </label>
                  <a
                    href="/forgot-password"
                    className="text-[10px] uppercase tracking-[0.16em] text-muted-foreground hover:text-foreground transition-colors underline-offset-4 hover:underline"
                  >
                    Forgot?
                  </a>
                </div>
                <div className="relative mt-2">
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
                    className="w-full rounded-none border border-input bg-background px-3.5 py-3 pr-11 text-sm outline-none transition-colors placeholder:text-muted-foreground/50 focus:border-foreground focus:ring-1 focus:ring-foreground"
                  />
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-muted-foreground hover:text-foreground transition-colors"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>

                {/* Real-time Caps Lock Warning */}
                {capsLockOn && (
                  <div className="mt-2 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-amber-500 animate-in fade-in duration-150">
                    <AlertCircle size={13} className="shrink-0" />
                    <span>Warning: Caps Lock is ON</span>
                  </div>
                )}
              </div>

              {/* Remember Workstation Policy */}
              <div className="border border-border/70 bg-muted/20 p-3.5">
                <label className="flex items-start gap-3 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={remember}
                    onChange={(e) => setRemember(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded-none border-border accent-foreground cursor-pointer"
                  />
                  <div className="text-xs">
                    <span className="font-medium uppercase tracking-wider text-[10px] text-foreground">
                      Trust this workstation
                    </span>
                    <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                      Maintains a 30-day persistent session on this device. Leave unchecked on shared or public computers to terminate session on browser close.
                    </p>
                  </div>
                </label>
              </div>

              {/* Submit Button */}
              <button
                type="submit"
                disabled={busy}
                className="btn-elenorm flex w-full items-center justify-center gap-2 rounded-none px-4 py-3 text-xs font-semibold uppercase tracking-[0.2em] disabled:opacity-50"
              >
                {busy ? (
                  <>
                    <Loader2 className="animate-spin" size={14} />
                    <span>{busyStage || "Authenticating…"}</span>
                  </>
                ) : (
                  <>
                    <Lock size={13} />
                    <span>Authenticate &amp; Enter</span>
                  </>
                )}
              </button>

              {/* Security & Auxiliary Links */}
              <div className="pt-2 flex items-center justify-between text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  <Monitor size={12} />
                  <span>{isAdminHost ? "admin.elenormbd.shop" : "Local Host"}</span>
                </span>
                <a
                  href={storefrontUrl}
                  className="underline underline-offset-4 transition-colors hover:text-foreground"
                >
                  Return to Store
                </a>
              </div>
            </form>
          )}
        </div>
      </main>

      {/* Global Admin Security Footer */}
      <footer className="border-t border-border px-4 py-4 text-center text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
        <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-2 sm:flex-row">
          <span>ELENORM OS · CONTROL CENTER · v2.1.5</span>
          <span className="flex items-center gap-1.5 text-[9px] text-muted-foreground/80">
            <ShieldCheck size={11} className="text-foreground" />
            <span>End-to-End Encrypted Session · TLS 1.3 · IP Logged</span>
          </span>
        </div>
      </footer>
    </div>
  );
}
