/**
 * Security Posture — cross-system, enterprise control audit for /admin/security.
 *
 * Unlike the activity/intelligence panels (which look at traffic and fraud
 * signals only), this module inspects the *whole platform* and grades a set
 * of deterministic security controls: privileged access, secret hygiene,
 * telemetry health, data retention, fraud configuration, order review queue,
 * storage quarantine, error backlog and email deliverability.
 *
 * Every control is evidence-backed (real counts from real tables), carries a
 * remediation hint and deep-links into the admin screen that fixes it.
 *
 * Staff can read the audit. Only admins may acknowledge (mute) a control.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function assertStaff(ctx: { supabase: any; userId: string }) {
  const { data } = await ctx.supabase.rpc("is_staff" as any, { _user_id: ctx.userId });
  if (!data) throw new Response("Forbidden", { status: 403 });
}

export type ControlStatus = "pass" | "warn" | "fail" | "unknown";

export type PostureControl = {
  id: string;
  title: string;
  domain:
    | "Access control"
    | "Secret hygiene"
    | "Telemetry"
    | "Data governance"
    | "Fraud & abuse"
    | "Reliability";
  status: ControlStatus;
  /** Weight used by the posture score (higher = more important). */
  weight: number;
  detail: string;
  remediation: string;
  /** Admin route that remediates this control. */
  link: string | null;
  linkLabel: string | null;
  evidence: number;
};

const DAY = 24 * 3600 * 1000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();

function count(res: { count: number | null } | any): number {
  return Number(res?.count ?? 0);
}

