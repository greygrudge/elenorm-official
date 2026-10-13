/**
 * Server-only broadcast delivery engine.
 * Shared by the admin "Send now" action and the scheduled dispatch cron so
 * both paths behave identically.
 */

export type BroadcastStats = Record<
  string,
  { sent: number; failed: number; skipped: number }
>;

/** Resolve a segment definition to a concrete list of customer user ids. */
export async function resolveSegment(
  admin: any,
  segment: string,
  segment_user_ids: string[] | null,
): Promise<string[]> {
  if (segment === "user_ids") return segment_user_ids ?? [];
  if (segment === "signed_in" || segment === "all") {
    const { data } = await admin.from("profiles").select("user_id");
    return (data ?? []).map((r: any) => r.user_id).filter(Boolean);
  }
  if (segment === "has_orders") {
    const { data } = await admin.from("orders").select("user_id").not("user_id", "is", null);
    return Array.from(new Set((data ?? []).map((r: any) => r.user_id).filter(Boolean)));
  }
  if (segment === "no_orders") {
    const { data: profs } = await admin.from("profiles").select("user_id");
    const { data: ordUsers } = await admin
      .from("orders")
      .select("user_id")
      .not("user_id", "is", null);
    const withOrders = new Set((ordUsers ?? []).map((r: any) => r.user_id).filter(Boolean));
    return (profs ?? [])
      .map((p: any) => p.user_id)
      .filter((id: string) => id && !withOrders.has(id));
  }
  return [];
}

/**
 * Deliver a broadcast across its configured channels and persist the outcome.
 * Idempotent guard: refuses to re-send anything already marked `sent`.
 */
export async function deliverBroadcast(id: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const admin: any = supabaseAdmin;

  const { data: bc, error } = await admin
    .from("notification_broadcasts")
    .select("*")
    .eq("id", id)
    .single();
  if (error || !bc) throw new Error(error?.message ?? "Broadcast not found");
  if (bc.status === "sent") throw new Error("Broadcast already sent");

  await admin.from("notification_broadcasts").update({ status: "sending" }).eq("id", id);

  try {
    const users = await resolveSegment(admin, bc.segment, bc.segment_user_ids);
    const channels = new Set<string>(bc.channels ?? ["in_app"]);

    const stats: BroadcastStats = {
      in_app: { sent: 0, failed: 0, skipped: 0 },
      push: { sent: 0, failed: 0, skipped: 0 },
      email: { sent: 0, failed: 0, skipped: 0 },
    };

    const { sendCustomerNotification } = await import("./customer-notifications.server");

    const BATCH = 10;
    for (let i = 0; i < users.length; i += BATCH) {
      const chunk = users.slice(i, i + BATCH);
      await Promise.all(
        chunk.map(async (uid) => {
          try {
            const res = await sendCustomerNotification({
              user_id: uid,
              category: bc.category as any,
              event_type: `broadcast.${bc.id}`,
              title: bc.title,
              body: bc.body,
              deep_link: bc.deep_link ?? undefined,
              image_url: bc.image_url ?? undefined,
              broadcast_id: bc.id,
              default_channels: {
                in_app: channels.has("in_app"),
                push: channels.has("push"),
                email: channels.has("email"),
              },
            });
            if (channels.has("in_app")) {
              if (res.in_app) stats.in_app.sent++;
              else stats.in_app.failed++;
            }
            if (channels.has("push")) {
              if (res.push_sent) stats.push.sent++;
              else stats.push.skipped++;
            }
            if (channels.has("email")) {
              if (res.email_sent) stats.email.sent++;
              else stats.email.skipped++;
            }
          } catch {
            if (channels.has("in_app")) stats.in_app.failed++;
            if (channels.has("push")) stats.push.failed++;
            if (channels.has("email")) stats.email.failed++;
          }
        }),
      );
    }

    await admin
      .from("notification_broadcasts")
      .update({
        status: "sent",
        sent_at: new Date().toISOString(),
        total_recipients: users.length,
        stats,
      })
      .eq("id", id);

    return { ok: true, total: users.length, stats };
  } catch (e) {
    // Never leave a broadcast stuck in `sending`.
    await admin.from("notification_broadcasts").update({ status: "failed" }).eq("id", id);
    throw e;
  }
}

/** Send every broadcast whose scheduled time has arrived. Used by cron. */
export async function dispatchDueBroadcasts() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const admin: any = supabaseAdmin;
  const { data: due } = await admin
    .from("notification_broadcasts")
    .select("id")
    .eq("status", "scheduled")
    .lte("scheduled_at", new Date().toISOString())
    .limit(10);

  const results: Array<{ id: string; ok: boolean; total?: number; error?: string }> = [];
  for (const row of (due ?? []) as any[]) {
    try {
      const r = await deliverBroadcast(row.id);
      results.push({ id: row.id, ok: true, total: r.total });
    } catch (e) {
      results.push({ id: row.id, ok: false, error: (e as Error).message });
    }
  }
  return { processed: results.length, results };
}
