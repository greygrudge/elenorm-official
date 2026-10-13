/**
 * Audit helper for staff/role management actions.
 *
 * Server-only module (never imported by the browser).
 */
import { logAdminActivity } from "./admin-log.server";

/**
 * Records a staff-management action in the admin activity log.
 * Never throws — an audit failure must not break the privileged operation,
 * but it is logged to the server console for investigation.
 */
export async function auditStaffAction(
  actorUserId: string,
  action: string,
  targetUserId: string | null,
  meta: Record<string, unknown> = {},
) {
  try {
    await logAdminActivity({
      user_id: actorUserId,
      action,
      entity: "user_roles",
      entity_id: targetUserId,
      meta: { target_user_id: targetUserId, ...meta },
    });
  } catch (e) {
    console.error("[staff-audit] failed to record", action, e);
  }
}
