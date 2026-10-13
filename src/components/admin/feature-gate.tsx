/**
 * Admin feature gate — renders children only when a feature flag is ON,
 * otherwise shows a consistent "module disabled" notice with a deep link to
 * the Feature Flags console so an admin can re-enable it in one click.
 *
 * The client hook fails OPEN (flag missing / still loading => enabled), so a
 * network hiccup never locks staff out of a working admin module. Any action
 * with real side effects is additionally gated server-side via `isFlagOn`.
 */
import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Flag } from "lucide-react";
import { useFeatureFlag } from "@/hooks/use-feature-flag";

export function AdminFeatureGate({
  flag,
  title,
  children,
}: {
  flag: string;
  /** Human label of the module, e.g. "Security console". */
  title: string;
  children: ReactNode;
}) {
  const { enabled } = useFeatureFlag(flag);
  if (enabled) return <>{children}</>;
  return <AdminModuleDisabled flag={flag} title={title} />;
}

export function AdminModuleDisabled({ flag, title }: { flag: string; title: string }) {
  return (
    <div className="border border-border bg-white p-8">
      <div className="flex items-start gap-3">
        <Flag size={18} className="mt-0.5 shrink-0" />
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-[0.15em]">{title} is disabled</h2>
          <p className="mt-2 max-w-prose text-sm text-muted-foreground">
            This module is turned off by the{" "}
            <span className="font-mono text-foreground">{flag}</span> feature flag. No data was
            removed — enabling the flag restores the module exactly as it was.
          </p>
          <Link
            to="/admin/features"
            className="mt-5 inline-block bg-foreground px-4 py-2 text-xs uppercase tracking-[0.15em] text-background"
          >
            Open Feature Flags
          </Link>
        </div>
      </div>
    </div>
  );
}
