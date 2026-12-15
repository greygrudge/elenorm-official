/**
 * Support chat identity resolution.
 *
 * A shopper must always land in ONE continuous conversation instead of
 * spawning a new thread per page load or per device. Identity is resolved in
 * this order:
 *
 *   1. Signed-in account  -> support_conversations.user_id
 *   2. Guest browser      -> support_conversations.session_id (localStorage)
 *
 * When a guest signs in, their existing guest threads are claimed by the
 * account so the staff inbox shows one customer, not two.
 *
 * Server-only module (uses the service-role client).
 */

export type SupportIdentity = {
  userId: string | null;
  sessionId: string | null;
};

/** Conversation states that are still "the current chat" for a customer. */
const LIVE_STATUSES = ["open", "escalated"];

/**
 * Resolve the caller's identity. The bearer token (when present) is verified
 * against Auth — never trust a user id supplied in the request body.
 */
export async function resolveSupportIdentity(
  request: Request,
  sessionId: string | null,
): Promise<SupportIdentity> {
  let userId: string | null = null;
  const auth = request.headers.get("authorization") ?? "";
  const token = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
  if (token) {
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data } = await (supabaseAdmin as any).auth.getUser(token);
      userId = data?.user?.id ?? null;
    } catch {
      userId = null;
    }
  }
  return { userId, sessionId: sessionId || null };
}

/** True when the conversation belongs to this caller. */
export function ownsConversation(conv: any, id: SupportIdentity): boolean {
  if (!conv) return false;
  if (conv.user_id) {
    // Once a thread is linked to an authenticated account, disallow guest sessionId-only access.
    return Boolean(id.userId && conv.user_id === id.userId);
  }
  if (id.sessionId && conv.session_id && conv.session_id === id.sessionId) return true;
  return false;
}

const SELECT = "id, user_id, session_id, status, created_at, updated_at";

/**
 * Find the customer's current conversation, preferring the supplied id when it
 * is genuinely theirs, then the newest live thread for the account, then the
 * newest live thread for the guest session.
 */
export async function findCustomerConversation(
  identity: SupportIdentity,
  conversationIdIn: string | null,
): Promise<any | null> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  if (conversationIdIn) {
    const { data: conv } = await (supabaseAdmin as any)
      .from("support_conversations")
      .select(SELECT)
      .eq("id", conversationIdIn)
      .maybeSingle();
    if (ownsConversation(conv, identity)) return conv;
  }

  if (identity.userId) {
    const { data: rows } = await (supabaseAdmin as any)
      .from("support_conversations")
      .select(SELECT)
      .eq("user_id", identity.userId)
      .in("status", LIVE_STATUSES)
      .order("updated_at", { ascending: false })
      .limit(1);
    if (rows?.[0]) return rows[0];
  }

  if (identity.sessionId) {
    const { data: rows } = await (supabaseAdmin as any)
      .from("support_conversations")
      .select(SELECT)
      .eq("session_id", identity.sessionId)
      .is("user_id", null)
      .in("status", LIVE_STATUSES)
      .order("updated_at", { ascending: false })
      .limit(1);
    if (rows?.[0]) return rows[0];
  }

  return null;
}

/**
 * Attach the signed-in account to threads the shopper started as a guest, so
 * one person never appears as several customers in the inbox.
 */
export async function linkGuestThreadsToAccount(identity: SupportIdentity): Promise<void> {
  if (!identity.userId || !identity.sessionId) return;
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await (supabaseAdmin as any)
      .from("support_conversations")
      .update({ user_id: identity.userId })
      .eq("session_id", identity.sessionId)
      .is("user_id", null);
  } catch {
    // best effort — continuity is a convenience, never a hard failure
  }
}

/** Create the customer's single conversation, keyed to both identifiers. */
export async function createCustomerConversation(
  identity: SupportIdentity,
  title: string,
): Promise<any | null> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await (supabaseAdmin as any)
    .from("support_conversations")
    .insert({
      session_id: identity.sessionId,
      user_id: identity.userId,
      title: title.slice(0, 80),
    })
    .select(SELECT)
    .single();
  if (error) {
    console.error("[support-chat] conversation insert failed", error);
    return null;
  }
  return data;
}
