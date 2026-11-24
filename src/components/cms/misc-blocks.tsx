/**
 * Miscellaneous CXP blocks: Promo Banner (with countdown), Editorial Story,
 * Lifestyle Gallery, Video, Testimonials. Kept in one file to reduce the
 * import surface — each is small and shares helpers.
 */
import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";

type Cfg = Record<string, unknown>;
const s = (v: unknown, d = "") => (typeof v === "string" ? v : d);
const n = (v: unknown, d: number) => (typeof v === "number" && isFinite(v) ? v : d);

// -------- Promo Banner with countdown --------
export function PromoBannerBlock({ cfg }: { cfg: Cfg }) {
  const target = s(cfg.countdown_to);
  const [left, setLeft] = useState(() => msLeft(target));
  useEffect(() => {
    if (!target) return;
    const id = window.setInterval(() => setLeft(msLeft(target)), 1000);
    return () => window.clearInterval(id);
  }, [target]);

  const bg = s(cfg.background);
  const color = s(cfg.text_color);
  const image = s(cfg.image_url);

  return (
    <div
      className="relative mx-auto flex w-full max-w-7xl flex-col items-center justify-center gap-4 overflow-hidden px-6 py-16 text-center sm:py-24"
      style={{ backgroundColor: bg || undefined, color: color || undefined }}
    >
      {image ? (
        <img
          src={image}
          alt={s(cfg.image_alt)}
          className="absolute inset-0 h-full w-full object-cover opacity-60"
          loading="lazy"
        />
      ) : null}
      <div className="relative z-10">
        {cfg.eyebrow ? (
          <div className="text-xs uppercase tracking-[0.3em] opacity-80">{s(cfg.eyebrow)}</div>
        ) : null}
        {cfg.title ? (
          <h2 className="mt-3 text-3xl font-medium tracking-tight sm:text-5xl">{s(cfg.title)}</h2>
        ) : null}
        {cfg.subtitle ? <p className="mt-3 opacity-90">{s(cfg.subtitle)}</p> : null}
        {target && left > 0 ? <CountdownGrid ms={left} /> : null}
        {cfg.cta_label && cfg.cta_href ? (
          <a
            href={s(cfg.cta_href)}
            className="mt-8 inline-block border border-current px-6 py-3 text-xs uppercase tracking-[0.25em] transition hover:bg-current hover:text-background"
          >
            {s(cfg.cta_label)}
          </a>
        ) : null}
      </div>
    </div>
  );
}

