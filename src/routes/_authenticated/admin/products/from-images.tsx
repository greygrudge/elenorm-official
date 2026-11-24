/**
 * AI helper: upload photos and let the AI draft product names/descriptions.
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute, Link } from "@tanstack/react-router";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader } from "@/components/patterns/admin";
import { supabase } from "@/integrations/supabase/client";
import { generateProductsFromImages } from "@/lib/ai.functions";
import { getAiFeatureAudit } from "@/lib/ai/ai-config.functions";
import { ArrowLeft, Upload, Sparkles, Pencil, AlertCircle, X } from "lucide-react";

export const Route = createFileRoute("/_authenticated/admin/products/from-images")({
  head: () => ({
    meta: [
      { title: "AI: Products from Images — Admin | ELENORM" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: FromImagesPage,
  errorComponent: adminErrorComponent("products from images"),
  notFoundComponent: AdminNotFound,
});

type ItemStatus = "queued" | "uploading" | "ready" | "generating" | "created" | "error";
type Item = {
  key: string;
  file: File;
  previewUrl: string;
  storageUrl?: string;
  storagePath?: string;
  status: ItemStatus;
  message?: string;
  productId?: string;
  productSlug?: string;
  productName?: string;
  active?: boolean;
};

type Defaults = {
  price_bdt: number;
  compare_at_price_bdt: number | null;
  category: string;
  sizes: string[];
  stock_per_size: number;
  fabric: string;
  gsm: string;
  fit: string;
  color: string;
  care: string;
  auto_activate: boolean;
};

const MAX = 10;
const DEFAULT_SIZES = ["S", "M", "L", "XL", "XXL"];
const CATEGORY_SUGGESTIONS = [
  "T-Shirts",
  "Polo",
  "Shirts",
  "Hoodies",
  "Trousers",
  "Jackets",
  "Accessories",
];
const STORAGE_KEY = "elenorm_from_images_defaults";

function loadDefaults(): Defaults {
  try {
    const raw = typeof window !== "undefined" ? localStorage.getItem(STORAGE_KEY) : null;
    if (raw) return { ...defaultDefaults(), ...JSON.parse(raw) };
  } catch {
    /* best-effort */
  }
  return defaultDefaults();
}
function defaultDefaults(): Defaults {
  return {
    price_bdt: 0,
    compare_at_price_bdt: null,
    category: "",
    sizes: ["M", "L", "XL"],
    stock_per_size: 10,
    fabric: "",
    gsm: "",
    fit: "",
    color: "",
    care: "",
    auto_activate: true,
  };
}

