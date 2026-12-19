/**
 * Thin bar at the very top of the storefront showing promo messages set in admin settings.
 *
 * UI component. Import it from anywhere with:
 *   import { ... } from "@/components/announcement-bar";
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import type { Announcement, AnnouncementMessage } from "@/lib/settings";
import { useFeatureFlag } from "@/hooks/use-feature-flag";

const DISMISS_KEY = "elenorm_ann_dismissed_v1";

function activeMessages(a: Announcement): AnnouncementMessage[] {
  if (!a.enabled) return [];
  const now = Date.now();
  if (a.starts_at && new Date(a.starts_at).getTime() > now) return [];
  if (a.ends_at && new Date(a.ends_at).getTime() < now) return [];
  const list = (a.messages ?? []).filter((m) => m?.text?.trim());
  if (list.length > 0) return list;
  if (a.text?.trim()) return [{ text: a.text }];
  return [];
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mq.matches);
    const h = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener("change", h);
    return () => mq.removeEventListener("change", h);
  }, []);
  return reduced;
}

function MessageContent({ m, inClone = false }: { m: AnnouncementMessage; inClone?: boolean }) {
  return (
    <>
      <span>{m.text}</span>
      {m.link_url && (
        <a
          href={m.link_url}
          tabIndex={inClone ? -1 : undefined}
          className="ml-3 underline underline-offset-4 hover:opacity-80"
        >
          {m.link_label?.trim() || "Learn more"}
        </a>
      )}
    </>
  );
}

function MarqueeTrack({
  messages,
  icon,
  gap,
  speed,
  pauseOnHover,
}: {
  messages: AnnouncementMessage[];
  icon: string;
  gap: number;
  speed: number;
  pauseOnHover: boolean;
}) {
  const halfRef = useRef<HTMLDivElement>(null);
  const estimatedPx = messages.reduce(
    (acc, m) => acc + (m.text.length + (m.link_label?.length ?? 0)) * 7.5 + gap + (icon ? 24 : 0),
    0,
  );
  const [duration, setDuration] = useState(() =>
    Math.max(8, Math.round(estimatedPx / Math.max(20, speed))),
  );
  const [paused, setPaused] = useState(false);

  useLayoutEffect(() => {
    const el = halfRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.getBoundingClientRect().width;
      if (w > 0) {
        const next = Math.max(8, w / Math.max(20, speed));
        setDuration((prev) => (Math.abs(next - prev) > 1.5 ? next : prev));
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [speed, messages]);

  const items = (
    <div className="flex shrink-0 items-center" ref={halfRef}>
      {messages.map((m, i) => (
        <span
          key={i}
          className="inline-flex shrink-0 items-center whitespace-nowrap"
          style={{ paddingRight: `${gap}px` }}
        >
          {icon && (
            <span className="mr-3 opacity-80" aria-hidden>
              {icon}
            </span>
          )}
          <MessageContent m={m} />
        </span>
      ))}
    </div>
  );

  return (
    <div
      className="relative w-full overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_20px,black_calc(100%-20px),transparent)]"
      onMouseEnter={pauseOnHover ? () => setPaused(true) : undefined}
      onMouseLeave={pauseOnHover ? () => setPaused(false) : undefined}
      onTouchStart={() => setPaused(true)}
      onTouchEnd={() => setPaused(false)}
      onTouchCancel={() => setPaused(false)}
    >
      <div
        className="elenorm-marquee-track"
        style={{
          animationDuration: `${duration}s`,
          animationPlayState: paused ? "paused" : "running",
        }}
      >
        {items}
        <div className="flex shrink-0 items-center" aria-hidden="true">
          {messages.map((m, i) => (
            <span
              key={`d-${i}`}
              className="inline-flex shrink-0 items-center whitespace-nowrap"
              style={{ paddingRight: `${gap}px` }}
            >
              {icon && (
                <span className="mr-3 opacity-80" aria-hidden="true">
                  {icon}
                </span>
              )}
              <MessageContent m={m} inClone />
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

function FadeRotator({
  messages,
  rotateSeconds,
  icon,
}: {
  messages: AnnouncementMessage[];
  rotateSeconds: number;
  icon: string;
}) {
  const [idx, setIdx] = useState(0);
  useEffect(() => {
    if (messages.length <= 1) return;
    const t = setInterval(
      () => setIdx((i) => (i + 1) % messages.length),
      Math.max(2, Math.min(60, rotateSeconds)) * 1000,
    );
    return () => clearInterval(t);
  }, [messages.length, rotateSeconds]);
  const m = messages[idx % messages.length];
  return (
    <div className="flex w-full items-center justify-center gap-3 truncate text-center">
      {icon && (
        <span className="opacity-80" aria-hidden>
          {icon}
        </span>
      )}
      <span key={idx} className="animate-fade-in truncate">
        <MessageContent m={m} />
      </span>
    </div>
  );
}

export function AnnouncementBar({ announcement }: { announcement: Announcement }) {
  const flag = useFeatureFlag("announcement_bar");
  const messages = useMemo(() => activeMessages(announcement), [announcement]);
  const [dismissed, setDismissed] = useState(false);
  const reduced = useReducedMotion();

  useEffect(() => {
    try {
      if (sessionStorage.getItem(DISMISS_KEY) === "1") setDismissed(true);
    } catch {
      /* best-effort */
    }
  }, []);

  if (!flag.enabled || dismissed || messages.length === 0) return null;

  const dismissible = announcement.dismissible !== false;
  const style = announcement.style ?? "marquee";
  const speed = Math.max(20, Math.min(240, announcement.speed_pps ?? 60));
  const gap = Math.max(16, Math.min(240, announcement.gap_px ?? 64));
  const rotate = Math.max(2, Math.min(60, announcement.rotate_seconds ?? 5));
  const icon = (announcement.icon ?? "").trim();
  const pauseOnHover = announcement.pause_on_hover !== false;

  const inlineStyle: React.CSSProperties = {};
  if (announcement.background_color) inlineStyle.background = announcement.background_color;
  if (announcement.text_color) inlineStyle.color = announcement.text_color;

  const effective: "marquee" | "static" | "fade" = reduced && style === "marquee" ? "fade" : style;

  function dismiss() {
    setDismissed(true);
    try {
      sessionStorage.setItem(DISMISS_KEY, "1");
      document.documentElement.setAttribute("data-ann-dismissed", "1");
    } catch {
      /* best-effort */
    }
  }

  return (
    <div
      data-announcement-bar=""
      className={`relative overflow-hidden ${announcement.background_color ? "" : "bg-foreground"} ${announcement.text_color ? "" : "text-background"}`}
      role="region"
      aria-label="Site announcement"
      style={inlineStyle}
    >
      <div
        className={`mx-auto flex h-9 w-full max-w-7xl items-center px-4 text-[11px] uppercase tracking-[0.2em] ${dismissible ? "pr-12 sm:pr-14" : ""}`}
      >
        <div className="min-w-0 flex-1 overflow-hidden">
          {effective === "marquee" ? (
            <MarqueeTrack
              messages={messages}
              icon={icon}
              gap={gap}
              speed={speed}
              pauseOnHover={pauseOnHover}
            />
          ) : effective === "fade" ? (
            <FadeRotator messages={messages} rotateSeconds={rotate} icon={icon} />
          ) : (
            <div className="flex w-full items-center justify-center gap-3 truncate text-center">
              {icon && (
                <span className="opacity-80" aria-hidden>
                  {icon}
                </span>
              )}
              <span className="truncate">
                <MessageContent m={messages[0]} />
              </span>
            </div>
          )}
        </div>
      </div>
      {dismissible && (
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss announcement"
          style={{
            background: announcement.background_color || "var(--foreground)",
            boxShadow: "none",
          }}
          className="absolute right-0 top-0 z-10 inline-flex h-full min-w-[44px] items-center justify-center !rounded-none px-3 text-current/80 transition-colors hover:text-current"
        >
          <X size={14} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
