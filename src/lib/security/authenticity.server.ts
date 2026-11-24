/**
 * Authenticity engine — server-only.
 *
 * Three responsibilities:
 *  1. `recordDeviceSignal` — upsert a browser fingerprint into `device_signals`,
 *     merging client-reported characteristics with trusted server context
 *     (IP, geo, UA). Client input is never trusted for security fields.
 *  2. `assessOrderAuthenticity` — after an order is committed, compute a fraud
 *     risk score from repeat-offender history, device sharing and velocity, and
 *     persist it on the order. FLAG ONLY — it never blocks or cancels an order.
 *  3. `identityStrength` — how strong is the identity behind an account/contact
 *     (verified email, account age, trusted devices, delivered orders, profile
 *     completeness).
 *
 * Never throws to callers: authenticity telemetry must not break checkout.
 */

export type RiskFactor = { code: string; weight: number; detail: string };

export type AuthenticityAssessment = {
  score: number;
  level: "low" | "medium" | "high" | "critical";
  factors: RiskFactor[];
};

const DISPOSABLE_DOMAINS = new Set([
  "mailinator.com",
  "tempmail.com",
  "10minutemail.com",
  "guerrillamail.com",
  "yopmail.com",
  "trashmail.com",
  "sharklasers.com",
  "getnada.com",
  "temp-mail.org",
  "dispostable.com",
]);

export function normalizePhone(phone: string | null | undefined): string | null {
  const digits = (phone ?? "").replace(/\D+/g, "");
  if (digits.length < 9) return null;
  return digits.slice(-9);
}

export function normalizeEmail(email: string | null | undefined): string | null {
  const v = (email ?? "").trim().toLowerCase();
  return v.includes("@") ? v : null;
}

export function levelFor(score: number): AuthenticityAssessment["level"] {
  if (score >= 80) return "critical";
  if (score >= 60) return "high";
  if (score >= 30) return "medium";
  return "low";
}

/* ------------------------------------------------------------------ *
 * 1. Device signal ingest
 * ------------------------------------------------------------------ */

export type DeviceSignalInput = {
  fingerprint: string;
  screen?: string | null;
  viewport?: string | null;
  color_depth?: number | null;
  pixel_ratio?: number | null;
  platform?: string | null;
  languages?: string | null;
  hardware_concurrency?: number | null;
  device_memory?: number | null;
  touch_points?: number | null;
  timezone?: string | null;
  timezone_offset?: number | null;
  cookies_enabled?: boolean | null;
  do_not_track?: boolean | null;
  webdriver?: boolean | null;
  storage_available?: boolean | null;
  gpu_vendor?: string | null;
  gpu_renderer?: string | null;
  canvas_hash?: string | null;
  audio_hash?: string | null;
  fonts_hash?: string | null;
  session_id?: string | null;
};

/** Heuristic headless/automation detection from client + server hints. */
function botSuspected(input: DeviceSignalInput, ua: string | null): boolean {
  if (input.webdriver) return true;
  const u = (ua ?? "").toLowerCase();
  if (!u) return true;
  if (
    /headless|puppeteer|playwright|phantomjs|selenium|bot|crawler|spider|curl|python-requests/.test(
      u,
    )
  )
    return true;
  if (input.storage_available === false && input.cookies_enabled === false) return true;
  if ((input.hardware_concurrency ?? 1) === 0) return true;
  return false;
}

