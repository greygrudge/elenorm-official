import { NotFoundMeta } from "@/components/not-found-meta";
/**
 * A single product page (/product/some-slug). Shows the image gallery, name, price, size picker, add-to-cart / buy-now buttons, description, reviews, and related products.
 *
 * This is a route file. TanStack Router picks it up automatically
 * because it lives in src/routes/. The Route export below defines
 * the URL, the page's <head> tags, and the component to render.
 */
import { RouteErrorFallback } from "@/components/route-fallbacks";
import { createFileRoute, notFound, Link, useNavigate } from "@tanstack/react-router";
import { useSuspenseQuery, useQuery, queryOptions } from "@tanstack/react-query";
import { lazy, Suspense, useEffect, useRef, useState, useMemo } from "react";
import { pushRecentlyViewed } from "@/lib/recently-viewed";
import { toast } from "sonner";
import {
  Check,
  Heart,
  Truck,
  ShieldCheck,
  RotateCcw,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  Clock,
  Minus,
  Plus,
  Share2,
} from "lucide-react";
import { useWishlist } from "@/lib/wishlist";
import { useFeatureFlag } from "@/hooks/use-feature-flag";
import { trackViewItem } from "@/lib/analytics/track";
import { ProductPageSkeleton } from "@/components/motion";
import { useTransientFlag } from "@/hooks/use-motion";
import { Header, Footer } from "@/components/site-chrome";
import { getProductBySlug } from "@/lib/products.functions";
import { listProductReviews, listRelatedProducts } from "@/lib/reviews.functions";
import { settingsQueryOptions } from "@/lib/settings";
import { formatBDT } from "@/lib/format";
import { useCart } from "@/lib/cart";

import { ProductImage } from "@/components/product-image";
import { ProductZoom } from "@/components/product-zoom";
import { BackInStockForm } from "@/components/back-in-stock-form";
import { TrustBadges } from "@/components/trust-badges";
import { useSitePreset } from "@/lib/site-preset";

// StarRow is small and used above the fold — import directly.
import { StarRow } from "@/components/product-reviews";
import { socialImageMeta } from "@/lib/seo/engine";
import { seoFlagsOpts } from "@/lib/seo-flags";
// Lazy chunks — reviews UI + review-form + size-guide
// only download when the user reaches / opens them.
const ProductReviews = lazy(() => import("@/components/product-reviews"));
const SizeGuideModal = lazy(() => import("@/components/size-guide-modal"));

const productOpts = (slug: string) =>
  queryOptions({
    queryKey: ["product", slug],
    queryFn: () => getProductBySlug({ data: { slug } }),
  });

const reviewsOpts = (productId: string) =>
  queryOptions({
    queryKey: ["product-reviews", productId],
    queryFn: () => listProductReviews({ data: { productId } }),
    staleTime: 30_000,
  });

const relatedOpts = (excludeId: string) =>
  queryOptions({
    queryKey: ["related-products", excludeId],
    queryFn: () => listRelatedProducts({ data: { excludeId, limit: 4 } }),
    staleTime: 60_000,
  });

export const Route = createFileRoute("/product/$slug")({
  validateSearch: (search: Record<string, unknown>): { review?: string; size?: string } => {
    const review = typeof search.review === "string" ? search.review : undefined;
    const size = typeof search.size === "string" ? search.size : undefined;
    return {
      ...(review ? { review } : {}),
      ...(size ? { size } : {}),
    };
  },
  loader: async ({ context, params }) => {
    const [data, seo] = await Promise.all([
      context.queryClient.ensureQueryData(productOpts(params.slug)),
      context.queryClient
        .ensureQueryData(seoFlagsOpts)
        .catch(() => ({ structuredData: true }) as { structuredData: boolean }),
    ]);
    if (!data) throw notFound();
    return { ...data, __languageCodes: [] as string[], __jsonLd: seo.structuredData !== false };
  },
  head: ({ loaderData }) => ({
    meta: loaderData
      ? [
          { title: `${loaderData.name} — ELENORM` },
          {
            name: "description",
            content:
              loaderData.description.slice(0, 160) ||
              `${loaderData.name} — Premium minimalist t-shirt from ELENORM.`,
          },
          { property: "og:title", content: `${loaderData.name} — ELENORM` },
          {
            property: "og:description",
            content:
              loaderData.description.slice(0, 160) ||
              `${loaderData.name} — a premium minimalist piece from ELENORM, designed for everyday comfort and quiet confidence. Cash on Delivery across Bangladesh.`,
          },
          { property: "og:type", content: "product" },
          { property: "og:url", content: `https://www.elenormbd.shop/product/${loaderData.slug}` },
          ...socialImageMeta(loaderData.image, loaderData.name),
        ]
      : [],
    links: loaderData
      ? [
          { rel: "canonical", href: `https://www.elenormbd.shop/product/${loaderData.slug}` },
          ...(loaderData.image ? [{ rel: "preload", as: "image", href: loaderData.image }] : []),
          // SSR hreflang alternates (query-param locale scheme).
          ...(loaderData.__languageCodes ?? []).map((code) => ({
            rel: "alternate",
            hreflang: code,
            href:
              code === "en"
                ? `https://www.elenormbd.shop/product/${loaderData.slug}`
                : `https://www.elenormbd.shop/product/${loaderData.slug}?lang=${code}`,
          })),
          ...((loaderData.__languageCodes ?? []).length
            ? [
                {
                  rel: "alternate",
                  hreflang: "x-default",
                  href: `https://www.elenormbd.shop/product/${loaderData.slug}`,
                },
              ]
            : []),
        ]
      : [],
    scripts:
      loaderData && loaderData.__jsonLd !== false
        ? [
            {
              type: "application/ld+json",
              children: JSON.stringify({
                "@context": "https://schema.org",
                "@type": "Product",
                inLanguage: "en",
                name: loaderData.name,
                description:
                  loaderData.description ||
                  `${loaderData.name} — Premium minimalist t-shirt from ELENORM.`,
                image:
                  loaderData.images && loaderData.images.length > 0 ? loaderData.images : undefined,
                sku: loaderData.slug,
                brand: { "@type": "Brand", name: "ELENORM" },
                offers: {
                  "@type": "Offer",
                  url: `https://www.elenormbd.shop/product/${loaderData.slug}`,
                  priceCurrency: "BDT",
                  price: loaderData.price_bdt,
                  availability: loaderData.variants?.some((v: any) => v.stock > 0)
                    ? "https://schema.org/InStock"
                    : "https://schema.org/OutOfStock",
                },
              }),
            },
            {
              type: "application/ld+json",
              children: JSON.stringify({
                "@context": "https://schema.org",
                "@type": "BreadcrumbList",
                itemListElement: [
                  {
                    "@type": "ListItem",
                    position: 1,
                    name: "Home",
                    item: "https://www.elenormbd.shop/",
                  },
                  {
                    "@type": "ListItem",
                    position: 2,
                    name: "Shop",
                    item: "https://www.elenormbd.shop/shop",
                  },
                  {
                    "@type": "ListItem",
                    position: 3,
                    name: loaderData.name,
                    item: `https://www.elenormbd.shop/product/${loaderData.slug}`,
                  },
                ],
              }),
            },
          ]
        : [],
  }),
  component: ProductPage,
  pendingComponent: ProductPageSkeleton,
  errorComponent: ({ error, reset }) => <RouteErrorFallback error={error} reset={reset} />,
  notFoundComponent: () => (
    <div className="flex min-h-screen flex-col bg-background">
      <NotFoundMeta title="Product unavailable — ELENORM" />
      <Header />
      <main className="flex flex-1 items-center justify-center px-4 py-20 text-center">
        <div>
          <p className="text-xs uppercase tracking-[0.25em] text-muted-foreground">Not found</p>
          <h1 className="mt-3 text-2xl font-medium">Product unavailable</h1>
          <Link to="/shop" className="btn-elenorm mt-8">
            Browse shop
          </Link>
        </div>
      </main>
      <Footer />
    </div>
  ),
});

