/**
 * Reviews section shown on product pages: star rating, count, list of reviews, write-review link.
 *
 * UI component. Import it from anywhere with:
 *   import { ... } from "@/components/product-reviews";
 */
import { Fragment, useEffect, useId, useMemo, useState } from "react";
import { useQuery, queryOptions } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Star, ShieldCheck, ThumbsUp } from "lucide-react";
import {
  listProductReviews,
  submitReview,
  getMyReviewForOrderItem,
  updateMyReview,
  markReviewHelpful,
  type PublicReview,
} from "@/lib/reviews.functions";
import { supabase } from "@/integrations/supabase/client";
import { useFeatureFlag } from "@/hooks/use-feature-flag";

const reviewsOpts = (productId: string) =>
  queryOptions({
    queryKey: ["product-reviews", productId],
    queryFn: () => listProductReviews({ data: { productId } }),
    staleTime: 30_000,
  });

const HELPFUL_KEY = "elenorm.review-helpful.v1";
function getHelpfulVotes(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    return new Set(JSON.parse(localStorage.getItem(HELPFUL_KEY) || "[]"));
  } catch {
    return new Set();
  }
}
function saveHelpfulVote(id: string) {
  if (typeof window === "undefined") return;
  const s = getHelpfulVotes();
  s.add(id);
  localStorage.setItem(HELPFUL_KEY, JSON.stringify([...s]));
}

export function StarRow({ rating }: { rating: number }) {
  return (
    <span className="flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          size={14}
          className={n <= rating ? "fill-foreground text-foreground" : "text-muted-foreground/60"}
        />
      ))}
    </span>
  );
}

type SortKey = "newest" | "highest" | "lowest" | "helpful";

