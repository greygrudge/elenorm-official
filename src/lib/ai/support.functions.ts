/**
 * Server functions for the customer support AI chat widget.
 *
 * Server function module.
 */
// Customer Support AI — server fns for messages and admin listing.
// The public chat endpoint lives at /api/public/support-chat.

import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

/** Triage buckets computed in the database from what the customer writes. */
export const SUPPORT_CATEGORIES = [
  "orders",
  "delivery",
  "returns",
  "sizing",
  "payment",
  "product",
  "complaint",
  "general",
] as const;
export type SupportCategory = (typeof SUPPORT_CATEGORIES)[number];

export type SupportConversation = {
  id: string;
  user_id: string | null;
  session_id: string | null;
  title: string | null;
  status: "open" | "closed" | "escalated";
  created_at: string;
  updated_at: string;
  /** Staff member currently attending this conversation (soft lock). */
  assigned_to?: string | null;
  assigned_at?: string | null;
  assigned_email?: string | null;
  escalated_at?: string | null;
  /** First staff member who actually replied after a hand-off request. */
  first_agent_user_id?: string | null;
  first_agent_at?: string | null;
  first_agent_email?: string | null;
  /** Triage fields (maintained by DB trigger). */
  category?: SupportCategory | string;
  priority?: number;
  message_count?: number;
  last_message_preview?: string | null;
  last_customer_at?: string | null;
};

export type SupportQueueStats = {
  total: number;
  escalated: number;
  open: number;
  closed: number;
  unclaimed: number;
  mine: number;
  longest_wait_seconds: number;
  categories: Record<string, number>;
};

export type SupportAgentStat = {
  staff_user_id: string;
  email: string | null;
  handoffs_attended: number;
  conversations_replied: number;
  replies: number;
  last_reply_at: string | null;
};

/** How long an unrefreshed claim stays valid before another agent may take over. */
export const SUPPORT_CLAIM_TTL_MS = 10 * 60 * 1000;

/**
 * Staff email lookup is an Auth Admin round-trip per user, which does not
 * scale when the inbox is polling thousands of conversations. Cache it in
 * module memory — staff emails effectively never change.
 */
const emailCache = new Map<string, { email: string | null; at: number }>();
const EMAIL_TTL_MS = 15 * 60 * 1000;

async function staffEmails(ids: string[]): Promise<Record<string, string>> {
  const unique = Array.from(new Set(ids.filter(Boolean)));
  if (unique.length === 0) return {};
  const map: Record<string, string> = {};
  const missing: string[] = [];
  const now = Date.now();
  for (const id of unique) {
    const hit = emailCache.get(id);
    if (hit && now - hit.at < EMAIL_TTL_MS) {
      if (hit.email) map[id] = hit.email;
    } else {
      missing.push(id);
    }
  }
  if (missing.length === 0) return map;
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await Promise.all(
      missing.map(async (id) => {
        const { data } = await (supabaseAdmin as any).auth.admin.getUserById(id);
        const email: string | null = data?.user?.email ?? null;
        emailCache.set(id, { email, at: Date.now() });
        if (email) map[id] = email;
      }),
    );
    return map;
  } catch {
    return map;
  }
}


export type SupportMessage = {
  id: string;
  conversation_id: string;
  role: "user" | "assistant" | "system";
  content: string;
  meta: Record<string, any>;
  created_at: string;
};

// Admin: paginated, filtered queue feed.
// Backed by the `support_queue` RPC so filtering, search, triage ordering and
// paging all happen in Postgres — the inbox stays fast with 1000+ live chats.
export const listSupportConversations = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        status: z.enum(["open", "closed", "escalated"]).optional(),
        category: z.string().max(40).optional(),
        mine: z.boolean().optional(),
        search: z.string().max(200).optional(),
        limit: z.number().int().min(1).max(200).optional(),
        offset: z.number().int().min(0).max(100_000).optional(),
      })
      .parse(d ?? {}),
  )
  .handler(async ({ data, context }): Promise<SupportConversation[]> => {
    const { supabase } = context as any;
    const { data: rows, error } = await supabase.rpc("support_queue", {
      _status: data.status ?? null,
      _category: data.category ?? null,
      _mine: data.mine ?? false,
      _q: data.search?.trim() || null,
      _limit: data.limit ?? 50,
      _offset: data.offset ?? 0,
    });
    if (error) throw new Error(error.message);
    const list = (rows ?? []) as SupportConversation[];
    const emails = await staffEmails([
      ...list.map((c) => c.assigned_to ?? ""),
      ...list.map((c) => c.first_agent_user_id ?? ""),
    ]);
    return list.map((c) => ({
      ...c,
      assigned_email: c.assigned_to ? (emails[c.assigned_to] ?? null) : null,
      first_agent_email: c.first_agent_user_id ? (emails[c.first_agent_user_id] ?? null) : null,
    }));
  });

