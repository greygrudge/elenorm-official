/**
 * CmsBlockRenderer — the single component that renders any content block
 * produced by the CMS. Adds the responsive padding wrapper, applies
 * visibility rules, then dispatches to a per-kind renderer.
 *
 * Unknown kinds render nothing (defensive — allows adding new kinds
 * to the DB without breaking older bundles).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { trackCxp, useCxpImpression } from "@/lib/cms/tracker";
import { useFeatureFlag } from "@/hooks/use-feature-flag";
import { sanitizeRichHtmlClient } from "@/lib/sanitize";

import { getGlobalSectionById, type CmsBlockRow, type JsonValue } from "@/lib/cms.functions";
import {
  RESPONSIVE_DEFAULT,
  VISIBILITY_DEFAULT,
  type BlockResponsive,
  type BlockVisibility,
} from "@/lib/cms/blocks";
import {
  useVisitorClientContext,
  mergeVisitor,
  EMPTY_SERVER_PROFILE,
  type VisitorContext,
} from "@/lib/cms/visitor-context";
import { getVisitorProfile } from "@/lib/cms/visitor.functions";
import { isVisibleForVisitor } from "@/lib/cms/visibility";
import { supabase } from "@/integrations/supabase/client";
import { ProductRailBlock } from "@/components/cms/product-rail";
import { HeroSliderBlock } from "@/components/cms/hero-slider";
import {
  PromoBannerBlock,
  EditorialBlock,
  LifestyleGalleryBlock,
  VideoBlock,
  TestimonialsBlock,
} from "@/components/cms/misc-blocks";
import { TrustBadges } from "@/components/trust-badges";
import { RecentlyViewedSection } from "@/components/recently-viewed-section";
import { CmsBlockErrorBoundary } from "@/components/cms/block-error-boundary";

// ---------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------

function readObject(value: JsonValue | undefined | null): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function readResponsive(v: JsonValue): BlockResponsive {
  return { ...RESPONSIVE_DEFAULT, ...(readObject(v) as Partial<BlockResponsive>) };
}
function readVisibility(v: JsonValue): BlockVisibility {
  return { ...VISIBILITY_DEFAULT, ...(readObject(v) as Partial<BlockVisibility>) };
}

const PAD_Y: Record<string, string> = {
  none: "py-0",
  sm: "py-6",
  md: "py-12",
  lg: "py-20",
  xl: "py-28",
};
const PAD_X: Record<string, string> = {
  none: "px-0",
  sm: "px-4",
  md: "px-6",
  lg: "px-8",
  xl: "px-12",
};
const ALIGN: Record<string, string> = {
  left: "text-left",
  center: "text-center",
  right: "text-right",
};
const HIDE_DESKTOP = "max-md:block hidden";
const HIDE_TABLET = "md:max-lg:block hidden";
const HIDE_MOBILE = "md:block hidden";

function useIsLoggedIn(): boolean {
  const [state, setState] = useState(false);
  useEffect(() => {
    let alive = true;
    supabase.auth.getSession().then(({ data }) => {
      if (alive) setState(!!data.session);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => {
      if (alive) setState(!!session);
    });
    return () => {
      alive = false;
      sub.subscription.unsubscribe();
    };
  }, []);
  return state;
}

function useDevice(): "mobile" | "tablet" | "desktop" {
  const [d, setD] = useState<"mobile" | "tablet" | "desktop">("desktop");
  useEffect(() => {
    const check = () => {
      const w = window.innerWidth;
      setD(w < 768 ? "mobile" : w < 1024 ? "tablet" : "desktop");
    };
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);
  return d;
}

function useVisitorContext(): VisitorContext {
  const client = useVisitorClientContext();
  const device = useDevice();
  const { data: server } = useQuery({
    queryKey: ["cxp-visitor-profile"],
    queryFn: () => getVisitorProfile(),
    staleTime: 5 * 60_000,
    gcTime: 30 * 60_000,
  });
  return useMemo(
    () => mergeVisitor(client, server ?? EMPTY_SERVER_PROFILE, device),
    [client, server, device],
  );
}

// ---------------------------------------------------------------
// Per-kind renderers
// ---------------------------------------------------------------

type BlockProps = { cfg: Record<string, unknown>; align: string };

function HeroBlock({ cfg }: BlockProps) {
  // Locked design — matches the ELENORM master hero:
  // centered eyebrow · giant headline · muted subheading ·
  // black pill primary + outlined pill secondary. Admin edits the copy/CTAs,
  // never the layout. Background image config is intentionally ignored.
  const eyebrow = String(cfg.eyebrow || "");
  const title = String(cfg.title || "");
  const subtitle = String(cfg.subtitle || "");
  const cta1Label = String(cfg.cta_label || "");
  const cta1Href = String(cfg.cta_href || "");
  const cta2Label = String(cfg.cta2_label || "");
  const cta2Href = String(cfg.cta2_href || "");

  return (
    <section className="relative isolate flex min-h-[72vh] items-center justify-center bg-background text-foreground md:min-h-[82vh]">
      <div className="mx-auto w-full max-w-3xl px-6 py-20 text-center md:py-28">
        {eyebrow ? (
          <p
            className="text-[11px] font-medium uppercase tracking-[0.4em] text-muted-foreground animate-fade-in"
            style={{ animationDelay: "0ms", animationFillMode: "both" }}
          >
            {eyebrow}
          </p>
        ) : null}
        {title ? (
          <h1
            className="mt-6 text-5xl font-bold leading-[1.05] tracking-tight sm:text-6xl md:text-7xl animate-fade-in"
            style={{ animationDelay: "120ms", animationFillMode: "both" }}
          >
            {title}
          </h1>
        ) : null}
        {subtitle ? (
          <p
            className="mx-auto mt-8 max-w-xl text-base leading-relaxed text-muted-foreground md:text-lg animate-fade-in"
            style={{ animationDelay: "220ms", animationFillMode: "both" }}
          >
            {subtitle}
          </p>
        ) : null}
        {(cta1Label && cta1Href) || (cta2Label && cta2Href) ? (
          <div
            className="mt-12 flex flex-wrap items-center justify-center gap-4 animate-fade-in"
            style={{ animationDelay: "340ms", animationFillMode: "both" }}
          >
            {cta1Label && cta1Href ? (
              <a
                href={cta1Href}
                className="inline-flex min-h-12 items-center rounded-full bg-foreground px-10 py-3.5 text-xs font-semibold uppercase tracking-[0.25em] text-background transition-opacity hover:opacity-85"
              >
                {cta1Label}
              </a>
            ) : null}
            {cta2Label && cta2Href ? (
              <a
                href={cta2Href}
                className="inline-flex min-h-12 items-center rounded-full border-2 border-foreground bg-transparent px-10 py-3.5 text-xs font-semibold uppercase tracking-[0.25em] text-foreground transition-colors hover:bg-foreground hover:text-background"
              >
                {cta2Label}
              </a>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}


function ImageBannerBlock({ cfg }: BlockProps) {
  const image = String(cfg.image_url || "");
  const href = String(cfg.link_href || "");
  if (!image) return null;
  const contained = !!cfg.contained;
  const inner = (
    <img
      src={image}
      alt={String(cfg.image_alt || "")}
      className={contained ? "mx-auto max-w-7xl w-full h-auto" : "w-full h-auto"}
      loading="lazy"
    />
  );
  return href ? (
    <SmartLink href={href} className="block">
      {inner}
    </SmartLink>
  ) : (
    inner
  );
}

function AnnouncementBlock({ cfg }: BlockProps) {
  const body = String(cfg.body || "");
  if (!body) return null;
  const href = String(cfg.link_href || "");
  const label = String(cfg.link_label || "");
  return (
    <div className="bg-foreground text-background text-center text-sm py-2 px-4">
      {body}
      {href && label ? (
        <SmartLink href={href} className="ml-2 underline">
          {label}
        </SmartLink>
      ) : null}
    </div>
  );
}

function RichTextBlock({ cfg, align }: BlockProps) {
  return (
    <div className={`mx-auto max-w-3xl ${align}`}>
      {cfg.title ? (
        <h2 className="text-2xl font-medium tracking-tight mb-4">{String(cfg.title)}</h2>
      ) : null}
      <div
        className="prose prose-sm max-w-none"
        dangerouslySetInnerHTML={{ __html: sanitizeRichHtmlClient(String(cfg.body_html || "")) }}
      />
    </div>
  );
}

function ImageTextBlock({ cfg }: BlockProps) {
  const image = String(cfg.image_url || "");
  const imageSide = cfg.image_side === "right" ? "right" : "left";
  const imgEl = image ? (
    <img
      src={image}
      alt={String(cfg.image_alt || "")}
      className="w-full h-auto object-cover"
      loading="lazy"
    />
  ) : (
    <div className="w-full aspect-[4/5] bg-muted" />
  );
  const textEl = (
    <div className="flex flex-col justify-center">
      {cfg.title ? (
        <h2 className="text-2xl font-medium tracking-tight">{String(cfg.title)}</h2>
      ) : null}
      {cfg.body ? <p className="mt-4 text-muted-foreground">{String(cfg.body)}</p> : null}
      {cfg.cta_label && cfg.cta_href ? (
        <a
          href={String(cfg.cta_href)}
          className="mt-6 inline-block self-start border border-foreground px-5 py-2 text-xs uppercase tracking-[0.25em]"
        >
          {String(cfg.cta_label)}
        </a>
      ) : null}
    </div>
  );
  return (
    <div className="mx-auto grid max-w-7xl grid-cols-1 gap-8 md:grid-cols-2">
      {imageSide === "left" ? imgEl : textEl}
      {imageSide === "left" ? textEl : imgEl}
    </div>
  );
}

function NewsletterBlock({ cfg, align }: BlockProps) {
  return (
    <div className={`mx-auto max-w-lg ${align}`}>
      {cfg.title ? (
        <h2 className="text-2xl font-medium tracking-tight">{String(cfg.title)}</h2>
      ) : null}
      {cfg.subtitle ? <p className="mt-3 text-muted-foreground">{String(cfg.subtitle)}</p> : null}
      <form onSubmit={(e) => e.preventDefault()} className="mt-6 flex gap-2">
        <input
          type="email"
          required
          placeholder="you@example.com"
          className="flex-1 border border-input px-4 py-2 bg-background"
        />
        <button
          type="submit"
          className="border border-foreground bg-foreground px-5 py-2 text-xs uppercase tracking-[0.25em] text-background"
        >
          {String(cfg.button_label || "Subscribe")}
        </button>
      </form>
    </div>
  );
}

function FaqBlock({ cfg, align }: BlockProps) {
  const items = Array.isArray(cfg.items) ? (cfg.items as Array<{ q: string; a: string }>) : [];
  return (
    <div className={`mx-auto max-w-3xl ${align}`}>
      {cfg.title ? (
        <h2 className="text-2xl font-medium tracking-tight mb-6">{String(cfg.title)}</h2>
      ) : null}
      <div className="divide-y divide-border">
        {items.map((it, i) => (
          <details key={i} className="group py-4">
            <summary className="cursor-pointer list-none flex justify-between items-center text-left font-medium">
              {it.q}
              <span className="text-muted-foreground group-open:rotate-180 transition">▾</span>
            </summary>
            <p className="mt-3 text-muted-foreground">{it.a}</p>
          </details>
        ))}
      </div>
    </div>
  );
}

function SpacerBlock({ cfg }: BlockProps) {
  const h = Math.max(0, Math.min(400, Number(cfg.height ?? 48)));
  return <div style={{ height: `${h}px` }} aria-hidden />;
}
function DividerBlock({ cfg }: BlockProps) {
  const color = String(cfg.color || "#e5e5e5");
  return <hr className="mx-auto max-w-7xl" style={{ borderColor: color }} />;
}

function CustomHtmlBlock({ cfg }: BlockProps) {
  return (
    <div
      className="mx-auto max-w-7xl"
      dangerouslySetInnerHTML={{ __html: sanitizeRichHtmlClient(String(cfg.html || "")) }}
    />
  );
}


function FeaturedProductsBlock({ cfg, align }: BlockProps) {
  const cols = Number(cfg.columns ?? 3);
  const gridCols = cols === 4 ? "md:grid-cols-4" : cols === 2 ? "md:grid-cols-2" : "md:grid-cols-3";
  return (
    <div className={`mx-auto max-w-7xl ${align}`}>
      {cfg.eyebrow ? (
        <div className="text-xs uppercase tracking-[0.25em] text-muted-foreground">
          {String(cfg.eyebrow)}
        </div>
      ) : null}
      {cfg.title ? (
        <h2 className="text-2xl font-medium tracking-tight mt-2 mb-6">{String(cfg.title)}</h2>
      ) : null}
      <div className={`grid grid-cols-1 gap-6 ${gridCols}`}>
        <p className="col-span-full text-sm text-muted-foreground">
          Configure product source in the block editor.
        </p>
      </div>
      {cfg.cta_label && cfg.cta_href ? (
        <div className="mt-8">
          <a
            href={String(cfg.cta_href)}
            className="inline-block border border-foreground px-5 py-2 text-xs uppercase tracking-[0.25em]"
          >
            {String(cfg.cta_label)}
          </a>
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------
// Global Section reference — resolves at render time and embeds another
// page's blocks inline. Nested section_reference blocks inside the target
// are stripped to guarantee no recursion.
// ---------------------------------------------------------------

function SectionReferenceBlock({ cfg }: BlockProps) {
  const pageId = String(cfg.page_id || "");
  const { data, isLoading } = useQuery({
    enabled: !!pageId,
    queryKey: ["cms-global-section", pageId],
    queryFn: () => getGlobalSectionById({ data: { id: pageId } }),
    staleTime: 5 * 60_000,
    gcTime: 30 * 60_000,
  });
  if (!pageId) return null;
  if (isLoading || !data) return null;
  const nested = data.blocks.filter((b) => b.kind !== "section_reference" && !b.hidden);
  if (nested.length === 0) return null;
  const fallbackMap = new Map<string, CmsBlockRow>();
  for (const b of nested) fallbackMap.set(b.id, b);
  return (
    <>
      {nested.map((b) => (
        <CmsBlockRenderer key={b.id} block={b} fallbackMap={fallbackMap} />
      ))}
    </>
  );
}

// ---------------------------------------------------------------
// Flag-gated wrappers
// ---------------------------------------------------------------

/**
 * Promo banners are a merchandising surface the admin can kill instantly via
 * the `promo_banner` feature flag (e.g. a sale ends early). When the flag is
 * off the block renders nothing instead of advertising a dead promotion.
 */