export async function recordDeviceSignal(
  input: DeviceSignalInput,
  opts: { userId?: string | null } = {},
): Promise<void> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { getEnrichedContext } = await import("@/lib/audit/logger.server");
    const ctx = await getEnrichedContext();
    const db = supabaseAdmin as any;

    const { data: existing } = await db
      .from("device_signals")
      .select("id, hits, first_user_id, bot_suspected")
      .eq("fingerprint", input.fingerprint)
      .maybeSingle();

    const row = {
      fingerprint: input.fingerprint,
      last_user_id: opts.userId ?? null,
      last_session_id: input.session_id ?? ctx.session_id ?? null,
      last_ip: ctx.ip && ctx.ip !== "unknown" ? ctx.ip : null,
      last_country: ctx.country,
      last_region: ctx.region,
      last_city: ctx.city,
      last_timezone: input.timezone ?? ctx.timezone ?? null,
      user_agent: ctx.user_agent,
      browser: ctx.browser,
      browser_version: ctx.browser_version,
      os: ctx.os,
      device_type: ctx.device_type,
      screen: input.screen ?? null,
      viewport: input.viewport ?? null,
      color_depth: input.color_depth ?? null,
      pixel_ratio: input.pixel_ratio ?? null,
      platform: input.platform ?? null,
      languages: input.languages ?? ctx.language ?? null,
      hardware_concurrency: input.hardware_concurrency ?? null,
      device_memory: input.device_memory ?? null,
      touch_points: input.touch_points ?? null,
      timezone_offset: input.timezone_offset ?? null,
      cookies_enabled: input.cookies_enabled ?? null,
      do_not_track: input.do_not_track ?? null,
      webdriver: input.webdriver ?? null,
      storage_available: input.storage_available ?? null,
      gpu_vendor: input.gpu_vendor ?? null,
      gpu_renderer: input.gpu_renderer ?? null,
      canvas_hash: input.canvas_hash ?? null,
      audio_hash: input.audio_hash ?? null,
      fonts_hash: input.fonts_hash ?? null,
      bot_suspected: botSuspected(input, ctx.user_agent),
      last_seen: new Date().toISOString(),
      raw: { reported_at: new Date().toISOString() },
    };

    if (existing) {
      await db
        .from("device_signals")
        .update({
          ...row,
          hits: Number(existing.hits ?? 0) + 1,
          first_user_id: existing.first_user_id ?? opts.userId ?? null,
        })
        .eq("id", existing.id);
    } else {
      await db.from("device_signals").insert({
        ...row,
        first_user_id: opts.userId ?? null,
        hits: 1,
      });
    }
  } catch {
    /* fire-and-forget */
  }
}

/* ------------------------------------------------------------------ *
 * 2. Order authenticity assessment
 * ------------------------------------------------------------------ */

type FlagRow = { id: string; kind: string; value: string; severity: string; reason: string };

async function activeFlags(
  db: any,
  pairs: { kind: string; value: string | null }[],
): Promise<FlagRow[]> {
  const usable = pairs.filter((p) => p.value);
  if (!usable.length) return [];
  const out: FlagRow[] = [];
  for (const p of usable) {
    const { data } = await db
      .from("identity_flags")
      .select("id, kind, value, severity, reason")
      .eq("kind", p.kind)
      .eq("value", p.value)
      .eq("active", true)
      .maybeSingle();
    if (data) out.push(data as FlagRow);
  }
  return out;
}

/** Insert (or refresh) an automatic watchlist entry. Never throws. */
export async function autoFlag(
  kind: "phone" | "email" | "ip" | "fingerprint",
  value: string | null,
  reason: string,
  severity: "info" | "warn" | "high" = "warn",
): Promise<void> {
  if (!value) return;
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as any;
    const { data: existing } = await db
      .from("identity_flags")
      .select("id, hits, auto")
      .eq("kind", kind)
      .eq("value", value)
      .maybeSingle();
    if (existing) {
      await db
        .from("identity_flags")
        .update({
          hits: Number(existing.hits ?? 0) + 1,
          last_hit_at: new Date().toISOString(),
          ...(existing.auto ? { reason, severity } : {}),
        })
        .eq("id", existing.id);
      return;
    }
    await db.from("identity_flags").insert({
      kind,
      value,
      reason,
      severity,
      auto: true,
      active: true,
      hits: 1,
      last_hit_at: new Date().toISOString(),
    });
  } catch {
    /* ignore */
  }
}

/**
 * Score an order's authenticity and persist the result. Flag-only: the order
 * is already committed and is never cancelled or held by this function.
 */