// Admin: live counters (waiting, unclaimed, per-category, longest wait)
// computed with aggregates instead of shipping every row to the browser.
export const getSupportQueueStats = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<SupportQueueStats> => {
    const { supabase } = context as any;
    const { data, error } = await supabase.rpc("support_queue_stats");
    if (error) throw new Error(error.message);
    const s = (data ?? {}) as Partial<SupportQueueStats>;
    return {
      total: Number(s.total ?? 0),
      escalated: Number(s.escalated ?? 0),
      open: Number(s.open ?? 0),
      closed: Number(s.closed ?? 0),
      unclaimed: Number(s.unclaimed ?? 0),
      mine: Number(s.mine ?? 0),
      longest_wait_seconds: Number(s.longest_wait_seconds ?? 0),
      categories: (s.categories as Record<string, number>) ?? {},
    };
  });

// Admin: soft-lock a conversation so teammates can see it is being handled.
// The claim itself is a row-locked RPC, so two agents clicking "I'm attending"
// at the same instant can never both win.
export const claimSupportConversation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        conversationId: z.string().uuid(),
        // `release` hands the conversation back to the pool.
        release: z.boolean().optional(),
        // `force` takes over a stale/other claim (audited).
        force: z.boolean().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    const { data: res, error } = await supabase.rpc("support_claim", {
      _conversation_id: data.conversationId,
      _release: data.release ?? false,
      _force: data.force ?? false,
    });
    if (error) throw new Error(error.message);
    const previous: string | null = (res as any)?.previous ?? null;

    // Tell the rest of the team so nobody opens the same thread.
    if (!data.release && previous !== userId) {
      try {
        const { sendNotification } = await import("@/lib/notifications.server");
        const emails = await staffEmails([userId]);
        await sendNotification({
          category: "business",
          event_type: "support_claimed",
          audience: "staff",
          exclude_user_ids: [userId],
          title: "Support chat picked up",
          body: `${emails[userId] ?? "A teammate"} is attending this conversation.`,
          url: `/admin/support?c=${data.conversationId}`,
          tag: `support:${data.conversationId}`,
          debounce_key: `support-claimed:${data.conversationId}`,
          debounce_window_seconds: 300,
          meta: { conversation_id: data.conversationId, staff_user_id: userId },
        });
      } catch {
        // notification failure must never block the claim
      }
    }

    try {
      const { logAdminActivity } = await import("@/lib/admin-log.server");
      await logAdminActivity({
        user_id: userId,
        action: data.release
          ? "support.release"
          : data.force
            ? "support.claim.force"
            : "support.claim",
        entity: "support_conversations",
        entity_id: data.conversationId,
        meta: { previous_assignee: previous },
      });
    } catch {
      /* audit best-effort */
    }

    return {
      ok: true,
      assigned_to: (data.release ? null : userId) as string | null,
    };
  });


// Admin: who is handling the most human hand-off requests.
export const getSupportAgentLeaderboard = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z.object({ days: z.number().int().min(1).max(365).optional() }).parse(d ?? {}),
  )
  .handler(async ({ data, context }): Promise<SupportAgentStat[]> => {
    const { supabase, userId } = context as any;
    const { data: isStaff } = await supabase.rpc("is_staff", { _user_id: userId });
    if (!isStaff) throw new Error("Forbidden");
    const since = new Date(Date.now() - (data.days ?? 30) * 86_400_000).toISOString();
    const { data: rows, error } = await supabase.rpc("support_agent_leaderboard", {
      _since: since,
    });
    if (error) throw new Error(error.message);
    return (rows ?? []).map((r: any) => ({
      staff_user_id: r.staff_user_id,
      email: r.email ?? null,
      handoffs_attended: Number(r.handoffs_attended ?? 0),
      conversations_replied: Number(r.conversations_replied ?? 0),
      replies: Number(r.replies ?? 0),
      last_reply_at: r.last_reply_at ?? null,
    }));
  });

export const getSupportMessages = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ conversationId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }): Promise<SupportMessage[]> => {
    const { supabase, userId } = context as any;
    // Transcripts contain customer PII (phone numbers, addresses, order
    // details). Staff-only, same as every other function in this module.
    const { data: isStaff } = await supabase.rpc("is_staff", { _user_id: userId });
    if (!isStaff) throw new Error("Forbidden");
    const { data: rows, error } = await supabase
      .from("support_messages")
      .select("*")
      .eq("conversation_id", data.conversationId)
      .order("created_at", { ascending: true });
    if (error) throw new Error(error.message);
    return (rows ?? []) as SupportMessage[];
  });


