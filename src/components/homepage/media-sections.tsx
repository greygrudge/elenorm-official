/**
 * Storefront renderers for the media / editorial homepage section types added
 * alongside the per-section styling controls:
 *
 *   richtext   — long-form copy at reading width (about blurbs, care notes)
 *   split      — image on one side, copy + CTA on the other
 *   video      — self-hosted mp4/webm or a YouTube / Vimeo embed
 *   countdown  — live timer to a deadline (drops, sale endings)
 *
 * All four honour the shared per-section styling tokens resolved by
 * `resolveSectionStyle`, so background, width, alignment, divider and heading
 * size behave identically across every section type.
 *
 * Everything is presentation-only. The countdown is the single client-stateful
 * piece and it renders the same static markup on the server and on the first
 * client paint, so hydration is stable.
 *
 * Design follows the locked ELENORM system: grayscale, 0px radius, Poppins
 * inherited from the page, generous tracking on eyebrows.
 */
import { useEffect, useState } from "react";
import type { HomepageBlockConfig } from "@/lib/homepage-blocks.functions";
import { resolveSectionStyle } from "@/lib/homepage-blocks.presentation";
import { SectionHeader } from "@/components/patterns/shop";

type Cta = { href: string; label: string } | null;
type Props = { cfg: HomepageBlockConfig; cta: Cta };

function CtaLink({ cta }: { cta: Cta }) {
  if (!cta) return null;
  return (
    <a
      href={cta.href}
      className="group inline-flex items-center gap-1 text-xs uppercase tracking-[0.15em] underline-offset-4 hover:underline"
    >
      {cta.label}
      <span aria-hidden className="transition-transform group-hover:translate-x-0.5">
        →
      </span>
    </a>
  );
}

function Heading({ cfg, cta, className }: Props & { className: string }) {
  if (!cfg.eyebrow && !cfg.title) return null;
  return (
    <div className={className}>
      <SectionHeader
        eyebrow={cfg.eyebrow}
        title={cfg.title ?? ""}
        action={<CtaLink cta={cta} />}
      />
    </div>
  );
}

/** Splits admin copy into paragraphs on blank lines. */
function paragraphs(text: string | undefined): string[] {
  return (text ?? "")
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
}

/* ----------------------------- rich text ----------------------------- */

