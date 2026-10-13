/**
 * Google Search Console — admin-only readers.
 *
 * The GSC connector may or may not be linked. When it is not linked, all
 * server functions return a `{ connected: false }` shape so the UI can
 * render an actionable empty state instead of throwing.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const GATEWAY = "https://connector-gateway.lovable.dev/google_search_console";

async function assertAdmin(ctx: { supabase: any; userId: string }) {
  const { data } = await ctx.supabase.rpc("has_role" as any, {
    _user_id: ctx.userId,
    _role: "admin",
  });
  if (!data) throw new Response("Forbidden", { status: 403 });
}

async function creds() {
  const { getApiKey } = await import("@/lib/api-keys.server");
  const lovable = await getApiKey("LOVABLE_API_KEY");
  const conn = (await getApiKey("GOOGLE_SEARCH_CONSOLE_API_KEY")) ?? process.env.GOOGLE_SEARCH_CONSOLE_API_KEY;
  return { lovable, conn, ok: Boolean(lovable && conn) };
}

async function gscFetch(path: string, init?: RequestInit) {
  const { lovable, conn } = await creds();
  const res = await fetch(`${GATEWAY}${path}`, {
    ...init,
    signal: init?.signal ?? AbortSignal.timeout(20000),
    headers: {
      Authorization: `Bearer ${lovable}`,
      "X-Connection-Api-Key": conn!,
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* leave as text */
  }
  return { ok: res.ok, status: res.status, body: json ?? text };
}

/** Connection + verified-site list. */
export const adminGetSearchConsoleStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const { ok } = await creds();
    if (!ok) return { connected: false as const, sites: [] as string[] };
    const r = await gscFetch("/webmasters/v3/sites");
    if (!r.ok) {
      return { connected: false as const, sites: [], error: `Gateway ${r.status}` };
    }
    const sites = Array.isArray(r.body?.siteEntry)
      ? (r.body.siteEntry as any[])
          .filter((s) => s?.permissionLevel && s.permissionLevel !== "siteUnverifiedUser")
          .map((s) => String(s.siteUrl))
      : [];
    return { connected: true as const, sites };
  });

const querySchema = z.object({
  siteUrl: z.string().min(1),
  days: z.number().int().min(1).max(90).default(28),
});

/** Aggregate + top queries + top pages for a site. */
export const adminGetSearchConsoleOverview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => querySchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { ok } = await creds();
    if (!ok) return { connected: false as const };

    const end = new Date();
    const start = new Date(end.getTime() - data.days * 86400_000);
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    const body = (dims: string[], rowLimit = 10) => ({
      startDate: iso(start),
      endDate: iso(end),
      dimensions: dims,
      rowLimit,
      dataState: "final",
    });

    const encoded = encodeURIComponent(data.siteUrl);
    const path = `/webmasters/v3/sites/${encoded}/searchAnalytics/query`;

    const [totals, queries, pages, byDay] = await Promise.all([
      gscFetch(path, { method: "POST", body: JSON.stringify(body([], 1)) }),
      gscFetch(path, { method: "POST", body: JSON.stringify(body(["query"], 25)) }),
      gscFetch(path, { method: "POST", body: JSON.stringify(body(["page"], 25)) }),
      gscFetch(path, { method: "POST", body: JSON.stringify(body(["date"], 90)) }),
    ]);

    const t = totals.ok ? totals.body?.rows?.[0] : null;
    const norm = (rows: any[] | undefined, key: string) =>
      (rows ?? []).map((r) => ({
        key: String(r.keys?.[0] ?? ""),
        clicks: Number(r.clicks ?? 0),
        impressions: Number(r.impressions ?? 0),
        ctr: Number(r.ctr ?? 0),
        position: Number(r.position ?? 0),
      }));

    return {
      connected: true as const,
      siteUrl: data.siteUrl,
      days: data.days,
      totals: {
        clicks: Number(t?.clicks ?? 0),
        impressions: Number(t?.impressions ?? 0),
        ctr: Number(t?.ctr ?? 0),
        position: Number(t?.position ?? 0),
      },
      topQueries: norm(queries.body?.rows, "query"),
      topPages: norm(pages.body?.rows, "page"),
      trend: (byDay.body?.rows ?? []).map((r: any) => ({
        date: String(r.keys?.[0] ?? ""),
        clicks: Number(r.clicks ?? 0),
        impressions: Number(r.impressions ?? 0),
      })),
      errors: [totals, queries, pages, byDay]
        .filter((r) => !r.ok)
        .map((r) => `Gateway ${r.status}`),
    };
  });

const inspectSchema = z.object({
  siteUrl: z.string().min(1),
  inspectionUrl: z.string().url(),
});

/** Live indexing status for a single URL. */
export const adminInspectSearchConsoleUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => inspectSchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { ok } = await creds();
    if (!ok) return { connected: false as const };
    const r = await gscFetch("/v1/urlInspection/index:inspect", {
      method: "POST",
      body: JSON.stringify({
        inspectionUrl: data.inspectionUrl,
        siteUrl: data.siteUrl,
      }),
    });
    if (!r.ok) return { connected: true as const, error: `Gateway ${r.status}`, result: null };
    return { connected: true as const, result: r.body?.inspectionResult ?? null };
  });
