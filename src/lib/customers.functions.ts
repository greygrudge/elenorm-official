/**
 * Server functions for the admin customers list (search, view profile, order history).
 *
 * Thin RPC layer; rollup SQL & forensic logic reside in `src/lib/customers.server.ts`.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type SavedAddress = {
  display_name: string | null;
  phone: string | null;
  address: string | null;
  district: string | null;
  area: string | null;
  postal_code: string | null;
  pathao_city_name: string | null;
  pathao_zone_name: string | null;
  pathao_area_name: string | null;
  updated_at: string | null;
};

export type CustomerRow = {
  email: string;
  name: string;
  phone: string;
  address: string;
  username?: string | null;
  orderCount: number;
  totalSpent: number;
  itemsBought: number;
  firstOrderAt: string;
  lastOrderAt: string;
  avgOrderValue: number;
  loyalty: "new" | "returning" | "frequent" | "vip";
  notes?: string | null;
  tags?: string[];
  hasAccount: boolean;
  userIds: string[];
  savedAddress?: SavedAddress | null;
  lastIp?: string | null;
  ipCount: number;
  lastCity?: string | null;
  lastCountry?: string | null;
  deviceCount: number;
  riskScore: number;
  riskLevel?: string | null;
  deliveredCount: number;
  cancelledCount: number;
  pendingCount: number;
  newsletter: boolean;
  sharedIpUsers: number;
  archivedOrders: number;
};

export type CustomerIpRow = {
  ip: string;
  orders: number;
  lastSeen: string;
  city: string | null;
  country: string | null;
  sharedWith: string[];
};

export const adminListCustomers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<CustomerRow[]> => {
    const { adminListCustomersServer } = await import("./customers.server");
    return adminListCustomersServer(context.supabase, context.userId);
  });

export const adminGetCustomerDetail = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: { email?: string; phone?: string }) => data)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  .handler(async ({ data, context }): Promise<any> => {
    const { adminGetCustomerDetailServer } = await import("./customers.server");
    return adminGetCustomerDetailServer(context.supabase, context.userId, data);
  });

export const adminGetCustomerOrders = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: { email?: string; phone?: string }) => data)
  .handler(async ({ data, context }) => {
    const { adminGetCustomerOrdersServer } = await import("./customers.server");
    return adminGetCustomerOrdersServer(context.supabase, context.userId, data);
  });

export const adminUpdateCustomerProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        email: z.string().email(),
        notes: z.string().max(2000).optional().nullable(),
        manual_tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
        loyalty_override: z.enum(["new", "returning", "frequent", "vip"]).optional().nullable(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { adminUpdateCustomerProfileServer } = await import("./customers.server");
    return adminUpdateCustomerProfileServer(context.supabase, context.userId, data);
  });

export const adminDeleteCustomer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        email: z.string().email().optional().nullable(),
        phone: z.string().trim().min(3).max(40).optional().nullable(),
      })
      .refine((d) => !!(d.email || d.phone), { message: "email or phone required" })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { adminDeleteCustomerServer } = await import("./customers.server");
    return adminDeleteCustomerServer(context.supabase, context.userId, data);
  });
