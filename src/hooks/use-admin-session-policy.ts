/**
 * Enforces the admin portal session policy (Remember me / trusted device /
 * idle + absolute expiry) on every mounted admin surface, and keeps the
 * activity timestamp fresh.
 *
 * Server-side RBAC, RLS and audit logging remain the source of truth; this
 * hook only decides when the *client* must re-authenticate.
 */
import { useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { clearAdminSession, evaluateAdminSession, touchAdminSession } from "@/lib/admin-session";

export function useAdminSessionPolicy() {
  useEffect(() => {
    let disposed = false;

    async function enforce() {
      const verdict = evaluateAdminSession();
      if (verdict.ok || disposed) return;
      clearAdminSession();
      await supabase.auth.signOut();
      if (typeof window !== "undefined") {
        window.location.replace("/admin/login");
      }
    }

    void enforce();
    touchAdminSession();

    const interval = window.setInterval(() => {
      void enforce();
    }, 60_000);

    const onActivity = () => touchAdminSession();
    window.addEventListener("pointerdown", onActivity, { passive: true });
    window.addEventListener("keydown", onActivity);
    window.addEventListener("visibilitychange", onActivity);

    return () => {
      disposed = true;
      window.clearInterval(interval);
      window.removeEventListener("pointerdown", onActivity);
      window.removeEventListener("keydown", onActivity);
      window.removeEventListener("visibilitychange", onActivity);
    };
  }, []);
}