function ProductPage() {
  const product = Route.useLoaderData();
  const search = Route.useSearch();
  const { data } = useSuspenseQuery(productOpts(product.slug));
  const p = data!;
  const navigate = useNavigate();
  // Measurement: one view_item per product viewed (SPA-safe).
  const viewedRef = useRef<string | null>(null);
  useEffect(() => {
    if (viewedRef.current === p.id) return;
    viewedRef.current = p.id;
    trackViewItem({ productId: p.id, name: p.name, price: p.price_bdt, qty: 1 });
  }, [p.id, p.name, p.price_bdt]);
  const { addItem } = useCart();
  const [activeImg, setActiveImg] = useState(0);
  const inStockVariants = p.variants.filter((v) => v.stock > 0);
  const availableSizes = Array.from(new Set(inStockVariants.map((v) => v.size)));
  const availableColors = Array.from(
    new Set(inStockVariants.map((v) => v.color ?? "").filter((c) => c !== "")),
  );
  const hasColorAxis = availableColors.length > 0;
  const requestedSize = search.size && availableSizes.includes(search.size) ? search.size : null;
  const [selectedSize, setSelectedSize] = useState<string | null>(
    requestedSize ?? availableSizes[0] ?? null,
  );
  const [selectedColor, setSelectedColor] = useState<string | null>(availableColors[0] ?? null);
  const [sizeGuideOpen, setSizeGuideOpen] = useState(false);
  const [designUrl, setDesignUrl] = useState("");
  const [designPath, setDesignPath] = useState<string | null>(null);
  const [designName, setDesignName] = useState<string | null>(null);
  const [uploadingDesign, setUploadingDesign] = useState(false);
  const [note, setNote] = useState("");
  const [qty, setQty] = useState(1);
  const wishlist = useWishlist();
  const isWished = wishlist.has(p.id);
  // One-shot confirmation states: the toast is the accessible announcement,
  // these drive the in-place visual acknowledgement on the buttons.
  const [justAdded, flashAdded] = useTransientFlag(1800);
  const [wishPulse, flashWish] = useTransientFlag(500);

  // Swipe detection for mobile gallery navigation
  const touchStartX = useRef<number | null>(null);
  const touchEndX = useRef<number | null>(null);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.targetTouches[0].clientX;
  };
  const handleTouchMove = (e: React.TouchEvent) => {
    touchEndX.current = e.targetTouches[0].clientX;
  };
  const handleTouchEnd = () => {
    if (touchStartX.current === null || touchEndX.current === null) return;
    const distance = touchStartX.current - touchEndX.current;
    if (distance > 45 && p.images.length > 1) {
      // swipe left -> next image
      setActiveImg((i) => (i + 1) % p.images.length);
    } else if (distance < -45 && p.images.length > 1) {
      // swipe right -> prev image
      setActiveImg((i) => (i - 1 + p.images.length) % p.images.length);
    }
    touchStartX.current = null;
    touchEndX.current = null;
  };

  // Dispatch countdown calculation (cutoff at 4:00 PM local Bangladesh time UTC+6)
  const dispatchRemaining = useMemo(() => {
    const now = new Date();
    // UTC + 6 hours
    const bdtHours = (now.getUTCHours() + 6) % 24;
    const bdtMinutes = now.getUTCMinutes();
    const cutoffHour = 16; // 4:00 PM
    if (bdtHours < cutoffHour) {
      const remainingMinutes = (cutoffHour - bdtHours) * 60 - bdtMinutes;
      const hours = Math.floor(remainingMinutes / 60);
      const mins = remainingMinutes % 60;
      return `${hours}h ${mins}m`;
    }
    return "next business day";
  }, []);

  useEffect(() => {
    if (p?.id) pushRecentlyViewed(p.id);
  }, [p?.id]);

  const variant =
    p.variants.find(
      (v) =>
        v.size === selectedSize &&
        (hasColorAxis ? (v.color ?? "") === (selectedColor ?? "") : true),
    ) ?? null;

  const reviewsQ = useQuery(reviewsOpts(p.id));
  const relatedQ = useQuery(relatedOpts(p.id));
  const settingsQ = useQuery(settingsQueryOptions);
  const preset = useSitePreset();
  const modern = preset === "modern";
  const ReviewsCmp = ProductReviews;
  const SizeGuideCmp = SizeGuideModal;
  // Every flag is read into its own const before being combined. Using `&&`
  // directly between two hook calls short-circuits the second call when the
  // first flag is off, which changes the hook order between renders.
  // `product_reviews` is the single source of truth for showing reviews on the
  // PDP. The legacy `reviews` flag is archived, so reading it here would keep
  // the section permanently hidden.
  const productReviewsFlag = useFeatureFlag("product_reviews").enabled;
  const reviewsEnabled = productReviewsFlag;
  const pdpSizeGuideFlag = useFeatureFlag("pdp_size_guide").enabled;
  const sizeGuideFlag = useFeatureFlag("size_guide").enabled;
  const sizeGuideEnabled = pdpSizeGuideFlag && sizeGuideFlag;
  const stickyCtaEnabled = useFeatureFlag("sticky_add_to_cart").enabled;
  const lowStockEnabled = useFeatureFlag("low_stock_indicator").enabled;
  const specialNotesEnabled = useFeatureFlag("special_request_notes").enabled;
  const pdpRecommendationsFlag = useFeatureFlag("pdp_recommendations").enabled;
  const relatedProductsFlag = useFeatureFlag("related_products").enabled;
  const recommendationsEnabled = pdpRecommendationsFlag && relatedProductsFlag;
  const imageZoomEnabled = useFeatureFlag("pdp_image_zoom").enabled;
  const specsTableEnabled = useFeatureFlag("pdp_specs_table").enabled;

  // `custom_design_upload` is the storefront kill-switch for artwork uploads.
  // With it OFF the product stays purchasable but the upload block disappears
  // and the "design required" gate is lifted (the server also rejects uploads).
  const customDesignEnabled = useFeatureFlag("custom_design_upload").enabled;
  const requiresDesign = p.allows_custom_design && customDesignEnabled;
  const hasDesign = !!(designUrl.trim() || designPath);

  /**
   * Specification rows built from real catalogue columns only — a field that is
   * empty in the database is simply not rendered (no "N/A" filler).
   */
  const specs = useMemo(() => {
    const rows: { label: string; value: string }[] = [];
    if (p.category) rows.push({ label: "Category", value: p.category });
    if (p.sku) rows.push({ label: "SKU", value: p.sku });
    const allSizes = Array.from(new Set(p.variants.map((v) => v.size))).filter(Boolean);
    if (allSizes.length) rows.push({ label: "Sizes", value: allSizes.join(" · ") });
    const allColors = Array.from(new Set(p.variants.map((v) => v.color))).filter(Boolean);
    if (allColors.length) rows.push({ label: "Colours", value: allColors.join(" · ") });
    if (p.weight_g) rows.push({ label: "Weight", value: `${p.weight_g} g` });
    if (p.allows_custom_design && customDesignEnabled) {
      rows.push({ label: "Customisation", value: "Custom artwork supported" });
    }
    rows.push({
      label: "Returns",
      value: p.returnable ? "48-hour returns on damaged or defective items" : "Final sale",
    });
    if (p.backorder) rows.push({ label: "Availability", value: "Backorder accepted" });
    return rows;
  }, [p, customDesignEnabled]);

  async function handleDesignFile(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toast.error("File too large (max 5MB).");
      return;
    }
    if (!/^(application\/pdf|image\/(png|jpeg|webp))$/.test(file.type)) {
      toast.error("Only PDF, PNG, JPG, or WebP.");
      return;
    }
    setUploadingDesign(true);
    try {
      const { uploadCustomDesign } = await import("@/lib/custom-designs.functions");
      const buf = await file.arrayBuffer();
      // btoa in chunks to avoid call-stack limits on larger files
      let binary = "";
      const bytes = new Uint8Array(buf);
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
      }
      const dataBase64 = btoa(binary);
      const { path } = await uploadCustomDesign({
        data: {
          productSlug: p.slug,
          filename: file.name,
          contentType: file.type as
            "image/jpeg" | "image/png" | "image/webp" | "image/gif" | "application/pdf",
          dataBase64,
        },
      });
      setDesignPath(path);
      setDesignName(file.name);
      toast.success("Design uploaded");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setUploadingDesign(false);
    }
  }

  function buildCartItem() {
    if (!variant) return null;
    if (requiresDesign && !hasDesign) return null;
    return {
      productId: p.id,
      variantId: variant.id,
      slug: p.slug,
      name: p.name,
      size: variant.size,
      color: variant.color || undefined,
      price: p.price_bdt,
      qty: Math.min(Math.max(1, qty), Math.max(1, variant.stock)),
      image: p.image ?? undefined,
      maxStock: variant.stock,
      customDesignUrl: designUrl.trim() || null,
      customDesignFilePath: designPath,
      note: note.trim() || null,
    };
  }

  // Only reveal the sticky mobile bar once the primary Add-to-Cart is scrolled off-screen.
  const primaryCtaRef = useRef<HTMLDivElement | null>(null);
  const [showStickyBar, setShowStickyBar] = useState(false);
  useEffect(() => {
    const el = primaryCtaRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      ([entry]) => setShowStickyBar(!entry.isIntersecting && entry.boundingClientRect.top < 0),
      { threshold: 0 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  function handleAdd() {
    if (!variant)
      return toast.error(hasColorAxis ? "Please select size and color." : "Please select a size.");
    if (variant.stock < 1) return toast.error("Out of stock.");
    if (requiresDesign && !hasDesign)
      return toast.error("Please attach your design (link or file).");
    const item = buildCartItem();
    if (!item) return;
    addItem(item);
    flashAdded();
    toast.success("Added to cart");
    if (requiresDesign) {
      setDesignUrl("");
      setDesignPath(null);
      setDesignName(null);
    }
    setNote("");
  }

  function handleBuyNow() {
    if (!variant)
      return toast.error(hasColorAxis ? "Please select size and color." : "Please select a size.");
    if (variant.stock < 1) return toast.error("Out of stock.");
    if (requiresDesign && !hasDesign)
      return toast.error("Please attach your design (link or file).");
    const item = buildCartItem();
    if (!item) return;
    addItem(item, { openDrawer: false });
    navigate({ to: "/checkout" });
  }

  async function handleShare() {
    const shareUrl = typeof window !== "undefined" ? window.location.href : "";
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({ title: p.name, url: shareUrl });
        return;
      } catch {
        /* user cancelled or fallback */
      }
    }
    try {
      await navigator.clipboard?.writeText(shareUrl);
      toast.success("Product link copied");
    } catch {
      toast.error("Could not copy link");
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <Header />
      <main className="mx-auto w-full max-w-[var(--ap-container-max)] flex-1 overflow-x-hidden px-3 pt-3 pb-10 sm:px-6 sm:py-10 md:py-16 animate-fade-in">
        {/* Breadcrumb */}
        <nav
          aria-label="Breadcrumb"
          className="mb-3 flex min-w-0 items-center gap-1.5 text-[11px] uppercase tracking-[0.14em] text-muted-foreground sm:mb-6"
        >
          <Link to="/" className="shrink-0 hover:text-foreground">
            Home
          </Link>
          <span aria-hidden="true">/</span>
          <Link to="/shop" className="shrink-0 hover:text-foreground">
            Shop
          </Link>
          {p.category && (
            <>
              <span aria-hidden="true">/</span>
              <Link
                to="/shop"
                search={{ category: p.category }}
                className="truncate hover:text-foreground"
              >
                {p.category}
              </Link>
            </>
          )}
        </nav>

        <div className="grid gap-6 md:grid-cols-2 md:gap-10">
          {/* Gallery */}
          <div className="min-w-0">
            <div
              className="relative overflow-hidden rounded-[var(--ap-product-card-radius)] border border-border/60 bg-[var(--ap-product-media-bg)] motion-focus-ring group"
              role="group"
              aria-roledescription="carousel"
              aria-label={`${p.name} images`}
              tabIndex={p.images.length > 1 ? 0 : -1}
              onTouchStart={handleTouchStart}
              onTouchMove={handleTouchMove}
              onTouchEnd={handleTouchEnd}
              onKeyDown={(e) => {
                if (p.images.length < 2) return;
                if (e.key === "ArrowRight") {
                  e.preventDefault();
                  setActiveImg((i) => (i + 1) % p.images.length);
                } else if (e.key === "ArrowLeft") {
                  e.preventDefault();
                  setActiveImg((i) => (i - 1 + p.images.length) % p.images.length);
                }
              }}
            >
              {/* Keyed so switching images crossfades instead of hard-cutting. */}
              <div key={p.images[activeImg] ?? activeImg} className="motion-swap">
                {imageZoomEnabled ? (
                  <ProductZoom
                    src={p.images[activeImg]}
                    alt={p.name}
                    images={p.images}
                    index={activeImg}
                    onIndexChange={setActiveImg}
                  >
                    <ProductImage
                      src={p.images[activeImg]}
                      alt={p.name}
                      appearance
                      imgClassName="!p-0.5 sm:!p-2"
                      priority
                    />
                  </ProductZoom>
                ) : (
                  <ProductImage
                    src={p.images[activeImg]}
                    alt={p.name}
                    appearance
                    imgClassName="!p-0.5 sm:!p-2"
                    priority
                  />
                )}
              </div>

              {p.images.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setActiveImg((i) => (i - 1 + p.images.length) % p.images.length);
                    }}
                    aria-label="Previous image"
                    className="absolute left-2 top-1/2 -translate-y-1/2 z-10 flex h-11 w-11 md:h-10 md:w-10 items-center justify-center rounded-[var(--ap-radius-sm)] border border-border bg-background/85 text-foreground backdrop-blur-sm transition-opacity opacity-80 md:opacity-75 md:group-hover:opacity-100 hover:!opacity-100"
                  >
                    <ChevronLeft size={18} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setActiveImg((i) => (i + 1) % p.images.length);
                    }}
                    aria-label="Next image"
                    className="absolute right-2 top-1/2 -translate-y-1/2 z-10 flex h-11 w-11 md:h-10 md:w-10 items-center justify-center rounded-[var(--ap-radius-sm)] border border-border bg-background/85 text-foreground backdrop-blur-sm transition-opacity opacity-80 md:opacity-75 md:group-hover:opacity-100 hover:!opacity-100"
                  >
                    <ChevronRight size={18} aria-hidden="true" />
                  </button>
                  <span className="absolute bottom-3 left-3 z-10 rounded-[var(--ap-badge-radius)] border border-border bg-background/90 px-2.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-muted-foreground backdrop-blur-sm pointer-events-none">
                    {activeImg + 1} / {p.images.length}
                  </span>
                </>
              )}

              {p.sale_active && p.discount_percent !== null && (
                <span className="uiverse-badge uiverse-badge-sale absolute left-3 top-3 sm:left-4 sm:top-4 bg-foreground px-2.5 py-1 text-[11px] sm:text-xs font-medium uppercase tracking-[0.15em] text-background">
                  −{p.discount_percent}% Off
                </span>
              )}
            </div>
            {p.images.length > 1 && (
              <div className="mt-2.5 grid grid-cols-5 gap-2 sm:mt-3 sm:gap-3">
                {p.images.map((src, i) => (
                  <button
                    key={src}
                    type="button"
                    onClick={() => setActiveImg(i)}
                    onPointerEnter={() => setActiveImg(i)}
                    aria-current={i === activeImg}
                    className={`motion-press motion-focus-ring overflow-hidden rounded-[var(--ap-radius-sm)] border transition-opacity ${
                      i === activeImg
                        ? "border-foreground ring-1 ring-foreground"
                        : "border-border opacity-70 hover:opacity-100"
                    }`}
                    aria-label={`View image ${i + 1} of ${p.images.length}`}
                  >
                    <ProductImage src={src} alt="" ratio="1/1" fit="contain" imgClassName="!p-1" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Info */}
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-[0.25em] text-muted-foreground">ELENORM</p>
            <h1 className="mt-3 text-2xl font-medium md:text-3xl">{p.name}</h1>

            {reviewsQ.data && reviewsQ.data.count > 0 && (
              <a
                href="#reviews"
                className="mt-3 inline-flex items-center gap-2 text-xs text-muted-foreground hover:text-foreground"
              >
                <StarRow rating={Math.round(reviewsQ.data.average)} />
                <span>
                  {reviewsQ.data.average.toFixed(1)} · {reviewsQ.data.count} review
                  {reviewsQ.data.count === 1 ? "" : "s"}
                </span>
              </a>
            )}

            <div className="mt-4 flex items-baseline gap-3">
              <p className="text-xl">{formatBDT(p.price_bdt)}</p>
              {p.sale_active && p.compare_at_price_bdt && (
                <>
                  <p className="text-base text-muted-foreground line-through">
                    {formatBDT(p.compare_at_price_bdt)}
                  </p>
                  <span className="text-xs font-medium uppercase tracking-[0.15em] text-foreground">
                    Save ৳{(p.compare_at_price_bdt - p.price_bdt).toLocaleString("en-BD")}
                  </span>
                </>
              )}
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 border border-border bg-muted/50 px-2.5 py-1 text-[11px] uppercase tracking-[0.12em] text-foreground">
                <Truck size={13} className="text-foreground" aria-hidden="true" />
                <span>24–48h Dhaka · 3–5d Nationwide</span>
              </span>
              <span className="inline-flex items-center gap-1.5 border border-border bg-muted/50 px-2.5 py-1 text-[11px] uppercase tracking-[0.12em] text-foreground">
                <ShieldCheck size={13} className="text-foreground" aria-hidden="true" />
                <span>Cash on Delivery</span>
              </span>
            </div>

            <div className="mt-8">
              <div className="flex items-center justify-between">
                <p className="text-xs uppercase tracking-[0.15em]">Size</p>
                {sizeGuideEnabled && (
                  <button
                    onClick={() => setSizeGuideOpen(true)}
                    className="tap-target text-xs uppercase tracking-[0.15em] text-muted-foreground underline underline-offset-4 hover:text-foreground"
                  >
                    Size guide
                  </button>
                )}
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {availableSizes.map((sz) => {
                  // A size is available if ANY variant with this size (matching color if selected) has stock
                  const anyStock = p.variants.some(
                    (v) =>
                      v.size === sz &&
                      v.stock > 0 &&
                      (hasColorAxis && selectedColor
                        ? (v.color ?? "") === selectedColor
                        : true),
                  );
                  const disabled = !anyStock;
                  const active = sz === selectedSize;
                  return (
                    <button
                      key={sz}
                      disabled={disabled}
                      aria-pressed={active}
                      onClick={() => setSelectedSize(sz)}
                      className={`uiverse-chip min-h-[44px] sm:min-h-[40px] min-w-12 border px-4 py-2 text-sm uppercase tracking-[0.1em] transition-opacity
                        ${active ? "border-foreground bg-foreground text-background" : "border-border"}
                        ${disabled ? "opacity-30 line-through cursor-not-allowed" : ""}`}
                    >
                      {sz}
                    </button>
                  );
                })}
              </div>

              {hasColorAxis && (
                <div className="mt-6">
                  <p className="text-xs uppercase tracking-[0.15em]">
                    Color
                    {selectedColor ? (
                      <span className="ml-2 normal-case tracking-normal text-muted-foreground">
                        · {selectedColor}
                      </span>
                    ) : null}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {availableColors.map((c) => {
                      const anyStock = p.variants.some(
                        (v) =>
                          (v.color ?? "") === c &&
                          v.stock > 0 &&
                          (selectedSize ? v.size === selectedSize : true),
                      );
                      const disabled = !anyStock;
                      const active = c === selectedColor;
                      return (
                        <button
                          key={c}
                          disabled={disabled}
                          aria-pressed={active}
                          onClick={() => setSelectedColor(c)}
                          className={`uiverse-chip min-h-[44px] sm:min-h-[40px] border px-4 py-2 text-sm transition-opacity
                            ${active ? "border-foreground bg-foreground text-background" : "border-border"}
                            ${disabled ? "opacity-30 line-through cursor-not-allowed" : ""}`}
                        >
                          {c}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {variant && (
                <div className="mt-4 flex items-center gap-2" aria-live="polite">
                  <span
                    aria-hidden="true"
                    className={`inline-block h-2 w-2 rounded-full ${
                      variant.stock > 0
                        ? variant.stock <= 5 && lowStockEnabled
                          ? "bg-amber-500 animate-pulse motion-reduce:animate-none uiverse-stock-dot"
                          : "bg-emerald-500 uiverse-stock-dot"
                        : "bg-red-500"
                    }`}
                  />
                  <p className="text-xs font-medium">
                    {variant.stock > 0
                      ? variant.stock <= 5 && lowStockEnabled
                        ? `Low Stock: Only ${variant.stock} left in ${variant.size} — order soon`
                        : `In Stock (${variant.stock} units available)`
                      : `Out of Stock in ${variant.size}`}
                  </p>
                </div>
              )}

              {/* Delivery Estimation & Dispatch Cutoff */}
              <div className="mt-5 rounded-[var(--ap-card-radius)] border border-[var(--ap-card-border)] bg-[var(--ap-card-bg)] p-3.5 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-1.5 font-medium uppercase tracking-[0.1em]">
                    <Truck size={14} className="text-foreground" aria-hidden="true" />
                    <span>Nationwide Delivery</span>
                  </span>
                  <span className="text-[10px] uppercase tracking-wider text-muted-foreground">
                    Cash on Delivery
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-[var(--ap-radius-sm)] border border-border/60 bg-background p-2">
                    <p className="font-medium text-foreground">Dhaka Metro</p>
                    <p className="text-[11px] text-muted-foreground">24–48 Hours · ৳70</p>
                  </div>
                  <div className="rounded-[var(--ap-radius-sm)] border border-border/60 bg-background p-2">
                    <p className="font-medium text-foreground">Outside Dhaka</p>
                    <p className="text-[11px] text-muted-foreground">3–5 Days · ৳130</p>
                  </div>
                </div>
                <p className="text-[11px] text-muted-foreground flex items-center gap-1.5 pt-1 border-t border-border/40">
                  <Clock size={12} className="text-foreground" aria-hidden="true" />
                  <span>
                    Order within{" "}
                    <strong className="text-foreground font-medium">{dispatchRemaining}</strong> for
                    today's courier dispatch
                  </span>
                </p>
              </div>

              {/* Restock waitlist — shown when the chosen option (or the whole
                  product) is sold out. Server re-checks the flag + stock. */}
              {(!variant || variant.stock < 1) && (
                <BackInStockForm
                  productId={p.id}
                  variantId={variant?.id ?? null}
                  variantLabel={
                    variant ? [variant.size, variant.color].filter(Boolean).join(" · ") : null
                  }
                />
              )}
            </div>

            {requiresDesign && (
              <div className="mt-8 border border-border bg-muted p-4">
                <p className="text-xs uppercase tracking-[0.15em]">Your custom design</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Attach a design link or upload a file (PDF, PNG, JPG, WebP · max 5MB). Required
                  for this product.
                </p>
                <label
                  htmlFor="pdp-custom-design-url"
                  className="mt-3 block text-[11px] uppercase tracking-[0.15em] text-muted-foreground"
                >
                  Design link
                </label>
                <input
                  id="pdp-custom-design-url"
                  type="url"
                  value={designUrl}
                  onChange={(e) => setDesignUrl(e.target.value)}
                  placeholder="https://…"
                  className="uiverse-input mt-1 min-h-[44px] w-full border border-border bg-card px-3 py-2 text-sm focus:border-foreground focus:outline-none"
                />
                <div className="mt-3 flex items-center gap-3">
                  <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 border border-border bg-card px-3 py-2 text-xs uppercase tracking-[0.15em] hover:bg-muted sm:min-h-0">
                    <input
                      type="file"
                      accept="application/pdf,image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => handleDesignFile(e.target.files)}
                    />
                    {uploadingDesign ? "Uploading…" : designPath ? "Replace file" : "Upload file"}
                  </label>
                  {designName && (
                    <span className="truncate text-xs text-muted-foreground" title={designName}>
                      {designName}
                    </span>
                  )}
                </div>
              </div>
            )}

            {specialNotesEnabled && (
              <div className="mt-8">
                <label htmlFor="product-note" className="text-xs uppercase tracking-[0.15em]">
                  Special requests <span className="text-muted-foreground">(optional)</span>
                </label>
                <textarea
                  id="product-note"
                  value={note}
                  onChange={(e) => setNote(e.target.value.slice(0, 500))}
                  rows={2}
                  maxLength={500}
                  placeholder="Anything we should know about this item?"
                  className="uiverse-input mt-2 w-full border border-border bg-background px-3 py-2 text-sm focus:border-foreground focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-muted-foreground">{note.length}/500</p>
              </div>
            )}

            <div ref={primaryCtaRef} className="mt-6 space-y-3 sm:mt-8">
              {/* Quantity + Quick Actions Row */}
              <div className="flex items-center gap-2.5">
                <div
                  className="inline-flex min-h-[44px] items-center rounded-[var(--ap-button-radius)] border border-border bg-background"
                  aria-label="Quantity"
                >
                  <button
                    type="button"
                    onClick={() => setQty((q) => Math.max(1, q - 1))}
                    disabled={qty <= 1}
                    aria-label="Decrease quantity"
                    className="inline-flex h-11 w-10 items-center justify-center text-foreground transition-opacity hover:opacity-70 disabled:opacity-30"
                  >
                    <Minus size={14} />
                  </button>
                  <span className="min-w-8 text-center text-sm font-medium tabular-nums">
                    {qty}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setQty((q) => Math.min(Math.max(1, variant?.stock ?? 10), q + 1))
                    }
                    disabled={!variant || qty >= variant.stock}
                    aria-label="Increase quantity"
                    className="inline-flex h-11 w-10 items-center justify-center text-foreground transition-opacity hover:opacity-70 disabled:opacity-30"
                  >
                    <Plus size={14} />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    wishlist.toggle(p.id);
                    flashWish();
                    toast.success(isWished ? "Removed from wishlist" : "Added to wishlist");
                  }}
                  aria-label={isWished ? "Remove from wishlist" : "Add to wishlist"}
                  aria-pressed={isWished}
                  title={isWished ? "Remove from wishlist" : "Add to wishlist"}
                  className="uiverse-bookmark-btn"
                >
                  <span className="uiverse-bookmark-icon-wrap" aria-hidden="true">
                    <svg
                      viewBox="0 0 384 512"
                      height="0.9em"
                      className={`uiverse-bookmark-icon ${wishPulse ? "motion-pop" : ""}`}
                    >
                      <path d="M0 48V487.7C0 501.1 10.9 512 24.3 512c5 0 9.9-1.5 14-4.4L192 400 345.7 507.6c4.1 2.9 9 4.4 14 4.4c13.4 0 24.3-10.9 24.3-24.3V48c0-26.5-21.5-48-48-48H48C21.5 0 0 21.5 0 48z" />
                    </svg>
                  </span>
                  <span className="uiverse-bookmark-text">{isWished ? "Saved" : "Save"}</span>
                </button>
                {/*
                  From Uiverse.io by gagan-gv - https://uiverse.io/gagan-gv/soft-dolphin-57
                  MIT License, Copyright (c) gagan-gv (Gagan Chordia)
                */}
                <button
                  type="button"
                  onClick={handleShare}
                  aria-label="Share product"
                  title="Share product"
                  className="uiverse-share-btn"
                >
                  <span className="uiverse-share-label">Share</span>
                  <div className="uiverse-share-container" aria-hidden="true">
                    <svg
                      className="uiverse-share-icon"
                      viewBox="0 0 1024 1024"
                      version="1.1"
                      xmlns="http://www.w3.org/2000/svg"
                    >
                      <path d="M962.267429 233.179429q-38.253714 56.027429-92.598857 95.451429 0.585143 7.972571 0.585143 23.990857 0 74.313143-21.723429 148.260571t-65.974857 141.970286-105.398857 120.32-147.456 83.456-184.539429 31.158857q-154.843429 0-283.428571-82.870857 19.968 2.267429 44.544 2.267429 128.585143 0 229.156571-78.848-59.977143-1.170286-107.446857-36.864t-65.170286-91.136q18.870857 2.852571 34.889143 2.852571 24.576 0 48.566857-6.290286-64-13.165714-105.984-63.707429t-41.984-117.394286l0-2.267429q38.838857 21.723429 83.456 23.405714-37.741714-25.161143-59.977143-65.682286t-22.308571-87.990857q0-50.322286 25.161143-93.110857 69.12 85.138286 168.301714 136.265143t212.260571 56.832q-4.534857-21.723429-4.534857-42.276571 0-76.580571 53.979429-130.56t130.56-53.979429q80.018286 0 134.875429 58.294857 62.317714-11.995429 117.174857-44.544-21.138286 65.682286-81.115429 101.741714 53.174857-5.705143 106.276571-28.598857z" />
                    </svg>
                    <svg
                      className="uiverse-share-icon"
                      viewBox="0 0 1024 1024"
                      version="1.1"
                      xmlns="http://www.w3.org/2000/svg"
                    >
                      <path d="M123.52064 667.99143l344.526782 229.708899 0-205.136409-190.802457-127.396658zM88.051421 585.717469l110.283674-73.717469-110.283674-73.717469 0 147.434938zM556.025711 897.627196l344.526782-229.708899-153.724325-102.824168-190.802457 127.396658 0 205.136409zM512 615.994287l155.406371-103.994287-155.406371-103.994287-155.406371 103.994287zM277.171833 458.832738l190.802457-127.396658 0-205.136409-344.526782 229.708899zM825.664905 512l110.283674 73.717469 0-147.434938zM746.828167 458.832738l153.724325-102.824168-344.526782-229.708899 0 205.136409zM1023.926868 356.00857l0 311.98286q0 23.402371-19.453221 36.566205l-467.901157 311.98286q-11.993715 7.459506-24.57249 7.459506t-24.57249-7.459506l-467.901157-311.98286q-19.453221-13.163834-19.453221-36.566205l0-311.98286q0-23.402371 19.453221-36.566205l467.901157-311.98286q11.993715-7.459506 24.57249-7.459506t24.57249 7.459506l467.901157 311.98286q19.453221 13.163834 19.453221 36.566205z" />
                    </svg>
                    <svg
                      className="uiverse-share-icon"
                      viewBox="0 0 1024 1024"
                      version="1.1"
                      xmlns="http://www.w3.org/2000/svg"
                    >
                      <path d="M950.930286 512q0 143.433143-83.748571 257.974857t-216.283429 158.573714q-15.433143 2.852571-22.601143-4.022857t-7.168-17.115429l0-120.539429q0-55.442286-29.696-81.115429 32.548571-3.437714 58.587429-10.313143t53.686857-22.308571 46.299429-38.034286 30.281143-59.977143 11.702857-86.016q0-69.12-45.129143-117.686857 21.138286-52.004571-4.534857-116.589714-16.018286-5.12-46.299429 6.290286t-52.589714 25.161143l-21.723429 13.677714q-53.174857-14.848-109.714286-14.848t-109.714286 14.848q-9.142857-6.290286-24.283429-15.433143t-47.689143-22.016-49.152-7.68q-25.161143 64.585143-4.022857 116.589714-45.129143 48.566857-45.129143 117.686857 0 48.566857 11.702857 85.723429t29.988571 59.977143 46.006857 38.253714 53.686857 22.308571 58.587429 10.313143q-22.820571 20.553143-28.013714 58.88-11.995429 5.705143-25.746286 8.557714t-32.548571 2.852571-37.449143-12.288-31.744-35.693714q-10.825143-18.285714-27.721143-29.696t-28.306286-13.677714l-11.410286-1.682286q-11.995429 0-16.603429 2.56t-2.852571 6.582857 5.12 7.972571 7.460571 6.875429l4.022857 2.852571q12.580571 5.705143 24.868571 21.723429t17.993143 29.110857l5.705143 13.165714q7.460571 21.723429 25.161143 35.108571t38.253714 17.115429 39.716571 4.022857 31.744-1.974857l13.165714-2.267429q0 21.723429 0.292571 50.834286t0.292571 30.866286q0 10.313143-7.460571 17.115429t-22.820571 4.022857q-132.534857-44.032-216.283429-158.573714t-83.748571-257.974857q0-119.442286 58.88-220.306286t159.744-159.744 220.306286-58.88 220.306286 58.88 159.744 159.744 58.88 220.306286z" />
                    </svg>
                  </div>
                </button>
              </div>

              {/* Primary Add to Cart & Buy Now CTAs */}
              <div className="flex flex-wrap items-stretch gap-2.5 sm:gap-3">
                <button
                  onClick={handleAdd}
                  disabled={!variant || variant.stock < 1 || (requiresDesign && !hasDesign)}
                  className="uiverse-btn-outline motion-press motion-focus-ring flex-1 min-w-[8.5rem] min-h-[44px] border border-foreground bg-background px-5 py-3 text-xs font-medium uppercase tracking-[0.18em] text-foreground transition-opacity hover:opacity-80 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <span className="inline-flex items-center justify-center gap-2">
                    {justAdded && <Check size={14} className="motion-pop" aria-hidden="true" />}
                    {justAdded ? "Added" : "Add to Cart"}
                  </span>
                </button>
                <button
                  onClick={handleBuyNow}
                  disabled={!variant || variant.stock < 1 || (requiresDesign && !hasDesign)}
                  className="motion-press motion-focus-ring flex-1 min-w-[8.5rem] btn-elenorm min-h-[44px] disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Buy Now
                </button>
              </div>
            </div>

            {p.description && (
              <div className="mt-10 border-t border-border pt-8">
                <p className="text-xs uppercase tracking-[0.15em]">Description</p>
                <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">
                  {p.description}
                </p>
              </div>
            )}

            {specsTableEnabled && specs.length > 0 && (
              <div className="mt-10 border-t border-border pt-8">
                <p className="text-xs uppercase tracking-[0.15em]">Specifications</p>
                <dl className="mt-4 overflow-hidden rounded-[var(--ap-card-radius)] border border-[var(--ap-card-border)] text-sm">
                  {specs.map((row, i) => (
                    <div
                      key={row.label}
                      className={`flex gap-4 px-4 py-2.5 ${i > 0 ? "border-t border-border" : ""}`}
                    >
                      <dt className="w-28 sm:w-32 shrink-0 text-xs uppercase tracking-[0.12em] text-muted-foreground">
                        {row.label}
                      </dt>
                      <dd className="min-w-0 flex-1 break-words">{row.value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}

            {/* Apparel Craftsmanship & Buyer Guarantees */}
            <div className="mt-8 border-t border-border pt-6">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex items-start gap-2.5 rounded-[var(--ap-card-radius)] border border-[var(--ap-card-border)] bg-[var(--ap-card-bg)] p-3">
                  <Sparkles size={16} className="mt-0.5 shrink-0 text-foreground" />
                  <div>
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-foreground">
                      Heavyweight Fabric
                    </h4>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                      100% Combed Compact Cotton (220+ GSM). Bio-washed for soft touch and zero
                      shrinkage.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-2.5 border border-border p-3">
                  <ShieldCheck size={16} className="mt-0.5 shrink-0 text-foreground" />
                  <div>
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-foreground">
                      Open-Box Inspection
                    </h4>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                      Check your parcel in front of the courier rider before paying Cash on
                      Delivery.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-2.5 border border-border p-3">
                  <Truck size={16} className="mt-0.5 shrink-0 text-foreground" />
                  <div>
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-foreground">
                      Fast Nationwide Shipping
                    </h4>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                      Inside Dhaka: 24–48 hours (৳70). Outside Dhaka: 3–5 days (৳130).
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-2.5 border border-border p-3">
                  <RotateCcw size={16} className="mt-0.5 shrink-0 text-foreground" />
                  <div>
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-foreground">
                      7-Day Easy Exchange
                    </h4>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                      Hassle-free size or product exchange if the fit isn't completely perfect.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <TrustBadges location="product" className="mt-16" />

        {/* Recommendations — before reviews per updated PDP order */}
        {recommendationsEnabled && relatedQ.data && relatedQ.data.length > 0 && (
          <section className="mt-20 border-t border-border pt-12">
            <div className="mb-8 flex items-end justify-between">
              <h2 className="text-lg uppercase tracking-[0.2em]">You may also like</h2>
              <Link
                to="/shop"
                className="text-xs uppercase tracking-[0.15em] text-muted-foreground hover:text-foreground"
              >
                Shop all
              </Link>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:gap-6 md:grid-cols-4">
              {relatedQ.data.map((rp) => (
                <Link
                  key={rp.id}
                  to="/product/$slug"
                  params={{ slug: rp.slug }}
                  className="group block"
                >
                  <ProductImage
                    src={rp.image}
                    alt={rp.name}
                    appearance
                    imgClassName="!p-0.5 sm:!p-2 transition-transform duration-500 group-hover:scale-[1.03]"
                  />

                  <p className="mt-2.5 line-clamp-2 text-[13px] font-medium sm:mt-3 sm:text-sm">
                    {rp.name}
                  </p>
                  <p className="text-[13px] tabular-nums text-muted-foreground sm:text-sm">
                    {formatBDT(rp.price_bdt)}
                  </p>
                </Link>
              ))}
            </div>
          </section>
        )}

        {/* Reviews — code-split under the modern preset */}
        {reviewsEnabled && (
          <Suspense
            fallback={
              <div className="mt-20 border-t border-border pt-12">
                <p className="text-sm text-muted-foreground">Loading reviews…</p>
              </div>
            }
          >
            <ReviewsCmp productId={p.id} reviewOrderId={search.review} />
          </Suspense>
        )}
      </main>

      {/* Sticky mobile purchase bar — gated by `sticky_add_to_cart` flag */}
      {stickyCtaEnabled && (
        <div
          aria-hidden={!showStickyBar}
          className={`fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 backdrop-blur px-4 py-2.5 pb-[calc(0.65rem+env(safe-area-inset-bottom,0px))] shadow-[0_-4px_16px_-8px_rgba(0,0,0,0.15)] md:hidden transition-all duration-200 ${
            showStickyBar
              ? "translate-y-0 opacity-100 pointer-events-auto"
              : "translate-y-full opacity-0 pointer-events-none"
          }`}
        >
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-medium">{p.name}</p>
              <p className="text-[11px] tabular-nums text-muted-foreground">
                {formatBDT(p.price_bdt)}
                {selectedSize ? ` · ${selectedSize}` : ""}
                {selectedColor ? ` · ${selectedColor}` : ""}
              </p>
            </div>
            <button
              type="button"
              onClick={handleAdd}
              tabIndex={showStickyBar ? 0 : -1}
              disabled={!variant || variant.stock < 1 || (requiresDesign && !hasDesign)}
              className="uiverse-btn-outline motion-press motion-focus-ring shrink-0 border border-foreground bg-background px-3 py-2 text-xs font-medium uppercase tracking-[0.12em] text-foreground transition-opacity hover:opacity-85 disabled:opacity-40 min-h-[44px]"
            >
              <span className="inline-flex items-center justify-center gap-1.5">
                {justAdded && <Check size={14} className="motion-pop" aria-hidden="true" />}
                {justAdded ? "Added" : "Add"}
              </span>
            </button>
            <button
              type="button"
              onClick={handleBuyNow}
              tabIndex={showStickyBar ? 0 : -1}
              disabled={!variant || variant.stock < 1 || (requiresDesign && !hasDesign)}
              className="uiverse-btn-primary motion-press motion-focus-ring shrink-0 border border-foreground bg-foreground px-4 py-2 text-xs font-medium uppercase tracking-[0.12em] text-background transition-opacity hover:opacity-85 disabled:opacity-40 min-h-[44px]"
            >
              Buy Now
            </button>
          </div>
        </div>
      )}

      {sizeGuideOpen && (
        <Suspense fallback={null}>
          <SizeGuideCmp
            onClose={() => setSizeGuideOpen(false)}
            title={settingsQ.data?.page_size_guide?.title ?? "Size Guide"}
            body={settingsQ.data?.page_size_guide?.body ?? ""}
          />
        </Suspense>
      )}

      <Footer />
    </div>
  );
}
