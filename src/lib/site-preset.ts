/**
 * Layout preset definitions (grid density, card style variations).
 *
 * Shared TypeScript module.
 */
import { useQuery } from "@tanstack/react-query";
import { settingsQueryOptions } from "@/lib/settings";
import type { LayoutPreset } from "@/lib/settings";

/**
 * Returns the currently active storefront layout preset from admin settings.
 * Defaults to "modern" (performance-optimised) while settings load.
 * Users can toggle back to "classic" from /admin/settings → Layout at any time.
 */
export function useSitePreset(): LayoutPreset {
  const q = useQuery(settingsQueryOptions);
  return q.data?.layout?.site_preset ?? "modern";
}
