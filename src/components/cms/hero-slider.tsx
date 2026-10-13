/**
 * HeroSlider — multi-slide hero with autoplay, indicators, arrows, and
 * motion presets (fade, slide, Ken Burns). Respects prefers-reduced-motion.
 *
 * Feature flag `hero_slider` controls the *carousel* behaviour only: when the
 * admin turns it off the block degrades to a static single-slide hero (first
 * slide, no autoplay/arrows/indicators/motion) so content is never lost.
 */
import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useFeatureFlag } from "@/hooks/use-feature-flag";


type Slide = {
  eyebrow?: string;
  title?: string;
  subtitle?: string;
  image_url?: string;
  image_alt?: string;
  cta_label?: string;
  cta_href?: string;
  text_align?: "left" | "center" | "right";
};

const HEIGHT: Record<string, string> = {
  small: "min-h-[320px] sm:min-h-[380px]",
  medium: "min-h-[420px] sm:min-h-[520px]",
  large: "min-h-[520px] sm:min-h-[640px]",
  full: "min-h-[calc(100vh-64px)]",
};

const ALIGN: Record<string, string> = {
  left: "text-left items-start",
  center: "text-center items-center",
  right: "text-right items-end",
};

export function HeroSliderBlock({ cfg }: { cfg: Record<string, unknown> }) {
  const carouselEnabled = useFeatureFlag("hero_slider").enabled;
  const allSlides: Slide[] = Array.isArray(cfg.slides) ? (cfg.slides as Slide[]) : [];
  // Flag off → static hero: keep the first slide only so the section still
  // renders its content, but drop every carousel affordance.
  const slides: Slide[] = carouselEnabled ? allSlides : allSlides.slice(0, 1);
  const autoplay = carouselEnabled && cfg.autoplay !== false;
  const interval = Math.max(2000, Number(cfg.interval_ms ?? 6000));
  const showIndicators = carouselEnabled && cfg.show_indicators !== false;
  const showArrows = carouselEnabled && cfg.show_arrows !== false;
  const motion = carouselEnabled ? String(cfg.motion ?? "ken_burns") : "none";
  const overlay = typeof cfg.overlay_opacity === "number" ? cfg.overlay_opacity : 0.3;
  const height = HEIGHT[String(cfg.height ?? "large")] ?? HEIGHT.large;


  const [idx, setIdx] = useState(0);
  const reduced = useMemo(
    () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
    [],
  );

  useEffect(() => {
    if (!autoplay || slides.length < 2 || reduced) return;
    const id = window.setInterval(() => setIdx((i) => (i + 1) % slides.length), interval);
    return () => window.clearInterval(id);
  }, [autoplay, interval, slides.length, reduced]);

  if (slides.length === 0) return null;

  return (
    <div className={`relative w-full overflow-hidden bg-muted ${height}`}>
      {slides.map((slide, i) => {
        const active = i === idx;
        const transition =
          motion === "fade" ? "opacity" : motion === "slide" ? "transform" : "opacity";
        const transform =
          motion === "slide"
            ? `translateX(${(i - idx) * 100}%)`
            : undefined;
        return (
          <div
            key={i}
            className={`absolute inset-0 transition-${transition} duration-700 ease-out ${
              motion === "slide" ? "" : active ? "opacity-100" : "opacity-0"
            }`}
            style={transform ? { transform } : undefined}
            aria-hidden={!active}
          >
            {slide.image_url ? (
              <img
                src={slide.image_url}
                alt={slide.image_alt || ""}
                className={`absolute inset-0 h-full w-full object-cover ${
                  motion === "ken_burns" && active && !reduced ? "animate-ken-burns" : ""
                }`}
                loading={i === 0 ? "eager" : "lazy"}
                fetchPriority={i === 0 ? "high" : "auto"}
              />
            ) : null}
            {slide.image_url ? (
              <div className="absolute inset-0 bg-black" style={{ opacity: overlay }} />
            ) : null}
            <div
              className={`relative z-10 mx-auto flex h-full max-w-5xl flex-col justify-center gap-4 px-6 py-16 ${
                ALIGN[slide.text_align ?? "center"] ?? ALIGN.center
              } ${slide.image_url ? "text-white" : "text-foreground"}`}
            >
              {slide.eyebrow ? (
                <div className="text-xs uppercase tracking-[0.3em] opacity-90">
                  {slide.eyebrow}
                </div>
              ) : null}
              {slide.title ? (
                <h2 className="max-w-3xl text-4xl font-medium tracking-tight sm:text-6xl">
                  {slide.title}
                </h2>
              ) : null}
              {slide.subtitle ? (
                <p className="max-w-2xl text-base opacity-90 sm:text-lg">{slide.subtitle}</p>
              ) : null}
              {slide.cta_label && slide.cta_href ? (
                <a
                  href={slide.cta_href}
                  className="mt-4 inline-block self-start border border-current px-6 py-3 text-xs uppercase tracking-[0.25em] transition hover:bg-current hover:text-background"
                >
                  {slide.cta_label}
                </a>
              ) : null}
            </div>
          </div>
        );
      })}

      {showArrows && slides.length > 1 && (
        <>
          <button
            type="button"
            onClick={() => setIdx((i) => (i - 1 + slides.length) % slides.length)}
            aria-label="Previous slide"
            className="absolute left-4 top-1/2 z-20 grid h-11 w-11 -translate-y-1/2 place-items-center border border-white/60 bg-black/20 text-white backdrop-blur transition hover:bg-black/40"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => setIdx((i) => (i + 1) % slides.length)}
            aria-label="Next slide"
            className="absolute right-4 top-1/2 z-20 grid h-11 w-11 -translate-y-1/2 place-items-center border border-white/60 bg-black/20 text-white backdrop-blur transition hover:bg-black/40"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </>
      )}

      {showIndicators && slides.length > 1 && (
        <div className="absolute bottom-6 left-1/2 z-20 flex -translate-x-1/2 gap-2">
          {slides.map((_, i) => (
            <button
              key={i}
              type="button"
              aria-label={`Go to slide ${i + 1}`}
              aria-current={i === idx}
              onClick={() => setIdx(i)}
              className={`h-1.5 w-8 transition ${
                i === idx ? "bg-white" : "bg-white/40 hover:bg-white/60"
              }`}
            />
          ))}
        </div>
      )}
    </div>
  );
}
