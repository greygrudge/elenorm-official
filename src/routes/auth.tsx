/**
 * Sign-in / sign-up page (/auth). Supports email+password and Google login. After sign-in, redirects the user back to where they came from.
 *
 * This is a route file. TanStack Router picks it up automatically
 * because it lives in src/routes/. The Route export below defines
 * the URL, the page's <head> tags, and the component to render.
 */
import { createFileRoute, Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { trackSignUp, trackLogin } from "@/lib/analytics/track";
import { supabase } from "@/integrations/supabase/client";
import { Header, Footer } from "@/components/site-chrome";
import { logAuthFailure, logAuthSuccess } from "@/lib/auth-events.functions";
import { sendWelcomeEmail } from "@/lib/email-triggers.functions";
import {
  checkUsernameAvailable,
  signInWithUsername,
  suggestUsername,
} from "@/lib/username.functions";
import { checkMyCapabilities } from "@/lib/authz.functions";
import { isEmailLike, normalizeUsername, usernameFormatError } from "@/lib/username";
import { useIsAdminHost } from "@/lib/admin-host";
import { useFeatureFlag } from "@/hooks/use-feature-flag";
import { safeRelativePath } from "@/lib/http-security";
import { z } from "zod";

const searchSchema = z
  .object({
    next: z.string().optional(),
  })
  .partial();

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [{ title: "Sign In — ELENORM" }, { name: "robots", content: "noindex,nofollow" }],
  }),
  validateSearch: (s) => searchSchema.parse(s),
  component: AuthPage,
});

function safeNext(next: string | undefined, adminHost: boolean): string {
  return safeRelativePath(next, {
    fallback: adminHost ? "/admin" : "/account",
    requiredPrefix: adminHost ? "/admin" : undefined,
  });
}

