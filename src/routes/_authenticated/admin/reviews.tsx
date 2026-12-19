/**
 * Product reviews moderation — grouped per product, with bulk selection.
 * LOCKED reviews_public view — do not touch schema.
 */
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState, useRef } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AdminShell } from "@/components/admin-shell";
import { useFeatureFlag } from "@/hooks/use-feature-flag";
import { AdminModuleDisabled } from "@/components/admin/feature-gate";
import {
  AdminEmptyState,
  AdminTableSkeleton,
  AdminConfirmDialog,
} from "@/components/patterns/admin";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import {
  adminListReviews,
  adminUpdateReview,
  adminDeleteReview,
  adminBulkDeleteReviews,
  adminBulkUpdateReviews,
  adminAddSocialReview,
} from "@/lib/reviews.functions";
import { adminListProducts } from "@/lib/admin.functions";
import {
  Pin,
  Trash2,
  Check,
  X,
  Star,
  Plus,
  MessageSquare,
  ChevronDown,
  ChevronRight,
  Search,
  CheckCircle2,
  Clock,
  ThumbsDown,
} from "lucide-react";

export const Route = createFileRoute("/_authenticated/admin/reviews")({
  head: () => ({
    meta: [{ title: "Reviews — Admin | ELENORM" }, { name: "robots", content: "noindex" }],
  }),
  component: ReviewsAdminPage,
  errorComponent: adminErrorComponent("reviews"),
  notFoundComponent: AdminNotFound,
});

type Row = Awaited<ReturnType<typeof adminListReviews>>[number];
type StatusFilter = "pending" | "approved" | "rejected" | "all";

