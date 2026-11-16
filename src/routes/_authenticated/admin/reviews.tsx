/**
 * Product reviews moderation — grouped per product, with bulk selection.
 * LOCKED reviews_public view — do not touch schema.
 */
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AdminShell } from "@/components/admin-shell";
import { useFeatureFlag } from "@/hooks/use-feature-flag";
import { AdminModuleDisabled } from "@/components/admin/feature-gate";
import { AdminEmptyState, AdminTableSkeleton } from "@/components/patterns/admin";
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

  const visibleIds = useMemo(() => groups.flatMap((g) => g.reviews.map((r: any) => r.id)), [groups]);
  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => selected.has(id));

  function toggle(id: string) {
    const next = new Set(selected);
    next.has(id) ? next.delete(id) : next.add(id);
    setSelected(next);
  }
  function toggleGroup(productId: string) {
    const next = new Set(expanded);
    next.has(productId) ? next.delete(productId) : next.add(productId);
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
      if (!confirm(`Delete ${ids.length} review${ids.length === 1 ? "" : "s"} permanently?`))
        return;
      await act(() => bulkDel({ data: { ids } }), `Deleted ${ids.length}`);
      return;
    }
    const s = kind === "approve" ? "approved" : kind === "reject" ? "rejected" : "pending";
    await act(() => bulkUpd({ data: { ids, status: s } }), `Updated ${ids.length}`);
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
                className={`px-3 py-2 text-xs uppercase tracking-[0.15em] ${
                  status === s ? "bg-foreground text-background" : "hover:bg-neutral-100"
                }`}
              >
                {s}
              </button>
            ))}
          </div>
          <button
            onClick={() => setSocialOpen(true)}
            className="flex items-center gap-1 border border-foreground bg-foreground px-3 py-2 text-xs uppercase tracking-[0.15em] text-background hover:opacity-90"
          >
            <Plus size={12} /> Add social review
          </button>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search
            size={14}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search product, customer, or text…"
            className="w-full border border-border bg-white pl-9 pr-3 py-2 text-sm focus:border-foreground focus:outline-none"
          />
        </div>
        <label className="flex items-center gap-2 border border-border px-3 py-2 text-xs uppercase tracking-[0.15em]">
          <input
            type="checkbox"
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
                  <input
                    type="checkbox"
                    checked={allChecked}
                    ref={(el) => {
                      if (el) el.indeterminate = someChecked;
                    }}
                    onChange={(e) => selectGroup(g.reviews, e.target.checked)}
                    aria-label={`Select all reviews for ${g.productName}`}
                  />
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
                        <input
                          type="checkbox"
                          className="mt-1"
                          checked={selected.has(r.id)}
                          onChange={() => toggle(r.id)}
                          aria-label="Select review"
                        />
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
                                className="inline-flex items-center gap-1.5 border border-foreground bg-foreground text-background px-3 py-2 text-xs uppercase tracking-[0.12em] font-medium hover:opacity-90 transition-opacity"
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
                                className="inline-flex items-center gap-1.5 border border-border px-3 py-2 text-xs uppercase tracking-[0.12em] text-muted-foreground hover:border-foreground hover:text-foreground hover:bg-neutral-50 transition-colors"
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
                              className="inline-flex items-center gap-1.5 border border-border px-3 py-2 text-xs uppercase tracking-[0.12em] text-muted-foreground hover:border-foreground hover:text-foreground hover:bg-neutral-50 transition-colors"
                            >
                              <Pin size={13} /> {r.pinned ? "Unpin" : "Pin"}
                            </button>
                            <button
                              onClick={() => {
                                setReplyOpen(replyOpen === r.id ? null : r.id);
                                setReplyText(r.admin_reply ?? "");
                              }}
                              className="inline-flex items-center gap-1.5 border border-border px-3 py-2 text-xs uppercase tracking-[0.12em] text-muted-foreground hover:border-foreground hover:text-foreground hover:bg-neutral-50 transition-colors"
                            >
                              <MessageSquare size={13} /> {r.admin_reply ? "Edit reply" : "Reply"}
                            </button>
                            <button
                              onClick={() => {
                                if (!confirm("Delete this review permanently?")) return;
                                act(() => del({ data: { id: r.id } }), "Deleted");
                              }}
                              className="inline-flex items-center gap-1.5 border border-border px-3 py-2 text-xs uppercase tracking-[0.12em] text-muted-foreground hover:text-red-600 hover:border-red-600 hover:bg-red-50 transition-colors ml-auto"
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
                                className="w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none"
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
                                  className="btn-elenorm"
                                >
                                  Save reply
                                </button>
                                <button
                                  onClick={() => setReplyOpen(null)}
                                  className="border border-border px-4 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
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
                className="ml-3 text-xs uppercase tracking-[0.15em] text-muted-foreground hover:text-foreground"
              >
                Clear
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => runBulk("approve")}
                className="flex items-center gap-1 border border-border px-3 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
              >
                <Check size={12} /> Approve
              </button>
              <button
                onClick={() => runBulk("reject")}
                className="flex items-center gap-1 border border-border px-3 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
              >
                <X size={12} /> Reject
              </button>
              <button
                onClick={() => runBulk("pending")}
                className="border border-border px-3 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
              >
                Mark pending
              </button>
              <button
                onClick={() => runBulk("delete")}
                className="flex items-center gap-1 border border-foreground bg-foreground px-3 py-2 text-xs uppercase tracking-[0.15em] text-background hover:opacity-90"
              >
                <Trash2 size={12} /> Delete
              </button>
            </div>
          </div>
        </div>
      )}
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
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground">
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
              className="w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none"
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
                className="w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs uppercase tracking-[0.15em] text-muted-foreground">
                Source
              </label>
              <select
                value={source}
                onChange={(e) => setSource(e.target.value as any)}
                className="w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none"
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
                <button key={n} type="button" onClick={() => setRating(n)}>
                  <Star
                    size={22}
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
              className="w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none"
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
              className="border border-border px-4 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
            >
              Cancel
            </button>
            <button onClick={submit} disabled={saving} className="btn-elenorm">
              {saving ? "Saving…" : "Add review"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