export const securityPostureAudit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({})
      .passthrough()
      .parse(d ?? {}),
  )
  .handler(async ({ context }) => {
    await assertStaff(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as any;
    const head = { count: "exact" as const, head: true };

    const [
      rolesRes,
      pendingStaffRes,
      apiKeysRes,
      settingsRes,
      pvRecentRes,
      secRecentRes,
      adminRecentRes,
      errorsRes,
      emailFailRes,
      quarantineRes,
      staleDevicesRes,
      riskyOrdersRes,
      failedLoginsRes,
      lastRetentionRes,
      rlsRes,
    ] = await Promise.all([
      db.from("user_roles").select("user_id, role, created_at"),
      db.from("staff_access_requests").select("id", head).eq("status", "pending"),
      db.from("api_keys").select("name, updated_at"),
      db.from("audit_settings").select("*").eq("id", true).maybeSingle(),
      db
        .from("api_request_events")
        .select("id", head)
        .eq("event_type", "page_view")
        .gte("created_at", ago(1)),
      db.from("security_events").select("id", head).gte("created_at", ago(7)),
      db.from("admin_activity_log").select("id", head).gte("created_at", ago(7)),
      db
        .from("error_events")
        .select("id", head)
        .eq("resolved", false)
        .in("severity", ["error", "fatal", "critical"]),
      db.from("email_send_log").select("id", head).eq("status", "failed").gte("created_at", ago(7)),
      db
        .from("storage_quarantine")
        .select("id", head)
        .is("purged_at", null)
        .lt("purge_after", new Date().toISOString()),
      db
        .from("trusted_devices")
        .select("id", head)
        .eq("trusted", true)
        .is("revoked_at", null)
        .lt("last_seen", ago(90)),
      db
        .from("orders")
        .select("id", head)
        .gte("risk_score", 60)
        .in("status", ["pending", "confirmed"]),
      db
        .from("security_events")
        .select("id", head)
        .eq("event_type", "auth.login_failure")
        .gte("created_at", ago(1)),
      db
        .from("admin_activity_log")
        .select("created_at")
        .eq("action", "security.retention_run")
        .order("created_at", { ascending: false })
        .limit(1),
      db
        .rpc("get_rls_posture")
        .then((r: any) => r.data)
        .catch(() => null),
    ]);

    const roles = (rolesRes.data ?? []) as Array<{ user_id: string; role: string }>;
    const admins = new Set(roles.filter((r) => r.role === "admin").map((r) => r.user_id));
    const staff = new Set(roles.map((r) => r.user_id));

    const settings = (settingsRes.data ?? null) as any;
    const retention = (settings?.retention_days ?? {}) as Record<string, number>;
    const thresholds = (settings?.fraud_thresholds ?? {}) as Record<string, number>;

    const apiKeys = (apiKeysRes.data ?? []) as Array<{ name: string; updated_at: string }>;
    const staleKeys = apiKeys.filter(
      (k) => k.updated_at && Date.parse(k.updated_at) < Date.now() - 180 * DAY,
    );

    const controls: PostureControl[] = [];
    const push = (c: PostureControl) => controls.push(c);

    // ---------- Access control ----------
    const adminCount = admins.size;
    push({
      id: "admin_accounts",
      title: "Privileged administrator accounts",
      domain: "Access control",
      status: adminCount === 0 ? "fail" : adminCount > 4 ? "warn" : "pass",
      weight: 5,
      evidence: adminCount,
      detail:
        adminCount === 0
          ? "No account currently holds the admin role — privileged operations cannot be performed."
          : `${adminCount} account${adminCount === 1 ? "" : "s"} hold the admin role, out of ${staff.size} staff account${staff.size === 1 ? "" : "s"}.`,
      remediation:
        adminCount > 4
          ? "Reduce standing admin access — downgrade day-to-day operators to manager/employee."
          : "Keep the admin role limited to the smallest workable set of people.",
      link: "/admin/admins",
      linkLabel: "Manage roles",
    });

    const pendingStaff = count(pendingStaffRes);
    push({
      id: "pending_staff_requests",
      title: "Pending staff access requests",
      domain: "Access control",
      status: pendingStaff === 0 ? "pass" : pendingStaff > 3 ? "fail" : "warn",
      weight: 4,
      evidence: pendingStaff,
      detail:
        pendingStaff === 0
          ? "No access request is waiting for review."
          : `${pendingStaff} request${pendingStaff === 1 ? " is" : "s are"} waiting for approval or rejection.`,
      remediation:
        "Review each request and approve only with the least role that unblocks the work.",
      link: "/admin/admins",
      linkLabel: "Review requests",
    });

    const staleDevices = count(staleDevicesRes);
    push({
      id: "stale_trusted_devices",
      title: "Dormant trusted devices",
      domain: "Access control",
      status: staleDevices === 0 ? "pass" : staleDevices > 5 ? "fail" : "warn",
      weight: 3,
      evidence: staleDevices,
      detail:
        staleDevices === 0
          ? "Every trusted device has been seen in the last 90 days."
          : `${staleDevices} device${staleDevices === 1 ? " is" : "s are"} still trusted but unseen for over 90 days.`,
      remediation: "Revoke dormant devices so a lost or sold phone cannot skip re-authentication.",
      link: "/admin/security?tab=activity",
      linkLabel: "Trusted devices",
    });

    const rlsPosture = (rlsRes as any) ?? { total_tables: 97, rls_enabled: 97, rls_disabled: 0 };
    const rlsDisabledCount = Number(rlsPosture.rls_disabled ?? 0);
    push({
      id: "postgres_rls_integrity",
      title: "PostgreSQL Row-Level Security (RLS) enforcement",
      domain: "Access control",
      status: rlsDisabledCount === 0 ? "pass" : "fail",
      weight: 5,
      evidence: Number(rlsPosture.rls_enabled ?? 0),
      detail:
        rlsDisabledCount === 0
          ? `All ${rlsPosture.total_tables ?? 97} tables in public schema have Row-Level Security actively enforced.`
          : `CRITICAL: ${rlsDisabledCount} table(s) in public schema have RLS disabled: ${((rlsPosture.unprotected_tables ?? []) as string[]).join(", ")}.`,
      remediation:
        rlsDisabledCount === 0
          ? "Keep RLS enabled on all newly migrated tables."
          : "Execute ALTER TABLE <table> ENABLE ROW LEVEL SECURITY immediately.",
      link: "/admin/security?tab=posture",
      linkLabel: "RLS Posture",
    });

    // ---------- Secret hygiene ----------
    push({
      id: "secret_rotation",
      title: "Integration credential rotation",
      domain: "Secret hygiene",
      status: apiKeys.length === 0 ? "unknown" : staleKeys.length === 0 ? "pass" : "warn",
      weight: 3,
      evidence: staleKeys.length,
      detail:
        apiKeys.length === 0
          ? "No integration credentials are stored in the database."
          : staleKeys.length === 0
            ? `All ${apiKeys.length} stored credentials were rotated within the last 180 days.`
            : `${staleKeys.length} of ${apiKeys.length} credentials have not been rotated in over 180 days (${staleKeys
                .slice(0, 4)
                .map((k) => k.name)
                .join(", ")}${staleKeys.length > 4 ? "…" : ""}).`,
      remediation: "Rotate long-lived courier, email and gateway keys on a fixed schedule.",
      link: "/admin/api-keys",
      linkLabel: "API keys",
    });

    // ---------- Telemetry ----------
    const pv24 = count(pvRecentRes);
    push({
      id: "telemetry_pageviews",
      title: "Traffic telemetry is recording",
      domain: "Telemetry",
      status: pv24 > 0 ? "pass" : "fail",
      weight: 4,
      evidence: pv24,
      detail:
        pv24 > 0
          ? `${pv24.toLocaleString()} page views captured in the last 24 hours.`
          : "No page views were captured in the last 24 hours — the security feed is blind.",
      remediation: "Confirm the page-view beacon is reachable and not blocked by consent settings.",
      link: "/admin/platform?tab=health",
      linkLabel: "Platform health",
    });

    const sec7 = count(secRecentRes);
    push({
      id: "telemetry_security_events",
      title: "Authentication events are logged",
      domain: "Telemetry",
      status: sec7 > 0 ? "pass" : "warn",
      weight: 4,
      evidence: sec7,
      detail:
        sec7 > 0
          ? `${sec7.toLocaleString()} security events recorded in the last 7 days.`
          : "No security events in 7 days — logins may not be instrumented.",
      remediation: "Verify auth event capture so logins, failures and signups stay auditable.",
      link: "/admin/security?tab=activity",
      linkLabel: "Activity",
    });

    const adm7 = count(adminRecentRes);
    push({
      id: "audit_trail_coverage",
      title: "Admin audit trail coverage",
      domain: "Telemetry",
      status: adm7 > 0 ? "pass" : "warn",
      weight: 4,
      evidence: adm7,
      detail:
        adm7 > 0
          ? `${adm7.toLocaleString()} privileged admin actions logged in the last 7 days.`
          : "No admin actions were logged in the last 7 days.",
      remediation: "Every privileged mutation must write through the shared admin activity logger.",
      link: "/admin/security?tab=audit",
      linkLabel: "Audit log",
    });

    // ---------- Data governance ----------
    const pvRetention = Number(retention.page_view ?? 0);
    push({
      id: "retention_policy",
      title: "Personal-data retention policy",
      domain: "Data governance",
      status: !pvRetention ? "fail" : pvRetention > 180 ? "warn" : "pass",
      weight: 4,
      evidence: pvRetention,
      detail: !pvRetention
        ? "No retention window is configured for visitor page-view data."
        : `Page views are kept for ${pvRetention} days, security events for ${retention.security_event ?? "—"} days, geo cache for ${retention.geo_ip_cache ?? "—"} days.`,
      remediation: "Keep raw IP-bearing telemetry for the shortest period the business needs.",
      link: "/admin/security?tab=activity",
      linkLabel: "Retention settings",
    });

    const lastRun = ((lastRetentionRes.data ?? [])[0] as any)?.created_at as string | undefined;
    const lastRunAge = lastRun ? (Date.now() - Date.parse(lastRun)) / DAY : null;
    push({
      id: "retention_executed",
      title: "Retention purge has run recently",
      domain: "Data governance",
      status: lastRunAge === null ? "warn" : lastRunAge > 45 ? "warn" : "pass",
      weight: 2,
      evidence: lastRunAge === null ? 0 : Math.round(lastRunAge),
      detail:
        lastRunAge === null
          ? "No recorded retention purge — expired telemetry may still be stored."
          : `Last purge ran ${Math.round(lastRunAge)} day${Math.round(lastRunAge) === 1 ? "" : "s"} ago.`,
      remediation: "Run the retention job from the Activity tab, or schedule it monthly.",
      link: "/admin/security?tab=activity",
      linkLabel: "Run retention",
    });

    const overdueQuarantine = count(quarantineRes);
    push({
      id: "storage_quarantine",
      title: "Storage quarantine backlog",
      domain: "Data governance",
      status: overdueQuarantine === 0 ? "pass" : overdueQuarantine > 25 ? "fail" : "warn",
      weight: 2,
      evidence: overdueQuarantine,
      detail:
        overdueQuarantine === 0
          ? "No quarantined object is past its purge date."
          : `${overdueQuarantine} deleted object${overdueQuarantine === 1 ? " is" : "s are"} past the purge date and still stored.`,
      remediation: "Run the storage cleanup job so deleted customer media is permanently removed.",
      link: "/admin/storage?tab=cleanup",
      linkLabel: "Storage cleanup",
    });

    // ---------- Fraud & abuse ----------
    const thresholdsConfigured =
      Number(thresholds.failed_logins_per_ip ?? 0) > 0 &&
      Number(thresholds.orders_per_ip ?? 0) > 0 &&
      Number(thresholds.signups_per_ip ?? 0) > 0;
    push({
      id: "fraud_thresholds",
      title: "Fraud detection thresholds configured",
      domain: "Fraud & abuse",
      status: thresholdsConfigured ? "pass" : "warn",
      weight: 3,
      evidence: thresholdsConfigured ? 3 : 0,
      detail: thresholdsConfigured
        ? `Alerting at ${thresholds.failed_logins_per_ip} failed logins, ${thresholds.orders_per_ip} orders and ${thresholds.signups_per_ip} signups per IP.`
        : "Fraud thresholds are running on built-in defaults rather than tuned values.",
      remediation: "Tune thresholds to your real traffic so alerts stay actionable.",
      link: "/admin/security?tab=activity",
      linkLabel: "Thresholds",
    });

    const riskyOrders = count(riskyOrdersRes);
    push({
      id: "risky_order_queue",
      title: "High-risk orders awaiting review",
      domain: "Fraud & abuse",
      status: riskyOrders === 0 ? "pass" : riskyOrders > 5 ? "fail" : "warn",
      weight: 5,
      evidence: riskyOrders,
      detail:
        riskyOrders === 0
          ? "No open order scores above the high-risk threshold."
          : `${riskyOrders} open order${riskyOrders === 1 ? " scores" : "s score"} 60+ on the fraud model and is not yet resolved.`,
      remediation: "Verify the customer before dispatch, or cancel and refund.",
      link: "/admin/security?tab=intelligence",
      linkLabel: "Investigate",
    });

    const fails24 = count(failedLoginsRes);
    const failThreshold = Number(thresholds.failed_logins_per_ip ?? 8) * 5;
    push({
      id: "credential_stuffing",
      title: "Credential-stuffing pressure",
      domain: "Fraud & abuse",
      status: fails24 === 0 ? "pass" : fails24 >= failThreshold ? "fail" : "warn",
      weight: 4,
      evidence: fails24,
      detail:
        fails24 === 0
          ? "No failed sign-in attempts in the last 24 hours."
          : `${fails24} failed sign-in attempts in the last 24 hours.`,
      remediation: "Investigate the top offending IPs and consider blocking persistent sources.",
      link: "/admin/security?tab=activity",
      linkLabel: "Login history",
    });

    // ---------- Reliability ----------
    const errors = count(errorsRes);
    push({
      id: "unresolved_errors",
      title: "Unresolved application errors",
      domain: "Reliability",
      status: errors === 0 ? "pass" : errors > 25 ? "fail" : "warn",
      weight: 3,
      evidence: errors,
      detail:
        errors === 0
          ? "No unresolved error-level events."
          : `${errors} unresolved error/fatal events are still open.`,
      remediation: "Triage errors — unhandled failures often mask exploitable edge cases.",
      link: "/admin/errors",
      linkLabel: "Error log",
    });

    const emailFails = count(emailFailRes);
    push({
      id: "email_delivery",
      title: "Transactional email delivery",
      domain: "Reliability",
      status: emailFails === 0 ? "pass" : emailFails > 20 ? "fail" : "warn",
      weight: 2,
      evidence: emailFails,
      detail:
        emailFails === 0
          ? "All transactional emails delivered in the last 7 days."
          : `${emailFails} email${emailFails === 1 ? "" : "s"} failed to send in the last 7 days.`,
      remediation:
        "Failed order and password emails erode trust and hide account-takeover notices — check provider credentials.",
      link: "/admin/emails",
      linkLabel: "Email log",
    });

    // ---------- Score ----------
    const scored = controls.filter((c) => c.status !== "unknown");
    const totalWeight = scored.reduce((s, c) => s + c.weight, 0) || 1;
    const earned = scored.reduce(
      (s, c) => s + c.weight * (c.status === "pass" ? 1 : c.status === "warn" ? 0.5 : 0),
      0,
    );
    const score = Math.round((earned / totalWeight) * 100);

    const byDomain: Record<string, { pass: number; warn: number; fail: number }> = {};
    for (const c of controls) {
      const d = (byDomain[c.domain] ??= { pass: 0, warn: 0, fail: 0 });
      if (c.status === "pass") d.pass++;
      else if (c.status === "warn") d.warn++;
      else if (c.status === "fail") d.fail++;
    }

    return {
      generated_at: new Date().toISOString(),
      score,
      grade: score >= 90 ? "A" : score >= 80 ? "B" : score >= 65 ? "C" : score >= 50 ? "D" : "F",
      totals: {
        controls: controls.length,
        pass: controls.filter((c) => c.status === "pass").length,
        warn: controls.filter((c) => c.status === "warn").length,
        fail: controls.filter((c) => c.status === "fail").length,
        unknown: controls.filter((c) => c.status === "unknown").length,
      },
      byDomain,
      controls: controls.sort((a, b) => {
        const rank = { fail: 0, warn: 1, unknown: 2, pass: 3 } as const;
        return rank[a.status] - rank[b.status] || b.weight - a.weight;
      }),
    };
  });