export const setSupportStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        conversationId: z.string().uuid(),
        status: z.enum(["open", "closed", "escalated"]),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    const { data: isStaff } = await supabase.rpc("is_staff", { _user_id: userId });
    if (!isStaff) throw new Error("Forbidden");
    const { error } = await supabase
      .from("support_conversations")
      .update({ status: data.status })
      .eq("id", data.conversationId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// Admin: generate a draft reply for the currently selected conversation.
// Uses Lovable AI Gateway (no user-provided keys required).
export const draftSupportReply = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        conversationId: z.string().uuid(),
        guidance: z.string().max(500).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<{ draft: string }> => {
    const { supabase, userId } = context as any;
    const { data: isStaff } = await supabase.rpc("is_staff", { _user_id: userId });
    if (!isStaff) throw new Error("Forbidden");

    const { data: msgs, error } = await supabase
      .from("support_messages")
      .select("role, content")
      .eq("conversation_id", data.conversationId)
      .order("created_at", { ascending: true })
      .limit(30);
    if (error) throw new Error(error.message);

    const { getApiKey } = await import("@/lib/api-keys.server");
    const key = await getApiKey("LOVABLE_API_KEY");
    if (!key) throw new Error("LOVABLE_API_KEY missing");

    const transcript = (msgs ?? [])
      .map(
        (m: any) =>
          `${m.role === "user" ? "CUSTOMER" : m.role === "assistant" ? "AI" : "SYS"}: ${m.content}`,
      )
      .join("\n");

    const system = `You are drafting a short reply from ELENORM's customer support team (Bangladesh premium menswear, Cash on Delivery). Warm, professional, concise (2-4 sentences). Never invent order details, tracking numbers, or refund promises. If the customer's question needs verification (order status, refund, custom design), acknowledge and say support will confirm shortly. Sign-off with "— ELENORM team".${data.guidance ? `\n\nOperator guidance: ${data.guidance}` : ""}`;

    const res = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "Lovable-API-Key": key,
        "X-Lovable-AIG-SDK": "lovable-orchestrator",
      },
      body: JSON.stringify({
        model: "google/gemini-2.5-flash",
        messages: [
          { role: "system", content: system },
          {
            role: "user",
            content: `Conversation so far:\n\n${transcript}\n\nWrite the next reply from support.`,
          },
        ],
        temperature: 0.5,
        max_tokens: 300,
      }),
    });
    const raw = await res.text();
    let json: any = {};
    try {
      json = raw ? JSON.parse(raw) : {};
    } catch {
      /* ignore */
    }
    if (!res.ok) {
      const msg = json?.error?.message ?? raw ?? `AI ${res.status}`;
      throw new Error(String(msg));
    }
    const draft: string = json?.choices?.[0]?.message?.content ?? "";
    return { draft };
  });

// Admin: send a real reply to the customer. The message is persisted as an
// `assistant` turn tagged `meta.agent = true` so the storefront widget renders
// it as a human reply and the AI context still reads naturally.
export const sendSupportReply = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        conversationId: z.string().uuid(),
        content: z.string().trim().min(1).max(4000),
        // Closing right after replying is the common "answered" flow.
        closeAfter: z.boolean().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<SupportMessage> => {
    const { supabase, userId } = context as any;
    const { data: isStaff } = await supabase.rpc("is_staff", { _user_id: userId });
    if (!isStaff) throw new Error("Forbidden");

    const { data: conv, error: cErr } = await supabase
      .from("support_conversations")
      .select("id, status, assigned_to, first_agent_user_id, escalated_at, title")
      .eq("id", data.conversationId)
      .maybeSingle();
    if (cErr) throw new Error(cErr.message);
    if (!conv) throw new Error("Conversation not found");

    const { data: row, error } = await supabase
      .from("support_messages")
      .insert({
        conversation_id: data.conversationId,
        role: "assistant",
        content: data.content,
        meta: { agent: true, staff_user_id: userId },
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);

    // Replying takes the conversation out of the escalated queue.
    await supabase
      .from("support_conversations")
      .update({
        status: data.closeAfter ? "closed" : "open",
        updated_at: new Date().toISOString(),
        // Replying implicitly claims the thread; closing releases it.
        assigned_to: data.closeAfter ? null : userId,
        assigned_at: data.closeAfter ? null : new Date().toISOString(),
        // First human to answer owns the hand-off in the leaderboard.
        first_agent_user_id: conv.first_agent_user_id ?? userId,
        first_agent_at: conv.first_agent_user_id ? undefined : new Date().toISOString(),
      })
      .eq("id", data.conversationId);

    // Let the rest of the team know this one is handled.
    if (!conv.first_agent_user_id || conv.assigned_to !== userId) {
      try {
        const { sendNotification } = await import("@/lib/notifications.server");
        await sendNotification({
          category: "business",
          event_type: "support_attended",
          audience: "staff",
          exclude_user_ids: [userId],
          title: data.closeAfter ? "Support chat resolved" : "Support chat answered",
          body: conv.title
            ? `A teammate replied to “${String(conv.title).slice(0, 80)}”.`
            : "A teammate replied to a customer hand-off request.",
          url: `/admin/support?c=${data.conversationId}`,
          tag: `support:${data.conversationId}`,
          debounce_key: `support-attended:${data.conversationId}`,
          debounce_window_seconds: 300,
          meta: { conversation_id: data.conversationId, staff_user_id: userId },
        });
      } catch {
        /* never block the reply */
      }
    }

    try {
      const { logAdminActivity } = await import("@/lib/admin-log.server");
      await logAdminActivity({
        user_id: userId,
        action: "support.reply",
        entity: "support_conversations",
        entity_id: data.conversationId,
        meta: {
          length: data.content.length,
          closed: !!data.closeAfter,
          first_responder: !conv.first_agent_user_id,
          escalated: !!conv.escalated_at,
        },
      });
    } catch {
      // audit failure must never block the reply
    }

    return row as SupportMessage;
  });
