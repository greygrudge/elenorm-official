/**
 * Client hook that decides whether the Mobile Admin Experience v2 should take
 * over the current screen.
 *
 * Resolution order:
 *   1. `admin_mobile_experience_v2` feature flag (seeded OFF) — hard gate.
 *   2. Admin setting `layout_mode`: force_mobile / force_desktop / auto.
 *   3. Viewport: phones always, tablets only when `include_tablet` is on.
 *   4. Per-device escape hatch stored in localStorage so a staff member can
 *      jump back to the desktop layout for one session without touching config.
 */
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useFeatureFlags } from "@/hooks/use-feature-flag";
import { getAdminMobileSettings } from "@/lib/admin-mobile.functions";
import { DEFAULT_ADMIN_MOBILE, type AdminMobileSettings } from "@/lib/settings";

const OVERRIDE_KEY = "elenorm.admin.mobile.override";
const FLAG = "admin_mobile_experience_v2";

export type MobileOverride = "auto" | "mobile" | "desktop";

export function readMobileOverride(): MobileOverride {
  if (typeof window === "undefined") return "auto";
  const v = window.localStorage.getItem(OVERRIDE_KEY);
  return v === "mobile" || v === "desktop" ? v : "auto";
}

export function writeMobileOverride(v: MobileOverride) {
  if (typeof window === "undefined") return;
  if (v === "auto") window.localStorage.removeItem(OVERRIDE_KEY);
  else window.localStorage.setItem(OVERRIDE_KEY, v);
  window.dispatchEvent(new Event("elenorm:admin-mobile-override"));
}

export function useAdminMobileConfig(): { config: AdminMobileSettings; loading: boolean } {
  const fetcher = useServerFn(getAdminMobileSettings);
  const q = useQuery({
    queryKey: ["admin-mobile-settings"],
    queryFn: () => fetcher(),
    staleTime: 5 * 60_000,
    retry: 1,
  });
  return { config: q.data ?? DEFAULT_ADMIN_MOBILE, loading: q.isPending };
}

/** True when the mobile admin UI should render instead of the desktop one. */
export function useMobileAdminActive(): {
  active: boolean;
  resolving: boolean;
  config: AdminMobileSettings;
  flagEnabled: boolean;
  override: MobileOverride;
  setOverride: (v: MobileOverride) => void;
} {
  const flags = useFeatureFlags();
  // Explicit opt-in: the flag row is seeded disabled, and a *missing* row must
  // NOT switch the layout, so this gate is fail-closed (unlike useFeatureFlag).
  const row = flags.data?.find((f) => f.key === FLAG);
  let flagEnabled = !!row && row.enabled && !row.archived;
  if (flagEnabled && row?.enable_at && Date.now() < new Date(row.enable_at).getTime())
    flagEnabled = false;
  if (flagEnabled && row?.disable_at && Date.now() >= new Date(row.disable_at).getTime())
    flagEnabled = false;

  const { config, loading } = useAdminMobileConfig();
  const [width, setWidth] = useState<number | null>(null);
  const [override, setOverrideState] = useState<MobileOverride>("auto");

  useEffect(() => {
    const sync = () => setWidth(window.innerWidth);
    sync();
    setOverrideState(readMobileOverride());
    const onOverride = () => setOverrideState(readMobileOverride());
    window.addEventListener("resize", sync);
    window.addEventListener("elenorm:admin-mobile-override", onOverride);
    return () => {
      window.removeEventListener("resize", sync);
      window.removeEventListener("elenorm:admin-mobile-override", onOverride);
    };
  }, []);

  const resolving = flags.isPending || loading || width === null;
  let active = false;
  if (!resolving) {
    // An explicit per-device opt-in (the in-page switch on Orders/Products)
    // wins over the global flag: staff can try or leave the layout on any
    // device at any time without a config change. Everything else still
    // requires the flag.
    if (override === "mobile") active = true;
    else if (override === "desktop") active = false;
    else if (flagEnabled) {
      if (config.layout_mode === "force_mobile") active = true;
      else if (config.layout_mode === "force_desktop") active = false;
      else active = (width as number) < (config.include_tablet ? 1024 : 768);
    }
  }

  return {
    active,
    resolving,
    config,
    flagEnabled,
    override,
    setOverride: (v) => writeMobileOverride(v),
  };
}
