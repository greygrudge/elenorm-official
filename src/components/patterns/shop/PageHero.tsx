/**
 * Centered hero block used at the top of many customer pages —
 * eyebrow tag, big headline, optional subheading, and up to two CTAs.
 *
 * Purely presentational; consumers still control colors/spacing via the
 * design tokens and can wrap it in <section>/<div> with borders as they wish.
 */
import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";

/** Internal paths use client-side routing; anything else falls back to a plain anchor. */
function HeroCta({
  href,
  className,
  children,
}: {
  href: string;
  className: string;
  children: ReactNode;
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

export type PageHeroProps = {
  eyebrow?: ReactNode;
  heading: ReactNode;
  subheading?: ReactNode;
  primary?: { label: string; href: string } | null;
  secondary?: { label: string; href: string } | null;
  imageUrl?: string | null;
  imageAlt?: string;
  className?: string;
  animate?: boolean;
  height?: "compact" | "standard" | "tall";
  align?: "left" | "center";
  subheadingAsH2?: boolean;
};

export function PageHero({
  eyebrow,
  heading,
  subheading,
  primary,
  secondary,
  imageUrl,
  imageAlt = "",
  className,
  animate = true,
  height = "standard",
  align = "center",
  subheadingAsH2 = false,
}: PageHeroProps) {
  const padClass =
    height === "compact"
      ? "py-8 md:py-10"
      : height === "tall"
        ? "py-16 md:py-24"
        : "py-10 md:py-14";
  const alignClass =
    align === "left" ? "items-start text-left" : "items-center text-center";
  const ctaAlignClass = align === "left" ? "justify-start" : "justify-center";
  const anim = (delayMs: number) =>
    animate
      ? {
          className: "animate-fade-in",
          style: { animationDelay: `${delayMs}ms`, animationFillMode: "both" as const },
        }
      : { className: "", style: undefined };

  if (imageUrl) {
    return (
      <div
        className={`relative isolate overflow-hidden ${className ?? ""}`}
        style={{ aspectRatio: "16 / 9", minHeight: "clamp(320px, 50vh, 640px)" }}
      >
        <img
          src={imageUrl}
          alt={imageAlt}
          width={1920}
          height={1080}
          fetchPriority="high"
          decoding="async"
          loading="eager"
          className="absolute inset-0 -z-10 h-full w-full object-cover"
        />
        <div className="absolute inset-0 -z-10 bg-black/40" aria-hidden="true" />
        <div className="mx-auto flex w-full max-w-4xl flex-col items-center px-4 py-24 text-center text-white sm:px-6 md:py-36">
          {eyebrow && (
            <p
              {...anim(0)}
              className={`text-xs uppercase tracking-[0.3em] text-white/80 ${anim(0).className}`}
            >
              {eyebrow}
            </p>
          )}
          <h1
            {...anim(80)}
            className={`mt-6 text-4xl font-medium leading-tight md:text-6xl ${anim(80).className}`}
          >
            {heading}
          </h1>
          {subheading &&
            (subheadingAsH2 ? (
              <h2
                {...anim(160)}
                className={`mt-6 max-w-xl text-base font-normal tracking-normal [font-family:var(--ap-font-body)] text-white/85 ${anim(160).className}`}
              >
                {subheading}
              </h2>
            ) : (
              <p
                {...anim(160)}
                className={`mt-6 max-w-xl text-base text-white/85 ${anim(160).className}`}
              >
                {subheading}
              </p>
            ))}
          {(primary || secondary) && (
            <div
              {...anim(240)}
              className={`mt-10 flex flex-wrap justify-center gap-4 ${anim(240).className}`}
            >
              {primary && (
                <HeroCta
                  href={primary.href}
                  className="inline-flex min-h-[44px] items-center bg-white px-6 py-3 text-xs font-medium uppercase tracking-[0.15em] text-black transition-opacity hover:opacity-85"
                >
                  {primary.label}
                </HeroCta>
              )}
              {secondary && (
                <HeroCta
                  href={secondary.href}
                  className="inline-flex min-h-[44px] items-center border border-white px-6 py-3 text-xs font-medium uppercase tracking-[0.15em] text-white transition-opacity hover:opacity-70"
                >
                  {secondary.label}
                </HeroCta>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`relative z-10 mx-auto flex w-full max-w-4xl flex-col px-4 sm:px-6 ${padClass} ${alignClass} ${className ?? ""}`}
    >
      {eyebrow && (
        <p
          {...anim(0)}
          className={`inline-flex items-center gap-2 rounded-[var(--ap-badge-radius)] border border-border/80 bg-card/80 px-3.5 py-1 text-[11px] font-medium uppercase tracking-[0.24em] text-muted-foreground backdrop-blur-sm ${anim(0).className}`}
        >
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 rounded-[var(--ap-badge-radius)] bg-foreground/70"
          />
          {eyebrow}
        </p>
      )}
      <h1
        {...anim(80)}
        className={`mt-4 text-balance text-4xl font-semibold leading-[1.1] tracking-[-0.025em] md:text-6xl ${anim(80).className}`}
      >
        {heading}
      </h1>
      {subheading &&
        (subheadingAsH2 ? (
          <h2
            {...anim(160)}
            className={`mt-3.5 max-w-2xl text-balance text-base font-normal leading-relaxed tracking-normal [font-family:var(--ap-font-body)] text-muted-foreground sm:text-[17px] ${anim(160).className}`}
          >
            {subheading}
          </h2>
        ) : (
          <p
            {...anim(160)}
            className={`mt-3.5 max-w-2xl text-balance text-base leading-relaxed text-muted-foreground sm:text-[17px] ${anim(160).className}`}
          >
            {subheading}
          </p>
        ))}
      {(primary || secondary) && (
        <div
          {...anim(240)}
          className={`mt-6 flex flex-wrap gap-3.5 ${ctaAlignClass} ${anim(240).className}`}
        >
          {primary && (
            <HeroCta
              href={primary.href}
              className="btn-elenorm group inline-flex min-h-[44px] items-center gap-2 px-7 transition-all hover:opacity-90"
            >
              <span>{primary.label}</span>
              <ArrowRight
                size={14}
                aria-hidden="true"
                className="transition-transform duration-200 group-hover:translate-x-0.5"
              />
            </HeroCta>
          )}
          {secondary && (
            <HeroCta
              href={secondary.href}
              className="btn-elenorm-outline inline-flex min-h-[44px] items-center px-7 transition-all hover:bg-muted/70"
            >
              {secondary.label}
            </HeroCta>
          )}
        </div>
      )}
    </div>
  );
}
