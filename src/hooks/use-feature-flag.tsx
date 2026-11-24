/**
 * React hook: reads a feature flag by key and returns whether it's on.
 */
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { listFeatureFlags, type FeatureFlag } from "@/lib/feature-flags.functions";

// Cache flags for 5 min across the app. Storefront reads are anon-safe;
// admin flag toggles invalidate ["feature-flags"] on save.
export function useFeatureFlags() {
  const fetcher = useServerFn(listFeatureFlags);
  return useQuery({
    queryKey: ["feature-flags"],
    queryFn: () => fetcher(),
    staleTime: 5 * 60_000,
    gcTime: 30 * 60_000,
    refetchOnWindowFocus: false,
  });
}

export function useFeatureFlag(key: string): {
  enabled: boolean;
  loading: boolean;
  flag?: FeatureFlag;
} {
  const q = useFeatureFlags();
  const flag = q.data?.find((f) => f.key === key);
  // Default to ENABLED while loading and if the flag doesn't exist yet — prevents
  // a UX regression from a network hiccup or a not-yet-seeded flag.
  // Client-side gate applies the simple checks (kill-switch, archive, schedule window).
  // Rollout% + per-user targeting live server-side via evaluateFeatureFlag.
  let enabled = true;
  if (flag) {
    enabled = flag.enabled && !flag.archived;
    if (enabled && flag.enable_at && Date.now() < new Date(flag.enable_at).getTime())
      enabled = false;
    if (enabled && flag.disable_at && Date.now() >= new Date(flag.disable_at).getTime())
      enabled = false;
  }
  return { enabled, loading: q.isLoading, flag };
}