function GatedPromoBanner({ cfg }: { cfg: Record<string, unknown> }) {
  // The hook defaults to enabled while flags load, so no content flash.
  const { enabled } = useFeatureFlag("promo_banner");
  if (!enabled) return null;
  return <PromoBannerBlock cfg={cfg} />;
}

// ---------------------------------------------------------------
// Dispatch
// ---------------------------------------------------------------



const RENDERERS: Record<string, (props: BlockProps) => React.ReactNode> = {
  hero: HeroBlock,
  image_banner: ImageBannerBlock,
  announcement: AnnouncementBlock,
  rich_text: RichTextBlock,
  image_text: ImageTextBlock,
  newsletter: NewsletterBlock,
  faq: FaqBlock,
  spacer: SpacerBlock,
  divider: DividerBlock,
  custom_html: CustomHtmlBlock,
  featured_products: FeaturedProductsBlock,
  product_rail: ({ cfg }) => <ProductRailBlock cfg={cfg} />,
  hero_slider: ({ cfg }) => <HeroSliderBlock cfg={cfg} />,
  promo_banner: ({ cfg }) => <GatedPromoBanner cfg={cfg} />,
  editorial: ({ cfg }) => <EditorialBlock cfg={cfg} />,
  lifestyle_gallery: ({ cfg }) => <LifestyleGalleryBlock cfg={cfg} />,
  video: ({ cfg }) => <VideoBlock cfg={cfg} />,
  testimonials: ({ cfg }) => <TestimonialsBlock cfg={cfg} />,
  trust_badges: () => <TrustBadges location="homepage" />,
  recently_viewed: () => <RecentlyViewedSection />,
  section_reference: SectionReferenceBlock,
};



