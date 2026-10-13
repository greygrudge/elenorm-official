/** Authenticated server function for attaching a manually created courier shipment. */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const schema = z.object({
  orderId: z.string().uuid(),
  courier: z.enum(["pathao", "steadfast", "other"]),
  trackingUrl: z.string().trim().url().max(2000),
  consignmentId: z.string().trim().max(120).nullable().optional(),
  statusLabel: z.string().trim().max(60).nullable().optional(),
  markShipped: z.boolean().default(true),
  notifyCustomer: z.boolean().default(true),
});

export const adminAttachShipment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => schema.parse(data))
  .handler(async ({ data, context }) => {
    const { assertCan } = await import("./authz.server");
    await assertCan(context.supabase, context.userId, "orders", "write");
    const { attachManualShipment } = await import("./manual-shipment.server");
    return attachManualShipment(context.userId, data);
  });