function AuthPage() {
  const navigate = useNavigate();
  const search = useSearch({ from: "/auth" });
  const adminHost = useIsAdminHost();
  // `email_password_signin` lets the store fall back to social-only sign-in.
  // The admin portal is deliberately exempt: staff must never be locked out of
  // /admin by a storefront-facing flag.
  const passwordSigninFlag = useFeatureFlag("email_password_signin").enabled;
  const passwordAuthAllowed = adminHost || passwordSigninFlag;
  // `username_login` controls whether the identifier field accepts a username
  // in addition to an email (server-side resolution honours the same flag).
  const usernameLoginEnabled = useFeatureFlag("username_login").enabled;
  const next = safeNext(search.next, adminHost);
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [identifier, setIdentifier] = useState(""); // email or username on sign-in; email on sign-up
  const [email, setEmail] = useState(""); // sign-up email
  const [username, setUsername] = useState(""); // sign-up username (optional)
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState(false);

  const usernameSignIn = useServerFn(signInWithUsername);
  const checkUname = useServerFn(checkUsernameAvailable);
  const suggestUname = useServerFn(suggestUsername);
  const fetchCaps = useServerFn(checkMyCapabilities);

  // Force signin mode on admin host — no customer signups here.
  useEffect(() => {
    if (adminHost && mode !== "signin") setMode("signin");
  }, [adminHost, mode]);

  // Update page title for admin portal.
  useEffect(() => {
    if (adminHost) document.title = "Admin Sign In — ELENORM";
  }, [adminHost]);

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      if (!data.session) return;
      if (adminHost) {
        // Session exists — verify staff before letting them past auth page.
        try {
          const caps = await fetchCaps();
          if (caps?.isStaff) navigate({ to: next });
          else {
            await supabase.auth.signOut();
            toast.error("Access Denied — administrator accounts only.");
            window.location.href = "https://elenormbd.shop";
          }
        } catch {
          await supabase.auth.signOut();
        }
      } else {
        navigate({ to: next });
      }
    });
  }, [navigate, next, adminHost, fetchCaps]);

  // Live username availability check (signup mode)
  const [unameState, setUnameState] = useState<{
    status: "idle" | "checking" | "ok" | "bad";
    msg?: string;
  }>({ status: "idle" });
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (mode !== "signup") return;
    const u = normalizeUsername(username);
    if (!u) {
      setUnameState({ status: "idle" });
      return;
    }
    const fmtErr = usernameFormatError(u);
    if (fmtErr) {
      setUnameState({ status: "bad", msg: fmtErr });
      return;
    }
    setUnameState({ status: "checking" });
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      try {
        const res = await checkUname({ data: { username: u } });
        setUnameState({ status: res.available ? "ok" : "bad", msg: res.reason ?? undefined });
      } catch (e) {
        setUnameState({ status: "bad", msg: e instanceof Error ? e.message : "Check failed" });
      }
    }, 350);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [username, mode, checkUname]);

  async function fillSuggestion() {
    try {
      const seed = email.split("@")[0] || "";
      const { username: s } = await suggestUname({ data: { seed } });
      if (s) setUsername(s);
    } catch {
      /* non-blocking */
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!passwordAuthAllowed) {
      toast.error("Email and password sign-in is currently unavailable.");
      return;
    }
    setBusy(true);
    try {
      if (mode === "signup") {
        // Optional username: if provided, must be available.
        const chosen = normalizeUsername(username);
        if (chosen) {
          const fmtErr = usernameFormatError(chosen);
          if (fmtErr) throw new Error(fmtErr);
          if (unameState.status !== "ok") {
            const res = await checkUname({ data: { username: chosen } });
            if (!res.available) throw new Error(res.reason ?? "Username unavailable.");
          }
        }
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: window.location.origin + next,
            data: chosen ? { username: chosen } : undefined,
          },
        });
        if (error) throw error;
        trackSignUp("email");
        if (data.session) {
          toast.success("Account created — you're signed in.");
          void sendWelcomeEmail().catch(() => {});
          navigate({ to: next });
        } else {
          setPendingConfirm(true);
          toast.success("Check your email to confirm your account.");
        }
      } else {
        // Sign-in accepts email OR username in the identifier field, unless
        // `username_login` is off — then only an email address is accepted.
        const raw = identifier.trim();
        if (!isEmailLike(raw)) {
          if (!usernameLoginEnabled) {
            throw new Error("Enter the email address on your account.");
          }
          const u = normalizeUsername(raw);
          if (usernameFormatError(u)) {
            throw new Error("Enter your email or username.");
          }
          // Username sign-in happens entirely server-side so the account's
          // email address is never disclosed to the browser.
          const res = await usernameSignIn({ data: { username: u, password } });
          if (!res.session) {
            void logAuthFailure({
              data: { email: `username:${u}`, reason: res.error ?? "invalid_credentials" },
            }).catch(() => {});
            throw new Error(
              res.error === "rate_limited"
                ? "Too many attempts. Try again in a minute."
                : res.error === "username_login_disabled"
                  ? "Enter the email address on your account."
                  : "Invalid username or password.",
            );
          }
          const { error: setErr } = await supabase.auth.setSession(res.session);
          if (setErr) throw setErr;
        } else {
          const { error } = await supabase.auth.signInWithPassword({ email: raw, password });
          if (error) {
            void logAuthFailure({ data: { email: raw, reason: error.message } }).catch(() => {});
            throw error;
          }
        }
        trackLogin(isEmailLike(raw) ? "email" : "username");
        void logAuthSuccess().catch(() => {});
        if (adminHost) {
          // Admin portal: verify staff role before granting portal access.
          try {
            const caps = await fetchCaps();
            if (!caps?.isStaff) {
              await supabase.auth.signOut();
              toast.error("Access Denied — administrator accounts only.");
              window.location.href = "https://elenormbd.shop";
              return;
            }
          } catch {
            await supabase.auth.signOut();
            toast.error("Could not verify admin access.");
            return;
          }
          navigate({ to: next });
        } else {
          // Best-effort welcome (server-side dedupes so repeat sign-ins never resend).
          void sendWelcomeEmail().catch(() => {});
          navigate({ to: next });
        }
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      {!adminHost && <Header />}
      {adminHost && (
        <header className="border-b border-border bg-foreground text-background">
          <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-6">
            <span className="text-sm uppercase tracking-[0.25em]">ELENORM Admin</span>
            <span className="text-[10px] uppercase tracking-[0.2em] opacity-70">
              Administration Portal
            </span>
          </div>
        </header>
      )}
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-16 sm:px-6">
        <p className="text-xs uppercase tracking-[0.25em] text-muted-foreground">
          {adminHost ? "Administration" : "Your Account"}
        </p>
        <h1 className="mt-3 text-3xl font-medium">
          {adminHost ? "Admin Sign In" : mode === "signin" ? "Sign in" : "Create account"}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {adminHost
            ? "Restricted access. Administrator accounts only."
            : mode === "signin"
              ? `Sign in with ${usernameLoginEnabled ? "email or username" : "your email"}. Guest checkout still works — no account required.`
              : "Create an account to track orders and save delivery details for next time."}
        </p>

        {pendingConfirm ? (
          <div className="mt-6 border border-border bg-muted p-6 text-sm">
            <p>
              We've sent a confirmation link to <span className="font-medium">{email}</span>. Click
              it to activate your account, then come back and sign in.
            </p>
            <button
              onClick={() => {
                setPendingConfirm(false);
                setMode("signin");
              }}
              className="btn-elenorm mt-6"
            >
              Back to sign in
            </button>
          </div>
        ) : !passwordAuthAllowed ? (
          <div className="mt-8 border border-border bg-muted p-6 text-sm">
            <p className="font-medium">Password sign-in is temporarily unavailable</p>
            <p className="mt-2 text-muted-foreground">
              Account sign-in has been paused by the store. You can still browse and check out as a
              guest — no account required.
            </p>
            <Link to="/shop" className="btn-elenorm mt-6 inline-block">
              Continue shopping
            </Link>
          </div>
        ) : (
          <>
            <form data-clarity-mask="true" onSubmit={handleSubmit} className="mt-8 space-y-4">
              {mode === "signin" ? (
                <label className="uiverse-field block">
                  <span className="uiverse-field-label text-xs uppercase tracking-[0.15em]">
                    {usernameLoginEnabled ? "Email or username" : "Email"}
                  </span>
                  <input
                    type={usernameLoginEnabled ? "text" : "email"}
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    autoComplete={usernameLoginEnabled ? "username" : "email"}
                    spellCheck={false}
                    className="uiverse-input mt-2 w-full border border-border bg-card px-3 py-3 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
                  />
                </label>
              ) : (
                <>
                  <label className="uiverse-field block">
                    <span className="uiverse-field-label text-xs uppercase tracking-[0.15em]">
                      Email
                    </span>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      autoComplete="email"
                      spellCheck={false}
                      className="uiverse-input mt-2 w-full border border-border bg-card px-3 py-3 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
                    />
                  </label>
                  {usernameLoginEnabled && (
                    <label className="uiverse-field block">
                      <span className="uiverse-field-label flex items-center justify-between text-xs uppercase tracking-[0.15em]">
                        <span>
                          Username{" "}
                          <span className="text-muted-foreground normal-case">
                            (optional — we'll generate one if empty)
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={fillSuggestion}
                          className="text-[10px] underline"
                        >
                          Suggest
                        </button>
                      </span>
                      <input
                        type="text"
                        value={username}
                        onChange={(e) => setUsername(e.target.value.toLowerCase())}
                        autoComplete="username"
                        spellCheck={false}
                        maxLength={30}
                        placeholder="e.g. john.doe"
                        className="uiverse-input mt-2 w-full border border-border bg-card px-3 py-3 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
                      />
                      {username && (
                        <p
                          className={`mt-1 text-xs ${unameState.status === "ok" ? "text-emerald-700" : unameState.status === "bad" ? "text-red-600" : "text-muted-foreground"}`}
                        >
                          {unameState.status === "checking"
                            ? "Checking…"
                            : unameState.status === "ok"
                              ? "✓ Available"
                              : unameState.status === "bad"
                                ? (unameState.msg ?? "Unavailable")
                                : ""}
                        </p>
                      )}
                    </label>
                  )}
                </>
              )}
              <label className="uiverse-field block">
                <span className="uiverse-field-label text-xs uppercase tracking-[0.15em]">
                  Password
                </span>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={mode === "signin" ? "current-password" : "new-password"}
                  className="uiverse-input mt-2 w-full border border-border bg-card px-3 py-3 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
                />
              </label>
              <button
                type="submit"
                disabled={busy}
                className="btn-elenorm w-full disabled:opacity-50"
              >
                {busy ? "Please wait…" : mode === "signin" ? "Sign In" : "Create Account"}
              </button>
            </form>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-[11px]">
              {!adminHost ? (
                <button
                  type="button"
                  onClick={() => setMode(mode === "signin" ? "signup" : "signin")}
                  className="inline-flex min-h-9 items-center whitespace-nowrap uppercase tracking-[0.14em] text-muted-foreground transition-colors hover:text-foreground"
                >
                  {mode === "signin" ? "Create account" : "Sign in instead"}
                </button>
              ) : (
                <span />
              )}
              {mode === "signin" && (
                <Link
                  to="/forgot-password"
                  className="inline-flex min-h-9 items-center whitespace-nowrap uppercase tracking-[0.14em] text-muted-foreground transition-colors hover:text-foreground"
                >
                  Forgot password?
                </Link>
              )}
            </div>
          </>
        )}
      </main>
      {!adminHost && <Footer />}
    </div>
  );
}