export function CmsBlockRenderer({
  block,
  fallbackMap,
}: {
  block: CmsBlockRow;
  fallbackMap?: Map<string, CmsBlockRow>;
}) {
  const responsive = useMemo(() => readResponsive(block.responsive), [block.responsive]);
  const visibility = useMemo(
    () => readVisibility(block.visibility_rules),
    [block.visibility_rules],
  );
  const visitor = useVisitorContext();
  const ref = useRef<HTMLElement | null>(null);
  useCxpImpression(ref, { block_id: block.id, block_kind: block.kind });

  if (block.hidden) {
    return renderFallback(visibility, fallbackMap);
  }
  if (!isVisibleForVisitor(visibility, visitor)) {
    return renderFallback(visibility, fallbackMap);
  }
  if (visitor.device === "desktop" && !responsive.show_desktop) return null;
  if (visitor.device === "tablet" && !responsive.show_tablet) return null;
  if (visitor.device === "mobile" && !responsive.show_mobile) return null;

  const Renderer = RENDERERS[block.kind];
  if (!Renderer) return null;

  const cfg = readObject(block.config);
  const bg = responsive.background ? { backgroundColor: responsive.background } : undefined;
  // Product rails manage their own horizontal padding (so mobile cards can sit
  // flush at 16px page padding instead of stacking parent px on top of rail px).
  const isFullBleedX = block.kind === "product_rail";
  const classes = [
    PAD_Y[responsive.padding_y] ?? PAD_Y.md,
    isFullBleedX ? "px-0" : (PAD_X[responsive.padding_x] ?? PAD_X.md),
  ].join(" ");


  function onClickCapture(e: React.MouseEvent<HTMLElement>) {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    const anchor = target.closest("a,button") as HTMLElement | null;
    if (!anchor) return;
    const productHref = anchor.getAttribute("href") ?? "";
    const productMatch = /^\/products?\/([^/?#]+)/.exec(productHref);
    if (productMatch) {
      trackCxp({
        event_type: "product_click",
        block_id: block.id,
        block_kind: block.kind,
        meta: { slug: productMatch[1] },
      });
      return;
    }
    trackCxp({
      event_type: anchor.tagName === "A" ? "cta_click" : "click",
      block_id: block.id,
      block_kind: block.kind,
      meta: { href: productHref || undefined },
    });
  }

  return (
    <CmsBlockErrorBoundary blockId={block.id} blockKind={block.kind}>
      <section
        ref={ref}
        className={classes}
        style={bg}
        data-block-kind={block.kind}
        data-block-id={block.id}
        onClickCapture={onClickCapture}
      >
        {Renderer({ cfg, align: ALIGN[responsive.align] ?? ALIGN.center })}
      </section>
    </CmsBlockErrorBoundary>
  );
}

function renderFallback(
  visibility: BlockVisibility,
  fallbackMap: Map<string, CmsBlockRow> | undefined,
): React.ReactNode {
  if (!visibility.fallback_block_id || !fallbackMap) return null;
  const fb = fallbackMap.get(visibility.fallback_block_id);
  if (!fb) return null;
  // Avoid infinite loop: fallbacks don't cascade further.
  return <CmsBlockRenderer block={fb} fallbackMap={undefined} />;
}

// Suppress unused import warnings for constants only used in comments.
void HIDE_DESKTOP;
void HIDE_TABLET;
void HIDE_MOBILE;

export function CmsBlockList({ blocks }: { blocks: CmsBlockRow[] }) {
  const fallbackMap = useMemo(() => {
    const m = new Map<string, CmsBlockRow>();
    for (const b of blocks) m.set(b.id, b);
    return m;
  }, [blocks]);
  return (
    <>
      {blocks.map((b) => (
        <CmsBlockRenderer key={b.id} block={b} fallbackMap={fallbackMap} />
      ))}
    </>
  );
}

/** Admin-configured hrefs may be internal paths or external URLs. */
function SmartLink({
  href,
  className,
  children,
}: {
  href: string;
  className?: string;
  children: React.ReactNode;
}) {
  if (/^\/(?!\/)/.test(href)) {
    return (
      <Link to={href} className={className}>
        {children}
      </Link>
    );
  }
  return (
    <a href={href} className={className}>
      {children}
    </a>
  );
}
