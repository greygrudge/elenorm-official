/**
 * Client-callable server functions for the customer Notification Center.
 *
 * All functions require an authenticated Supabase session.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const CATEGORIES = [
  "orders",
  "reviews",
  "promotions",
  "discounts",
  "new_arrivals",
  "announcements",
  "account_security",
] as const;
export type NotificationCategory = (typeof CATEGORIES)[number];

export type CustomerNotification = {
  id: string;
  category: NotificationCategory;
  event_type: string;
  title: string;
  body: string;
  deep_link: string | null;
  image_url: string | null;
  read_at: string | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  metadata: any;
  created_at: string;
};

// -------- List notifications --------
export const listMyNotifications = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        category: z.enum(CATEGORIES).optional(),
        unread_only: z.boolean().optional(),
        search: z.string().max(120).optional(),
        limit: z.number().int().min(1).max(200).optional(),
        offset: z.number().int().min(0).optional(),
      })
      .parse(data ?? {}),
  )
  .handler(
    async ({
      data,
      context,
    }): Promise<{
      items: CustomerNotification[];
      total: number;
      unread: number;
    }> => {
      const { supabase, userId } = context;
      let q = supabase
        .from("customer_notifications")
        .select("*", { count: "exact" })
        .eq("user_id", userId);
      if (data.category) q = q.eq("category", data.category);
      if (data.unread_only) q = q.is("read_at", null);
      if (data.search && data.search.trim().length > 0) {
        // Sanitize for PostgREST .or() filter syntax: commas, periods, parens,
        // and backslashes are structural separators and must be stripped from
        // user-supplied search text before interpolation.
        const cleaned = data.search
          .trim()
          .replace(/[,.()\\%*]/g, " ")
          .trim();
        if (cleaned.length > 0) {
          const s = `*${cleaned}*`;
          q = q.or(`title.ilike.${s},body.ilike.${s}`);
        }
      }

      q = q
        .order("created_at", { ascending: false })
        .range(data.offset ?? 0, (data.offset ?? 0) + (data.limit ?? 50) - 1);
      const { data: rows, count, error } = await q;
      if (error) throw new Error(error.message);
      const { count: unread } = await supabase
        .from("customer_notifications")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .is("read_at", null);
      return {
        items: (rows ?? []) as any,
        total: count ?? 0,
        unread: unread ?? 0,
      };
    },
  );

// -------- Unread count (fast header badge) --------
export const getMyUnreadCount = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ unread: number }> => {
    const { supabase, userId } = context;
    const { count } = await supabase
      .from("customer_notifications")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .is("read_at", null);
    return { unread: count ?? 0 };
  });

// -------- Mark one read/unread --------
export const setNotificationRead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ id: z.string().uuid(), read: z.boolean() }).parse(data))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { error } = await supabase
      .from("customer_notifications")
      .update({ read_at: data.read ? new Date().toISOString() : null })
      .eq("id", data.id)
      .eq("user_id", userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// -------- Mark all read --------
export const markAllRead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase.rpc("mark_all_notifications_read");
    if (error) throw new Error(error.message);
    return { ok: true, updated: (data as number) ?? 0 };
  });

// -------- Delete one --------
export const deleteNotification = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { error } = await supabase
      .from("customer_notifications")
      .delete()
      .eq("id", data.id)
      .eq("user_id", userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// -------- Delete all read --------
export const deleteAllRead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const { error } = await supabase
      .from("customer_notifications")
      .delete()
      .eq("user_id", userId)
      .not("read_at", "is", null);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// -------- Preferences --------
export type NotificationPrefs = {
  category: NotificationCategory;
  in_app: boolean;
  push: boolean;
  email: boolean;
};

export const getMyNotificationPrefs = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<NotificationPrefs[]> => {
    const { supabase, userId } = context;
    const { data, error } = await supabase
      .from("customer_notification_prefs")
      .select("category, in_app, push, email")
      .eq("user_id", userId);
    if (error) throw new Error(error.message);
    // Fill defaults for any missing categories
    const map = new Map<string, NotificationPrefs>();
    for (const row of data ?? []) map.set(row.category, row as any);
    return CATEGORIES.map(
      (c) =>
        map.get(c) ?? {
          category: c,
          in_app: true,
          push: true,
          email: true,
        },
    );
  });

export const updateMyNotificationPref = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        category: z.enum(CATEGORIES),
        in_app: z.boolean(),
        push: z.boolean(),
        email: z.boolean(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { error } = await supabase.from("customer_notification_prefs").upsert(
      {
        user_id: userId,
        category: data.category,
        in_app: data.in_app,
        push: data.push,
        email: data.email,
      },
      { onConflict: "user_id,category" },
    );
    if (error) throw new Error(error.message);
    return { ok: true };
  });
