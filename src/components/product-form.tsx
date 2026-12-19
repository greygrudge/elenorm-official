/**
 * The big admin form for creating/editing a product (name, price, images, variants, SEO, etc.).
 *
 * UI component. Import it from anywhere with:
 *   import { ... } from "@/components/product-form";
 */
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Trash2, Upload, Sparkles, Plus, X, Link as LinkIcon } from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { uploadWithProgress } from "@/lib/upload-progress";
import { adminUpsertProduct } from "@/lib/admin.functions";
import { generateProductDescription, generateProductSeo } from "@/lib/ai.functions";
import {
  adminListManualBlocksForProduct,
  adminSetProductBlockMembership,
  type ManualBlockMembership,
} from "@/lib/homepage-blocks.functions";
import { getReturnsWindowHours } from "@/lib/returns.functions";
import { useUnsavedChanges } from "@/hooks/use-unsaved-changes";

export type ProductFormInitial = {
  id?: string;
  slug: string;
  name: string;
  description: string;
  category?: string | null;
  seo_title?: string | null;
  seo_description?: string | null;
  price_bdt: number;
  compare_at_price_bdt?: number | null;
  sale_starts_at?: string | null;
  sale_ends_at?: string | null;
  featured: boolean;
  active: boolean;
  allows_custom_design?: boolean;
  returnable?: boolean;
  ip_review_needed?: boolean;
  images: string[];
  /** Map of public URL → R2 object key (for cleanup on delete). */
  imagePaths?: Record<string, string | null>;
  variants: { size: string; color?: string; stock: number }[];
};

const DEFAULT_SIZES = ["S", "M", "L", "XL", "XXL"];
const DEFAULT_STOCK = 100;

const DEFAULT: ProductFormInitial = {
  slug: "",
  name: "",
  description: "",
  category: "",
  seo_title: "",
  seo_description: "",
  price_bdt: 0,
  compare_at_price_bdt: null,
  sale_starts_at: null,
  sale_ends_at: null,
  featured: false,
  active: true,
  allows_custom_design: false,
  returnable: true,
  ip_review_needed: false,
  images: [],
  variants: DEFAULT_SIZES.map((s) => ({ size: s, color: "", stock: DEFAULT_STOCK })),
};

function toLocalInput(iso?: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const tz = d.getTime() - d.getTimezoneOffset() * 60000;
  return new Date(tz).toISOString().slice(0, 16);
}

function keyFor(size: string, color: string) {
  return `${size}::${color}`;
}

function sanitizeName(name: string) {
  return name.replace(/[^a-zA-Z0-9.-]/g, "_").slice(0, 120);
}