export function RichTextSection({ cfg, cta }: Props) {
  const paras = paragraphs(cfg.content ?? cfg.body);
  if (paras.length === 0) return null;
  const s = resolveSectionStyle({ width: "narrow", ...cfg.style });

  return (
    <section className={s.sectionClass}>
      <div className={`${s.containerClass} py-16 md:py-24 ${s.alignClass}`}>
        <Heading cfg={cfg} cta={cta} className={s.headingClass} />
        <div
          className={`mt-8 space-y-5 text-base leading-relaxed ${
            s.inverted ? "text-background/80" : "text-muted-foreground"
          }`}
        >
          {paras.map((p, i) => (
            <p key={i} className="whitespace-pre-line">
              {p}
            </p>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ------------------------------- split ------------------------------- */

export function SplitSection({ cfg, cta }: Props) {
  const paras = paragraphs(cfg.content ?? cfg.body);
  if (!cfg.image_url && paras.length === 0) return null;
  const s = resolveSectionStyle(cfg.style);
  const mediaRight = (cfg.media_side ?? "left") === "right";

  const media = cfg.image_url ? (
    <div className={mediaRight ? "md:order-2" : ""}>
      {cfg.link_href ? (
        <a
          href={cfg.link_href}
          className="group block aspect-[4/5] overflow-hidden border border-border bg-muted"
        >
          <img
            src={cfg.image_url}
            alt={cfg.image_alt || cfg.title || ""}
            loading="lazy"
            decoding="async"
            sizes="(min-width: 768px) 50vw, 100vw"
            className="h-full w-full object-cover transition-transform duration-[600ms] ease-out motion-safe:group-hover:scale-[1.03]"
          />
        </a>
      ) : (
        <div className="aspect-[4/5] overflow-hidden border border-border bg-muted">
          <img
            src={cfg.image_url}
            alt={cfg.image_alt || cfg.title || ""}
            loading="lazy"
            decoding="async"
            sizes="(min-width: 768px) 50vw, 100vw"
            className="h-full w-full object-cover"
          />
        </div>
      )}
    </div>
  ) : null;


  return (
    <section className={s.sectionClass}>
      <div className={`${s.containerClass} py-16 md:py-24`}>
        <div className="grid gap-8 md:grid-cols-2 md:items-center md:gap-14">
          {media}
          <div className={s.alignClass}>
            <Heading cfg={cfg} cta={null} className={s.headingClass} />
            <div
              className={`mt-6 space-y-4 text-base leading-relaxed ${
                s.inverted ? "text-background/80" : "text-muted-foreground"
              }`}
            >
              {paras.map((p, i) => (
                <p key={i} className="whitespace-pre-line">
                  {p}
                </p>
              ))}
            </div>
            {cta && (
              <div className="mt-8">
                <CtaLink cta={cta} />
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------- video ------------------------------- */

/** Returns an embeddable URL for YouTube / Vimeo links, else null. */
export function toVideoEmbedUrl(url: string): string | null {
  const u = url.trim();
  const yt = u.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{6,})/i);
  if (yt) return `https://www.youtube-nocookie.com/embed/${yt[1]}`;
  const vim = u.match(/vimeo\.com\/(?:video\/)?(\d+)/i);
  if (vim) return `https://player.vimeo.com/video/${vim[1]}`;
  return null;
}

export function VideoSection({ cfg, cta }: Props) {
  const url = (cfg.video_url ?? "").trim();
  const s = resolveSectionStyle(cfg.style);
  const embed = url ? toVideoEmbedUrl(url) : null;
  // Third-party embeds stay un-fetched until the shopper asks to play, so a
  // homepage video costs nothing on first load (no YouTube/Vimeo JS, no
  // cookies, no extra requests counted against LCP/TBT).
  const [activated, setActivated] = useState(false);

  if (!url) return null;

  return (
    <section className={s.sectionClass}>
      <div className={`${s.containerClass} py-16 md:py-24`}>
        <div className={s.alignClass}>
          <Heading cfg={cfg} cta={cta} className={s.headingClass} />
        </div>
        <div className="mt-10 aspect-video w-full overflow-hidden border border-border bg-muted">
          {embed ? (
            activated ? (
              <iframe
                src={`${embed}${embed.includes("?") ? "&" : "?"}autoplay=1`}
                title={cfg.title || "Video"}
                loading="lazy"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                className="h-full w-full"
              />
            ) : (
              <button
                type="button"
                onClick={() => setActivated(true)}
                aria-label={cfg.title ? `Play video: ${cfg.title}` : "Play video"}
                className="group relative block h-full w-full"
              >
                {cfg.poster_url ? (
                  <img
                    src={cfg.poster_url}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span className="absolute inset-0 bg-muted" />
                )}
                <span className="absolute inset-0 grid place-items-center bg-foreground/25 transition-colors group-hover:bg-foreground/35">
                  <span className="grid h-16 w-16 place-items-center border border-background/80 bg-foreground/70 text-background">
                    <span aria-hidden className="ml-0.5 text-xl leading-none">
                      ▶
                    </span>
                  </span>
                </span>
                <span className="absolute bottom-3 left-1/2 -translate-x-1/2 whitespace-nowrap text-[10px] uppercase tracking-[0.22em] text-background/90">
                  Tap to play
                </span>
              </button>
            )
          ) : (
            <video
              src={url}
              poster={cfg.poster_url || undefined}
              controls
              playsInline
              preload="none"
              className="h-full w-full object-cover"
            />
          )}
        </div>
        {cfg.body && (
          <p
            className={`mt-5 text-sm leading-relaxed ${s.alignClass} ${
              s.inverted ? "text-background/80" : "text-muted-foreground"
            }`}
          >
            {cfg.body}
          </p>
        )}
      </div>
    </section>
  );
}


/* ----------------------------- countdown ----------------------------- */

type Parts = { days: number; hours: number; minutes: number; seconds: number };

function partsUntil(target: number, now: number): Parts | null {
  const ms = target - now;
  if (ms <= 0) return null;
  const total = Math.floor(ms / 1000);
  return {
    days: Math.floor(total / 86400),
    hours: Math.floor((total % 86400) / 3600),
    minutes: Math.floor((total % 3600) / 60),
    seconds: total % 60,
  };
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

export function CountdownSection({ cfg, cta }: Props) {
  const iso = (cfg.countdown_to ?? cfg.ends_at ?? "").trim();
  const target = iso ? Date.parse(iso) : NaN;
  const valid = Number.isFinite(target);

  // Server and first client paint both use the target-derived value only, so
  // the markup matches; the interval takes over after mount. The ticker stops
  // once the deadline passes and pauses while the tab is hidden, so an expired
  // or backgrounded homepage never re-renders every second.
  const [now, setNow] = useState<number>(() => Date.now());
  useEffect(() => {
    if (!valid || Date.now() >= target) return;
    let id: ReturnType<typeof setInterval> | undefined;
    const stop = () => {
      if (id !== undefined) clearInterval(id);
      id = undefined;
    };
    const start = () => {
      if (id !== undefined) return;
      id = setInterval(() => {
        const t = Date.now();
        setNow(t);
        if (t >= target) stop();
      }, 1000);
    };
    const onVisibility = () => {
      if (typeof document === "undefined") return;
      if (document.hidden) stop();
      else {
        setNow(Date.now());
        if (Date.now() < target) start();
      }
    };
    start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [valid, target]);


  if (!valid) return null;
  const s = resolveSectionStyle({ background: "inverted", ...cfg.style });
  const parts = partsUntil(target, now);

  return (
    <section className={s.sectionClass}>
      <div className={`${s.containerClass} py-14 text-center md:py-20`}>
        {cfg.eyebrow && (
          <p
            className={`text-[11px] uppercase tracking-[0.28em] ${
              s.inverted ? "text-background/70" : "text-muted-foreground"
            }`}
          >
            {cfg.eyebrow}
          </p>
        )}
        {cfg.title && (
          <h2 className={`mt-3 font-medium tracking-tight ${s.headingClass || "text-2xl md:text-3xl"}`}>
            {cfg.title}
          </h2>
        )}

        {parts ? (
          <dl
            className={`mx-auto mt-8 grid max-w-lg grid-cols-4 gap-px border ${
              s.inverted ? "border-background/25 bg-background/25" : "border-border bg-border"
            }`}
            aria-label="Time remaining"
          >
            {(
              [
                ["Days", parts.days],
                ["Hours", parts.hours],
                ["Mins", parts.minutes],
                ["Secs", parts.seconds],
              ] as const
            ).map(([label, value]) => (
              <div
                key={label}
                className={`px-2 py-5 ${s.inverted ? "bg-foreground" : "bg-background"}`}
              >
                <dd className="text-2xl font-medium tabular-nums md:text-4xl">{pad(value)}</dd>
                <dt
                  className={`mt-1.5 text-[10px] uppercase tracking-[0.2em] ${
                    s.inverted ? "text-background/70" : "text-muted-foreground"
                  }`}
                >
                  {label}
                </dt>
              </div>
            ))}
          </dl>
        ) : (
          <p className="mt-6 text-sm uppercase tracking-[0.2em]">
            {cfg.expired_text || "This offer has ended"}
          </p>
        )}

        {cfg.body && (
          <p
            className={`mx-auto mt-6 max-w-xl text-sm leading-relaxed ${
              s.inverted ? "text-background/80" : "text-muted-foreground"
            }`}
          >
            {cfg.body}
          </p>
        )}
        {cta && (
          <div className="mt-8">
            <CtaLink cta={cta} />
          </div>
        )}
      </div>
    </section>
  );
}
