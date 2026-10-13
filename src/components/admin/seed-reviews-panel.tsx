/**
 * Admin panel: generate 8-10 starter reviews for a product.
 *
 * Usage:
 *   <SeedReviewsPanel productId={id} disabled={!canWriteReviews} />
 */
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AdminSection } from "@/components/patterns/admin";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  adminGenerateProductReviews,
  adminRemoveGeneratedReviews,
  adminCountGeneratedReviews,
} from "@/lib/review-seed.functions";

export function SeedReviewsPanel({
  productId,
  disabled,
}: {
  productId: string;
  disabled?: boolean;
}) {
  const generate = useServerFn(adminGenerateProductReviews);
  const remove = useServerFn(adminRemoveGeneratedReviews);
  const countFn = useServerFn(adminCountGeneratedReviews);

  const [count, setCount] = useState(8);
  const [minRating, setMinRating] = useState(4);
  const [autoApprove, setAutoApprove] = useState(true);
  const [busy, setBusy] = useState(false);
  const [stats, setStats] = useState<{ generated: number; total: number } | null>(null);

  const refresh = () => {
    countFn({ data: { productId } })
      .then(setStats)
      .catch(() => setStats(null));
  };

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productId]);

  const run = async () => {
    setBusy(true);
    try {
      const r = await generate({ data: { productId, count, minRating, autoApprove } });
      toast.success(
        `${r.inserted} review${r.inserted === 1 ? "" : "s"} added${
          r.approved ? " and published" : " as pending"
        }.`,
      );
      refresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const clear = async () => {
    setBusy(true);
    try {
      const r = await remove({ data: { productId } });
      toast.success(`${r.deleted} generated review${r.deleted === 1 ? "" : "s"} removed.`);
      refresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminSection
      title="Starter reviews"
      description="Add 8-10 opening reviews to a new product. They are tagged as generated, appear on the storefront once published, and can be removed in one click."
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <Label htmlFor="seed-count" className="text-xs uppercase tracking-wider">
            How many
          </Label>
          <select
            id="seed-count"
            value={count}
            onChange={(e) => setCount(Number(e.target.value))}
            className="mt-1 h-10 w-full border border-input bg-background px-3 text-sm"
          >
            {[8, 9, 10].map((n) => (
              <option key={n} value={n}>
                {n} reviews
              </option>
            ))}
          </select>
        </div>
        <div>
          <Label htmlFor="seed-rating" className="text-xs uppercase tracking-wider">
            Lowest rating
          </Label>
          <select
            id="seed-rating"
            value={minRating}
            onChange={(e) => setMinRating(Number(e.target.value))}
            className="mt-1 h-10 w-full border border-input bg-background px-3 text-sm"
          >
            {[3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {n} stars and up
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-end">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={autoApprove}
              onChange={(e) => setAutoApprove(e.target.checked)}
              className="h-4 w-4 border-input"
            />
            Publish immediately
          </label>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button type="button" onClick={run} disabled={busy || disabled}>
          {busy ? "Working…" : "Generate reviews"}
        </Button>
        {(stats?.generated ?? 0) > 0 && (
          <Button type="button" variant="outline" onClick={clear} disabled={busy || disabled}>
            Remove generated ({stats?.generated})
          </Button>
        )}
        {stats && (
          <p className="text-xs text-muted-foreground">
            {stats.total} review{stats.total === 1 ? "" : "s"} on this product · {stats.generated}{" "}
            generated
          </p>
        )}
      </div>
      {disabled && (
        <p className="mt-3 text-xs text-muted-foreground">
          You do not have permission to manage reviews.
        </p>
      )}
    </AdminSection>
  );
}
