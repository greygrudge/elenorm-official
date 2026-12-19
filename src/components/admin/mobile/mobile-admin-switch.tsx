/**
 * Inline switch that lets a staff member turn the Mobile Admin Experience v2
 * on or off for the device they're using, straight from the desktop Orders /
 * Products pages — no trip to Site Settings required.
 *
 * Presentation-only: it writes the per-device localStorage override read by
 * `useMobileAdminActive()`. Data, permissions and the global feature flag are
 * untouched, so it works on phones and desktop browsers alike.
 */
import { Smartphone } from "lucide-react";
import { useMobileAdminActive, writeMobileOverride } from "@/hooks/use-mobile-admin";

export function MobileAdminSwitch({ label = "Mobile admin v2" }: { label?: string }) {
  const { active, resolving, override } = useMobileAdminActive();
  if (resolving) return null;

  return (
    <button
      type="button"
      role="switch"
      aria-checked={active}
      aria-label={`${label}: ${active ? "on" : "off"}`}
      title={
        override === "auto"
          ? "Enable the mobile admin layout on this device"
          : "Per-device override active — click to switch"
      }
      onClick={() => writeMobileOverride(active ? "desktop" : "mobile")}
      className={`inline-flex md:hidden min-h-11 items-center gap-2 border px-3 text-[11px] uppercase tracking-[0.18em] ${
        active
          ? "border-foreground bg-foreground text-background"
          : "border-border bg-background text-muted-foreground hover:text-foreground"
      }`}
    >
      <Smartphone size={15} />
      <span>{label}</span>
      <span className="font-semibold">{active ? "On" : "Off"}</span>
    </button>
  );
}
