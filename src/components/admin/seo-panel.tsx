/**
 * SEO Panel — admin editor for the extended SEO fields on a CMS page.
 * Includes live Google + Facebook + Twitter preview cards, character
 * counters with soft limits, and validation hints for missing fields.
 */
import { useMemo } from "react";
import type { CmsPageRow } from "@/lib/cms.functions";
import { EnterpriseImagePicker } from "@/components/enterprise-image-picker";
import { AlertCircle, Check } from "lucide-react";

type PageMeta = Partial<CmsPageRow> & Record<string, unknown>;

const SOFT_LIMITS = {
  title: 60,
  desc: 155,
  og_title: 60,
  og_desc: 200,
};

export function SeoPanel({
  meta,
  setMeta,
  pageId,
  slug,
}: {
  meta: PageMeta;
  setMeta: (patch: PageMeta) => void;
  pageId: string;
  slug: string;
}) {
  const title = (meta.seo_title as string) || (meta.title as string) || "";
  const desc = (meta.seo_description as string) || "";
  const ogTitle = (meta.og_title as string) || title;
  const ogDesc = (meta.og_description as string) || desc;
  const ogImage = (meta.og_image_url as string) || "";
  const canonical =
    (meta.canonical_url as string) || `https://www.elenormbd.shop/p/${slug}`;
  const robotsIndex = meta.robots_index !== false;
  const robotsFollow = meta.robots_follow !== false;
  const keywords = (meta.keywords as string[]) || [];
  const author = (meta.author as string) || "";
  const twitterCard = (meta.twitter_card as string) || "summary_large_image";
  const twitterImage = (meta.twitter_image_url as string) || ogImage;
  const ogType = (meta.og_type as string) || "website";

  const warnings = useMemo(() => {
    const w: string[] = [];
    if (!title || title.length < 20) w.push("Title is short — aim for 40–60 characters.");
    if (title.length > SOFT_LIMITS.title)
      w.push(`Title exceeds ${SOFT_LIMITS.title} chars — search results will truncate.`);
    if (!desc) w.push("Meta description is empty.");
    if (desc.length > SOFT_LIMITS.desc)
      w.push(`Meta description exceeds ${SOFT_LIMITS.desc} chars — will truncate.`);
    if (!ogImage) w.push("No Open Graph image set — social shares will use a fallback.");
    if (!robotsIndex) w.push("Robots: noindex — this page will be hidden from search engines.");
    return w;
  }, [title, desc, ogImage, robotsIndex]);

  return (
    <div className="space-y-4">
      {/* Validation panel */}
      {warnings.length > 0 ? (
        <div className="border border-amber-500/40 bg-amber-50/40 dark:bg-amber-950/20 p-3 text-xs space-y-1">
          {warnings.map((w) => (
            <div key={w} className="flex items-start gap-2">
              <AlertCircle className="h-3.5 w-3.5 mt-0.5 text-amber-600 shrink-0" />
              <span>{w}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="border border-emerald-500/40 bg-emerald-50/40 dark:bg-emerald-950/20 p-3 text-xs flex items-center gap-2">
          <Check className="h-3.5 w-3.5 text-emerald-600" />
          <span>Metadata looks good.</span>
        </div>
      )}

      {/* Basic */}
      <Section title="Basic">
        <FieldWithCounter
          label="SEO title"
          value={title}
          soft={SOFT_LIMITS.title}
          onChange={(v) => setMeta({ ...meta, seo_title: v })}
        />
        <TextareaWithCounter
          label="Meta description"
          value={desc}
          soft={SOFT_LIMITS.desc}
          rows={3}
          onChange={(v) => setMeta({ ...meta, seo_description: v })}
        />
        <Field label="Canonical URL">
          <input
            value={(meta.canonical_url as string) ?? ""}
            onChange={(e) => setMeta({ ...meta, canonical_url: e.target.value || null })}
            className="w-full border border-input bg-background px-3 py-2 text-sm"
            placeholder="Leave blank to auto-generate"
          />
        </Field>
        <Field label="Keywords">
          <input
            value={keywords.join(", ")}
            onChange={(e) =>
              setMeta({
                ...meta,
                keywords: e.target.value
                  .split(",")
                  .map((s) => s.trim())
                  .filter(Boolean)
                  .slice(0, 30),
              })
            }
            className="w-full border border-input bg-background px-3 py-2 text-sm"
            placeholder="comma, separated, keywords"
          />
        </Field>
      </Section>

      {/* Social */}
      <Section title="Social sharing">
        <FieldWithCounter
          label="Open Graph title (falls back to SEO title)"
          value={(meta.og_title as string) ?? ""}
          soft={SOFT_LIMITS.og_title}
          onChange={(v) => setMeta({ ...meta, og_title: v || null })}
        />
        <TextareaWithCounter
          label="Open Graph description (falls back to meta description)"
          value={(meta.og_description as string) ?? ""}
          soft={SOFT_LIMITS.og_desc}
          rows={2}
          onChange={(v) => setMeta({ ...meta, og_description: v || null })}
        />
        <Field label="Open Graph image">
          <EnterpriseImagePicker
            value={(meta.og_image_url as string) ?? ""}
            onChange={(v) => setMeta({ ...meta, og_image_url: v || null })}
            area="settings"
            keyPrefix={`cms/${slug || pageId}/og`}
          />
        </Field>
        <Field label="Twitter image (optional override)">
          <EnterpriseImagePicker
            value={(meta.twitter_image_url as string) ?? ""}
            onChange={(v) => setMeta({ ...meta, twitter_image_url: v || null })}
            area="settings"
            keyPrefix={`cms/${slug || pageId}/twitter`}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="OG type">
            <select
              value={ogType}
              onChange={(e) => setMeta({ ...meta, og_type: e.target.value })}
              className="w-full border border-input bg-background px-3 py-2 text-sm"
            >
              <option value="website">website</option>
              <option value="article">article</option>
              <option value="product">product</option>
              <option value="profile">profile</option>
            </select>
          </Field>
          <Field label="Twitter card">
            <select
              value={twitterCard}
              onChange={(e) => setMeta({ ...meta, twitter_card: e.target.value })}
              className="w-full border border-input bg-background px-3 py-2 text-sm"
            >
              <option value="summary">summary</option>
              <option value="summary_large_image">summary_large_image</option>
              <option value="app">app</option>
              <option value="player">player</option>
            </select>
          </Field>
        </div>
      </Section>

      {/* Advanced */}
      <Section title="Advanced">
        <div className="flex flex-wrap gap-4">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={robotsIndex}
              onChange={(e) => setMeta({ ...meta, robots_index: e.target.checked })}
            />
            Allow indexing (index / noindex)
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={robotsFollow}
              onChange={(e) => setMeta({ ...meta, robots_follow: e.target.checked })}
            />
            Follow links (follow / nofollow)
          </label>
        </div>
        <Field label="Author">
          <input
            value={author}
            onChange={(e) => setMeta({ ...meta, author: e.target.value || null })}
            className="w-full border border-input bg-background px-3 py-2 text-sm"
            placeholder="e.g. ELENORM Editorial"
          />
        </Field>
        <Field label="Custom JSON-LD schemas (advanced)">
          <textarea
            defaultValue={JSON.stringify(meta.jsonld_schemas ?? [], null, 2)}
            onBlur={(e) => {
              try {
                const parsed = JSON.parse(e.target.value || "[]");
                if (Array.isArray(parsed)) setMeta({ ...meta, jsonld_schemas: parsed });
              } catch {
                /* keep prior value on invalid JSON */
              }
            }}
            rows={5}
            className="w-full border border-input bg-background px-3 py-2 font-mono text-xs"
            placeholder='[{"@context":"https://schema.org","@type":"Product","name":"..."}]'
          />
          <p className="mt-1 text-[10px] text-muted-foreground">
            Optional array of raw JSON-LD objects. Injected in addition to the auto-generated
            Organization / WebSite / BreadcrumbList / block schemas.
          </p>
        </Field>
      </Section>

      {/* Preview */}
      <Section title="Search preview">
        <div className="rounded border border-border p-4 bg-background">
          <div className="text-[10px] uppercase tracking-widest text-muted-foreground">Google</div>
          <div className="mt-2">
            <div className="text-[11px] text-emerald-700 truncate">{canonical}</div>
            <div className="text-[17px] leading-snug text-[#1a0dab] dark:text-[#8ab4f8] truncate">
              {title || "(no title)"}
            </div>
            <div className="mt-0.5 text-[13px] text-[#4d5156] dark:text-neutral-400 line-clamp-2">
              {desc || "(no description)"}
            </div>
          </div>
        </div>
      </Section>

      <Section title="Social preview">
        <div className="rounded border border-border overflow-hidden bg-background">
          {ogImage ? (
            <img src={ogImage} alt="" className="w-full aspect-[1.91/1] object-cover" />
          ) : (
            <div className="w-full aspect-[1.91/1] bg-muted grid place-items-center text-[11px] text-muted-foreground">
              No OG image
            </div>
          )}
          <div className="p-3">
            <div className="text-[10px] uppercase tracking-widest text-muted-foreground">
              elenormbd.shop
            </div>
            <div className="mt-1 font-medium text-sm line-clamp-1">{ogTitle || "(no title)"}</div>
            <div className="text-xs text-muted-foreground line-clamp-2">
              {ogDesc || "(no description)"}
            </div>
          </div>
        </div>
        {twitterImage && twitterImage !== ogImage ? (
          <div className="mt-3 text-[10px] text-muted-foreground">
            Twitter/X will use its own image override.
          </div>
        ) : null}
      </Section>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="border border-border p-4 space-y-3">
      <h4 className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground">{title}</h4>
      {children}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

function FieldWithCounter({
  label,
  value,
  soft,
  onChange,
}: {
  label: string;
  value: string;
  soft: number;
  onChange: (v: string) => void;
}) {
  const over = value.length > soft;
  return (
    <label className="block space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className={over ? "text-amber-600" : "text-muted-foreground"}>
          {value.length} / {soft}
        </span>
      </div>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full border border-input bg-background px-3 py-2 text-sm"
      />
    </label>
  );
}

function TextareaWithCounter({
  label,
  value,
  soft,
  rows,
  onChange,
}: {
  label: string;
  value: string;
  soft: number;
  rows: number;
  onChange: (v: string) => void;
}) {
  const over = value.length > soft;
  return (
    <label className="block space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className={over ? "text-amber-600" : "text-muted-foreground"}>
          {value.length} / {soft}
        </span>
      </div>
      <textarea
        value={value}
        rows={rows}
        onChange={(e) => onChange(e.target.value)}
        className="w-full border border-input bg-background px-3 py-2 text-sm"
      />
    </label>
  );
}
