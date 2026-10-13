/**
 * Version pill for the admin top bar — shows the current platform release and
 * a dot badge when the latest entry hasn't been viewed on this device yet.
 *
 * UI component.
 */
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { adminLatestVersion } from "@/lib/version-log.functions";
import { getVersionSeen } from "@/lib/version-seen";

export function AdminVersionPill({ className }: { className?: string }) {
  const latest = useServerFn(adminLatestVersion);
  const { data } = useQuery({
    queryKey: ["admin-latest-version"],
    queryFn: () => latest(),
    staleTime: 5 * 60_000,
    retry: 0,
  });

  if (!data?.version) return null;
  const unseen = getVersionSeen() !== data.version;

  return (
    <Link
      to="/admin/system/changelog"
      title={`${data.version} — ${data.title ?? "What's new"}`}
      aria-label={`Version log — current release ${data.version}`}
      className={`relative inline-flex items-center gap-1.5 border border-border bg-neutral-50 px-2 py-1 text-[10px] uppercase tracking-[0.15em] text-muted-foreground transition-colors hover:border-foreground hover:text-foreground ${className ?? ""}`}
    >
      {data.version}
      {unseen && (
        <span
          aria-hidden="true"
          className="absolute -right-1 -top-1 h-2 w-2 bg-foreground"
          title="New updates"
        />
      )}
    </Link>
  );
}
