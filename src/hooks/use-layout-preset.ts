import { useQuery } from "@tanstack/react-query";
import { settingsQueryOptions, DEFAULT_SETTINGS, type LayoutPreset } from "@/lib/settings";

/**
 * Read the current layout preset for either "site" or "admin".
 * Presets are stored in `site_settings.layout` and toggled from
 * /admin/settings → Appearance. Additional presets can be added
 * later without changing this hook — just extend the union in
 * `src/lib/settings.ts` and add rendering branches at consumers.
 */
export function useLayoutPreset(surface: "site" | "admin"): LayoutPreset {
  const { data } = useQuery(settingsQueryOptions);
  const layout = data?.layout ?? DEFAULT_SETTINGS.layout;
  return surface === "site" ? layout.site_preset : layout.admin_preset;
}