export async function assessOrderAuthenticity(orderId: string): Promise<AuthenticityAssessment> {
  const empty: AuthenticityAssessment = { score: 0, level: "low", factors: [] };
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as any;

    const { data: o } = await db
      .from("orders")
      .select(
        "id, order_number, email, phone, ip_address, user_id, total_bdt, country, created_at, device_fingerprint, session_id",
      )
      .eq("id", orderId)
      .maybeSingle();
    if (!o) return empty;

    const phoneKey = normalizePhone(o.phone);
    const emailKey = normalizeEmail(o.email);
    const fp: string | null = o.device_fingerprint ?? null;

    let score = 0;
    const factors: RiskFactor[] = [];
    const add = (code: string, weight: number, detail: string) => {
      score += weight;
      factors.push({ code, weight, detail });
    };

    // --- Watchlist (repeat offenders) -------------------------------------
    const flags = await activeFlags(db, [
      { kind: "phone", value: phoneKey },
      { kind: "email", value: emailKey },
      { kind: "ip", value: o.ip_address ?? null },
      { kind: "fingerprint", value: fp },
    ]);
    for (const f of flags) {
      const weight = f.severity === "high" ? 40 : f.severity === "warn" ? 20 : 8;
      add(`watchlist_${f.kind}`, weight, `${f.kind} on watchlist — ${f.reason}`);
      await db
        .from("identity_flags")
        .update({ last_hit_at: new Date().toISOString() })
        .eq("id", f.id);
    }

    // --- Cancellation history by contact ---------------------------------
    if (phoneKey) {
      const { data: hist } = await db
        .from("orders")
        .select("id, status, email, created_at, phone")
        .neq("id", o.id)
        .order("created_at", { ascending: false })
        .limit(500);
      const matches = (hist ?? []).filter((r: any) => normalizePhone(r.phone) === phoneKey);
      const cancelled = matches.filter((r: any) => r.status === "cancelled").length;
      const delivered = matches.filter((r: any) => r.status === "delivered").length;
      const emails = new Set(
        matches.map((r: any) => normalizeEmail(r.email)).filter(Boolean) as string[],
      );
      if (cancelled >= 3) {
        add(
          "repeat_canceller",
          30,
          `${cancelled} previously cancelled orders on this phone number`,
        );
        await autoFlag("phone", phoneKey, `${cancelled} cancelled orders (auto-detected)`, "high");
      } else if (cancelled === 2) {
        add("some_cancellations", 15, "2 previously cancelled orders on this phone number");
        await autoFlag("phone", phoneKey, "2 cancelled orders (auto-detected)", "warn");
      } else if (cancelled === 1) {
        add("one_cancellation", 5, "1 previously cancelled order on this phone number");
      }
      if (delivered >= 3) {
        add("trusted_phone", -15, `${delivered} previously delivered orders on this phone`);
      } else if (delivered >= 1) {
        add("known_phone", -8, `${delivered} previously delivered order(s) on this phone`);
      }
      if (emailKey) emails.add(emailKey);
      if (emails.size >= 4) {
        add("phone_many_emails", 20, `${emails.size} different emails used with this phone`);
      } else if (emails.size === 3) {
        add("phone_multi_emails", 10, "3 different emails used with this phone");
      }

      const recentSamePhone = matches.filter(
        (r: any) => Date.now() - new Date(r.created_at).getTime() < 3600_000,
      ).length;
      if (recentSamePhone >= 3) {
        add("phone_velocity", 18, `${recentSamePhone} orders on this phone in the last hour`);
      }
    }

    // --- Device sharing ----------------------------------------------------
    if (fp) {
      const { data: fpOrders } = await db
        .from("orders")
        .select("id, email, phone, status, created_at")
        .eq("device_fingerprint", fp)
        .neq("id", o.id)
        .order("created_at", { ascending: false })
        .limit(200);
      const rows = fpOrders ?? [];
      const identities = new Set(
        rows
          .map((r: any) => normalizePhone(r.phone) ?? normalizeEmail(r.email))
          .filter(Boolean) as string[],
      );
      if (identities.size >= 4) {
        add("device_many_identities", 25, `${identities.size} different customers on this device`);
        await autoFlag(
          "fingerprint",
          fp,
          `${identities.size} distinct customers on one device (auto-detected)`,
          "warn",
        );
      } else if (identities.size === 3) {
        add("device_multi_identities", 12, "3 different customers on this device");
      }
      const recent = rows.filter(
        (r: any) => Date.now() - new Date(r.created_at).getTime() < 3600_000,
      ).length;
      if (recent >= 3)
        add("device_velocity", 18, `${recent} orders from this device in the last hour`);

      const { data: dev } = await db
        .from("device_signals")
        .select("bot_suspected, first_seen, hits")
        .eq("fingerprint", fp)
        .maybeSingle();
      if (dev?.bot_suspected) add("automation_suspected", 20, "Device looks automated/headless");
      if (dev?.first_seen) {
        const ageMin = (Date.now() - new Date(dev.first_seen).getTime()) / 60000;
        if (ageMin < 3) add("brand_new_device", 10, "Device first seen minutes before ordering");
      }
      if (!dev) add("unreported_device", 6, "No device signals captured for this order");
    } else {
      add("no_device_fingerprint", 10, "Order placed without a device fingerprint");
    }

    // --- Network -----------------------------------------------------------
    if (o.ip_address) {
      const { data: ipOrders } = await db
        .from("orders")
        .select("id, user_id, created_at")
        .eq("ip_address", o.ip_address)
        .neq("id", o.id)
        .limit(100);
      const last24 = (ipOrders ?? []).filter(
        (r: any) => Date.now() - new Date(r.created_at).getTime() < 86_400_000,
      ).length;
      if (last24 >= 3) add("many_orders_ip", 22, `${last24} other orders from this IP in 24h`);
      else if (last24 >= 1) add("repeat_ip", 8, `${last24} other order(s) from this IP in 24h`);
      const accounts = new Set(
        (ipOrders ?? []).map((r: any) => r.user_id).filter(Boolean) as string[],
      );
      if (accounts.size >= 3)
        add("multi_accounts_ip", 18, `${accounts.size} accounts share this IP`);
    } else {
      add("no_ip", 8, "No client IP recorded for this order");
    }

    // --- Contact quality ---------------------------------------------------
    const domain = (emailKey ?? "").split("@")[1] ?? "";
    if (domain && DISPOSABLE_DOMAINS.has(domain)) {
      add("disposable_email", 25, `Disposable email domain (${domain})`);
    }
    if (o.country && !["BD", "Bangladesh"].includes(o.country)) {
      add("foreign_origin", 10, `Order placed from ${o.country}`);
    }

    // --- Identity strength (accounts reduce risk) --------------------------
    if (o.user_id) {
      const strength = await identityStrength({ userId: o.user_id });
      if (strength.score >= 75) add("strong_identity", -20, "Account has strong identity signals");
      else if (strength.score >= 50) add("known_account", -10, "Established customer account");
      else add("weak_identity", 8, "Account has weak identity signals");
    } else {
      add("guest_checkout", 5, "Guest checkout (no account behind the order)");
    }

    // --- Order value -------------------------------------------------------
    const total = Number(o.total_bdt ?? 0);
    if (total >= 15000) add("high_amount", 18, `High order value (৳${total})`);
    else if (total >= 8000) add("elevated_amount", 7, `Elevated order value (৳${total})`);

    score = Math.max(0, Math.min(100, score));
    const level = levelFor(score);

    await db
      .from("orders")
      .update({
        risk_score: score,
        risk_level: level,
        risk_factors: factors,
        risk_computed_at: new Date().toISOString(),
      })
      .eq("id", o.id);

    if (fp) {
      const { data: dev } = await db
        .from("device_signals")
        .select("id, orders_count")
        .eq("fingerprint", fp)
        .maybeSingle();
      if (dev) {
        await db
          .from("device_signals")
          .update({
            orders_count: Number(dev.orders_count ?? 0) + 1,
            abuse_score: score,
          })
          .eq("id", dev.id);
      }
    }

    if (level === "high" || level === "critical") {
      const { logSecurityEvent } = await import("@/lib/audit/logger.server");
      void logSecurityEvent({
        event_type: "order.risk_flagged",
        event_category: "security",
        severity: level === "critical" ? "error" : "warn",
        user_id: o.user_id ?? null,
        message: `Order ${o.order_number} flagged for review (risk ${score})`,
        risk_level: level === "critical" ? "high" : "medium",
        meta: { order_id: o.id, order_number: o.order_number, score, factors },
      });
    }

    return { score, level, factors };
  } catch {
    return empty;
  }
}