function FromImagesPage() {
  const generate = useServerFn(generateProductsFromImages);
  const audit = useServerFn(getAiFeatureAudit);
  const auditQ = useQuery({ queryKey: ["ai-audit"], queryFn: () => audit() });
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const [defs, setDefs] = useState<Defaults>(() => loadDefaults());

  const feature = auditQ.data?.features.find((f: any) => f.id === "product.image_analysis");
  const disabled = auditQ.isSuccess && feature && !feature.enabled;
  const disabledReasons: string[] = feature?.reasons ?? [];

  function persistDefs(next: Defaults) {
    setDefs(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* best-effort */
    }
  }

  function addFiles(files: FileList | null) {
    if (!files) return;
    const remaining = MAX - items.length;
    if (remaining <= 0) {
      toast.error(`Max ${MAX} images per batch`);
      return;
    }
    const next: Item[] = [];
    for (const f of Array.from(files).slice(0, remaining)) {
      if (!/^image\/(jpeg|png|webp)$/.test(f.type)) {
        toast.error(`${f.name}: only JPG/PNG/WebP`);
        continue;
      }
      if (f.size > 5 * 1024 * 1024) {
        toast.error(`${f.name}: exceeds 5MB`);
        continue;
      }
      next.push({
        key: crypto.randomUUID(),
        file: f,
        previewUrl: URL.createObjectURL(f),
        status: "queued",
      });
    }
    setItems((prev) => [...prev, ...next]);
  }

  function removeItem(key: string) {
    setItems((prev) => prev.filter((i) => i.key !== key));
  }
  function update(key: string, patch: Partial<Item>) {
    setItems((prev) => prev.map((i) => (i.key === key ? { ...i, ...patch } : i)));
  }

  async function uploadOne(it: Item): Promise<Item> {
    update(it.key, { status: "uploading" });
    const safeName = it.file.name.replace(/[^a-zA-Z0-9.-]/g, "_");
    const key = `products/${crypto.randomUUID()}-${safeName}`;
    const { uploadToR2WithProgress } = await import("@/lib/storage-upload");
    const res = await uploadToR2WithProgress({
      file: it.file,
      name: it.file.name,
      presign: { mode: "admin", area: "products", key, contentType: it.file.type },
    });
    const updated = {
      ...it,
      status: "ready" as ItemStatus,
      storageUrl: res.publicUrl,
      storagePath: res.key,
    };
    update(it.key, updated);
    return updated;
  }

  async function run() {
    if (items.length === 0) {
      toast.error("Add at least one image");
      return;
    }
    setBusy(true);
    try {
      const uploaded: Item[] = [];
      for (const it of items) {
        if (it.status === "created") {
          uploaded.push(it);
          continue;
        }
        try {
          const u = await uploadOne(it);
          uploaded.push(u);
        } catch (e: any) {
          update(it.key, { status: "error", message: e?.message ?? "Upload failed" });
        }
      }
      const toGenerate = uploaded.filter((u) => u.status === "ready" && u.storageUrl);
      if (toGenerate.length === 0) {
        toast.error("Nothing to send to AI");
        setBusy(false);
        return;
      }

      for (const u of toGenerate) update(u.key, { status: "generating" });
      const res = await generate({
        data: {
          images: toGenerate.map((u) => ({ url: u.storageUrl!, storage_path: u.storagePath })),
          defaults: defs,
        },
      });

      const byUrl = new Map(res.results.map((r: any) => [r.url, r]));
      for (const u of toGenerate) {
        const r: any = byUrl.get(u.storageUrl!);
        if (!r) {
          update(u.key, { status: "error", message: "No response" });
          continue;
        }
        if (r.error) {
          update(u.key, { status: "error", message: r.error });
          continue;
        }
        update(u.key, {
          status: "created",
          productId: r.id,
          productSlug: r.slug,
          productName: r.name,
          active: r.active,
          message: r.reason,
        });
      }

      const created = res.results.filter((r: any) => r.id).length;
      const activated = res.results.filter((r: any) => r.active).length;
      const errors = res.results.filter((r: any) => r.error).length;
      toast.success(
        `${created} product${created === 1 ? "" : "s"} created · ${activated} active${errors ? ` · ${errors} failed` : ""}`,
      );
    } catch (e: any) {
      toast.error(e?.message ?? "AI generation failed");
    } finally {
      setBusy(false);
    }
  }

  function toggleSize(s: string) {
    persistDefs({
      ...defs,
      sizes: defs.sizes.includes(s) ? defs.sizes.filter((x) => x !== s) : [...defs.sizes, s],
    });
  }

  return (
    <AdminShell>
      <Link
        to="/admin/products"
        className="inline-flex items-center gap-2 text-xs uppercase tracking-[0.15em] text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft size={12} /> Back to products
      </Link>
      <div className="mt-4">
        <AdminPageHeader
          eyebrow="Catalog · AI"
          title="Create products from images"
          description={`Set the shared defaults once (price, sizes, stock, fabric, category), then upload up to ${MAX} photos. AI writes the name, description, SEO, and tags for each — everything else comes from the panel below. Products auto-activate when price and stock are set.`}
        />
      </div>

      {disabled && (
        <div className="mt-6 border border-destructive/40 bg-destructive/5 p-4 text-sm">
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
            <div>
              <p className="font-medium">This feature is disabled.</p>
              <p className="mt-1 text-muted-foreground">{disabledReasons.join(" · ")}</p>
              <p className="mt-2 text-xs">
                Fix this in{" "}
                <Link to="/admin/ai/settings" className="underline">
                  AI Settings
                </Link>
                .
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Defaults panel */}
      <div className="mt-6 border border-border bg-neutral-50 p-4">
        <p className="text-xs uppercase tracking-[0.15em] text-muted-foreground">
          Shared defaults for this batch
        </p>
        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
          <label className="block">
            <span className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
              Price (BDT)
            </span>
            <input
              type="number"
              min={0}
              value={defs.price_bdt}
              onChange={(e) => persistDefs({ ...defs, price_bdt: Number(e.target.value) || 0 })}
              className="mt-1 w-full border border-border bg-white px-3 py-2 text-sm"
            />
          </label>
          <label className="block">
            <span className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
              Compare-at price (optional)
            </span>
            <input
              type="number"
              min={0}
              value={defs.compare_at_price_bdt ?? ""}
              onChange={(e) =>
                persistDefs({
                  ...defs,
                  compare_at_price_bdt: e.target.value ? Number(e.target.value) : null,
                })
              }
              className="mt-1 w-full border border-border bg-white px-3 py-2 text-sm"
            />
          </label>
          <label className="block">
            <span className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
              Category
            </span>
            <input
              list="category-sug"
              value={defs.category}
              onChange={(e) => persistDefs({ ...defs, category: e.target.value })}
              placeholder="Leave blank to let AI decide"
              className="mt-1 w-full border border-border bg-white px-3 py-2 text-sm"
            />
            <datalist id="category-sug">
              {CATEGORY_SUGGESTIONS.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </label>

          <div className="md:col-span-2">
            <span className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
              Sizes
            </span>
            <div className="mt-1 flex flex-wrap gap-2">
              {DEFAULT_SIZES.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => toggleSize(s)}
                  className={`px-3 py-1.5 text-xs uppercase tracking-[0.1em] border ${defs.sizes.includes(s) ? "border-foreground bg-foreground text-background" : "border-border bg-white"}`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
          <label className="block">
            <span className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
              Stock per size
            </span>
            <input
              type="number"
              min={0}
              value={defs.stock_per_size}
              onChange={(e) =>
                persistDefs({ ...defs, stock_per_size: Number(e.target.value) || 0 })
              }
              className="mt-1 w-full border border-border bg-white px-3 py-2 text-sm"
            />
          </label>

          <label className="block">
            <span className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
              Fabric
            </span>
            <input
              value={defs.fabric}
              onChange={(e) => persistDefs({ ...defs, fabric: e.target.value })}
              placeholder="e.g. 100% cotton"
              className="mt-1 w-full border border-border bg-white px-3 py-2 text-sm"
            />
          </label>
          <label className="block">
            <span className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
              GSM
            </span>
            <input
              value={defs.gsm}
              onChange={(e) => persistDefs({ ...defs, gsm: e.target.value })}
              placeholder="e.g. 240"
              className="mt-1 w-full border border-border bg-white px-3 py-2 text-sm"
            />
          </label>
          <label className="block">
            <span className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
              Fit
            </span>
            <input
              value={defs.fit}
              onChange={(e) => persistDefs({ ...defs, fit: e.target.value })}
              placeholder="Regular / Oversized"
              className="mt-1 w-full border border-border bg-white px-3 py-2 text-sm"
            />
          </label>
          <label className="block">
            <span className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
              Base color (variant)
            </span>
            <input
              value={defs.color}
              onChange={(e) => persistDefs({ ...defs, color: e.target.value })}
              placeholder="Optional"
              className="mt-1 w-full border border-border bg-white px-3 py-2 text-sm"
            />
          </label>
          <label className="block md:col-span-2">
            <span className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
              Care instructions
            </span>
            <input
              value={defs.care}
              onChange={(e) => persistDefs({ ...defs, care: e.target.value })}
              placeholder="Machine wash cold, tumble dry low"
              className="mt-1 w-full border border-border bg-white px-3 py-2 text-sm"
            />
          </label>
        </div>
        <label className="mt-3 inline-flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            checked={defs.auto_activate}
            onChange={(e) => persistDefs({ ...defs, auto_activate: e.target.checked })}
          />
          Auto-activate products when price and stock are set
        </label>
      </div>

      <div className="mt-6">
        <label className="inline-flex cursor-pointer items-center gap-2 border border-border px-3 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100">
          <Upload size={12} /> Add images
          <input
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => {
              addFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
        <span className="ml-3 text-xs text-muted-foreground">
          {items.length} / {MAX}
        </span>
      </div>

      {items.length > 0 && (
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {items.map((it) => (
            <div key={it.key} className="border border-border">
              <div className="aspect-square flex items-center justify-center bg-neutral-100 overflow-hidden">
                <img src={it.previewUrl} alt="" className="max-h-full max-w-full object-contain" />
              </div>
              <div className="p-2 space-y-1">
                <p className="truncate text-xs">{it.productName ?? it.file.name}</p>
                <p className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                  {it.status}
                  {it.status === "created" && (
                    <span
                      className={`ml-1 border px-1 ${it.active ? "border-foreground bg-foreground text-background" : "border-border"}`}
                    >
                      {it.active ? "active" : "draft"}
                    </span>
                  )}
                </p>
                {it.message && <p className="text-[10px] text-muted-foreground">{it.message}</p>}
                <div className="flex items-center justify-between pt-1">
                  {it.productId ? (
                    <Link
                      to="/admin/products/$id"
                      params={{ id: it.productId }}
                      className="inline-flex items-center gap-1 text-[10px] uppercase tracking-[0.15em] hover:underline"
                    >
                      <Pencil size={10} /> Edit
                    </Link>
                  ) : (
                    <span />
                  )}
                  {it.status !== "created" && (
                    <button
                      onClick={() => removeItem(it.key)}
                      disabled={busy}
                      className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground hover:text-foreground disabled:opacity-40"
                    >
                      <X size={10} className="inline" /> Remove
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="mt-6 flex gap-2">
        <button
          onClick={run}
          disabled={!!disabled || busy || items.length === 0}
          className="btn-elenorm inline-flex items-center gap-2 disabled:opacity-50"
        >
          <Sparkles size={14} /> {busy ? "Working…" : "Analyze and create products"}
        </button>
      </div>
    </AdminShell>
  );
}
