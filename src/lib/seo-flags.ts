/**
 * Query options for the SEO flag snapshot. Long stale time — the flag changes
 * rarely and every route loader reads it, so this must not add latency.
 */
import { queryOptions } from "@tanstack/react-query";
import { getSeoFlags, type SeoFlags } from "./seo-flags.functions";

export const seoFlagsOpts = queryOptions<SeoFlags>({
  queryKey: ["seo-flags"],
  queryFn: () => getSeoFlags(),
  staleTime: 5 * 60_000,
  gcTime: 30 * 60_000,
});