function ReviewsAdminPage() {
  // Kill-switch for the whole moderation console; the server refuses every
  // review mutation while this flag is off, so the UI must not pretend.
  const moderationEnabled = useFeatureFlag("admin_reviews_moderation").enabled;
  const list = useServerFn(adminListReviews);
  const update = useServerFn(adminUpdateReview);
  const del = useServerFn(adminDeleteReview);
  const bulkDel = useServerFn(adminBulkDeleteReviews);
  const bulkUpd = useServerFn(adminBulkUpdateReviews);

  const [status, setStatus] = useState<StatusFilter>("all");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [replyOpen, setReplyOpen] = useState<string | null>(null);
  const [replyText, setReplyText] = useState("");
  const [socialOpen, setSocialOpen] = useState(false);
  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState<{
    id: string;
    customerName: string;
  } | null>(null);
  const [confirmBulkDeleteOpen, setConfirmBulkDeleteOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Global keyboard shortcuts: '/' to focus search
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.key === "/") {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  function refresh() {
    list({ data: { status } })
      .then((r) => {
        setRows(r as Row[]);
        setSelected(new Set());
      })
      .catch((e) => toast.error(e.message));
  }
  useEffect(refresh, [status]);

  async function act(fn: () => Promise<any>, msg: string) {
    try {
      await fn();
      toast.success(msg);
      refresh();
    } catch (e: any) {
      toast.error(e.message);
    }
  }

  // Summary Metrics
  const metrics = useMemo(() => {
    if (!rows) return { total: 0, pending: 0, approved: 0, rejected: 0, avg: "0.0" };
    const total = rows.length;
    let pending = 0;
    let approved = 0;
    let rejected = 0;
    let ratingSum = 0;
    for (const r of rows as any[]) {
      if (r.status === "pending") pending++;
      else if (r.status === "approved") approved++;
      else if (r.status === "rejected") rejected++;
      ratingSum += r.rating ?? 0;
    }
    return {
      total,
      pending,
      approved,
      rejected,
      avg: total > 0 ? (ratingSum / total).toFixed(1) : "0.0",
    };
  }, [rows]);

  // Group rows by product
  const groups = useMemo(() => {
    if (!rows) return [];
    const q = query.trim().toLowerCase();
    const map = new Map<
      string,
      { productId: string; productName: string; productSlug: string | null; reviews: Row[] }
    >();
    for (const r of rows as any[]) {
      if (
        q &&
        !(
          (r.products?.name ?? "").toLowerCase().includes(q) ||
          (r.customer_name ?? "").toLowerCase().includes(q) ||
          (r.customer_email ?? "").toLowerCase().includes(q) ||
          (r.body ?? "").toLowerCase().includes(q)
        )
      )
        continue;
      const key = r.product_id ?? "unknown";
      const g = map.get(key) ?? {
        productId: key,
        productName: r.products?.name ?? "Unknown product",
        productSlug: r.products?.slug ?? null,
        reviews: [] as Row[],
      };
      (g.reviews as Row[]).push(r);
      map.set(key, g);
    }
    return Array.from(map.values()).sort((a, b) => b.reviews.length - a.reviews.length);
  }, [rows, query]);

  const visibleIds = useMemo(
    () => groups.flatMap((g) => g.reviews.map((r: any) => r.id)),
    [groups],
  );
  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => selected.has(id));

  function toggle(id: string) {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  }
  function toggleGroup(productId: string) {
    const next = new Set(expanded);
    if (next.has(productId)) next.delete(productId);
    else next.add(productId);
    setExpanded(next);
  }
  function selectGroup(reviews: Row[], checked: boolean) {
    const next = new Set(selected);
    for (const r of reviews as any[]) {
      if (checked) next.add(r.id);
      else next.delete(r.id);
    }
    setSelected(next);
  }
  function selectAllVisible(checked: boolean) {
    if (checked) setSelected(new Set(visibleIds));
    else setSelected(new Set());
  }

  async function runBulk(kind: "delete" | "approve" | "reject" | "pending") {
    const ids = Array.from(selected);
    if (ids.length === 0) return;
    if (kind === "delete") {
      setConfirmBulkDeleteOpen(true);
      return;
    }
    const s = kind === "approve" ? "approved" : kind === "reject" ? "rejected" : "pending";
    await act(() => bulkUpd({ data: { ids, status: s } }), `Updated ${ids.length}`);
  }

  async function executeBulkDelete() {
    const ids = Array.from(selected);
    if (ids.length === 0) return;
    setIsDeleting(true);
    try {
      await act(() => bulkDel({ data: { ids } }), `Deleted ${ids.length}`);
      setConfirmBulkDeleteOpen(false);
    } finally {
      setIsDeleting(false);
    }
  }

  async function executeSingleDelete() {
    if (!confirmDeleteTarget) return;
    setIsDeleting(true);
    try {
      await act(() => del({ data: { id: confirmDeleteTarget.id } }), "Deleted review");
      setConfirmDeleteTarget(null);
    } finally {
      setIsDeleting(false);
    }
  }

  if (!moderationEnabled) {
    return (
      <AdminShell>
        <AdminModuleDisabled flag="admin_reviews_moderation" title="Review moderation" />
      </AdminShell>
    );
  }

  return (
    <AdminShell>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-medium">Reviews</h1>
          <p className="mt-1 text-xs uppercase tracking-[0.15em] text-muted-foreground">
            Grouped by product · {rows?.length ?? 0} total
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1 border border-border">
            {(["pending", "approved", "rejected", "all"] as StatusFilter[]).map((s) => (
              <button
                key={s}
                onClick={() => setStatus(s)}
                className={`min-h-[38px] px-3.5 py-2 text-xs uppercase tracking-[0.15em] touch-manipulation transition-colors ${
                  status === s
                    ? "bg-foreground text-background font-medium"
                    : "hover:bg-neutral-100"
                }`}
              >
                {s}
              </button>
            ))}
          </div>
          <button
            onClick={() => setSocialOpen(true)}
            className="flex min-h-[38px] items-center gap-1.5 border border-foreground bg-foreground px-3.5 py-2 text-xs uppercase tracking-[0.15em] text-background hover:opacity-90 touch-manipulation transition-opacity"
          >
            <Plus size={13} /> Add social review
          </button>
        </div>
      </div>

      {/* KPI Metrics Strip */}
      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="border border-border bg-white p-3.5">
          <div className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
            Total Reviews
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-xl font-medium">{metrics.total}</span>
            <span className="text-xs text-muted-foreground flex items-center gap-0.5">
              <Star size={11} className="fill-foreground text-foreground inline" /> {metrics.avg}{" "}
              avg
            </span>
          </div>
        </div>
        <div className="border border-border bg-white p-3.5">
          <div className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
            Pending Moderation
          </div>
          <div className="mt-1 flex items-center justify-between">
            <span
              className={`text-xl font-medium ${metrics.pending > 0 ? "text-amber-600 font-semibold" : ""}`}
            >
              {metrics.pending}
            </span>
            <Clock
              size={16}
              className={metrics.pending > 0 ? "text-amber-600" : "text-muted-foreground"}
            />
          </div>
        </div>
        <div className="border border-border bg-white p-3.5">
          <div className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
            Approved Live
          </div>
          <div className="mt-1 flex items-center justify-between">
            <span className="text-xl font-medium">{metrics.approved}</span>
            <CheckCircle2 size={16} className="text-emerald-600" />
          </div>
        </div>
        <div className="border border-border bg-white p-3.5">
          <div className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
            Rejected
          </div>
          <div className="mt-1 flex items-center justify-between">
            <span className="text-xl font-medium">{metrics.rejected}</span>
            <ThumbsDown size={16} className="text-muted-foreground" />
          </div>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search
            size={14}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <input
            ref={searchInputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search product, customer, or text… (Press '/' to focus)"
            className="w-full border border-border bg-white pl-9 pr-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
          />
        </div>
        <label className="flex min-h-[38px] cursor-pointer items-center gap-2 border border-border px-3.5 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-50 touch-manipulation">
          <input
            type="checkbox"
            className="h-4 w-4 rounded-none border-border"
            checked={allVisibleSelected}
            onChange={(e) => selectAllVisible(e.target.checked)}
          />
          Select all visible
        </label>
      </div>

      {socialOpen && <SocialReviewDialog onClose={() => setSocialOpen(false)} onSaved={refresh} />}

      {rows === null ? (
        <AdminTableSkeleton rows={5} columns={2} />
      ) : groups.length === 0 ? (
        <AdminEmptyState
          icon={<MessageSquare size={28} strokeWidth={1.25} />}
          title={query ? "No matches" : `No ${status === "all" ? "" : status + " "}reviews`}
          description={
            query
              ? "Try a different search term."
              : status === "pending"
                ? "New reviews awaiting moderation will appear here."
                : "Try switching the status filter above."
          }
        />
      ) : (
        <div className="space-y-3">
          {groups.map((g) => {
            const isOpen = expanded.has(g.productId);
            const allChecked = g.reviews.every((r: any) => selected.has(r.id));
            const someChecked = !allChecked && g.reviews.some((r: any) => selected.has(r.id));
            const counts = g.reviews.reduce(
              (acc, r: any) => {
                acc[r.status] = (acc[r.status] ?? 0) + 1;
                return acc;
              },
              {} as Record<string, number>,
            );
            const avg =
              g.reviews.reduce((s, r: any) => s + (r.rating ?? 0), 0) /
              Math.max(1, g.reviews.length);
            return (
              <div key={g.productId} className="border border-border bg-white">
                <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
                  <label
                    className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center -ml-2"
                    title={`Select all reviews for ${g.productName}`}
                  >
                    <input
                      type="checkbox"
                      className="h-4 w-4 cursor-pointer rounded-none border-border"
                      checked={allChecked}
                      ref={(el) => {
                        if (el) el.indeterminate = someChecked;
                      }}
                      onChange={(e) => selectGroup(g.reviews, e.target.checked)}
                      aria-label={`Select all reviews for ${g.productName}`}
                    />
                  </label>
                  <button
                    onClick={() => toggleGroup(g.productId)}
                    className="flex flex-1 items-center gap-2 text-left"
                  >
                    {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                    <span className="font-medium">{g.productName}</span>
                    <span className="flex items-center gap-1 text-xs text-muted-foreground">
                      <Star size={12} className="fill-foreground text-foreground" />
                      {avg.toFixed(1)} · {g.reviews.length}
                    </span>
                  </button>
                  <div className="flex flex-wrap gap-1 text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                    {counts.pending ? (
                      <span className="border border-border px-2 py-0.5">
                        {counts.pending} pending
                      </span>
                    ) : null}
                    {counts.approved ? (
                      <span className="border border-border px-2 py-0.5">
                        {counts.approved} approved
                      </span>
                    ) : null}
                    {counts.rejected ? (
                      <span className="border border-border px-2 py-0.5">
                        {counts.rejected} rejected
                      </span>
                    ) : null}
                  </div>
                </div>

                {isOpen && (
                  <div className="divide-y divide-border">
                    {g.reviews.map((r: any) => (
                      <div key={r.id} className="flex gap-3 p-4">
                        <label
                          className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center -ml-2 -mt-1"
                          title="Select review"
                        >
                          <input
                            type="checkbox"
                            className="h-4 w-4 cursor-pointer rounded-none border-border"
                            checked={selected.has(r.id)}
                            onChange={() => toggle(r.id)}
                            aria-label="Select review"
                          />
                        </label>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <StarRow rating={r.rating} />
                            <span className="text-xs uppercase tracking-[0.15em] text-muted-foreground">
                              {r.status}
                            </span>
                            {r.pinned && (
                              <span className="border border-border px-2 py-0.5 text-[10px] uppercase tracking-[0.15em]">
                                Pinned
                              </span>
                            )}
                            {r.source && (
                              <span className="border border-border px-2 py-0.5 text-[10px] uppercase tracking-[0.15em]">
                                {r.source}
                              </span>
                            )}
                          </div>
                          <p className="mt-2 text-sm">
                            <span className="font-medium">{r.customer_name}</span>
                            <span className="text-muted-foreground"> · {r.customer_email}</span>
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Order: {r.order_id?.slice(0, 8) ?? "—"} ·{" "}
                            {new Date(r.created_at).toLocaleString()}
                          </p>
                          <p className="mt-3 whitespace-pre-line text-sm leading-relaxed">
                            {r.body}
                          </p>
                          {r.admin_reply && (
                            <div className="mt-3 border-l-2 border-foreground bg-neutral-50 px-3 py-2 text-xs">
                              <p className="font-medium uppercase tracking-[0.15em]">Admin reply</p>
                              <p className="mt-1 whitespace-pre-line">{r.admin_reply}</p>
                            </div>
                          )}

                          <div className="mt-3 flex flex-wrap items-center gap-2 pt-2 border-t border-neutral-100">
                            {r.status !== "approved" && (
                              <button
                                onClick={() =>
                                  act(
                                    () => update({ data: { id: r.id, status: "approved" } }),
                                    "Approved",
                                  )
                                }
                                className="inline-flex min-h-[38px] items-center gap-1.5 border border-foreground bg-foreground text-background px-3.5 py-2 text-xs uppercase tracking-[0.12em] font-medium hover:opacity-90 transition-opacity touch-manipulation"
                              >
                                <Check size={13} /> Approve
                              </button>
                            )}
                            {r.status !== "rejected" && (
                              <button
                                onClick={() =>
                                  act(
                                    () => update({ data: { id: r.id, status: "rejected" } }),
                                    "Rejected",
                                  )
                                }
                                className="inline-flex min-h-[38px] items-center gap-1.5 border border-border px-3.5 py-2 text-xs uppercase tracking-[0.12em] text-muted-foreground hover:border-foreground hover:text-foreground hover:bg-neutral-50 transition-colors touch-manipulation"
                              >
                                <X size={13} /> Reject
                              </button>
                            )}
                            <button
                              onClick={() =>
                                act(
                                  () => update({ data: { id: r.id, pinned: !r.pinned } }),
                                  r.pinned ? "Unpinned" : "Pinned",
                                )
                              }
                              className="inline-flex min-h-[38px] items-center gap-1.5 border border-border px-3.5 py-2 text-xs uppercase tracking-[0.12em] text-muted-foreground hover:border-foreground hover:text-foreground hover:bg-neutral-50 transition-colors touch-manipulation"
                            >
                              <Pin size={13} /> {r.pinned ? "Unpin" : "Pin"}
                            </button>
                            <button
                              onClick={() => {
                                setReplyOpen(replyOpen === r.id ? null : r.id);
                                setReplyText(r.admin_reply ?? "");
                              }}
                              className="inline-flex min-h-[38px] items-center gap-1.5 border border-border px-3.5 py-2 text-xs uppercase tracking-[0.12em] text-muted-foreground hover:border-foreground hover:text-foreground hover:bg-neutral-50 transition-colors touch-manipulation"
                            >
                              <MessageSquare size={13} /> {r.admin_reply ? "Edit reply" : "Reply"}
                            </button>
                            <button
                              onClick={() =>
                                setConfirmDeleteTarget({ id: r.id, customerName: r.customer_name })
                              }
                              className="inline-flex min-h-[38px] items-center gap-1.5 border border-border px-3.5 py-2 text-xs uppercase tracking-[0.12em] text-muted-foreground hover:text-red-600 hover:border-red-600 hover:bg-red-50 transition-colors ml-auto touch-manipulation"
                            >
                              <Trash2 size={13} /> Delete
                            </button>
                          </div>

                          {replyOpen === r.id && (
                            <div className="mt-3 border-t border-border pt-3">
                              <textarea
                                value={replyText}
                                onChange={(e) => setReplyText(e.target.value)}
                                rows={3}
                                placeholder="Public reply from ELENORM…"
                                className="w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
                              />
                              <div className="mt-2 flex gap-2">
                                <button
                                  onClick={() =>
                                    act(
                                      () =>
                                        update({
                                          data: {
                                            id: r.id,
                                            admin_reply: replyText.trim() || null,
                                          },
                                        }),
                                      "Reply saved",
                                    ).then(() => setReplyOpen(null))
                                  }
                                  className="btn-elenorm min-h-[40px] px-4"
                                >
                                  Save reply
                                </button>
                                <button
                                  onClick={() => setReplyOpen(null)}
                                  className="min-h-[40px] border border-border px-4 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100 touch-manipulation"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Sticky bulk action bar */}
      {selected.size > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-white shadow-lg">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="text-sm">
              <span className="font-medium">{selected.size}</span> selected
              <button
                onClick={() => setSelected(new Set())}
                className="ml-3 text-xs uppercase tracking-[0.15em] text-muted-foreground hover:text-foreground touch-manipulation"
              >
                Clear
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => runBulk("approve")}
                className="flex min-h-[38px] items-center gap-1.5 border border-border px-3.5 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100 touch-manipulation"
              >
                <Check size={13} /> Approve
              </button>
              <button
                onClick={() => runBulk("reject")}
                className="flex min-h-[38px] items-center gap-1.5 border border-border px-3.5 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100 touch-manipulation"
              >
                <X size={13} /> Reject
              </button>
              <button
                onClick={() => runBulk("pending")}
                className="min-h-[38px] border border-border px-3.5 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100 touch-manipulation"
              >
                Mark pending
              </button>
              <button
                onClick={() => runBulk("delete")}
                className="flex min-h-[38px] items-center gap-1.5 border border-foreground bg-foreground px-3.5 py-2 text-xs uppercase tracking-[0.15em] text-background hover:opacity-90 touch-manipulation"
              >
                <Trash2 size={13} /> Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Single Delete */}
      <AdminConfirmDialog
        open={confirmDeleteTarget !== null}
        onOpenChange={(open: boolean) => !open && setConfirmDeleteTarget(null)}
        title="Delete Review Permanently"
        description={`Are you sure you want to permanently delete the review from ${confirmDeleteTarget?.customerName ?? "customer"}? This action cannot be undone.`}
        confirmLabel={isDeleting ? "Deleting…" : "Delete Review"}
        variant="destructive"
        loading={isDeleting}
        onConfirm={executeSingleDelete}
      />

      {/* Confirm Bulk Delete */}
      <AdminConfirmDialog
        open={confirmBulkDeleteOpen}
        onOpenChange={setConfirmBulkDeleteOpen}
        title={`Delete ${selected.size} Reviews Permanently`}
        description={`Are you sure you want to permanently delete ${selected.size} selected review${selected.size === 1 ? "" : "s"}? This action cannot be undone.`}
        confirmLabel={isDeleting ? "Deleting…" : `Delete ${selected.size} Reviews`}
        variant="destructive"
        loading={isDeleting}
        onConfirm={executeBulkDelete}
      />
    </AdminShell>
  );
}

function StarRow({ rating }: { rating: number }) {
  return (
    <span className="flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          size={14}
          className={n <= rating ? "fill-foreground text-foreground" : "text-neutral-300"}
        />
      ))}
    </span>
  );
}

function SocialReviewDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const listProducts = useServerFn(adminListProducts);
  const add = useServerFn(adminAddSocialReview);
  const [products, setProducts] = useState<Array<{ id: string; name: string }>>([]);
  const [productId, setProductId] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [rating, setRating] = useState(5);
  const [body, setBody] = useState("");
  const [source, setSource] = useState<"instagram" | "facebook" | "whatsapp" | "tiktok" | "other">(
    "instagram",
  );
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    listProducts()
      .then((rows: any) => setProducts(rows.map((p: any) => ({ id: p.id, name: p.name }))))
      .catch(() => {});
  }, []);

  async function submit() {
    if (!productId || !customerName.trim() || !body.trim()) {
      toast.error("Product, name, and text are required");
      return;
    }
    setSaving(true);
    try {
      const images: string[] = [];
      if (imageFile) {
        const safeName = imageFile.name.replace(/[^a-zA-Z0-9._-]/g, "_");
        const key = `social-reviews/${Date.now()}-${safeName}`;
        const { uploadToR2WithProgress } = await import("@/lib/storage-upload");
        const res = await uploadToR2WithProgress({
          file: imageFile,
          name: imageFile.name,
          presign: {
            mode: "admin",
            area: "reviews",
            key,
            contentType: imageFile.type || "image/jpeg",
          },
        });
        images.push(res.publicUrl);
      }
      await add({
        data: {
          productId,
          customerName: customerName.trim(),
          rating,
          body: body.trim(),
          source,
          images,
          approved: true,
        },
      });
      toast.success("Social review added");
      onSaved();
      onClose();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg border border-border bg-white p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-medium">Add social-media review</h2>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 min-h-[36px] min-w-[36px] items-center justify-center text-muted-foreground transition-colors hover:text-foreground touch-manipulation"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-xs uppercase tracking-[0.15em] text-muted-foreground">
              Product
            </label>
            <select
              value={productId}
              onChange={(e) => setProductId(e.target.value)}
              className="w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
            >
              <option value="">Select product…</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs uppercase tracking-[0.15em] text-muted-foreground">
                Name
              </label>
              <input
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                className="w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs uppercase tracking-[0.15em] text-muted-foreground">
                Source
              </label>
              <select
                value={source}
                onChange={(e) => setSource(e.target.value as any)}
                className="w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
              >
                <option value="instagram">Instagram</option>
                <option value="facebook">Facebook</option>
                <option value="whatsapp">WhatsApp</option>
                <option value="tiktok">TikTok</option>
                <option value="other">Other</option>
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs uppercase tracking-[0.15em] text-muted-foreground">
              Rating
            </label>
            <div className="flex gap-1">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setRating(n)}
                  className="flex h-10 w-10 items-center justify-center border border-transparent hover:border-border touch-manipulation transition-colors"
                  aria-label={`${n} star${n === 1 ? "" : "s"}`}
                >
                  <Star
                    size={20}
                    className={n <= rating ? "fill-foreground text-foreground" : "text-neutral-300"}
                  />
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs uppercase tracking-[0.15em] text-muted-foreground">
              Review text
            </label>
            <textarea
              rows={4}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              className="w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs uppercase tracking-[0.15em] text-muted-foreground">
              Image (optional)
            </label>
            <input
              type="file"
              accept="image/*"
              onChange={(e) => setImageFile(e.target.files?.[0] ?? null)}
              className="text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              onClick={onClose}
              className="min-h-[44px] border border-border px-4 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100 touch-manipulation"
            >
              Cancel
            </button>
            <button
              onClick={submit}
              disabled={saving}
              className="btn-elenorm min-h-[44px] px-5 touch-manipulation"
            >
              {saving ? "Saving…" : "Add review"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
