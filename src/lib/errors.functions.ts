/**
 * Admin server functions to list and manage the error log.
 *
 * Server function module.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

export type ErrorEvent = {
  id: string;
  severity: "info" | "warning" | "error" | "critical";
  source: "client" | "server" | "ai" | "webhook" | "other";
  route: string | null;
  user_id: string | null;
  message: string;
  stack: string | null;
  meta: Record<string, any>;
  resolved: boolean;
  resolved_at: string | null;
  resolved_by: string | null;
  fingerprint?: string | null;
  status?: string | null;
  assigned_to?: string | null;
  occurrences?: number | null;
  first_seen?: string | null;
  last_seen?: string | null;
  created_at: string;
};

async function requireStaff(supabase: any, userId: string) {
  const { data } = await supabase.rpc("is_staff", { _user_id: userId });
  if (!data) throw new Error("Forbidden");
}

export const listErrorEvents = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        severity: z.enum(["info", "warning", "error", "critical"]).optional(),
        source: z.enum(["client", "server", "ai", "webhook", "other"]).optional(),
        resolved: z.boolean().optional(),
        search: z.string().max(200).optional(),
        limit: z.number().int().min(1).max(200).optional(),
      })
      .parse(d ?? {}),
  )
  .handler(async ({ data, context }): Promise<ErrorEvent[]> => {
    await requireStaff((context as any).supabase, (context as any).userId);
    const { supabase } = context as any;
    let q = supabase
      .from("error_events")
      .select(
        "id,severity,source,route,user_id,message,stack,meta,resolved,resolved_at,resolved_by,fingerprint,status,assigned_to,occurrences,first_seen,last_seen,created_at",
      )
      .order("created_at", { ascending: false })
      .limit(data.limit ?? 100);
    if (data.severity) q = q.eq("severity", data.severity);
    if (data.source) q = q.eq("source", data.source);
    if (typeof data.resolved === "boolean") q = q.eq("resolved", data.resolved);
    if (data.search) q = q.ilike("message", `%${data.search}%`);
    const { data: rows, error } = await q;
    if (error) throw new Error(error.message);
    return (rows ?? []) as ErrorEvent[];
  });

export const resolveErrorEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid(), resolved: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    const { data: isAdmin } = await supabase.rpc("has_role", { _user_id: userId, _role: "admin" });
    if (!isAdmin) throw new Error("Forbidden");
    const { error } = await supabase
      .from("error_events")
      .update({
        resolved: data.resolved,
        status: data.resolved ? "resolved" : "unresolved",
        resolved_at: data.resolved ? new Date().toISOString() : null,
        resolved_by: data.resolved ? userId : null,
      })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const batchResolveIncident = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        fingerprint: z.string().min(4),
        status: z.enum(["resolved", "ignored", "unresolved"]),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    const { data: isAdmin } = await supabase.rpc("has_role", { _user_id: userId, _role: "admin" });
    if (!isAdmin) throw new Error("Forbidden");

    const isResolved = data.status === "resolved";
    const { error } = await supabase
      .from("error_events")
      .update({
        resolved: isResolved,
        status: data.status,
        resolved_at: isResolved ? new Date().toISOString() : null,
        resolved_by: isResolved ? userId : null,
      })
      .eq("fingerprint", data.fingerprint);

    if (error) throw new Error(error.message);
    return { success: true, count: 1 };
  });

export const assignIncidentStaff = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        fingerprint: z.string().min(4),
        assigned_to: z.string().uuid().nullable(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    const { data: isStaff } = await supabase.rpc("is_staff", { _user_id: userId });
    if (!isStaff) throw new Error("Forbidden");

    const { error } = await supabase
      .from("error_events")
      .update({ assigned_to: data.assigned_to })
      .eq("fingerprint", data.fingerprint);

    if (error) throw new Error(error.message);
    return { success: true };
  });

export const errorEventStats = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireStaff((context as any).supabase, (context as any).userId);
    const { supabase } = context as any;
    const since = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
    // Aggregate with head-only counts: pulling rows and tallying them in JS
    // silently truncates at the Data API's 1000-row ceiling.
    const base = () =>
      supabase
        .from("error_events")
        .select("id", { count: "exact", head: true })
        .gte("created_at", since);
    const severities = ["info", "warning", "error", "critical"] as const;
    const [total, unresolvedRes, ...sev] = await Promise.all([
      base(),
      base().eq("resolved", false),
      ...severities.map((s) => base().eq("severity", s)),
    ]);
    if (total.error) throw new Error(total.error.message);
    const bySeverity: Record<string, number> = {};
    severities.forEach((s, i) => {
      bySeverity[s] = sev[i]?.count ?? 0;
    });
    return { total: total.count ?? 0, unresolved: unresolvedRes.count ?? 0, bySeverity };
  });

// ---------- AI analyze ----------
// In-memory cache: fingerprint -> analysis text, TTL 30 min. Prevents repeat
// paid calls when the same incident is opened many times.
const analysisCache = new Map<string, { at: number; text: string }>();
const ANALYSIS_TTL_MS = 30 * 60 * 1000;

export const analyzeErrorIncident = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        fingerprint: z.string().min(4).max(64),
        route: z.string().nullable().optional(),
        source: z.string().nullable().optional(),
        message: z.string().max(4000),
        stack: z.string().max(16000).nullable().optional(),
        severity: z.string().max(20).optional(),
        occurrences: z.number().int().nonnegative().optional(),
        affectedUsers: z.number().int().nonnegative().optional(),
        affectedRoutes: z.array(z.string()).max(20).optional(),
        customerFacing: z.boolean().optional(),
        force: z.boolean().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireStaff((context as any).supabase, (context as any).userId);
    const cacheKey = data.fingerprint;
    const cached = analysisCache.get(cacheKey);
    if (cached && !data.force && Date.now() - cached.at < ANALYSIS_TTL_MS) {
      return { text: cached.text, cached: true };
    }

    const { orchestrate } = await import("./ai/orchestrator.server");
    const prompt = `You are a senior TanStack Start + Supabase engineer helping triage a production incident for an ecommerce site (ELENORM). Analyze the error and return a concise, structured report.

INCIDENT
Fingerprint: ${data.fingerprint}
Severity: ${data.severity ?? "unknown"}
Source: ${data.source ?? "unknown"}
Route: ${data.route ?? "unknown"}
Customer-facing: ${data.customerFacing ? "YES" : "no"}
Occurrences: ${data.occurrences ?? 1}
Affected users: ${data.affectedUsers ?? 0}
Affected routes: ${(data.affectedRoutes ?? []).slice(0, 10).join(", ") || "n/a"}

MESSAGE
${data.message}

STACK
${data.stack ?? "(no stack)"}

Return plain markdown with EXACTLY these sections (short, no fluff):

## Executive Summary
1-2 sentences.

## Root Cause
The most likely cause.

## Confidence Score
Low / Medium / High — with one reason.

## Affected Components
Bulleted list.

## Likely Source Files
Bulleted list of file paths (best guess).

## Suggested Fix
Concrete steps.

## Suggested SQL
Only if a DB change is needed, otherwise write "N/A".

## Suggested Migration
Only if a Supabase migration is needed, otherwise write "N/A".

## Regression Risk
Low / Medium / High + one line.

## Production Impact
Who is affected and how badly.

## Copyable Fix Prompt
A single fenced code block containing a prompt an engineer can paste into their agent to apply the fix. Wrap in triple backticks.`;

    const r = await orchestrate({
      feature: "errors.analyze",
      userId: (context as any).userId,
      messages: [{ role: "user", content: prompt }],
      maxTokens: 2000,
    });
    analysisCache.set(cacheKey, { at: Date.now(), text: r.text });
    return { text: r.text, cached: false, provider: r.provider, model: r.model };
  });
