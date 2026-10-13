/**
 * usePwaSettings — lightweight client hook that fetches live PWA settings
 * (public read via getPwaSettings server fn). Cached in React Query for 5m.
 * If the fetch fails, callers fall back to their default behavior so no
 * existing functionality breaks.
 */
import { useQuery } from "@tanstack/react-query";
import { getPwaSettings } from "@/lib/pwa.functions";

export function usePwaSettings() {
  return useQuery({
    queryKey: ["pwa-settings"],
    queryFn: () => getPwaSettings(),
    staleTime: 5 * 60_000,
    gcTime: 30 * 60_000,
    retry: 1,
  });
}