/** Turn a product name into a clean, URL-safe slug. */
function slugify(name: string) {
  return name
    .toLowerCase()
    .trim()
    .replace(/['"]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export function ProductForm({ initial }: { initial?: ProductFormInitial }) {
  const navigate = useNavigate();
  const upsert = useServerFn(adminUpsertProduct);
  const genDesc = useServerFn(generateProductDescription);
  const genSeo = useServerFn(generateProductSeo);
  const listBlocks = useServerFn(adminListManualBlocksForProduct);
  const setMembership = useServerFn(adminSetProductBlockMembership);
  const fetchReturnsWindow = useServerFn(getReturnsWindowHours);
  const [returnsHours, setReturnsHours] = useState<number>(24);
  const [state, setState] = useState<ProductFormInitial>(initial ?? DEFAULT);
  const [paths, setPaths] = useState<Record<string, string | null>>(initial?.imagePaths ?? {});
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [savedSnapshot, setSavedSnapshot] = useState<string>(() =>
    JSON.stringify({ state: initial ?? DEFAULT, paths: initial?.imagePaths ?? {} }),
  );
  const dirty = useMemo(
    () => !busy && JSON.stringify({ state, paths }) !== savedSnapshot,
    [state, paths, savedSnapshot, busy],
  );
  useUnsavedChanges(dirty);

  const [aiBusy, setAiBusy] = useState(false);
  const [seoBusy, setSeoBusy] = useState(false);
  const [saleStart, setSaleStart] = useState<string>(toLocalInput(initial?.sale_starts_at));
  const [saleEnd, setSaleEnd] = useState<string>(toLocalInput(initial?.sale_ends_at));
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const [blocks, setBlocks] = useState<ManualBlockMembership[]>([]);
  const [selectedBlockIds, setSelectedBlockIds] = useState<Set<string>>(new Set());
  const [blocksLoaded, setBlocksLoaded] = useState(false);
  const [pasteUrl, setPasteUrl] = useState("");
  const isNew = !initial?.id;
  // On new products the slug follows the name until the admin edits it by hand.
  const [slugTouched, setSlugTouched] = useState(!isNew || !!initial?.slug);
  const [bulkStock, setBulkStock] = useState("");

  useEffect(() => {
    if (slugTouched) return;
    setState((s) => ({ ...s, slug: slugify(s.name) }));
  }, [state.name, slugTouched]);

  useEffect(() => {
    let cancelled = false;
    listBlocks({ data: { productId: initial?.id } })
      .then((rows) => {
        if (cancelled) return;
        setBlocks(rows);
        setSelectedBlockIds(new Set(rows.filter((r) => r.included).map((r) => r.id)));
        setBlocksLoaded(true);
      })
      .catch(() => setBlocksLoaded(true));
    fetchReturnsWindow()
      .then((r) => {
        if (!cancelled) setReturnsHours(r.hours || 24);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [initial?.id, listBlocks, fetchReturnsWindow]);

  // Derive axes from current variants; keep stable order (insertion order).
  const sizes = useMemo(() => {
    const s: string[] = [];
    for (const v of state.variants) if (!s.includes(v.size)) s.push(v.size);
    return s.length ? s : [""];
  }, [state.variants]);

  const colors = useMemo(() => {
    const c: string[] = [];
    for (const v of state.variants) {
      const col = v.color ?? "";
      if (!c.includes(col)) c.push(col);
    }
    return c.length ? c : [""];
  }, [state.variants]);

  const hasColorAxis = colors.some((c) => c !== "");

  const stockMap = useMemo(() => {
    const m = new Map<string, number>();
    for (const v of state.variants) m.set(keyFor(v.size, v.color ?? ""), v.stock);
    return m;
  }, [state.variants]);

  const [newSize, setNewSize] = useState("");
  const [newColor, setNewColor] = useState("");

  function rebuildVariants(nextSizes: string[], nextColors: string[]) {
    const cols = nextColors.length ? nextColors : [""];
    const rows: { size: string; color: string; stock: number }[] = [];
    for (const s of nextSizes) {
      for (const c of cols) {
        rows.push({ size: s, color: c, stock: stockMap.get(keyFor(s, c)) ?? DEFAULT_STOCK });
      }
    }
    setState((st) => ({ ...st, variants: rows }));
  }

  function addSize() {
    const s = newSize.trim();
    if (!s) return;
    if (sizes.includes(s)) {
      toast.error("Size already added");
      return;
    }
    rebuildVariants(
      [...sizes.filter((x) => x !== ""), s],
      colors.filter((c) => c !== "" || !hasColorAxis),
    );
    setNewSize("");
  }

  function removeSize(s: string) {
    const next = sizes.filter((x) => x !== s);
    if (next.length === 0) {
      toast.error("At least one size is required");
      return;
    }
    rebuildVariants(next, colors);
  }

  function addColor() {
    const c = newColor.trim();
    if (!c) return;
    if (colors.filter((x) => x !== "").includes(c)) {
      toast.error("Color already added");
      return;
    }
    const nextColors = colors.filter((x) => x !== "").concat(c);
    rebuildVariants(sizes, nextColors);
    setNewColor("");
  }

  function removeColor(c: string) {
    const nextColors = colors.filter((x) => x !== c && x !== "");
    rebuildVariants(sizes, nextColors);
  }

  function setCellStock(size: string, color: string, stock: number) {
    setState((s) => ({
      ...s,
      variants: s.variants.map((v) =>
        v.size === size && (v.color ?? "") === color ? { ...v, stock } : v,
      ),
    }));
  }

  async function handleGenerate() {
    if (!state.name.trim()) {
      toast.error("Add a product name first.");
      return;
    }
    setAiBusy(true);
    try {
      const { description } = await genDesc({ data: { name: state.name.trim() } });
      setField("description", description);
      toast.success("Description generated");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "AI failed");
    } finally {
      setAiBusy(false);
    }
  }

  async function handleGenerateSeo() {
    if (!state.name.trim()) {
      toast.error("Add a product name first.");
      return;
    }
    setSeoBusy(true);
    try {
      const r = await genSeo({
        data: {
          name: state.name.trim(),
          description: state.description.trim(),
          category: state.category?.trim() ? state.category.trim() : null,
        },
      });
      setField("seo_title", r.seo_title);
      setField("seo_description", r.seo_description);
      toast.success("SEO copy drafted — review and save");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "AI failed");
    } finally {
      setSeoBusy(false);
    }
  }

  function setField<K extends keyof ProductFormInitial>(k: K, v: ProductFormInitial[K]) {
    setState((s) => ({ ...s, [k]: v }));
  }

  async function handleUpload(files: FileList | null) {
    if (!files) return;
    if (state.images.length + files.length > 5) {
      toast.error("Maximum 5 images.");
      return;
    }
    setUploading(true);
    try {
      const urls: string[] = [];
      const nextPaths: Record<string, string | null> = { ...paths };
      for (const file of Array.from(files)) {
        if (file.size > 8 * 1024 * 1024) throw new Error(`${file.name} exceeds 8MB.`);
        if (!/^image\/(jpeg|png|webp)$/.test(file.type))
          throw new Error(`${file.name}: only JPG/PNG/WebP.`);
        const path = `${crypto.randomUUID()}-${sanitizeName(file.name)}`;
        const { publicUrl } = await uploadWithProgress({
          bucket: "product-images",
          path,
          file,
          contentType: file.type,
          name: file.name,
        });
        if (!publicUrl) throw new Error("Could not resolve public URL");
        urls.push(publicUrl);
        nextPaths[publicUrl] = path;
      }
      setPaths(nextPaths);
      setField("images", [...state.images, ...urls]);
      toast.success("Uploaded");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  function addPastedUrl() {
    const raw = pasteUrl.trim();
    if (!raw) return;
    if (!/^https:\/\//i.test(raw)) {
      toast.error("Only https:// URLs are allowed");
      return;
    }
    if (state.images.length >= 5) {
      toast.error("Maximum 5 images.");
      return;
    }
    if (state.images.includes(raw)) {
      toast.error("That image is already added");
      return;
    }
    setField("images", [...state.images, raw]);
    setPasteUrl("");
    toast.success("Image URL added");
  }

  function removeImage(i: number) {
    setField(
      "images",
      state.images.filter((_, idx) => idx !== i),
    );
  }

  function move(i: number, dir: -1 | 1) {
    const j = i + dir;
    if (j < 0 || j >= state.images.length) return;
    const next = [...state.images];
    [next[i], next[j]] = [next[j], next[i]];
    setField("images", next);
  }

  function reorderImages(from: number, to: number) {
    if (
      from === to ||
      from < 0 ||
      to < 0 ||
      from >= state.images.length ||
      to >= state.images.length
    )
      return;
    const next = [...state.images];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    setField("images", next);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (state.compare_at_price_bdt && state.compare_at_price_bdt <= state.price_bdt) {
      toast.error("Compare-at price must be higher than the sale price.");
      return;
    }
    if (state.variants.length === 0) {
      toast.error("Add at least one size.");
      return;
    }
    setBusy(true);
    try {
      const payload = {
        ...state,
        slug: state.slug.trim().toLowerCase(),
        name: state.name.trim(),
        description: state.description.trim(),
        category: state.category?.trim() ? state.category.trim() : null,
        seo_title: state.seo_title?.trim() ? state.seo_title.trim() : null,
        seo_description: state.seo_description?.trim() ? state.seo_description.trim() : null,
        price_bdt: Number(state.price_bdt) || 0,
        compare_at_price_bdt:
          state.compare_at_price_bdt && state.compare_at_price_bdt > 0
            ? Number(state.compare_at_price_bdt)
            : null,
        sale_starts_at: saleStart ? new Date(saleStart).toISOString() : null,
        sale_ends_at: saleEnd ? new Date(saleEnd).toISOString() : null,
        allows_custom_design: !!state.allows_custom_design,
        returnable: state.returnable !== false,
        ip_review_needed: Boolean(state.ip_review_needed),
        variants: state.variants
          .filter((v) => v.size.trim())
          .map((v) => ({
            size: v.size.trim(),
            color: (v.color ?? "").trim(),
            stock: Math.max(0, Number(v.stock) || 0),
          })),
        imagePaths: state.images.map((u) => paths[u] ?? null),
      };
      const res = await upsert({ data: payload });
      const savedId = (res as { id: string })?.id;
      if (savedId && blocksLoaded) {
        try {
          await setMembership({
            data: { productId: savedId, blockIds: Array.from(selectedBlockIds) },
          });
        } catch (e) {
          toast.error(
            `Product saved, but homepage sections failed: ${e instanceof Error ? e.message : "error"}`,
          );
        }
      }
      setSavedSnapshot(JSON.stringify({ state, paths }));
      toast.success("Product saved");
      navigate({ to: "/admin/products" });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    } finally {
      setBusy(false);
    }
  }

  const hasSale = !!state.compare_at_price_bdt && state.compare_at_price_bdt > state.price_bdt;
  const discountPct = hasSale
    ? Math.round(
        ((state.compare_at_price_bdt! - state.price_bdt) / state.compare_at_price_bdt!) * 100,
      )
    : null;

  const displayCols = hasColorAxis ? colors.filter((c) => c !== "") : [""];

  const totalStock = useMemo(
    () => state.variants.reduce((sum, v) => sum + (Number(v.stock) || 0), 0),
    [state.variants],
  );
  const outOfStockCount = useMemo(
    () => state.variants.filter((v) => (Number(v.stock) || 0) <= 0).length,
    [state.variants],
  );

  function applyBulkStock() {
    const n = Math.max(0, Number(bulkStock) || 0);
    setState((s) => ({ ...s, variants: s.variants.map((v) => ({ ...v, stock: n })) }));
    setBulkStock("");
    toast.success(`Stock set to ${n} on every variant`);
  }

  const checklist = useMemo(
    () => [
      { label: "Product name", ok: state.name.trim().length > 2 },
      { label: "URL slug", ok: /^[a-z0-9-]{3,}$/.test(state.slug) },
      { label: "Sale price above zero", ok: Number(state.price_bdt) > 0 },
      { label: "At least one image", ok: state.images.length > 0 },
      { label: "Description written", ok: state.description.trim().length > 40 },
      { label: "Category set", ok: !!state.category?.trim() },
      {
        label: "SEO title & meta description",
        ok: !!state.seo_title?.trim() && !!state.seo_description?.trim(),
      },
      { label: "Stock available", ok: totalStock > 0 },
    ],
    [state, totalStock],
  );
  const checklistDone = checklist.filter((c) => c.ok).length;

  return (
    <form onSubmit={submit} className="grid gap-8 md:grid-cols-3">
      <div className="space-y-5 md:col-span-2">
        <SectionHeader title="Basics" />
        <Field label="Name">
          <input
            value={state.name}
            onChange={(e) => setField("name", e.target.value)}
            maxLength={200}
            required
            className="form-i"
          />
          {(() => {
            const trimmed = state.name.trim();
            const words = trimmed ? trimmed.split(/\s+/).filter(Boolean).length : 0;
            const genericSet = new Set([
              "drop shoulders",
              "drop shoulder",
              "t-shirt",
              "tshirt",
              "tee",
              "graphic tee",
              "oversized tee",
            ]);
            if (trimmed && (words < 3 || genericSet.has(trimmed.toLowerCase()))) {
              return (
                <p className="mt-1.5 border border-neutral-300 bg-neutral-50 px-2.5 py-1.5 text-[11px] text-neutral-700 rounded-none">
                  Tip: Use a descriptive title such as{" "}
                  <span className="font-medium text-black">
                    {"{Design/Theme} {Fit} Tee — {Colour}"}
                  </span>{" "}
                  for clearer SEO and catalog differentiation.
                </p>
              );
            }
            return null;
          })()}
        </Field>
        <Field label="Slug (URL)">
          <div className="flex gap-1">
            <input
              value={state.slug}
              onChange={(e) => {
                setSlugTouched(true);
                setField("slug", e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-"));
              }}
              pattern="[a-z0-9\-]+"
              required
              className="form-i"
              placeholder="essential-black-tee"
            />
            <button
              type="button"
              onClick={() => {
                setField("slug", slugify(state.name));
                setSlugTouched(true);
              }}
              disabled={!state.name.trim()}
              className="shrink-0 border border-border px-2.5 text-[11px] uppercase tracking-[0.15em] hover:bg-neutral-100 disabled:opacity-40"
            >
              From name
            </button>
          </div>
          <p className="mt-1.5 truncate text-[11px] text-muted-foreground">
            /product/{state.slug || "…"}
            {isNew && !slugTouched ? " · auto-updates from the name" : ""}
          </p>
        </Field>

        <Field label="Category (optional) — e.g. T-Shirts, Polos, Shirts">
          <input
            value={state.category ?? ""}
            onChange={(e) => setField("category", e.target.value)}
            maxLength={80}
            className="form-i"
            placeholder="T-Shirts"
            list="elenorm-category-suggestions"
          />
          <datalist id="elenorm-category-suggestions">
            <option value="T-Shirts" />
            <option value="Polos" />
            <option value="Shirts" />
            <option value="Hoodies" />
            <option value="Accessories" />
          </datalist>
        </Field>

        <SectionHeader title="Pricing & Sale" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Sale price (৳) — what customers pay">
            <input
              type="number"
              min={0}
              value={state.price_bdt}
              onChange={(e) => setField("price_bdt", Number(e.target.value))}
              required
              className="form-i"
            />
          </Field>
          <Field label="Compare-at price (৳) — optional, original">
            <input
              type="number"
              min={0}
              value={state.compare_at_price_bdt ?? ""}
              onChange={(e) =>
                setField(
                  "compare_at_price_bdt",
                  e.target.value === "" ? null : Number(e.target.value),
                )
              }
              className="form-i"
              placeholder="e.g. 2500"
            />
          </Field>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Sale starts (optional)">
            <input
              type="datetime-local"
              value={saleStart}
              onChange={(e) => setSaleStart(e.target.value)}
              className="form-i"
            />
          </Field>
          <Field label="Sale ends (optional)">
            <input
              type="datetime-local"
              value={saleEnd}
              onChange={(e) => setSaleEnd(e.target.value)}
              className="form-i"
            />
          </Field>
        </div>

        {hasSale && (
          <div className="space-y-1.5">
            <p className="text-xs text-muted-foreground">
              Preview:{" "}
              <span className="font-medium text-foreground">
                ৳{state.price_bdt.toLocaleString("en-BD")}
              </span>
              <span className="ml-2 line-through">
                ৳{state.compare_at_price_bdt!.toLocaleString("en-BD")}
              </span>
              <span className="ml-2">−{discountPct}% off</span>
            </p>
            {!saleEnd.trim() && (
              <p className="border border-border bg-neutral-50 px-3 py-2 text-xs text-foreground">
                Open-ended discounts can look misleading to customers. Set a Sale ends date or use
                the central bulk discount manager.
              </p>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-6">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={state.active}
              onChange={(e) => setField("active", e.target.checked)}
            />{" "}
            Active
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={state.featured}
              onChange={(e) => setField("featured", e.target.checked)}
            />{" "}
            Featured
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={!!state.allows_custom_design}
              onChange={(e) => setField("allows_custom_design", e.target.checked)}
            />
            Allow custom design
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={state.returnable !== false}
              onChange={(e) => setField("returnable", e.target.checked)}
            />
            Returnable (within{" "}
            {returnsHours < 48 ? `${returnsHours} hours` : `${Math.round(returnsHours / 24)} days`})
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={Boolean(state.ip_review_needed)}
              onChange={(e) => setField("ip_review_needed", e.target.checked)}
            />
            Flag for IP / trademark review (admin-only)
          </label>
        </div>

        <SectionHeader title="Description" />
        <div>
          <div className="flex items-center justify-between">
            <span className="text-xs uppercase tracking-[0.15em]">Description</span>
            <button
              type="button"
              onClick={handleGenerate}
              disabled={aiBusy}
              className="inline-flex items-center gap-1.5 border border-border px-2.5 py-1 text-[11px] uppercase tracking-[0.15em] transition-colors hover:bg-neutral-100 disabled:opacity-50"
            >
              <Sparkles size={12} />
              {aiBusy ? "Generating…" : "Generate with AI"}
            </button>
          </div>
          <textarea
            value={state.description}
            onChange={(e) => setField("description", e.target.value)}
            maxLength={4000}
            rows={5}
            className="form-i mt-2"
          />
        </div>

        <SectionHeader title="SEO" />
        <div>
          <div className="flex items-center justify-between">
            <span className="text-xs uppercase tracking-[0.15em]">Search engine copy</span>
            <button
              type="button"
              onClick={handleGenerateSeo}
              disabled={seoBusy}
              className="inline-flex items-center gap-1.5 border border-border px-2.5 py-1 text-[11px] uppercase tracking-[0.15em] transition-colors hover:bg-neutral-100 disabled:opacity-50"
            >
              <Sparkles size={12} />
              {seoBusy ? "Drafting…" : "Draft SEO with AI"}
            </button>
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground">
            AI drafts a title and meta description from the name and description above. Review and
            edit before saving — nothing is stored until you click Save.
          </p>
          <div className="mt-3 space-y-3">
            <Field
              label={`SEO title (${(state.seo_title ?? "").length}/60)${
                (state.seo_title ?? "").length > 60 ? " — too long" : ""
              }`}
            >
              <input
                value={state.seo_title ?? ""}
                onChange={(e) => setField("seo_title", e.target.value)}
                maxLength={120}
                className="form-i"
                placeholder="e.g. Essential Black Tee — Minimalist Men's T-Shirt"
              />
            </Field>
            <Field label={`Meta description (${(state.seo_description ?? "").length}/155)`}>
              <textarea
                value={state.seo_description ?? ""}
                onChange={(e) => setField("seo_description", e.target.value)}
                maxLength={300}
                rows={3}
                className="form-i"
                placeholder="One-sentence summary shown in Google results."
              />
            </Field>
          </div>
        </div>

        <SectionHeader title="Variants & Stock" />
        {/* Sizes */}
        <div>
          <p className="text-xs uppercase tracking-[0.15em]">Sizes</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {sizes
              .filter((s) => s !== "")
              .map((s) => (
                <span
                  key={s}
                  className="inline-flex items-center gap-2 border border-border px-3 py-1.5 text-xs uppercase tracking-[0.1em]"
                >
                  {s}
                  <button
                    type="button"
                    onClick={() => removeSize(s)}
                    aria-label={`Remove size ${s}`}
                    className="text-muted-foreground hover:text-foreground"
                  >
                    <X size={12} />
                  </button>
                </span>
              ))}
            <div className="flex items-center gap-1">
              <input
                value={newSize}
                onChange={(e) => setNewSize(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addSize();
                  }
                }}
                placeholder="Add size (e.g. M, 32, One Size)"
                maxLength={40}
                className="min-h-[38px] border border-border bg-white px-3 py-1.5 text-xs focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
              />
              <button
                type="button"
                onClick={addSize}
                className="inline-flex min-h-[38px] items-center gap-1 border border-border bg-white px-3 py-1.5 text-xs uppercase tracking-[0.1em] hover:bg-neutral-100"
              >
                <Plus size={12} /> Add
              </button>
            </div>
          </div>
        </div>

        {/* Colors */}
        <div>
          <p className="text-xs uppercase tracking-[0.15em]">Colors (optional)</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {colors
              .filter((c) => c !== "")
              .map((c) => (
                <span
                  key={c}
                  className="inline-flex min-h-[36px] items-center gap-2 border border-border px-3 py-1.5 text-xs"
                >
                  {c}
                  <button
                    type="button"
                    onClick={() => removeColor(c)}
                    aria-label={`Remove color ${c}`}
                    className="text-muted-foreground hover:text-foreground"
                  >
                    <X size={12} />
                  </button>
                </span>
              ))}
            <div className="flex items-center gap-1.5">
              <input
                value={newColor}
                onChange={(e) => setNewColor(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addColor();
                  }
                }}
                placeholder="Add color (e.g. Black, White)"
                maxLength={40}
                className="min-h-[38px] border border-border bg-white px-3 py-1.5 text-xs focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
              />
              <button
                type="button"
                onClick={addColor}
                className="inline-flex min-h-[38px] items-center gap-1 border border-border bg-white px-3 py-1.5 text-xs uppercase tracking-[0.1em] hover:bg-neutral-100"
              >
                <Plus size={12} /> Add
              </button>
            </div>
          </div>
          {!hasColorAxis && (
            <p className="mt-2 text-[11px] text-muted-foreground">
              No colors added — stock is tracked by size only.
            </p>
          )}
        </div>

        {/* Stock matrix */}
        <div>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-xs uppercase tracking-[0.15em]">
                Stock {hasColorAxis ? "(size × color)" : "by size"}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                {totalStock.toLocaleString("en-BD")} units across {state.variants.length} variant
                {state.variants.length === 1 ? "" : "s"}
                {outOfStockCount > 0 ? ` · ${outOfStockCount} out of stock` : ""}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                type="number"
                min={0}
                value={bulkStock}
                onChange={(e) => setBulkStock(e.target.value)}
                placeholder="Stock"
                aria-label="Set stock for every variant"
                className="min-h-[38px] w-24 border border-border bg-white px-2.5 py-1 text-xs focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
              />
              <button
                type="button"
                onClick={applyBulkStock}
                disabled={bulkStock === ""}
                className="inline-flex min-h-[38px] items-center gap-1 border border-border bg-white px-3 py-1.5 text-[11px] uppercase tracking-[0.1em] hover:bg-neutral-100 disabled:opacity-40"
              >
                Set all
              </button>
              <div className="flex items-center gap-1">
                {[0, 10, 25, 50, 100].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setBulkStock(String(preset));
                      setState((st) => ({
                        ...st,
                        variants: st.variants.map((v) => ({ ...v, stock: preset })),
                      }));
                      toast.success(`Set all variants to ${preset}`);
                    }}
                    className="min-h-[38px] border border-border bg-white px-2.5 py-1 text-[11px] uppercase font-mono tracking-wider hover:bg-neutral-100 text-muted-foreground hover:text-foreground"
                    title={`Set all variants to ${preset}`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-3 overflow-x-auto">
            <table className="w-full border border-border text-sm">
              <thead>
                <tr className="bg-neutral-50">
                  <th className="border-b border-r border-border p-2.5 text-left text-xs uppercase tracking-[0.1em]">
                    Size
                  </th>
                  {displayCols.map((c) => (
                    <th
                      key={c || "__"}
                      className="border-b border-r border-border p-2.5 text-left text-xs uppercase tracking-[0.1em]"
                    >
                      {c || "Stock"}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sizes
                  .filter((s) => s !== "")
                  .map((s) => (
                    <tr key={s}>
                      <td className="border-b border-r border-border p-2.5 text-xs font-medium uppercase tracking-[0.1em]">
                        {s}
                      </td>
                      {displayCols.map((c) => (
                        <td key={c || "__"} className="border-b border-r border-border p-2">
                          <input
                            type="number"
                            min={0}
                            value={stockMap.get(keyFor(s, c)) ?? DEFAULT_STOCK}
                            onChange={(e) =>
                              setCellStock(s, c, Math.max(0, Number(e.target.value) || 0))
                            }
                            className="min-h-[38px] w-24 border border-border bg-white px-2.5 py-1 text-center text-sm font-medium focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <aside className="space-y-5">
        <div>
          <div className="flex items-baseline justify-between">
            <p className="text-xs uppercase tracking-[0.15em]">Images (max 5, ≤5MB)</p>
            {state.images.length > 1 && (
              <span className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                Drag to reorder
              </span>
            )}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {state.images.map((url, i) => {
              const isDragging = dragIndex === i;
              const isTarget = overIndex === i && dragIndex !== null && dragIndex !== i;
              return (
                <div
                  key={url}
                  draggable
                  onDragStart={(e) => {
                    setDragIndex(i);
                    e.dataTransfer.effectAllowed = "move";
                    // Firefox requires data to be set for drag to start
                    try {
                      e.dataTransfer.setData("text/plain", String(i));
                    } catch {
                      /* noop */
                    }
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                  }}
                  onDragEnter={() => setOverIndex(i)}
                  onDragLeave={(e) => {
                    // Only clear if leaving the tile entirely
                    if (
                      !(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node | null)
                    ) {
                      setOverIndex((cur) => (cur === i ? null : cur));
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragIndex !== null) reorderImages(dragIndex, i);
                    setDragIndex(null);
                    setOverIndex(null);
                  }}
                  onDragEnd={() => {
                    setDragIndex(null);
                    setOverIndex(null);
                  }}
                  className={`relative border cursor-move select-none transition-opacity ${
                    isDragging
                      ? "opacity-40 border-foreground"
                      : isTarget
                        ? "border-foreground border-dashed"
                        : "border-border"
                  }`}
                >
                  <div className="aspect-square w-full bg-neutral-100 flex items-center justify-center overflow-hidden">
                    <img
                      src={url}
                      alt=""
                      loading="lazy"
                      draggable={false}
                      className="max-h-full max-w-full object-contain p-1 pointer-events-none"
                    />
                  </div>
                  {i === 0 && (
                    <span className="absolute left-1 top-1 bg-foreground px-1.5 py-0.5 text-[9px] uppercase tracking-[0.15em] text-background">
                      Cover
                    </span>
                  )}
                  <div className="absolute inset-x-0 bottom-0 flex justify-between bg-background/90 p-1">
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => move(i, -1)}
                        aria-label="Move image up"
                        className="px-1 text-xs text-muted-foreground hover:text-foreground disabled:opacity-30"
                        disabled={i === 0}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        onClick={() => move(i, 1)}
                        aria-label="Move image down"
                        className="px-1 text-xs text-muted-foreground hover:text-foreground disabled:opacity-30"
                        disabled={i === state.images.length - 1}
                      >
                        ↓
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeImage(i)}
                      aria-label="Remove image"
                      className="px-1 text-xs text-muted-foreground hover:text-foreground"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              );
            })}
            {state.images.length < 5 && (
              <label className="flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 border border-dashed border-border text-xs uppercase tracking-[0.1em] text-muted-foreground transition-colors hover:border-foreground hover:text-foreground">
                <Upload size={18} />
                <span>{uploading ? "Uploading…" : "Upload"}</span>
                <span className="text-[9px] tracking-[0.15em] normal-case text-muted-foreground">
                  JPG · PNG · WebP
                </span>
                <input
                  type="file"
                  multiple
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => handleUpload(e.target.files)}
                />
              </label>
            )}
          </div>
          {state.images.length === 0 && (
            <p className="mt-2 text-[11px] text-muted-foreground">
              First image becomes the product cover.
            </p>
          )}

          <p className="mt-3 text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
            Images upload directly to Cloudflare R2 and are served from the CDN public URL.
          </p>

          {/* Paste URL */}
          <div className="mt-4 space-y-2">
            <label className="block text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
              Or paste image URL
            </label>
            <div className="flex gap-1">
              <input
                type="url"
                value={pasteUrl}
                onChange={(e) => setPasteUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addPastedUrl();
                  }
                }}
                placeholder="https://…"
                className="flex-1 min-w-0 border border-border bg-white px-2 py-1.5 text-xs focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
              />
              <button
                type="button"
                onClick={addPastedUrl}
                disabled={state.images.length >= 5 || !pasteUrl.trim()}
                className="inline-flex items-center gap-1 border border-border px-2 py-1.5 text-[10px] uppercase tracking-[0.15em] hover:bg-neutral-100 disabled:opacity-40"
              >
                <LinkIcon size={12} /> Add
              </button>
            </div>
          </div>
        </div>

        <div>
          <p className="text-xs uppercase tracking-[0.15em]">Homepage sections</p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Toggle whether this product appears in each manually-curated homepage section.
          </p>
          <div className="mt-3 space-y-2">
            {!blocksLoaded ? (
              <p className="text-[11px] text-muted-foreground">Loading…</p>
            ) : blocks.length === 0 ? (
              <p className="text-[11px] text-muted-foreground">
                No manual sections. Create one in Admin → Homepage.
              </p>
            ) : (
              blocks.map((b) => {
                const checked = selectedBlockIds.has(b.id);
                return (
                  <label
                    key={b.id}
                    className="flex cursor-pointer items-center gap-2 border border-border px-3 py-2 text-sm"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        setSelectedBlockIds((prev) => {
                          const next = new Set(prev);
                          if (e.target.checked) next.add(b.id);
                          else next.delete(b.id);
                          return next;
                        });
                      }}
                    />
                    <span className="flex-1 truncate">{b.title}</span>
                    <span className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                      {b.type}
                    </span>
                  </label>
                );
              })
            )}
          </div>
        </div>

        {/* Readiness checklist — shows what still needs attention before publishing. */}
        <div className="border border-border p-3">
          <p className="text-xs uppercase tracking-[0.15em]">Readiness</p>
          <ul className="mt-3 space-y-1.5">
            {checklist.map((c) => (
              <li key={c.label} className="flex items-start gap-2 text-[12px]">
                <span
                  aria-hidden
                  className={`mt-[2px] inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center border text-[9px] leading-none ${
                    c.ok
                      ? "border-foreground bg-foreground text-background"
                      : "border-border text-transparent"
                  }`}
                >
                  ✓
                </span>
                <span className={c.ok ? "text-muted-foreground" : "text-foreground"}>
                  {c.label}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[11px] text-muted-foreground">
            {checklistDone}/{checklist.length} complete
            {state.active ? "" : " · saved as a draft (inactive)"}
          </p>
        </div>

        <div className="sticky bottom-0 -mx-1 space-y-2 bg-background/95 px-1 py-3 backdrop-blur">
          {dirty && !busy && (
            <p className="text-[11px] uppercase tracking-[0.15em] text-amber-700">
              Unsaved changes
            </p>
          )}
          <button
            type="submit"
            disabled={busy}
            className="btn-elenorm min-h-[48px] w-full disabled:opacity-50 text-xs uppercase tracking-[0.15em] font-medium"
          >
            {busy ? "Saving…" : dirty ? "Save changes" : "Save Product"}
          </button>
          <p className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
            {totalStock.toLocaleString("en-BD")} units · {state.variants.length} variant
            {state.variants.length === 1 ? "" : "s"} · {state.images.length} image
            {state.images.length === 1 ? "" : "s"}
          </p>
        </div>
      </aside>

      <style>{`
        .form-i { width: 100%; border: 1px solid var(--color-border); background: #fff; padding: 0.625rem 0.75rem; font-size: 0.875rem; transition: border-color 180ms ease; }
        .form-i:focus { outline: none; border-color: var(--color-foreground); }
      `}</style>
    </form>
  );
}

function SectionHeader({ title }: { title: string }) {
  return (
    <div className="flex items-center gap-3 border-b border-border pb-2">
      <span className="text-[11px] uppercase tracking-[0.25em] text-muted-foreground">{title}</span>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="text-xs uppercase tracking-[0.15em]">{label}</span>
      <div className="mt-2">{children}</div>
    </label>
  );
}
