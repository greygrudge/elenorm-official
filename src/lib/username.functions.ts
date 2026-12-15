/**
 * Server function to check/set the customer's public username.
 *
 * Server function module.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { USERNAME_RE, normalizeUsername, usernameFormatError } from "./username";

// Public: check availability. Rate-limited per IP.
export const checkUsernameAvailable = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ username: z.string().min(1).max(64) }).parse(d))
  .handler(async ({ data }) => {
    const u = normalizeUsername(data.username);
    const fmtErr = usernameFormatError(u);
    if (fmtErr) return { available: false, reason: fmtErr };

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { getRequest } = await import("@tanstack/react-start/server");
    const { clientIpFromRequest } = await import("./rate-limit.server");
    const ip = clientIpFromRequest(getRequest());

    const { data: ok } = await supabaseAdmin.rpc("check_rate_limit", {
      _key: `uname:${ip}`,
      _max: 60,
      _window_seconds: 60,
    });
    if (ok === false) return { available: false, reason: "Try again in a moment." };

    const { data: avail, error } = await supabaseAdmin.rpc("is_username_available", {
      _username: u,
    });
    if (error) return { available: false, reason: error.message };
    return { available: !!avail, reason: avail ? null : "Taken or reserved." };
  });

/**
 * Public: sign in with a USERNAME + password, entirely server-side.
 *
 * The username -> email mapping is deliberately never returned to the client:
 * exposing it would let anyone harvest customer email addresses (phishing /
 * credential-stuffing fodder) simply by guessing usernames. Instead the
 * password grant happens here against the publishable-key client and only the
 * resulting session tokens come back, which the browser hands to
 * `supabase.auth.setSession()`.
 */
export const signInWithUsername = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({ username: z.string().min(1).max(64), password: z.string().min(1).max(200) })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const generic = { session: null as null | { access_token: string; refresh_token: string } };
    const u = normalizeUsername(data.username);
    if (!USERNAME_RE.test(u)) return { ...generic, error: "invalid_credentials" as const };

    // Gated: admins can disable username sign-in entirely.
    const { isFlagOn } = await import("./feature-flags.server");
    if (!(await isFlagOn("username_login")))
      return { ...generic, error: "username_login_disabled" as const };

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { getRequest } = await import("@tanstack/react-start/server");
    const { clientIpFromRequest } = await import("./rate-limit.server");
    const ip = clientIpFromRequest(getRequest());

    // Aggressive rate limit per IP and per username to blunt enumeration / credential stuffing.
    const [ipRes, userRes] = await Promise.all([
      supabaseAdmin.rpc("check_rate_limit", {
        _key: `uresolve:${ip}`,
        _max: 20,
        _window_seconds: 60,
      }),
      supabaseAdmin.rpc("check_rate_limit", {
        _key: `uresolve:u:${u}`,
        _max: 10,
        _window_seconds: 900,
      }),
    ]);
    if (ipRes.data === false || userRes.data === false) {
      return { ...generic, error: "rate_limited" as const };
    }

    const { data: email } = await supabaseAdmin.rpc("resolve_username_to_email", { _username: u });
    const resolved = (email as string | null) ?? null;
    // Same generic outcome whether the username exists or the password is
    // wrong — no account-existence oracle.
    if (!resolved) return { ...generic, error: "invalid_credentials" as const };

    const { createClient } = await import("@supabase/supabase-js");
    const key = process.env.SUPABASE_PUBLISHABLE_KEY!;
    const client = createClient(process.env.SUPABASE_URL!, key, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        fetch: (input: any, init?: any) => {
          const h = new Headers(init?.headers);
          if (key.startsWith("sb_") && h.get("Authorization") === `Bearer ${key}`)
            h.delete("Authorization");
          h.set("apikey", key);
          return fetch(input, { ...init, headers: h });
        },
      },
    });

    const { data: signIn, error } = await client.auth.signInWithPassword({
      email: resolved,
      password: data.password,
    });
    if (error || !signIn?.session) return { ...generic, error: "invalid_credentials" as const };

    return {
      session: {
        access_token: signIn.session.access_token,
        refresh_token: signIn.session.refresh_token,
      },
      error: null,
    };
  });

// Public: suggest a username from a seed (used at signup).
export const suggestUsername = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ seed: z.string().max(120).optional() }).parse(d))
  .handler(async ({ data }) => {
    const { enforcePublicRateLimit } = await import("./public-rate-limit.server");
    await enforcePublicRateLimit("usuggest", 30, 60);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: uname, error } = await supabaseAdmin.rpc("generate_unique_username", {
      _seed: data.seed ?? "",
    });
    if (error) {
      const { toSafePublicError } = await import("./safe-error.server");
      throw toSafePublicError(error, "username.suggestUsername", "Unable to generate username suggestion.");
    }
    return { username: (uname as string) ?? "" };
  });

// Authenticated: change my username.
export const updateMyUsername = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ username: z.string().min(3).max(30) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    const u = normalizeUsername(data.username);
    const fmtErr = usernameFormatError(u);
    if (fmtErr) throw new Error(fmtErr);
    const { error } = await supabase.from("profiles").update({ username: u }).eq("user_id", userId);
    if (error) {
      const msg = error.message.toLowerCase();
      if (msg.includes("duplicate") || msg.includes("unique"))
        throw new Error("Username is already taken.");
      if (msg.includes("reserved")) throw new Error("This username is reserved.");
      if (msg.includes("format")) throw new Error("Invalid username format.");
      const { toSafePublicError } = await import("./safe-error.server");
      throw toSafePublicError(error, "username.updateMyUsername", "Unable to update username.");
    }
    return { ok: true, username: u };
  });
