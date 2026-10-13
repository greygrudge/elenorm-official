/**
 * React hook that returns the current staff user's capabilities (which admin areas they can access).
 */
import { createContext, useContext, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { checkMyCapabilities } from "@/lib/authz.functions";

export type StaffRole = "admin" | "owner" | "manager" | "employee" | "viewer";
export type CapValue = "rw" | "r" | "";

export type AdminCaps = {
  role: StaffRole | null;
  isStaff: boolean;
  isAdmin: boolean;
  can: Record<string, CapValue>;
  loading: boolean;
  error: Error | null;
  refetch: () => void;
};

const AdminCapsCtx = createContext<AdminCaps>({
  role: null,
  isStaff: false,
  isAdmin: false,
  can: {},
  loading: true,
  error: null,
  refetch: () => {},
});

/**
 * Reads the caller's staff capabilities. Runs its own react-query request
 * (deduped by the shared `admin-caps` key) so the hook works whether or not the
 * calling component sits inside `AdminCapsProvider` — admin pages render
 * `<AdminShell>` as a child, so they are *outside* the provider tree.
 */
function useCapsQuery(): AdminCaps {
  const fetchCaps = useServerFn(checkMyCapabilities);
  const q = useQuery({
    queryKey: ["admin-caps"],
    queryFn: () => fetchCaps(),
    staleTime: 60_000,
    retry: 1,
  });
  // `loading` reflects the query having no answer yet — success OR error resolves it.
  // isPending stays true until first settlement; error settles it too.
  const loading = q.isPending && !q.isError;
  return {
    role: (q.data?.role as StaffRole | null) ?? null,
    isStaff: !!q.data?.isStaff,
    isAdmin: !!q.data?.isAdmin,
    can: (q.data?.can as Record<string, CapValue>) ?? {},
    loading,
    error: (q.error as Error | null) ?? null,
    refetch: () => {
      q.refetch();
    },
  };
}

export function AdminCapsProvider({ children }: { children: ReactNode }) {
  const value = useCapsQuery();
  return <AdminCapsCtx.Provider value={value}>{children}</AdminCapsCtx.Provider>;
}

export function useAdminCaps() {
  const ctx = useContext(AdminCapsCtx);
  const own = useCapsQuery();
  // Inside the provider both resolve to the same cached data; outside it the
  // context is the inert default, so fall back to the local query.
  return ctx.role || ctx.isStaff || ctx.loading === false ? ctx : own;
}


export function useCan(area: string, mode: "read" | "write" = "read"): boolean {
  const { can } = useAdminCaps();
  const v = can[area] ?? "";
  if (mode === "write") return v === "rw";
  return v === "r" || v === "rw";
}

export function roleLabel(role: StaffRole | null): string {
  switch (role) {
    case "admin":
      return "Admin";
    case "owner":
      return "Owner";
    case "manager":
      return "Manager";
    case "employee":
      return "Employee";
    case "viewer":
      return "Viewer";
    default:
      return "";
  }
}