export function ProductReviews({
  productId,
  reviewOrderId,
  initialData,
}: {
  productId: string;
  reviewOrderId?: string;
  initialData?: Awaited<ReturnType<typeof listProductReviews>>;
}) {
  const reviewsQ = useQuery({
    ...reviewsOpts(productId),
    initialData,
  });
  const [formOpen, setFormOpen] = useState(false);
  const submissionEnabled = useFeatureFlag("review_submission").enabled;
  const [sort, setSort] = useState<SortKey>("newest");
  const [ratingFilter, setRatingFilter] = useState<0 | 1 | 2 | 3 | 4 | 5>(0);
  const [withPhotos, setWithPhotos] = useState(false);
  const [helpfulVotes, setHelpfulVotes] = useState<Set<string>>(new Set());

  useEffect(() => setHelpfulVotes(getHelpfulVotes()), []);

  // Auto-open the form on deep link ?review=<orderId>
  useEffect(() => {
    if (reviewOrderId) {
      setFormOpen(true);
      const el = document.getElementById("reviews");
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [reviewOrderId]);

  const data = reviewsQ.data;
  const filtered = useMemo(() => {
    if (!data) return [] as PublicReview[];
    let rows = data.reviews.slice();
    if (ratingFilter > 0) rows = rows.filter((r) => r.rating === ratingFilter);
    if (withPhotos) rows = rows.filter((r) => (r.images ?? []).length > 0);
    // pinned always first
    const pinned = rows.filter((r) => r.pinned);
    const rest = rows.filter((r) => !r.pinned);
    const sortFn = (a: PublicReview, b: PublicReview) => {
      if (sort === "newest")
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      if (sort === "highest") return b.rating - a.rating;
      if (sort === "lowest") return a.rating - b.rating;
      return (b.helpful_count ?? 0) - (a.helpful_count ?? 0);
    };
    return [...pinned.sort(sortFn), ...rest.sort(sortFn)];
  }, [data, sort, ratingFilter, withPhotos]);

  const markHelpful = useServerFn(markReviewHelpful);
  async function onHelpful(id: string) {
    if (helpfulVotes.has(id)) return;
    saveHelpfulVote(id);
    setHelpfulVotes(new Set([...helpfulVotes, id]));
    try {
      await markHelpful({ data: { reviewId: id } });
      reviewsQ.refetch();
    } catch {
      // silent; vote already saved locally to avoid re-submits
    }
  }

  return (
    <section id="reviews" className="mt-20 border-t border-border pt-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-lg uppercase tracking-[0.2em]">Customer Reviews</h2>
          {data && data.count > 0 ? (
            <div className="mt-3 flex items-center gap-3">
              <StarRow rating={Math.round(data.average)} />
              <p className="text-sm">
                {data.average.toFixed(1)} out of 5 · {data.count} review
                {data.count === 1 ? "" : "s"}
              </p>
            </div>
          ) : (
            <p className="mt-3 text-sm text-muted-foreground">
              No reviews yet. Be the first to review this product.
            </p>
          )}
        </div>
        {submissionEnabled && (
          <button onClick={() => setFormOpen((v) => !v)} className="btn-elenorm">
            {formOpen ? "Cancel" : "Write a review"}
          </button>
        )}
      </div>

      {data && data.count > 0 && (
        <div className="mt-6 grid gap-4 border border-border bg-muted p-4 sm:grid-cols-[auto_1fr] sm:gap-8 sm:p-6">
          <div className="text-center sm:text-left">
            <p className="text-4xl font-medium">{data.average.toFixed(1)}</p>
            <StarRow rating={Math.round(data.average)} />
            <p className="mt-1 text-xs text-muted-foreground">
              Based on {data.count} review{data.count === 1 ? "" : "s"}
            </p>
          </div>
          <div className="space-y-1.5">
            {([5, 4, 3, 2, 1] as const).map((n) => {
              const c = data.breakdown[n] ?? 0;
              const pct = data.count ? Math.round((c / data.count) * 100) : 0;
              return (
                <button
                  key={n}
                  type="button"
                  onClick={() => setRatingFilter(ratingFilter === n ? 0 : n)}
                  className={`flex w-full items-center gap-3 text-xs ${ratingFilter === n ? "font-medium" : ""}`}
                  aria-pressed={ratingFilter === n}
                >
                  <span className="w-8 shrink-0 tabular-nums text-muted-foreground">{n} ★</span>
                  <div className="h-2 flex-1 bg-border">
                    <div
                      className="h-full bg-foreground transition-[width] duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <span className="w-16 shrink-0 whitespace-nowrap text-right tabular-nums text-muted-foreground">
                    {pct}% ({c})
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {formOpen && (
        <ReviewForm
          productId={productId}
          reviewOrderId={reviewOrderId}
          onDone={() => {
            setFormOpen(false);
            reviewsQ.refetch();
          }}
        />
      )}

      {data && data.count > 0 && (
        <div className="mt-8 flex flex-wrap items-center gap-3">
          <label className="text-xs uppercase tracking-[0.15em] text-muted-foreground">
            Sort
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as SortKey)}
              className="ml-2 border border-border bg-card px-2 py-1 text-xs focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
            >
              <option value="newest">Newest</option>
              <option value="highest">Highest rated</option>
              <option value="lowest">Lowest rated</option>
              <option value="helpful">Most helpful</option>
            </select>
          </label>
          {ratingFilter > 0 && (
            <button
              onClick={() => setRatingFilter(0)}
              className="border border-border px-2 py-1 text-xs uppercase tracking-[0.15em] hover:bg-muted"
            >
              {ratingFilter}★ only ×
            </button>
          )}
          <button
            onClick={() => setWithPhotos((v) => !v)}
            aria-pressed={withPhotos}
            className={`border px-2 py-1 text-xs uppercase tracking-[0.15em] ${withPhotos ? "border-foreground bg-foreground text-background" : "border-border hover:bg-muted"}`}
          >
            With photos
          </button>
        </div>
      )}

      {data && data.count > 0 && filtered.length === 0 && (
        <p className="mt-10 border-t border-border py-8 text-center text-sm text-muted-foreground">
          No reviews match this filter.
        </p>
      )}

      {filtered.length > 0 && (
        <div className="mt-6 divide-y divide-border border-t border-border">
          {filtered.map((r) => {
            const voted = helpfulVotes.has(r.id);
            return (
              <article key={r.id} className="py-6">
                <div className="flex flex-wrap items-center gap-3">
                  <StarRow rating={r.rating} />
                  <p className="text-sm font-medium">{r.customer_name}</p>
                  {r.source && r.source !== "customer" && (
                    <span className="border border-border px-2 py-0.5 text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                      via {r.source}
                    </span>
                  )}
                  {r.verified && (
                    <span className="inline-flex items-center gap-1 text-[10px] uppercase tracking-[0.15em] text-emerald-700">
                      <ShieldCheck size={12} /> Verified buyer
                    </span>
                  )}
                  {r.pinned && (
                    <span className="border border-border px-2 py-0.5 text-[10px] uppercase tracking-[0.15em]">
                      Pinned
                    </span>
                  )}
                  <span className="text-xs text-muted-foreground">
                    {new Date(r.created_at).toLocaleDateString()}
                  </span>
                </div>
                <p className="mt-3 whitespace-pre-line text-sm leading-relaxed">{r.body}</p>
                {r.images && r.images.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {r.images.map((src, i) => (
                      <a
                        key={src}
                        href={src}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block h-20 w-20 border border-border"
                      >
                        <img
                          src={src}
                          alt={`Review photo ${i + 1}`}
                          loading="lazy"
                          decoding="async"
                          width={80}
                          height={80}
                          className="h-full w-full object-cover"
                        />
                      </a>
                    ))}
                  </div>
                )}
                {r.admin_reply && (
                  <div className="mt-4 border-l-2 border-foreground bg-muted px-4 py-3">
                    <p className="text-[10px] font-medium uppercase tracking-[0.2em]">
                      Response from ELENORM
                    </p>
                    <p className="mt-1 whitespace-pre-line text-sm">{r.admin_reply}</p>
                  </div>
                )}
                <div className="mt-3">
                  <button
                    type="button"
                    onClick={() => onHelpful(r.id)}
                    disabled={voted}
                    className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground disabled:opacity-70"
                    aria-label={voted ? "Marked helpful" : "Mark this review helpful"}
                  >
                    <ThumbsUp size={12} />
                    {voted ? "Marked helpful" : "Helpful"}
                    {r.helpful_count > 0 && (
                      <span className="tabular-nums">({r.helpful_count})</span>
                    )}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

function ReviewForm({
  productId,
  reviewOrderId,
  onDone,
}: {
  productId: string;
  reviewOrderId?: string;
  onDone: () => void;
}) {
  const submit = useServerFn(submitReview);
  const loadMine = useServerFn(getMyReviewForOrderItem);
  const updateMine = useServerFn(updateMyReview);

  const [signedIn, setSignedIn] = useState(false);
  const [signedInEmail, setSignedInEmail] = useState<string | null>(null);
  const [checkedSession, setCheckedSession] = useState(false);
  const [existingReviewId, setExistingReviewId] = useState<string | null>(null);
  const [existingStatus, setExistingStatus] = useState<string | null>(null);
  const [existingOrderNumber, setExistingOrderNumber] = useState<string | null>(null);

  // Guest fields
  const [orderRef, setOrderRef] = useState("");
  const [contact, setContact] = useState("");
  // Shared
  const ratingGroupId = useId();
  const [name, setName] = useState("");
  const [rating, setRating] = useState(5);
  const [body, setBody] = useState("");
  const [images, setImages] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      const session = data.session;
      setSignedIn(!!session);
      setSignedInEmail(session?.user?.email ?? null);
      if (session?.user) {
        const meta = (session.user.user_metadata ?? {}) as any;
        setName(
          (prev) =>
            prev || meta.full_name || meta.name || (session.user.email?.split("@")[0] ?? ""),
        );
      }
      setCheckedSession(true);
    });
  }, []);

  // Signed-in deep-link: pre-load existing pending review (if any) + order number
  useEffect(() => {
    if (!signedIn || !reviewOrderId) return;
    (async () => {
      try {
        const row = await loadMine({ data: { orderId: reviewOrderId, productId } });
        if (row) {
          setExistingReviewId(row.id);
          setExistingStatus(row.status);
          setRating(row.rating);
          setBody(row.body);
          setImages((row.images ?? []) as string[]);
          if (row.customer_name) setName(row.customer_name);
        }
      } catch {
        // ignore — user might not own this order
      }
      // Fetch order number for the badge
      try {
        const { data } = await supabase
          .from("orders")
          .select("order_number")
          .eq("id", reviewOrderId)
          .maybeSingle();
        if (data?.order_number) setExistingOrderNumber(data.order_number);
      } catch {
        /* ignore */
      }
    })();
  }, [signedIn, reviewOrderId, productId, loadMine]);

  async function handleFiles(files: FileList | null) {
    if (!files) return;
    if (images.length + files.length > 4) {
      toast.error("Maximum 4 photos");
      return;
    }
    setUploading(true);
    try {
      const { data: userData } = await supabase.auth.getUser();
      const uid = userData?.user?.id;
      if (!uid) throw new Error("Sign in required to upload photos");
      const urls: string[] = [];
      for (const file of Array.from(files)) {
        if (file.size > 5 * 1024 * 1024) throw new Error(`${file.name} exceeds 5MB`);
        if (!/^image\/(jpeg|png|webp)$/.test(file.type))
          throw new Error(`${file.name}: JPG/PNG/WebP only`);
        // Route through the centralized R2 uploader. The public URL is the
        // Cloudflare custom domain (assets.elenormbd.shop/...).
        const { uploadToR2WithProgress } = await import("@/lib/storage-upload");
        const { publicUrl } = await uploadToR2WithProgress({
          file,
          name: file.name,
          presign: {
            mode: "user-review",
            filename: file.name,
            contentType: file.type,
          },
        });
        if (publicUrl) urls.push(publicUrl);
      }
      setImages((prev) => [...prev, ...urls]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (existingReviewId && existingStatus === "pending") {
        await updateMine({
          data: { id: existingReviewId, rating, body: body.trim(), images },
        });
        toast.success("Review updated — still pending approval.");
      } else if (signedIn && reviewOrderId) {
        await submit({
          data: {
            productId,
            orderId: reviewOrderId,
            customerName: name.trim(),
            rating,
            body: body.trim(),
            images,
          },
        });
        toast.success("Thanks! Your review is pending approval.");
      } else {
        await submit({
          data: {
            productId,
            orderRef: orderRef.trim(),
            customerContact: contact.trim(),
            customerName: name.trim(),
            rating,
            body: body.trim(),
            images,
          },
        });
        toast.success("Thanks! Your review is pending approval.");
      }
      onDone();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  }

  if (!checkedSession) {
    return (
      <div className="mt-8 border border-border bg-card p-5 text-sm text-muted-foreground">
        Loading…
      </div>
    );
  }

  const useFastPath = signedIn && !!reviewOrderId;

  return (
    <form
      data-clarity-mask="true"
      onSubmit={onSubmit}
      className="mt-8 grid gap-4 border border-border bg-card p-5 md:grid-cols-2"
    >
      {useFastPath ? (
        <div className="md:col-span-2 flex flex-wrap items-center gap-3 bg-muted px-3 py-2">
          <ShieldCheck size={14} className="text-emerald-700" />
          <p className="text-xs">
            {existingReviewId && existingStatus === "pending"
              ? "Editing your pending review"
              : "Reviewing your order"}
            {existingOrderNumber && (
              <span className="ml-1 font-mono text-muted-foreground">#{existingOrderNumber}</span>
            )}
            <span className="ml-2 text-muted-foreground">as {signedInEmail}</span>
          </p>
        </div>
      ) : (
        <>
          <p className="md:col-span-2 text-xs text-muted-foreground">
            Reviews require a delivered order. Enter the order number from your confirmation email
            or the Track Order page, plus the email or phone used at checkout.
          </p>
          <label className="block">
            <span className="text-xs uppercase tracking-[0.15em]">Order number</span>
            <input
              required
              value={orderRef}
              onChange={(e) => setOrderRef(e.target.value)}
              placeholder="e.g. ORD-1234"
              className="mt-2 w-full border border-border bg-card px-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
            />
          </label>
          <label className="block">
            <span className="text-xs uppercase tracking-[0.15em]">Email or phone from order</span>
            <input
              required
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              className="mt-2 w-full border border-border bg-card px-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
            />
          </label>
        </>
      )}

      <label className="block">
        <span className="text-xs uppercase tracking-[0.15em]">Display name</span>
        <input
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="mt-2 w-full border border-border bg-card px-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
        />
      </label>
      <div>
        <span className="text-xs uppercase tracking-[0.15em]">Rating</span>
        <div className="mt-2 flex items-center gap-3">
          <div className="uiverse-star-rating" role="radiogroup" aria-label="Rating">
            {[
              { n: 5, title: "Excellent!" },
              { n: 4, title: "Great!" },
              { n: 3, title: "Good" },
              { n: 2, title: "Okay" },
              { n: 1, title: "Bad" },
            ].map(({ n, title }) => {
              const inputId = `${ratingGroupId}-star-${n}`;
              return (
                <Fragment key={n}>
                  <input
                    type="radio"
                    id={inputId}
                    name={`${ratingGroupId}-rate`}
                    data-star={n}
                    value={n}
                    checked={rating === n}
                    onChange={() => setRating(n)}
                    aria-label={`${n} star${n === 1 ? "" : "s"} (${title})`}
                  />
                  <label htmlFor={inputId} data-star={n} title={title}>
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      height="1em"
                      viewBox="0 0 576 512"
                      aria-hidden="true"
                    >
                      <path d="M316.9 18C311.6 7 300.4 0 288.1 0s-23.4 7-28.8 18L195 150.3 51.4 171.5c-12 1.8-22 10.2-25.7 21.7s-.7 24.2 7.9 32.7L137.8 329 113.2 474.7c-2 12 3 24.2 12.9 31.3s23 8 33.8 2.3l128.3-68.5 128.3 68.5c10.8 5.7 23.9 4.9 33.8-2.3s14.9-19.3 12.9-31.3L438.5 329 542.7 225.9c8.6-8.5 11.7-21.2 7.9-32.7s-13.7-19.9-25.7-21.7L381.2 150.3 316.9 18z" />
                    </svg>
                  </label>
                </Fragment>
              );
            })}
          </div>
          <span className="text-xs text-muted-foreground">
            {rating === 5
              ? "Excellent!"
              : rating === 4
                ? "Great!"
                : rating === 3
                  ? "Good"
                  : rating === 2
                    ? "Okay"
                    : "Bad"}
          </span>
        </div>
      </div>
      <label className="block md:col-span-2">
        <span className="text-xs uppercase tracking-[0.15em]">Your review</span>
        <textarea
          required
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={5}
          minLength={4}
          maxLength={2000}
          className="mt-2 w-full border border-border bg-card px-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
        />
      </label>
      <div className="md:col-span-2">
        <span className="text-xs uppercase tracking-[0.15em]">Photos (optional, max 4)</span>
        <div className="mt-2 flex flex-wrap gap-2">
          {images.map((url, i) => (
            <div key={url} className="relative h-16 w-16 border border-border">
              <img
                src={url}
                alt=""
                decoding="async"
                loading="lazy"
                width={64}
                height={64}
                className="h-full w-full object-cover"
              />
              <button
                type="button"
                onClick={() => setImages((prev) => prev.filter((_, idx) => idx !== i))}
                className="absolute -right-1 -top-1 bg-foreground px-1 text-[10px] text-background"
                aria-label="Remove"
              >
                ×
              </button>
            </div>
          ))}
          {images.length < 4 && (
            <label className="flex h-16 w-16 cursor-pointer items-center justify-center border border-dashed border-border text-xs text-muted-foreground hover:border-foreground">
              {uploading ? "…" : "+"}
              <input
                type="file"
                multiple
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => handleFiles(e.target.files)}
              />
            </label>
          )}
        </div>
      </div>
      <div className="md:col-span-2 flex justify-end">
        <button
          type="submit"
          disabled={busy || uploading}
          className="btn-elenorm disabled:opacity-50"
        >
          {busy
            ? "Submitting…"
            : existingReviewId && existingStatus === "pending"
              ? "Update review"
              : "Submit review"}
        </button>
      </div>
    </form>
  );
}

export default ProductReviews;
