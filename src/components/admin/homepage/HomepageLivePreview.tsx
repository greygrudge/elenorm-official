import React, { useState } from "react";
import {
  Monitor,
  Tablet,
  Smartphone,
  X,
  ExternalLink,
  Check,
  Clock,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import type { HomepageBlockType, HomepageBlockConfig } from "@/lib/homepage-blocks.functions";
import { DEFAULT_POLICIES, formatPolicyReturnText } from "@/lib/policies";

export interface PreviewProduct {
  id: string;
  name: string;
  slug: string;
  thumbnail: string | null;
  price_bdt: number;
  compare_at_price_bdt?: number | null;
}

export interface HomepageLivePreviewProps {
  open: boolean;
  type: HomepageBlockType;
  config: HomepageBlockConfig;
  products: PreviewProduct[];
  onClose: () => void;
}

type ViewportMode = "desktop" | "tablet" | "mobile";

export function HomepageLivePreview({
  open,
  type,
  config,
  products,
  onClose,
}: HomepageLivePreviewProps) {
  const [viewport, setViewport] = useState<ViewportMode>("desktop");
  const [expandedFaq, setExpandedFaq] = useState<number | null>(0);

  if (!open) return null;

  const style = config.style ?? {};
  const bg = style.background ?? "default";
  const align = style.align ?? "center";
  const isDark = bg === "inverted";

  const isProduct = ["featured", "bestsellers", "new", "flashsale"].includes(type);
  const sourceKind = config.source?.kind ?? "manual";
  const selectedProductIds = config.product_ids ?? [];

  // Resolve products to show in preview
  let displayProducts: PreviewProduct[] = [];
  if (isProduct) {
    if (sourceKind === "manual") {
      const byId = new Map(products.map((p) => [p.id, p]));
      displayProducts = selectedProductIds
        .map((id) => byId.get(id))
        .filter(Boolean) as PreviewProduct[];
    } else if (sourceKind === "on_sale") {
      displayProducts = products.filter((p) => (p.compare_at_price_bdt ?? 0) > p.price_bdt);
    } else {
      displayProducts = [...products];
    }
    const limit = config.source?.limit ?? config.columns ?? 4;
    displayProducts = displayProducts.slice(0, Math.max(1, limit));
  }

  // Viewport width styling
  const viewportWidthClass = {
    desktop: "w-full max-w-[1280px]",
    tablet: "w-[768px]",
    mobile: "w-[375px]",
  }[viewport];

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-neutral-950/80 backdrop-blur-sm animate-fade-in select-none">
      {/* Top Controller Bar */}
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-neutral-800 bg-neutral-900 px-4 text-white">
        <div className="flex items-center gap-3">
          <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-neutral-400">
            Real-Time Viewport Preview
          </span>
          <span className="hidden sm:inline-block h-4 w-px bg-neutral-800" />
          <span className="hidden sm:inline-block text-xs font-mono text-neutral-300">
            Type: <span className="uppercase text-white">{type}</span>
          </span>
        </div>

        {/* Viewport switchers */}
        <div className="flex items-center gap-1 border border-neutral-700 bg-neutral-950 p-0.5">
          <button
            type="button"
            onClick={() => setViewport("desktop")}
            className={`flex items-center gap-1.5 px-3 py-1 text-xs uppercase tracking-[0.12em] transition-colors ${
              viewport === "desktop"
                ? "bg-white text-black font-semibold"
                : "text-neutral-400 hover:text-white"
            }`}
            title="Desktop Viewport (1440px / 1280px)"
          >
            <Monitor size={13} />
            <span className="hidden md:inline">Desktop</span>
          </button>
          <button
            type="button"
            onClick={() => setViewport("tablet")}
            className={`flex items-center gap-1.5 px-3 py-1 text-xs uppercase tracking-[0.12em] transition-colors ${
              viewport === "tablet"
                ? "bg-white text-black font-semibold"
                : "text-neutral-400 hover:text-white"
            }`}
            title="Tablet Viewport (768px)"
          >
            <Tablet size={13} />
            <span className="hidden md:inline">Tablet</span>
          </button>
          <button
            type="button"
            onClick={() => setViewport("mobile")}
            className={`flex items-center gap-1.5 px-3 py-1 text-xs uppercase tracking-[0.12em] transition-colors ${
              viewport === "mobile"
                ? "bg-white text-black font-semibold"
                : "text-neutral-400 hover:text-white"
            }`}
            title="Mobile Viewport (375px / 390px)"
          >
            <Smartphone size={13} />
            <span className="hidden md:inline">Mobile</span>
          </button>
        </div>

        {/* Close */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="flex min-h-[38px] min-w-[38px] h-9 w-9 items-center justify-center border border-neutral-700 bg-neutral-800 text-neutral-300 hover:bg-neutral-700 hover:text-white touch-manipulation"
            aria-label="Close preview"
          >
            <X size={16} />
          </button>
        </div>
      </div>

      {/* Frame Canvas */}
      <div className="flex-1 overflow-auto p-4 sm:p-8 flex justify-center items-start bg-neutral-950">
        <div
          className={`${viewportWidthClass} transition-[width] duration-300 border border-neutral-700 shadow-2xl bg-white overflow-hidden`}
        >
          {/* Bezel header inside preview */}
          <div className="flex h-7 items-center justify-between border-b border-neutral-200 bg-neutral-100 px-3 text-[10px] text-neutral-500 font-mono">
            <span>
              {viewport === "desktop"
                ? "1440 × 900 · DESKTOP"
                : viewport === "tablet"
                  ? "768 × 1024 · TABLET"
                  : "375 × 812 · MOBILE (IPHONE)"}
            </span>
            <span className="uppercase">{config.title || "Untitled Section"}</span>
          </div>

          {/* Section Render Target */}
          <div
            className={`min-h-[260px] p-6 sm:p-12 transition-colors ${
              isDark
                ? "bg-black text-white"
                : bg === "muted"
                  ? "bg-neutral-100 text-black"
                  : "bg-white text-black"
            }`}
          >
            {/* Header / Titles */}
            {(config.eyebrow || config.title || config.body) && type !== "announcement" && (
              <div
                className={`mb-8 ${
                  align === "center" ? "text-center mx-auto max-w-2xl" : "text-left"
                }`}
              >
                {config.eyebrow && (
                  <p
                    className={`text-[11px] uppercase tracking-[0.25em] font-medium mb-2 ${
                      isDark ? "text-neutral-400" : "text-neutral-500"
                    }`}
                  >
                    {config.eyebrow}
                  </p>
                )}
                {config.title && (
                  <h2
                    className={`font-semibold tracking-tight uppercase ${
                      style.heading_size === "lg"
                        ? "text-2xl sm:text-3xl"
                        : style.heading_size === "sm"
                          ? "text-lg sm:text-xl"
                          : "text-xl sm:text-2xl"
                    }`}
                  >
                    {config.title}
                  </h2>
                )}
                {config.body && (
                  <p
                    className={`mt-3 text-sm leading-relaxed ${
                      isDark ? "text-neutral-300" : "text-neutral-600"
                    }`}
                  >
                    {config.body}
                  </p>
                )}
                {config.cta?.kind && config.cta.kind !== "none" && (
                  <div className="mt-4">
                    <span
                      className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold uppercase tracking-[0.18em] border ${
                        isDark
                          ? "border-white bg-white text-black"
                          : "border-black bg-black text-white"
                      }`}
                    >
                      {config.cta.label ||
                        (config.cta.kind === "shop" ? "Shop Collection" : "Learn More")}
                      <ExternalLink size={11} />
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Section Type Body Mockups */}
            {isProduct && (
              <div>
                {displayProducts.length === 0 ? (
                  <div className="border border-dashed border-neutral-300 p-8 text-center text-xs text-neutral-400">
                    No products currently qualify for this block configuration.
                  </div>
                ) : (
                  <div
                    className={`grid gap-4 ${
                      viewport === "mobile"
                        ? "grid-cols-2"
                        : viewport === "tablet"
                          ? "grid-cols-3"
                          : config.columns === 2
                            ? "grid-cols-2"
                            : config.columns === 3
                              ? "grid-cols-3"
                              : "grid-cols-4"
                    }`}
                  >
                    {displayProducts.map((p) => (
                      <div
                        key={p.id}
                        className="group flex flex-col border border-neutral-200 bg-white text-black"
                      >
                        <div className="aspect-[3/4] w-full overflow-hidden bg-neutral-100 flex items-center justify-center">
                          {p.thumbnail ? (
                            <img src={p.thumbnail} alt="" className="h-full w-full object-cover" />
                          ) : (
                            <span className="text-[10px] font-mono uppercase text-neutral-400">
                              No Image
                            </span>
                          )}
                        </div>
                        <div className="p-3 flex flex-col justify-between flex-1">
                          <p className="text-xs font-medium uppercase tracking-wide truncate">
                            {p.name}
                          </p>
                          <div className="mt-1 flex items-baseline gap-2">
                            <span className="text-xs font-semibold">৳{p.price_bdt}</span>
                            {p.compare_at_price_bdt && p.compare_at_price_bdt > p.price_bdt && (
                              <span className="text-[10px] text-neutral-400 line-through">
                                ৳{p.compare_at_price_bdt}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Banner / Hero */}
            {(type === "banner" || type === "hero") && (
              <div className="relative aspect-[16/7] w-full overflow-hidden border border-neutral-300 bg-neutral-200 flex items-center justify-center">
                {config.image_url ? (
                  <img
                    src={config.image_url}
                    alt=""
                    className="absolute inset-0 h-full w-full object-cover"
                  />
                ) : (
                  <div className="text-center p-6 text-neutral-400">
                    <p className="text-xs uppercase font-mono">No Image Uploaded</p>
                    <p className="mt-1 text-[11px]">Set image_url in block editor</p>
                  </div>
                )}
                <div className="absolute inset-0 bg-black/30" />
                <div className="relative z-10 p-6 text-center text-white">
                  {config.eyebrow && (
                    <p className="text-[10px] uppercase tracking-[0.25em] text-neutral-200 mb-1">
                      {config.eyebrow}
                    </p>
                  )}
                  <h3 className="text-xl sm:text-3xl font-bold uppercase tracking-tight">
                    {config.title || "Hero Headline Statement"}
                  </h3>
                  {config.cta?.label && (
                    <div className="mt-4">
                      <span className="inline-block bg-white text-black px-4 py-2 text-xs font-semibold uppercase tracking-[0.18em]">
                        {config.cta.label}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Split */}
            {type === "split" && (
              <div className="grid gap-6 sm:grid-cols-2 items-center">
                <div className="aspect-square w-full bg-neutral-200 border border-neutral-300 overflow-hidden flex items-center justify-center">
                  {config.image_url ? (
                    <img src={config.image_url} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <span className="text-xs font-mono uppercase text-neutral-400">
                      Feature Image
                    </span>
                  )}
                </div>
                <div className="space-y-3">
                  {config.eyebrow && (
                    <p className="text-[10px] uppercase tracking-[0.25em] text-neutral-400">
                      {config.eyebrow}
                    </p>
                  )}
                  <h3 className="text-xl sm:text-2xl font-bold uppercase tracking-tight">
                    {config.title || "Split Feature Headline"}
                  </h3>
                  <p className="text-sm leading-relaxed text-neutral-600">
                    {config.body ||
                      "Detailed editorial narrative explaining the fabric, cuts, or philosophy behind this release."}
                  </p>
                  {config.cta?.label && (
                    <span className="inline-block border border-black px-4 py-2 text-xs font-semibold uppercase tracking-[0.18em]">
                      {config.cta.label}
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Announcement */}
            {type === "announcement" && (
              <div className="border border-neutral-800 bg-neutral-900 px-4 py-3 text-center text-white">
                <p className="text-xs uppercase tracking-[0.15em] font-medium">
                  {config.body ||
                    "Limited Release: Complimentary Express Shipping Across Bangladesh"}
                </p>
                {config.cta?.label && (
                  <span className="mt-1 inline-block text-[11px] underline uppercase tracking-[0.12em] text-neutral-300">
                    {config.cta.label} →
                  </span>
                )}
              </div>
            )}

            {/* Countdown */}
            {type === "countdown" && (
              <div className="my-4 text-center">
                <div className="flex justify-center gap-2 sm:gap-4">
                  {[
                    { label: "Days", val: "06" },
                    { label: "Hours", val: "18" },
                    { label: "Mins", val: "42" },
                    { label: "Secs", val: "09" },
                  ].map((unit) => (
                    <div
                      key={unit.label}
                      className={`flex flex-col items-center border p-2 sm:p-3 min-w-[50px] sm:min-w-[65px] ${
                        isDark
                          ? "border-neutral-700 bg-neutral-900"
                          : "border-neutral-300 bg-neutral-50"
                      }`}
                    >
                      <span className="font-mono text-xl sm:text-2xl font-bold">{unit.val}</span>
                      <span className="text-[9px] uppercase tracking-widest text-neutral-400">
                        {unit.label}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Testimonial */}
            {type === "testimonial" && (
              <div className="mx-auto max-w-xl text-center">
                <div className="text-5xl font-serif text-neutral-300">&ldquo;</div>
                <blockquote className="mt-2 text-lg sm:text-xl font-medium leading-relaxed italic">
                  {config.quote || "The fabric weight and fit rival international luxury houses."}
                </blockquote>
                {(config.author || config.author_role) && (
                  <p className="mt-4 text-xs font-semibold uppercase tracking-[0.15em] text-neutral-500">
                    {config.author} {config.author_role && `— ${config.author_role}`}
                  </p>
                )}
              </div>
            )}

            {/* FAQ */}
            {type === "faq" && (
              <div className="divide-y divide-neutral-200 border border-neutral-200 max-w-2xl mx-auto">
                {(
                  config.items ?? [
                    {
                      title: "What is your return policy?",
                      body: formatPolicyReturnText(
                        DEFAULT_POLICIES.returns.summaryShort,
                        DEFAULT_POLICIES.returns.windowHours,
                      ),
                    },
                    {
                      title: "How do I care for the cotton?",
                      body: "Wash inside-out in cold water.",
                    },
                  ]
                ).map((item, idx) => (
                  <div key={idx} className="bg-white">
                    <button
                      type="button"
                      onClick={() => setExpandedFaq(expandedFaq === idx ? null : idx)}
                      className="flex w-full items-center justify-between p-3.5 text-left text-xs font-semibold uppercase tracking-wide text-black"
                    >
                      <span>{item.title || "FAQ Question"}</span>
                      {expandedFaq === idx ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                    </button>
                    {expandedFaq === idx && (
                      <div className="px-3.5 pb-3.5 text-xs leading-relaxed text-neutral-600">
                        {item.body || "Detailed answer will appear here on storefront."}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Stats */}
            {type === "stats" && (
              <div className="grid grid-cols-3 gap-4 text-center max-w-2xl mx-auto">
                {(
                  config.items ?? [
                    { value: "280 GSM", title: "Heavyweight Cotton" },
                    { value: "10K+", title: "Orders Delivered" },
                    { value: "100%", title: "Bangladeshi Made" },
                  ]
                ).map((st, i) => (
                  <div key={i} className="flex flex-col items-center">
                    <span className="font-mono text-xl sm:text-3xl font-bold">
                      {st.value || "0"}
                    </span>
                    <span className="mt-1 text-[10px] uppercase tracking-[0.15em] text-neutral-400">
                      {st.title || "Metric"}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* Logo Strip */}
            {type === "logo_strip" && (
              <div className="flex flex-wrap items-center justify-center gap-6 opacity-70">
                {(
                  config.items ?? [{ title: "Brand A" }, { title: "Brand B" }, { title: "Brand C" }]
                ).map((logo, i) => (
                  <div
                    key={i}
                    className="flex h-10 w-24 items-center justify-center border border-dashed border-neutral-300 text-[10px] uppercase font-mono text-neutral-400"
                  >
                    {logo.title || "Partner"}
                  </div>
                ))}
              </div>
            )}

            {/* Trust Badges */}
            {type === "trust_badges" && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 max-w-3xl mx-auto">
                {[
                  { title: "Pure Combed Cotton", desc: "280 GSM heavyweight weave" },
                  {
                    title: "Returns & Exchanges",
                    desc: `${DEFAULT_POLICIES.returns.windowHours}-hour return window`,
                  },
                  { title: "Nationwide COD", desc: "Cash on delivery across Bangladesh" },
                ].map((tb, i) => (
                  <div
                    key={i}
                    className="flex items-center gap-3 border border-neutral-200 p-3 bg-neutral-50 text-black"
                  >
                    <Check size={16} className="text-black shrink-0" />
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wide">{tb.title}</p>
                      <p className="text-[10px] text-neutral-500">{tb.desc}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Newsletter */}
            {type === "newsletter" && (
              <div className="border border-neutral-300 p-6 sm:p-8 text-center max-w-lg mx-auto bg-neutral-50 text-black">
                <p className="text-xs uppercase tracking-[0.2em] font-semibold">Join The Society</p>
                <p className="mt-1 text-xs text-neutral-500">
                  Receive private preview links prior to public drop dates.
                </p>
                <div className="mt-4 flex gap-2">
                  <input
                    readOnly
                    placeholder="Enter your email address"
                    className="flex-1 border border-neutral-300 bg-white px-3 py-2 text-xs"
                  />
                  <button
                    type="button"
                    className="bg-black text-white px-4 py-2 text-xs uppercase font-semibold tracking-wider"
                  >
                    Subscribe
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
