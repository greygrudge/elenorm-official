/**
 * Multi-channel operational alert fan-out (Slack webhook, Discord webhook,
 * critical admin email, and admin web push) with cross-isolate cooldown
 * deduplication and delivery ledger persistence in `public.alert_deliveries`.
 *
 * Server-only module (Edge / Cloudflare Worker compatible).
 */
import { getApiKey } from "./api-keys.server";
import { fetchWithTimeout } from "./http.server";

export type AlertSeverity = "info" | "warning" | "critical";

export interface OperationalAlertInput {
  category: string;
  severity: AlertSeverity;
  title: string;
  cause?: string | null;
  suggested_fix?: string | null;
  affected_routes?: string[] | null;
  dedupeKey?: string;
  forceTest?: boolean;
  meta?: Record<string, unknown>;
}

export interface AlertingSettingsConfig {
  slack_webhook_url: string;
  discord_webhook_url: string;
  email_enabled: boolean;
  min_severity: "warning" | "critical";
  cooldown_minutes: number;
}

export interface AlertChannelResult {
  channel: "slack" | "discord" | "email" | "push";
  status: "sent" | "failed" | "skipped";
  error?: string;
  latency_ms: number;
}

const DEFAULT_CONFIG: AlertingSettingsConfig = {
  slack_webhook_url: "",
  discord_webhook_url: "",
  email_enabled: true,
  min_severity: "warning",
  cooldown_minutes: 30,
};

const inMemoryCooldown = new Map<string, number>();

export function isValidWebhookUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== "https:") return false;
    const host = u.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host.endsWith(".local") ||
      /^\d+\.\d+\.\d+\.\d+$/.test(host) ||
      host.includes(":")
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function loadAlertingConfig(): Promise<AlertingSettingsConfig> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  let stored: Partial<AlertingSettingsConfig> = {};
  try {
    const { data } = await supabaseAdmin
      .from("site_settings")
      .select("value")
      .eq("key", "alerting")
      .maybeSingle();
    if (data?.value && typeof data.value === "object") {
      stored = data.value as Partial<AlertingSettingsConfig>;
    }
  } catch {
    // non-fatal settings lookup fallback
  }

  const [slackKey, discordKey] = await Promise.all([
    getApiKey("ALERT_SLACK_WEBHOOK_URL"),
    getApiKey("ALERT_DISCORD_WEBHOOK_URL"),
  ]);

  const cooldown = Number(stored.cooldown_minutes);
  return {
    slack_webhook_url: (stored.slack_webhook_url || slackKey || "").trim(),
    discord_webhook_url: (stored.discord_webhook_url || discordKey || "").trim(),
    email_enabled: stored.email_enabled !== false,
    min_severity: stored.min_severity === "critical" ? "critical" : "warning",
    cooldown_minutes:
      Number.isFinite(cooldown) && cooldown >= 1 && cooldown <= 1440
        ? Math.floor(cooldown)
        : DEFAULT_CONFIG.cooldown_minutes,
  };
}

function shouldDispatchForSeverity(
  severity: AlertSeverity,
  minSeverity: "warning" | "critical",
  forceTest?: boolean,
): boolean {
  if (forceTest) return true;
  if (minSeverity === "critical") return severity === "critical";
  return severity === "warning" || severity === "critical";
}

async function isInCooldown(dedupeKey: string, cooldownMinutes: number): Promise<boolean> {
  const now = Date.now();
  const windowMs = cooldownMinutes * 60_000;
  const memUntil = inMemoryCooldown.get(dedupeKey);
  if (memUntil && memUntil > now) return true;

  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const sinceIso = new Date(now - windowMs).toISOString();
    const { data } = await supabaseAdmin
      .from("alert_deliveries" as never)
      .select("created_at")
      .eq("dedupe_key", dedupeKey)
      .eq("status", "sent")
      .gte("created_at", sinceIso)
      .limit(1);
    if (Array.isArray(data) && data.length > 0) {
      inMemoryCooldown.set(dedupeKey, now + windowMs);
      return true;
    }
  } catch {
    // fail-open to dispatch if cooldown query fails
  }
  return false;
}

async function recordDeliveries(
  dedupeKey: string,
  input: OperationalAlertInput,
  results: AlertChannelResult[],
) {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin.from("alert_deliveries" as never).insert(
      results.map((r) => ({
        dedupe_key: dedupeKey,
        channel: r.channel,
        severity: input.severity,
        category: input.category,
        title: input.title,
        status: r.status,
        error: r.error ?? null,
        latency_ms: r.latency_ms,
        meta: input.meta ?? {},
      })) as never,
    );
  } catch (e) {
    console.warn("[alerting] delivery log skipped:", (e as Error).message);
  }
}