/* ------------------------------------------------------------------ *
 * 3. Identity strength
 * ------------------------------------------------------------------ */

export type IdentityStrength = {
  score: number;
  grade: "strong" | "moderate" | "weak" | "unknown";
  signals: { code: string; label: string; ok: boolean; weight: number }[];
};

export async function identityStrength(args: {
  userId?: string | null;
  email?: string | null;
}): Promise<IdentityStrength> {
  const out: IdentityStrength = { score: 0, grade: "unknown", signals: [] };
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as any;

    let userId = args.userId ?? null;
    let email = normalizeEmail(args.email);
    let emailVerified = false;
    let createdAt: string | null = null;

    if (!userId && email) {
      const { data: prof } = await db
        .from("orders")
        .select("user_id")
        .ilike("email", email)
        .not("user_id", "is", null)
        .limit(1)
        .maybeSingle();
      userId = prof?.user_id ?? null;
    }

    if (userId) {
      const { data: u } = await supabaseAdmin.auth.admin.getUserById(userId);
      emailVerified = Boolean(u?.user?.email_confirmed_at);
      createdAt = u?.user?.created_at ?? null;
      email = email ?? normalizeEmail(u?.user?.email ?? null);
    }

    const add = (code: string, label: string, ok: boolean, weight: number) => {
      out.signals.push({ code, label, ok, weight });
      if (ok) out.score += weight;
    };

    add("account", "Has a customer account", Boolean(userId), 20);
    add("email_verified", "Email address verified", emailVerified, 20);

    const ageDays = createdAt
      ? Math.floor((Date.now() - new Date(createdAt).getTime()) / 86_400_000)
      : 0;
    add("account_age", "Account older than 30 days", ageDays >= 30, 10);

    let trustedDevices = 0;
    if (userId) {
      const { count } = await db
        .from("trusted_devices")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId);
      trustedDevices = Number(count ?? 0);
    }
    add("trusted_device", "Recognised device on file", trustedDevices > 0, 10);

    let delivered = 0;
    let cancelled = 0;
    if (userId || email) {
      const q = db.from("orders").select("status");
      const { data: rows } = userId
        ? await q.eq("user_id", userId)
        : await db.from("orders").select("status").ilike("email", email!);
      delivered = (rows ?? []).filter((r: any) => r.status === "delivered").length;
      cancelled = (rows ?? []).filter((r: any) => r.status === "cancelled").length;
    }
    add("delivery_history", "At least one delivered order", delivered >= 1, 15);
    add("loyal", "Three or more delivered orders", delivered >= 3, 10);
    add("clean_history", "No cancelled orders", cancelled === 0, 10);

    let profileComplete = false;
    if (userId) {
      const { data: p } = await db
        .from("profiles")
        .select("display_name, username, phone")
        .eq("user_id", userId)
        .maybeSingle();
      profileComplete = Boolean(p?.display_name && p?.username);
    }
    add("profile", "Profile name set", profileComplete, 5);

    out.score = Math.max(0, Math.min(100, out.score));
    out.grade =
      out.score >= 70
        ? "strong"
        : out.score >= 40
          ? "moderate"
          : out.score > 0
            ? "weak"
            : "unknown";
    return out;
  } catch {
    return out;
  }
}
