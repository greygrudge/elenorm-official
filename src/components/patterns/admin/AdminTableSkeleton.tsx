/**
 * Skeleton rows for admin tables and card lists.
 * Renders neutral shimmer blocks that respect the 0px-radius design system.
 */
export type AdminTableSkeletonProps = {
  rows?: number;
  columns?: number;
  className?: string;
};

export function AdminTableSkeleton({ rows = 5, columns = 4, className }: AdminTableSkeletonProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Loading"
      className={`w-full ${className ?? ""}`}
    >
      <div className="flex flex-col divide-y divide-border border border-border">
        {Array.from({ length: rows }).map((_, r) => (
          <div
            key={r}
            className="grid gap-3 p-3"
            style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
          >
            {Array.from({ length: columns }).map((_, c) => (
              <div
                key={c}
                className="h-4 animate-pulse bg-muted"
                style={{ width: `${60 + ((r + c) % 4) * 10}%` }}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
