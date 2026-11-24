/**
 * Reads theme settings (colors, fonts) from site_settings and writes them as CSS variables at runtime.
 *
 * UI component. Import it from anywhere with:
 *   import { ... } from "@/components/theme-applier";
 */
import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import { settingsQueryOptions } from "@/lib/settings";
import { setCurrencySymbol } from "@/lib/format";
import { applyAppearanceTheme } from "@/lib/appearance/engine";

/**
 * Applies the active appearance to <html> via `data-theme`, using the shared
 * appearance engine so static presets (classic, soft) and any registry-driven
 * preset behave identically. Storefront and admin select independently.
 *
 * The active override stylesheet (#elenorm-appearance-overrides) is SSR-rendered
 * inside <head> by RootShell; this component syncs updates on navigation or edits.
 *
 * It also publishes the admin-configured currency symbol to the money
 * formatter so Settings → Store & Invoicing drives every price label.
 */
export function ThemeApplier() {
  const { data } = useQuery(settingsQueryOptions);
  const layout = data?.layout;
  const symbol = data?.store?.currency_symbol;
  const path = useRouterState({ select: (s) => s.location.pathname });
  const isAdmin = path.startsWith("/admin");

  useEffect(() => {
    if (!layout) return;
    const active = (isAdmin ? layout.admin_theme : layout.theme) ?? "classic";
    const overrides = isAdmin ? layout.admin_appearance_overrides : layout.appearance_overrides;
    applyAppearanceTheme(active, overrides, {
      storageKey: isAdmin ? "elenorm_admin_theme" : "elenorm_theme",
    });
  }, [
    isAdmin,
    layout?.theme,
    layout?.admin_theme,
    // Serialised so a token tweak re-applies without a reload.
    JSON.stringify(isAdmin ? layout?.admin_appearance_overrides : layout?.appearance_overrides),
  ]);

  useEffect(() => {
    setCurrencySymbol(symbol);
  }, [symbol]);

  return null;
}
