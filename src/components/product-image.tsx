/**
 * Product image renderer with lazy loading, blur placeholder, and R2 URL handling.
 *
 * UI component. Import it from anywhere with:
 *   import { ... } from "@/components/product-image";
 */
import { useCallback, useEffect, useState } from "react";
import { useFeatureFlag } from "@/hooks/use-feature-flag";

type Props = {
  src?: string | null;
  alt: string;
  ratio?: "4/5" | "1/1" | "3/4";
  fit?: "cover" | "contain";
  className?: string;
  imgClassName?: string;
  priority?: boolean;
  sizes?: string;
  rounded?: boolean;
  /**
   * Opt into the appearance layer: aspect ratio, object-fit, media background
   * and corner radius come from the `--ap-product-*` tokens (preset + Appearance
   * tab overrides) instead of the `ratio`/`fit` props. Token defaults equal the
   * historical 4/5 + contain + neutral-50, so enabling it changes nothing until
   * a preset or override says otherwise.
   */
  appearance?: boolean;
};

const RATIO_CLASS: Record<NonNullable<Props["ratio"]>, string> = {
  "4/5": "aspect-[4/5]",
  "1/1": "aspect-square",
  "3/4": "aspect-[3/4]",
};

const DEFAULT_SIZES = "(min-width:1024px) 25vw, (min-width:640px) 33vw, 50vw";

/**
 * Single source of truth for product imagery. Loads from the Cloudflare R2
 * public URL saved on the product image row. Defaults to `contain` so uploaded
 * photos of any aspect ratio show the full garment.
 */

export function ProductImage({
  src,
  alt,
  ratio = "4/5",
  fit = "contain",
  className = "",
  imgClassName = "",
  priority = false,
  sizes = DEFAULT_SIZES,
  rounded = false,
  appearance = false,
}: Props) {
  const [loaded, setLoaded] = useState(priority);
  const [errored, setErrored] = useState(false);
  // `image_lazy_loading` OFF forces every product image to load eagerly
  // (useful when debugging a CDN/caching issue or for print-style pages).
  // Above-the-fold images marked `priority` are always eager either way.
  const lazyEnabled = useFeatureFlag("image_lazy_loading").enabled;
  const lazy = lazyEnabled && !priority;
  const show = src && !errored;

  useEffect(() => {
    setErrored(false);
    setLoaded(priority);
  }, [src, priority]);

  const refCb = useCallback((node: HTMLImageElement | null) => {
    if (node && node.complete && node.naturalWidth > 0) setLoaded(true);
  }, []);

  return (
    <div
      className={`relative w-full overflow-hidden ${
        appearance ? "ap-product-media" : `bg-muted ${RATIO_CLASS[ratio]}`
      } ${rounded ? "" : ""} ${className}`}
    >
      {show ? (
        <>
          {!loaded && (
            <div
              className="skeleton-shimmer absolute inset-0 bg-foreground/10"
              aria-hidden
            />
          )}
          <img
            ref={refCb}
            src={src!}
            alt={alt}
            width={800}
            height={ratio === "1/1" ? 800 : ratio === "3/4" ? 1067 : 1000}
            loading={lazy ? "lazy" : "eager"}
            decoding={lazy ? "async" : "sync"}
            {...(priority ? { fetchPriority: "high" as const } : {})}
            sizes={sizes}
            onLoad={() => setLoaded(true)}
            onError={() => setErrored(true)}
            style={{ willChange: loaded ? "auto" : "opacity" }}
            className={`absolute inset-0 h-full w-full ${
              appearance
                ? "ap-product-media-img object-center p-[var(--ap-product-media-pad,0.5rem)]"
                : fit === "contain"
                  ? "object-contain p-2"
                  : "object-cover object-center"
            } transition-opacity duration-500 ease-out ${loaded ? "opacity-100" : "opacity-0"} ${imgClassName}`}
          />
        </>
      ) : (
        <div className="flex h-full w-full items-center justify-center text-[10px] uppercase tracking-[0.3em] text-muted-foreground">
          ELENORM
        </div>
      )}
    </div>
  );
}
