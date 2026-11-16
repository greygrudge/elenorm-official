/**
 * Layout gate for every /_authenticated/* route. Redirects to /auth if not signed in; on admin.* hostname it also blocks non-staff.
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { isAdminHostname } from "@/lib/admin-host";

const staffCache = new Map<string, { isStaff: boolean; exp: number }>();
const STAFF_TTL_MS = 5 * 60_000; // 5-minute client-side memoization for staff role check

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location }) => {
    const isAdminPath = location.pathname.startsWith("/admin");
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) {
      // Admin surfaces (including the installed admin PWA, scope /admin) go to
      // the dedicated admin portal login; the storefront keeps using /auth.
      if (isAdminPath) {
        // Hard navigation on the client: an in-router redirect here swaps the
        // route tree while React is still hydrating the SSR shell of the
        // originally requested admin URL, which React reports as a hydration
        // mismatch. A full document load renders the login portal cleanly.
        if (typeof window !== "undefined") {
          window.location.replace(`/admin/login?next=${encodeURIComponent(location.pathname)}`);
          // Stop the current match from rendering while the browser navigates.
          await new Promise(() => {});
        }
        throw redirect({ to: "/admin/login", search: { next: location.pathname } });
      }
      throw redirect({ to: "/auth" });
    }


    // Admin portal gate: only staff may pass /admin/* routes or admin.* hostnames.
    const onAdminHost = typeof window !== "undefined" && isAdminHostname(window.location.hostname);
    if (isAdminPath || onAdminHost) {
      const now = Date.now();
      const cachedStaff = staffCache.get(data.user.id);
      let isStaff: boolean;
      if (cachedStaff && cachedStaff.exp > now) {
        isStaff = cachedStaff.isStaff;
      } else {
        const { data: rpcStaff } = await supabase.rpc("is_staff", { _user_id: data.user.id });
        isStaff = !!rpcStaff;
        staffCache.set(data.user.id, { isStaff, exp: now + STAFF_TTL_MS });
      }
      if (!isStaff) {
        if (onAdminHost) {
          await supabase.auth.signOut();
          if (typeof window !== "undefined") {
            window.location.replace("https://elenormbd.shop");
            await new Promise(() => {});
          }
          throw redirect({ to: "/auth" });
        }
        // Signed-in non-staff customer on regular domain attempting to enter /admin/*:
        // Bounce them back to customer storefront.
        throw redirect({ to: "/" });
      }
    }

    return { user: data.user };
  },

  component: () => <Outlet />,
});
