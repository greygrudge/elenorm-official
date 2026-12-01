/**
 * In-admin AI chat assistant for staff (ask questions about orders, products, customers).
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute } from "@tanstack/react-router";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader } from "@/components/patterns/admin";
import { generateProductAssistantPack, analyzeProductImage } from "@/lib/ai/ai-assistant.functions";
import { adminFirecrawlExtractProduct } from "@/lib/firecrawl.functions";
import { Sparkles, Image as ImageIcon, Loader2, Copy, Globe } from "lucide-react";

export const Route = createFileRoute("/_authenticated/admin/ai/assistant")({
  head: () => ({
    meta: [{ title: "Product Assistant — ELENORM Admin" }, { name: "robots", content: "noindex" }],
  }),
  component: AssistantPage,
  errorComponent: adminErrorComponent("product assistant"),
  notFoundComponent: AdminNotFound,
});

type Pack = {
  name?: string;
  short_description?: string;
  long_description?: string;
  bullets?: string[];
  seo_title?: string;
  meta_description?: string;
  slug?: string;
  tags?: string[];
  keywords?: string[];
  care_instructions?: string;
  material_details?: string;
  size_recommendation?: string;
  washing_instructions?: string;
};
type Attrs = Record<string, any>;

function AssistantPage() {
  const gen = useServerFn(generateProductAssistantPack);
  const analyze = useServerFn(analyzeProductImage);
  const extractUrl = useServerFn(adminFirecrawlExtractProduct);

  const [sourceUrl, setSourceUrl] = useState("");
  const [form, setForm] = useState({
    name: "",
    category: "T-shirt",
    fabric: "",
    gsm: "",
    fit: "",
    color: "",
    keywords: "",
    tone: "",
  });
  const [imageUrls, setImageUrls] = useState<string[]>([]);
  const [newImg, setNewImg] = useState("");
  const [pack, setPack] = useState<Pack | null>(null);
  const [attrs, setAttrs] = useState<Attrs | null>(null);
  const [busy, setBusy] = useState<"gen" | "analyze" | "scrape" | null>(null);
  const [meta, setMeta] = useState<any>(null);

  const onScrapeUrl = async () => {
    if (!sourceUrl.trim()) {
      toast.error("Enter a URL to scrape");
      return;
    }
    setBusy("scrape");
    try {
      const r = await extractUrl({ data: { url: sourceUrl.trim() } });
      setForm((f) => ({
        ...f,
        name: r.name || f.name,
        category: r.category || f.category,
        color: r.variants[0]?.color || f.color,
      }));
      if (r.images.length > 0) {
        setImageUrls((prev) => Array.from(new Set([...prev, ...r.images])).slice(0, 6));
      }
      toast.success("Brief pre-filled from URL via Firecrawl");
    } catch (e: any) {
      toast.error(e?.message ?? "Scrape failed");
    } finally {
      setBusy(null);
    }
  };

  const upd = (k: string, v: string) => setForm({ ...form, [k]: v });
  const addImg = () => {
    if (!newImg.trim()) return;
    setImageUrls([...imageUrls, newImg.trim()]);
    setNewImg("");
  };
  const removeImg = (i: number) => setImageUrls(imageUrls.filter((_, idx) => idx !== i));

  const onGen = async () => {
    if (!form.name.trim()) {
      toast.error("Product name required");
      return;
    }
    setBusy("gen");
    setPack(null);
    try {
      const r = await gen({
        data: { ...form, imageUrls: imageUrls.length ? imageUrls : undefined },
      });
      setPack(r.pack);
      setMeta(r.meta);
      toast.success("Generated");
    } catch (e: any) {
      toast.error(e?.message ?? "Failed");
    } finally {
      setBusy(null);
    }
  };
  const onAnalyze = async () => {
    if (imageUrls.length === 0) {
      toast.error("Add at least one image URL");
      return;
    }
    setBusy("analyze");
    setAttrs(null);
    try {
      const r = await analyze({ data: { imageUrls } });
      setAttrs(r.attributes);
      setMeta(r.meta);
      // Auto-fill known fields
      const a = r.attributes as any;
      setForm((f) => ({
        ...f,
        category: a.clothing_type || f.category,
        fit: a.fit || f.fit,
        color: a.color || f.color,
      }));
      toast.success("Image analyzed");
    } catch (e: any) {
      toast.error(e?.message ?? "Failed");
    } finally {
      setBusy(null);
    }
  };
  const copy = (t: string) => {
    navigator.clipboard.writeText(t);
    toast.success("Copied");
  };

  return (
    <AdminShell>
      <AdminPageHeader
        eyebrow="AI Studio"
        title="Product Assistant"
        description="Generate the full content pack for a product (name, descriptions, SEO, slug, tags, care) and analyze product photos for attributes. Everything runs through the AI Orchestrator using your configured provider."
      />

      <div className="mt-8 grid gap-8 lg:grid-cols-[420px_1fr]">
        {/* Input */}
        <div className="space-y-4 border border-border p-6">
          <div className="space-y-2 border-b border-border pb-4">
            <label className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
              Pre-fill from URL (Firecrawl)
            </label>
            <div className="flex gap-2">
              <input
                type="url"
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                placeholder="https://… (reference product URL)"
                className="flex-1 border border-border bg-background px-3 py-1.5 text-xs font-mono"
              />
              <button
                type="button"
                onClick={onScrapeUrl}
                disabled={!!busy || !sourceUrl.trim()}
                className="inline-flex items-center gap-1.5 border border-border bg-background px-3 py-1.5 text-xs hover:bg-muted disabled:opacity-50"
              >
                {busy === "scrape" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Globe className="h-3.5 w-3.5" />
                )}
                Scrape
              </button>
            </div>
          </div>
          <h2 className="text-sm uppercase tracking-[0.25em]">Brief</h2>
          <Field label="Product name*" value={form.name} onChange={(v) => upd("name", v)} />
          <div className="grid grid-cols-2 gap-3">
            <Field label="Category" value={form.category} onChange={(v) => upd("category", v)} />
            <Field
              label="Fit"
              value={form.fit}
              onChange={(v) => upd("fit", v)}
              placeholder="Regular, Oversized…"
            />
            <Field
              label="Fabric"
              value={form.fabric}
              onChange={(v) => upd("fabric", v)}
              placeholder="100% cotton…"
            />
            <Field label="GSM" value={form.gsm} onChange={(v) => upd("gsm", v)} placeholder="220" />
            <Field label="Color" value={form.color} onChange={(v) => upd("color", v)} />
            <Field
              label="Tone"
              value={form.tone}
              onChange={(v) => upd("tone", v)}
              placeholder="premium, understated"
            />
          </div>
          <Field
            label="Target keywords"
            value={form.keywords}
            onChange={(v) => upd("keywords", v)}
            placeholder="oversized tee, black tee"
          />

          <div className="pt-2">
            <label className="text-xs uppercase tracking-wider text-muted-foreground">
              Reference images
            </label>
            <div className="mt-2 space-y-2">
              {imageUrls.map((u, i) => (
                <div key={i} className="flex items-center gap-2 border border-border p-2">
                  <img src={u} alt="" className="h-10 w-10 object-cover" />
                  <span className="truncate text-xs">{u}</span>
                  <button
                    className="ml-auto text-xs text-destructive hover:underline"
                    onClick={() => removeImg(i)}
                  >
                    Remove
                  </button>
                </div>
              ))}
              <div className="flex gap-2">
                <input
                  value={newImg}
                  onChange={(e) => setNewImg(e.target.value)}
                  placeholder="https://… or data:image/… (paste URL)"
                  className="flex-1 border border-border bg-background px-3 py-2 text-sm"
                />
                <button
                  onClick={addImg}
                  className="border border-border bg-background px-3 py-2 text-sm hover:bg-muted"
                >
                  Add
                </button>
              </div>
              <p className="text-xs text-muted-foreground">
                Public image URLs or base64 data URLs. Max 6.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 pt-2">
            <button
              onClick={onGen}
              disabled={!!busy}
              className="inline-flex items-center gap-2 bg-foreground px-4 py-2 text-sm text-background hover:opacity-90 disabled:opacity-50"
            >
              {busy === "gen" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              Generate content pack
            </button>
            <button
              onClick={onAnalyze}
              disabled={!!busy || imageUrls.length === 0}
              className="inline-flex items-center gap-2 border border-border bg-background px-4 py-2 text-sm hover:bg-muted disabled:opacity-50"
            >
              {busy === "analyze" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ImageIcon className="h-4 w-4" />
              )}
              Analyze image(s)
            </button>
          </div>
          {meta && (
            <p className="text-xs text-muted-foreground">
              {meta.provider} · {meta.model} · {(meta.tokensInput ?? 0) + (meta.tokensOutput ?? 0)}{" "}
              tokens · ${Number(meta.costUsd ?? 0).toFixed(4)} · {meta.durationMs}ms
              {meta.usedFallback ? " · used fallback" : ""}
            </p>
          )}
        </div>

        {/* Output */}
        <div className="space-y-6">
          {attrs && (
            <div className="border border-border p-6">
              <div className="flex items-center justify-between">
                <h2 className="text-sm uppercase tracking-[0.25em]">Detected attributes</h2>
                <button
                  onClick={() => copy(JSON.stringify(attrs, null, 2))}
                  className="inline-flex items-center gap-1 text-xs hover:underline"
                >
                  <Copy className="h-3 w-3" /> Copy JSON
                </button>
              </div>
              <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                {Object.entries(attrs).map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-xs uppercase tracking-wider text-muted-foreground">
                      {k.replaceAll("_", " ")}
                    </dt>
                    <dd className="mt-0.5">{Array.isArray(v) ? v.join(", ") : String(v)}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}

          {pack && (
            <div className="border border-border p-6 space-y-5">
              <h2 className="text-sm uppercase tracking-[0.25em]">Content pack</h2>
              <Out label="Name" value={pack.name} onCopy={copy} />
              <Out label="Slug" value={pack.slug} onCopy={copy} />
              <Out label="Short description" value={pack.short_description} onCopy={copy} multi />
              <Out label="Long description" value={pack.long_description} onCopy={copy} multi />
              {pack.bullets && (
                <div>
                  <OutLabel
                    label="Bullets"
                    onCopy={() => copy(pack.bullets!.map((b) => `• ${b}`).join("\n"))}
                  />
                  <ul className="mt-2 list-disc space-y-1 pl-6 text-sm">
                    {pack.bullets.map((b, i) => (
                      <li key={i}>{b}</li>
                    ))}
                  </ul>
                </div>
              )}
              <Out label="SEO title" value={pack.seo_title} onCopy={copy} />
              <Out label="Meta description" value={pack.meta_description} onCopy={copy} multi />
              {pack.tags && <ChipList label="Tags" items={pack.tags} onCopy={copy} />}
              {pack.keywords && <ChipList label="Keywords" items={pack.keywords} onCopy={copy} />}
              <Out label="Care instructions" value={pack.care_instructions} onCopy={copy} multi />
              <Out label="Material details" value={pack.material_details} onCopy={copy} multi />
              <Out
                label="Size recommendation"
                value={pack.size_recommendation}
                onCopy={copy}
                multi
              />
              <Out
                label="Washing instructions"
                value={pack.washing_instructions}
                onCopy={copy}
                multi
              />
            </div>
          )}

          {!pack && !attrs && (
            <div className="border border-dashed border-border p-12 text-center text-sm text-muted-foreground">
              Fill in the brief and click Generate.
            </div>
          )}
        </div>
      </div>
    </AdminShell>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <div>
      <label className="text-xs uppercase tracking-wider text-muted-foreground">{label}</label>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
      />
    </div>
  );
}
function OutLabel({ label, onCopy }: { label: string; onCopy?: () => void }) {
  return (
    <div className="flex items-center justify-between">
      <p className="text-xs uppercase tracking-wider text-muted-foreground">{label}</p>
      {onCopy && (
        <button onClick={onCopy} className="inline-flex items-center gap-1 text-xs hover:underline">
          <Copy className="h-3 w-3" /> Copy
        </button>
      )}
    </div>
  );
}
function Out({
  label,
  value,
  onCopy,
  multi,
}: {
  label: string;
  value?: string;
  onCopy: (t: string) => void;
  multi?: boolean;
}) {
  if (!value) return null;
  return (
    <div>
      <OutLabel label={label} onCopy={() => onCopy(value)} />
      {multi ? (
        <p className="mt-1 whitespace-pre-wrap text-sm">{value}</p>
      ) : (
        <p className="mt-1 text-sm font-medium">{value}</p>
      )}
    </div>
  );
}
function ChipList({
  label,
  items,
  onCopy,
}: {
  label: string;
  items: string[];
  onCopy: (t: string) => void;
}) {
  return (
    <div>
      <OutLabel label={label} onCopy={() => onCopy(items.join(", "))} />
      <div className="mt-2 flex flex-wrap gap-1.5">
        {items.map((t, i) => (
          <span key={i} className="border border-border px-2 py-0.5 text-xs">
            {t}
          </span>
        ))}
      </div>
    </div>
  );
}