async function sendSlack(
  webhookUrl: string,
  input: OperationalAlertInput,
): Promise<AlertChannelResult> {
  const t0 = Date.now();
  if (!isValidWebhookUrl(webhookUrl)) {
    return { channel: "slack", status: "skipped", error: "not_configured", latency_ms: 0 };
  }
  const color =
    input.severity === "critical"
      ? "#dc2626"
      : input.severity === "warning"
        ? "#d97706"
        : "#52525b";
  const routesText = (input.affected_routes ?? []).filter(Boolean).join(", ") || "—";
  try {
    const res = await fetchWithTimeout(
      webhookUrl,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          text: `[ELENORM ${input.severity.toUpperCase()}] ${input.title}`,
          attachments: [
            {
              color,
              fields: [
                { title: "Severity", value: input.severity.toUpperCase(), short: true },
                { title: "Category", value: input.category, short: true },
                { title: "Affected Routes", value: routesText, short: false },
                ...(input.cause
                  ? [{ title: "Cause", value: input.cause.slice(0, 600), short: false }]
                  : []),
                ...(input.suggested_fix
                  ? [
                      {
                        title: "Suggested Fix",
                        value: input.suggested_fix.slice(0, 600),
                        short: false,
                      },
                    ]
                  : []),
              ],
              footer: "ELENORM Platform Monitor · https://www.elenormbd.shop/admin/platform",
              ts: Math.floor(Date.now() / 1000),
            },
          ],
        }),
      },
      6000,
      "alert.slack",
    );
    if (!res.ok) {
      return {
        channel: "slack",
        status: "failed",
        error: `HTTP ${res.status}`,
        latency_ms: Date.now() - t0,
      };
    }
    return { channel: "slack", status: "sent", latency_ms: Date.now() - t0 };
  } catch (e) {
    return {
      channel: "slack",
      status: "failed",
      error: (e as Error).message,
      latency_ms: Date.now() - t0,
    };
  }
}

async function sendDiscord(
  webhookUrl: string,
  input: OperationalAlertInput,
): Promise<AlertChannelResult> {
  const t0 = Date.now();
  if (!isValidWebhookUrl(webhookUrl)) {
    return { channel: "discord", status: "skipped", error: "not_configured", latency_ms: 0 };
  }
  const color =
    input.severity === "critical" ? 0xdc2626 : input.severity === "warning" ? 0xd97706 : 0x52525b;
  const routesText = (input.affected_routes ?? []).filter(Boolean).join(", ") || "—";
  try {
    const res = await fetchWithTimeout(
      webhookUrl,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          embeds: [
            {
              title: `[${input.severity.toUpperCase()}] ${input.title}`.slice(0, 250),
              description: (input.cause || "Operational alert detected on ELENORM.").slice(0, 1500),
              color,
              url: "https://www.elenormbd.shop/admin/platform",
              fields: [
                { name: "Category", value: input.category, inline: true },
                { name: "Severity", value: input.severity.toUpperCase(), inline: true },
                { name: "Routes", value: routesText, inline: false },
                ...(input.suggested_fix
                  ? [
                      {
                        name: "Suggested Fix",
                        value: input.suggested_fix.slice(0, 900),
                        inline: false,
                      },
                    ]
                  : []),
              ],
              timestamp: new Date().toISOString(),
            },
          ],
        }),
      },
      6000,
      "alert.discord",
    );
    if (!res.ok) {
      return {
        channel: "discord",
        status: "failed",
        error: `HTTP ${res.status}`,
        latency_ms: Date.now() - t0,
      };
    }
    return { channel: "discord", status: "sent", latency_ms: Date.now() - t0 };
  } catch (e) {
    return {
      channel: "discord",
      status: "failed",
      error: (e as Error).message,
      latency_ms: Date.now() - t0,
    };
  }
}

export async function dispatchOperationalAlert(input: OperationalAlertInput): Promise<{
  dispatched: boolean;
  deduped: boolean;
  results: AlertChannelResult[];
}> {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return { dispatched: false, deduped: false, results: [] };
  }

  const cfg = await loadAlertingConfig();
  if (!shouldDispatchForSeverity(input.severity, cfg.min_severity, input.forceTest)) {
    return { dispatched: false, deduped: false, results: [] };
  }

  const dedupeKey =
    input.dedupeKey ||
    `${input.category}:${input.severity}:${input.title.toLowerCase().slice(0, 120)}`;
  if (!input.forceTest && (await isInCooldown(dedupeKey, cfg.cooldown_minutes))) {
    return { dispatched: false, deduped: true, results: [] };
  }
  inMemoryCooldown.set(dedupeKey, Date.now() + cfg.cooldown_minutes * 60_000);

  const tasks: Array<Promise<AlertChannelResult>> = [
    sendSlack(cfg.slack_webhook_url, input),
    sendDiscord(cfg.discord_webhook_url, input),
  ];

  if (cfg.email_enabled && (input.severity === "critical" || input.forceTest)) {
    tasks.push(
      (async (): Promise<AlertChannelResult> => {
        const t0 = Date.now();
        const { notifyAdminsOperationalAlert } = await import("./email.server");
        const res = await notifyAdminsOperationalAlert(input);
        return {
          channel: "email",
          status: res.sent > 0 ? "sent" : res.error ? "failed" : "skipped",
          error: res.error,
          latency_ms: Date.now() - t0,
        };
      })(),
    );
  }

  if (input.severity === "critical" || input.forceTest) {
    tasks.push(
      (async (): Promise<AlertChannelResult> => {
        const t0 = Date.now();
        try {
          const { sendNotification } = await import("./notifications.server");
          await sendNotification({
            category: "system",
            event_type: "ops.alert",
            title: `[${input.severity.toUpperCase()}] ${input.title}`,
            body: (input.cause || input.category).slice(0, 220),
            url: "/admin/platform",
            tag: `ops:${dedupeKey.slice(0, 64)}`,
            meta: { category: input.category, severity: input.severity },
          });
          return { channel: "push", status: "sent", latency_ms: Date.now() - t0 };
        } catch (e) {
          return {
            channel: "push",
            status: "failed",
            error: (e as Error).message,
            latency_ms: Date.now() - t0,
          };
        }
      })(),
    );
  }

  const results = await Promise.all(tasks);
  await recordDeliveries(dedupeKey, input, results);
  return { dispatched: true, deduped: false, results };
}
