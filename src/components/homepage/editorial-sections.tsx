/**
 * Storefront renderers for the editorial homepage section types:
 * FAQ accordion, stats strip, and logo/press strip.
 *
 * All three read the shared `items` array on the section config, so an admin
 * fills one repeatable list regardless of which of the three they picked.
 * Everything here is presentation-only: no data fetching, no client state
 * beyond the native <details> element, so the markup is SSR-identical and
 * safe to hydrate.
 *
 * Design follows the locked ELENORM system: grayscale, 0px radius, Poppins
 * inherited from the page, generous tracking on eyebrows.
 */
import type { HomepageBlockConfig, HomepageBlockItem } from "@/lib/homepage-blocks.functions";
import { SectionHeader } from "@/components/patterns/shop";

function items(cfg: HomepageBlockConfig): HomepageBlockItem[] {
  return (cfg.items ?? []).filter(
    (it) => it && (it.title?.trim() || it.body?.trim() || it.value?.trim() || it.image_url?.trim()),
  );
}

function Head({ cfg, cta }: { cfg: HomepageBlockConfig; cta: Cta }) {
  if (!cfg.eyebrow && !cfg.title) return null;
  return (
    <SectionHeader
      eyebrow={cfg.eyebrow}
      title={cfg.title ?? ""}
      action={
        cta ? (
          <a
            href={cta.href}
            className="group inline-flex items-center gap-1 text-xs uppercase tracking-[0.15em] underline-offset-4 hover:underline"
          >
            {cta.label}
            <span aria-hidden className="transition-transform group-hover:translate-x-0.5">
              →
            </span>
          </a>
        ) : null
      }
    />
  );
}

type Cta = { href: string; label: string } | null;

/** True when the section has enough content to be worth rendering. */
export function hasEditorialContent(cfg: HomepageBlockConfig): boolean {
  return items(cfg).length > 0;
}

/**
 * FAQ accordion. Uses native <details>/<summary> so it works without JS,
 * is keyboard accessible for free, and never causes a hydration mismatch.
 * Optionally emits FAQPage structured data for rich results — suppressed when
 * the section opts out OR when the global structured-data kill switch is off.
 */
export function FaqSection({
  cfg,
  cta,
  structuredData = true,
}: {
  cfg: HomepageBlockConfig;
  cta: Cta;
  structuredData?: boolean;
}) {
  const rows = items(cfg).filter((it) => it.title?.trim() && it.body?.trim());
  if (rows.length === 0) return null;

  const jsonLd =
    cfg.faq_schema === false || !structuredData
      ? null
      : {
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: rows.map((r) => ({
            "@type": "Question",
            name: r.title,
            acceptedAnswer: { "@type": "Answer", text: r.body },
          })),
        };


  return (
    <section className="border-t border-border/60">
      <div className="mx-auto w-full max-w-3xl px-4 py-16 sm:px-6 md:py-24">
        <Head cfg={cfg} cta={cta} />
        <div className="mt-10 divide-y divide-border border-y border-border">
          {rows.map((r, i) => (
            <details key={`${r.title}-${i}`} className="group">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5 text-left">
                <span className="text-sm font-medium leading-snug md:text-base">{r.title}</span>
                <span
                  aria-hidden
                  className="shrink-0 text-lg leading-none text-muted-foreground transition-transform duration-200 group-open:rotate-45"
                >
                  +
                </span>
              </summary>
              <p className="whitespace-pre-line pb-6 pr-8 text-sm leading-relaxed text-muted-foreground">
                {r.body}
              </p>
            </details>
          ))}
        </div>
      </div>
      {jsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
        />
      )}
    </section>
  );
}

/** Numeric proof points — orders shipped, rating, delivery time, etc. */
export function StatsSection({ cfg, cta }: { cfg: HomepageBlockConfig; cta: Cta }) {
  const rows = items(cfg).filter((it) => it.value?.trim());
  if (rows.length === 0) return null;
  const cols =
    rows.length >= 4
      ? "sm:grid-cols-2 lg:grid-cols-4"
      : rows.length === 3
        ? "sm:grid-cols-3"
        : "sm:grid-cols-2";

  return (
    <section className="border-y border-border bg-muted">
      <div className="mx-auto w-full max-w-7xl px-4 py-14 sm:px-6 md:py-20">
        <Head cfg={cfg} cta={cta} />
        <dl className={`mt-8 grid grid-cols-2 gap-px border border-border bg-border ${cols}`}>
          {rows.map((r, i) => (
            <div key={`${r.value}-${i}`} className="bg-background px-5 py-8 text-center">
              <dt className="sr-only">{r.title || r.value}</dt>
              <dd>
                <span className="block text-2xl font-medium tracking-tight md:text-3xl">
                  {r.value}
                </span>
                {r.title && (
                  <span className="mt-2 block text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
                    {r.title}
                  </span>
                )}
                {r.body && (
                  <span className="mt-2 block text-xs leading-relaxed text-muted-foreground">
                    {r.body}
                  </span>
                )}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

/** Press / partner logo strip. Grayscale by default, full contrast on hover. */
export function LogoStripSection({ cfg, cta }: { cfg: HomepageBlockConfig; cta: Cta }) {
  const rows = items(cfg).filter((it) => it.image_url?.trim());
  if (rows.length === 0) return null;

  return (
    <section className="border-t border-border/60">
      <div className="mx-auto w-full max-w-7xl px-4 py-12 sm:px-6 md:py-16">
        <Head cfg={cfg} cta={cta} />
        <ul className="mt-8 flex flex-wrap items-center justify-center gap-x-10 gap-y-8 md:gap-x-16">
          {rows.map((r, i) => {
            const img = (
              <img
                src={r.image_url}
                alt={r.image_alt || r.title || ""}
                loading="lazy"
                decoding="async"
                className="h-8 w-auto max-w-[140px] object-contain opacity-60 grayscale transition duration-300 hover:opacity-100 hover:grayscale-0 md:h-10"
              />
            );

            return (
              <li key={`${r.image_url}-${i}`}>
                {r.href ? (
                  <a href={r.href} title={r.title || undefined} className="block">
                    {img}
                  </a>
                ) : (
                  img
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