function msLeft(iso: string): number {
  if (!iso) return 0;
  const t = new Date(iso).getTime();
  if (!isFinite(t)) return 0;
  return Math.max(0, t - Date.now());
}
function CountdownGrid({ ms }: { ms: number }) {
  const d = Math.floor(ms / 86_400_000);
  const h = Math.floor((ms % 86_400_000) / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const sec = Math.floor((ms % 60_000) / 1000);
  const item = (v: number, l: string) => (
    <div className="flex min-w-[64px] flex-col items-center border border-current/40 px-3 py-2">
      <span className="text-2xl font-medium tabular-nums">{String(v).padStart(2, "0")}</span>
      <span className="text-[10px] uppercase tracking-[0.2em] opacity-80">{l}</span>
    </div>
  );
  return (
    <div className="mt-6 flex flex-wrap justify-center gap-2">
      {item(d, "Days")}
      {item(h, "Hours")}
      {item(m, "Min")}
      {item(sec, "Sec")}
    </div>
  );
}

// -------- Editorial --------
export function EditorialBlock({ cfg }: { cfg: Cfg }) {
  const side = s(cfg.image_side, "right") === "left" ? "left" : "right";
  const image = s(cfg.image_url);
  const media = image ? (
    <div className="aspect-[4/5] overflow-hidden bg-muted">
      <img
        src={image}
        alt={s(cfg.image_alt)}
        className="h-full w-full object-cover"
        loading="lazy"
      />
    </div>
  ) : null;
  const text = (
    <div className="flex flex-col justify-center">
      {cfg.eyebrow ? (
        <div className="text-xs uppercase tracking-[0.3em] text-muted-foreground">
          {s(cfg.eyebrow)}
        </div>
      ) : null}
      {cfg.title ? (
        <h2 className="mt-3 text-3xl font-medium tracking-tight md:text-4xl">{s(cfg.title)}</h2>
      ) : null}
      {cfg.body ? (
        <p className="mt-5 whitespace-pre-line text-base leading-relaxed text-muted-foreground">
          {s(cfg.body)}
        </p>
      ) : null}
      {cfg.pull_quote ? (
        <blockquote className="mt-6 border-l-2 border-foreground pl-4 text-lg font-medium italic">
          {s(cfg.pull_quote)}
        </blockquote>
      ) : null}
      {cfg.cta_label && cfg.cta_href ? (
        <a
          href={s(cfg.cta_href)}
          className="mt-8 inline-block self-start border border-foreground px-5 py-2 text-xs uppercase tracking-[0.25em]"
        >
          {s(cfg.cta_label)}
        </a>
      ) : null}
    </div>
  );
  return (
    <div className="mx-auto grid max-w-7xl grid-cols-1 gap-10 px-4 sm:px-6 md:grid-cols-2 md:gap-16">
      {side === "left" ? media : text}
      {side === "left" ? text : media}
    </div>
  );
}

// -------- Lifestyle Gallery --------
type GalleryImage = { url: string; alt?: string; href?: string; caption?: string };
export function LifestyleGalleryBlock({ cfg }: { cfg: Cfg }) {
  const items: GalleryImage[] = Array.isArray(cfg.images) ? (cfg.images as GalleryImage[]) : [];
  if (items.length === 0) return null;
  const layout = s(cfg.layout, "mosaic");
  const grid =
    layout === "grid"
      ? "grid grid-cols-2 gap-3 md:grid-cols-3"
      : layout === "masonry"
        ? "columns-2 gap-3 md:columns-3 [&>*]:mb-3"
        : "grid grid-cols-2 gap-3 md:grid-cols-4 md:[&>:nth-child(3n+1)]:col-span-2 md:[&>:nth-child(3n+1)]:row-span-2";
  return (
    <div className="mx-auto w-full max-w-7xl px-4 sm:px-6">
      {cfg.title ? (
        <h2 className="mb-6 text-2xl font-medium tracking-tight md:text-3xl">{s(cfg.title)}</h2>
      ) : null}
      <div className={grid}>
        {items.map((it, i) => {
          const inner = (
            <figure className="relative block overflow-hidden bg-muted">
              <img
                src={it.url}
                alt={it.alt || ""}
                loading="lazy"
                className="h-full w-full object-cover transition-transform duration-700 hover:scale-[1.03]"
              />
              {it.caption ? (
                <figcaption className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/60 to-transparent p-3 text-xs text-white">
                  {it.caption}
                </figcaption>
              ) : null}
            </figure>
          );
          return it.href ? (
            <SmartLink key={i} href={it.href} className="block">
              {inner}
            </SmartLink>
          ) : (
            <div key={i}>{inner}</div>
          );
        })}
      </div>
    </div>
  );
}

// -------- Video --------
const VIDEO_HEIGHT: Record<string, string> = {
  small: "aspect-[16/9] max-h-[320px]",
  medium: "aspect-[16/9] max-h-[520px]",
  large: "aspect-[16/9] max-h-[720px]",
  full: "min-h-[calc(100vh-64px)]",
};
export function VideoBlock({ cfg }: { cfg: Cfg }) {
  const url = s(cfg.video_url);
  if (!url) return null;
  const isYouTube = /youtube\.com|youtu\.be/.test(url);
  const height = VIDEO_HEIGHT[s(cfg.height, "large")] ?? VIDEO_HEIGHT.large;
  return (
    <div className={`relative mx-auto w-full max-w-7xl overflow-hidden bg-black ${height}`}>
      {isYouTube ? (
        <iframe
          src={toEmbedYouTube(url, {
            autoplay: cfg.autoplay !== false,
            muted: cfg.muted !== false,
            loop: cfg.loop !== false,
            controls: !!cfg.controls,
          })}
          title={s(cfg.overlay_title, "Video")}
          className="absolute inset-0 h-full w-full"
          allow="autoplay; encrypted-media; picture-in-picture"
          loading="lazy"
        />
      ) : (
        <video
          src={url}
          poster={s(cfg.poster_url) || undefined}
          autoPlay={cfg.autoplay !== false}
          loop={cfg.loop !== false}
          muted={cfg.muted !== false}
          controls={!!cfg.controls}
          playsInline
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}
      {cfg.overlay_title || (cfg.overlay_cta_label && cfg.overlay_cta_href) ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black/30 text-center text-white">
          {cfg.overlay_title ? (
            <h2 className="max-w-3xl px-6 text-3xl font-medium tracking-tight sm:text-5xl">
              {s(cfg.overlay_title)}
            </h2>
          ) : null}
          {cfg.overlay_cta_label && cfg.overlay_cta_href ? (
            <a
              href={s(cfg.overlay_cta_href)}
              className="inline-block border border-white px-6 py-3 text-xs uppercase tracking-[0.25em] transition hover:bg-white hover:text-black"
            >
              {s(cfg.overlay_cta_label)}
            </a>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
function toEmbedYouTube(
  url: string,
  o: { autoplay: boolean; muted: boolean; loop: boolean; controls: boolean },
): string {
  const idMatch =
    url.match(/[?&]v=([^&]+)/) ||
    url.match(/youtu\.be\/([^?&]+)/) ||
    url.match(/\/embed\/([^?&]+)/);
  const id = idMatch?.[1] ?? "";
  const params = new URLSearchParams({
    autoplay: o.autoplay ? "1" : "0",
    mute: o.muted ? "1" : "0",
    loop: o.loop ? "1" : "0",
    controls: o.controls ? "1" : "0",
    playlist: id,
    modestbranding: "1",
    rel: "0",
  });
  return `https://www.youtube.com/embed/${id}?${params.toString()}`;
}

// -------- Testimonials --------
type Testimonial = { quote: string; author?: string; role?: string; rating?: number };
export function TestimonialsBlock({ cfg }: { cfg: Cfg }) {
  const items: Testimonial[] = Array.isArray(cfg.items) ? (cfg.items as Testimonial[]) : [];
  const limit = Math.max(1, n(cfg.limit, 6));
  const visible = items.slice(0, limit);
  if (visible.length === 0) return null;
  return (
    <div className="mx-auto w-full max-w-7xl px-4 sm:px-6">
      {cfg.eyebrow || cfg.title ? (
        <div className="mb-8 text-center">
          {cfg.eyebrow ? (
            <div className="text-xs uppercase tracking-[0.3em] text-muted-foreground">
              {s(cfg.eyebrow)}
            </div>
          ) : null}
          {cfg.title ? (
            <h2 className="mt-2 text-2xl font-medium tracking-tight md:text-3xl">{s(cfg.title)}</h2>
          ) : null}
        </div>
      ) : null}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
        {visible.map((t, i) => (
          <figure key={i} className="flex flex-col border border-border bg-background p-6">
            {t.rating ? (
              <div className="mb-3 text-xs tracking-[0.3em] text-foreground">
                {"★".repeat(Math.min(5, Math.max(1, Math.round(t.rating))))}
              </div>
            ) : null}
            <blockquote className="text-base leading-relaxed">"{t.quote}"</blockquote>
            {(t.author || t.role) && (
              <figcaption className="mt-4 text-sm text-muted-foreground">
                {t.author}
                {t.role ? ` — ${t.role}` : ""}
              </figcaption>
            )}
          </figure>
        ))}
      </div>
    </div>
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
