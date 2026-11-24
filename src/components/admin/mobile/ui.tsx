/**
 * Mobile-admin UI primitives — grayscale, 0px radius, large touch targets.
 * Presentation-only; no data access, no business logic.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowUp, X, Search, ChevronDown, RotateCw, SlidersHorizontal } from "lucide-react";

/* ------------------------------------------------------------------ tokens */

export type Density = "compact" | "comfortable" | "large";

export function cardPad(d: Density) {
  return d === "compact" ? "p-3" : d === "large" ? "p-5" : "p-4";
}
export function thumbSize(s: "sm" | "md" | "lg") {
  return s === "sm" ? "h-12 w-12" : s === "lg" ? "h-20 w-20" : "h-16 w-16";
}

/** Short tactile confirmation for destructive/committing taps (no-op where unsupported). */
export function haptic(pattern: number | number[] = 8) {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* unsupported */
  }
}

/* ------------------------------------------------------------------- badge */

export function MBadge({
  children,
  tone = "neutral",
  style = "outline",
}: {
  children: ReactNode;
  tone?: "neutral" | "strong" | "muted";
  style?: "solid" | "outline";
}) {
  const solid =
    tone === "strong"
      ? "bg-foreground text-background border-foreground"
      : tone === "muted"
        ? "bg-muted text-muted-foreground border-border/70"
        : "bg-foreground/85 text-background border-foreground/85";
  const outline =
    tone === "strong"
      ? "bg-background text-foreground border-foreground"
      : tone === "muted"
        ? "bg-card text-muted-foreground border-border/70"
        : "bg-card text-foreground border-border/70";
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium tracking-[0.04em] ${
        style === "solid" ? solid : outline
      }`}
    >
      {children}
    </span>
  );
}

/* ------------------------------------------------------------- search bar */

export function useDebounced<T>(value: T, ms = 250): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

const RECENT_LIMIT = 6;

export function useRecentSearches(scope: string) {
  const key = `elenorm.admin.mobile.recent.${scope}`;
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(key);
      if (raw) setRecent(JSON.parse(raw));
    } catch {
      /* ignore corrupt storage */
    }
  }, [key]);
  function remember(term: string) {
    const t = term.trim();
    if (t.length < 2) return;
    setRecent((prev) => {
      const next = [t, ...prev.filter((p) => p.toLowerCase() !== t.toLowerCase())].slice(
        0,
        RECENT_LIMIT,
      );
      try {
        window.localStorage.setItem(key, JSON.stringify(next));
      } catch {
        /* ignore quota */
      }
      return next;
    });
  }
  function clear() {
    setRecent([]);
    try {
      window.localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
  }
  return { recent, remember, clear };
}

export function MSearch({
  value,
  onChange,
  placeholder,
  onSubmitTerm,
  suggestions,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  onSubmitTerm?: (v: string) => void;
  suggestions?: string[];
  label: string;
}) {
  const [focused, setFocused] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const showSuggestions = focused && !!suggestions?.length && value.trim().length === 0;
  return (
    <div ref={boxRef} className="relative">
      <div className="flex items-center gap-2 rounded-[var(--radius-lg)] border border-border/70 bg-card px-3 shadow-[var(--shadow-soft-sm)] focus-within:border-foreground/40">
        <Search size={16} className="shrink-0 text-muted-foreground" aria-hidden />
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setTimeout(() => setFocused(false), 120)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              onSubmitTerm?.(value);
              (e.target as HTMLInputElement).blur();
            }
          }}
          enterKeyHint="search"
          inputMode="search"
          aria-label={label}
          placeholder={placeholder}
          className="min-h-11 w-full bg-transparent py-2 text-sm outline-none placeholder:text-muted-foreground"
        />
        {value && (
          <button
            type="button"
            onClick={() => onChange("")}
            aria-label="Clear search"
            className="grid h-8 w-8 shrink-0 place-items-center text-muted-foreground hover:text-foreground"
          >
            <X size={15} />
          </button>
        )}
      </div>
      {showSuggestions && (
        <div className="absolute inset-x-0 top-full z-30 mt-1 overflow-hidden rounded-[var(--radius-lg)] border border-border/70 bg-card shadow-[var(--shadow-soft-md)]">
          <p className="px-3 pt-2 text-[10px] tracking-[0.08em] text-muted-foreground">Recent</p>
          {suggestions!.map((s) => (
            <button
              key={s}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onChange(s)}
              className="block w-full px-3 py-2.5 text-left text-sm hover:bg-muted"
            >
              {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------- segmented */

export function MSegmented({
  options,
  value,
  onChange,
  ariaLabel,
}: {
  options: { value: string; label: string; count?: number }[];
  value: string;
  onChange: (v: string) => void;
  ariaLabel: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="scroll-smooth-list flex snap-x gap-2 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            role="tab"
            aria-selected={on}
            onClick={() => onChange(o.value)}
            className={`min-h-10 shrink-0 snap-start rounded-full border px-4 text-[11px] font-medium tracking-[0.02em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground ${
              on
                ? "border-foreground bg-foreground text-background shadow-[var(--shadow-soft-sm)]"
                : "border-border/70 bg-card text-muted-foreground"
            }`}
          >
            {o.label}
            {typeof o.count === "number" && <span className="ml-1.5 tabular-nums">{o.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

/* ----------------------------------------------------------- bottom sheet */

export function MSheet({
  open,
  onClose,
  title,
  children,
  footer,
  animate = true,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  animate?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  return (
    <MSheetBody title={title} onClose={onClose} footer={footer} animate={animate} open={open}>
      {children}
    </MSheetBody>
  );
}

/** Sheet surface with a drag handle: swipe down past 90px dismisses it. */
function MSheetBody({
  open,
  onClose,
  title,
  children,
  footer,
  animate,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  animate?: boolean;
}) {
  const [drag, setDrag] = useState(0);
  const startY = useRef<number | null>(null);
  useEffect(() => {
    if (open) setDrag(0);
  }, [open]);
  if (!open) return null;

  const end = () => {
    startY.current = null;
    if (drag > 90) {
      haptic(6);
      onClose();
    } else setDrag(0);
  };

  const body = (
    <div className="fixed inset-0 z-[70] flex flex-col justify-end">
      <button
        aria-label="Close"
        onClick={onClose}
        className="absolute inset-0 bg-foreground/40 backdrop-blur-[2px] motion-safe:animate-[modal-backdrop-in_0.2s_ease-out]"
        tabIndex={-1}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={drag ? { transform: `translateY(${drag}px)` } : undefined}
        className={`relative flex max-h-[85dvh] w-full flex-col rounded-t-[calc(var(--radius-lg)*1.6)] border-t border-border/70 bg-card shadow-[var(--shadow-soft-lg)] ${
          animate && !drag
            ? "motion-safe:animate-[modal-sheet-in_0.28s_cubic-bezier(0.32,0.72,0,1)]"
            : ""
        }`}
      >
        <div
          onTouchStart={(e) => {
            startY.current = e.touches[0]!.clientY;
          }}
          onTouchMove={(e) => {
            if (startY.current === null) return;
            setDrag(Math.max(0, e.touches[0]!.clientY - startY.current));
          }}
          onTouchEnd={end}
          onTouchCancel={end}
          className="grid place-items-center pt-2 pb-1 touch-none"
        >
          <span aria-hidden className="h-1 w-10 rounded-full bg-border" />
        </div>
        <div className="flex items-center justify-between gap-3 border-b border-border/60 px-4 pb-3">
          <h2 className="min-w-0 truncate text-xs font-semibold tracking-[0.08em]">{title}</h2>
          <button
            onClick={onClose}
            aria-label={`Close ${title}`}
            className="grid min-h-11 min-w-11 shrink-0 place-items-center text-muted-foreground hover:text-foreground"
          >
            <X size={18} />
          </button>
        </div>
        <div className="scroll-smooth-list scrollbar-sleek min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {children}
        </div>
        {footer && (
          <div className="sticky bottom-0 border-t border-border/60 bg-card px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {footer}
          </div>
        )}
      </div>
    </div>
  );

  return typeof document === "undefined" ? body : createPortal(body, document.body);
}

/* --------------------------------------------------------------- controls */

export function MField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="block pb-1 text-[10px] tracking-[0.08em] text-muted-foreground">
        {label}
      </span>
      {children}
    </label>
  );
}

export function MSelect({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <div className="relative">
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="min-h-11 w-full appearance-none rounded-[var(--radius-md)] border border-border/70 bg-card px-3 pr-9 text-sm focus:border-foreground/40 focus:outline-none"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown
        size={15}
        aria-hidden
        className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground"
      />
    </div>
  );
}

export function MInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={`min-h-11 w-full rounded-[var(--radius-md)] border border-border/70 bg-card px-3 text-sm focus:border-foreground/40 focus:outline-none ${props.className ?? ""}`}
    />
  );
}

export function MButton({
  children,
  variant = "ghost",
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "solid" | "ghost" | "danger" }) {
  const cls =
    variant === "solid"
      ? "bg-foreground text-background border-foreground shadow-[var(--shadow-soft-sm)]"
      : variant === "danger"
        ? "bg-card text-destructive border-destructive/40"
        : "bg-card text-foreground border-border/70 shadow-[var(--shadow-soft-sm)]";
  return (
    <button
      {...rest}
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-full border px-4 text-[11px] font-medium tracking-[0.02em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground/40 disabled:opacity-50 ${cls} ${rest.className ?? ""}`}
    >
      {children}
    </button>
  );
}

/* -------------------------------------------------------------- skeletons */

export function MCardSkeleton({ rows = 5 }: { rows?: number }) {
  const items = useMemo(() => Array.from({ length: rows }), [rows]);
  return (
    <div className="space-y-3">
      {items.map((_, i) => (
        <div
          key={i}
          className="rounded-[var(--radius-lg)] border border-border/70 bg-card p-4 shadow-[var(--shadow-soft-sm)]"
        >
          <div className="flex gap-3">
            <div className="h-16 w-16 shrink-0 animate-pulse rounded-[var(--radius-md)] bg-muted" />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="h-3 w-1/2 animate-pulse rounded-full bg-muted" />
              <div className="h-3 w-1/3 animate-pulse rounded-full bg-muted" />
              <div className="h-3 w-2/3 animate-pulse rounded-full bg-muted" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

/** Sentinel that calls `onHit` when scrolled into view — powers infinite lists. */
export function MInfiniteSentinel({
  onHit,
  disabled,
  label = "Loading more…",
}: {
  onHit: () => void;
  disabled?: boolean;
  label?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (disabled || !ref.current) return;
    const el = ref.current;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) onHit();
      },
      { rootMargin: "400px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [onHit, disabled]);
  if (disabled) return null;
  return (
    <div ref={ref} className="py-6 text-center text-[11px] tracking-[0.08em] text-muted-foreground">
      {label}
    </div>
  );
}

/* --------------------------------------------------------- active filters */

/** Removable chip summarising one applied filter. */
export function MChip({ label, onClear }: { label: string; onClear: () => void }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-border/70 bg-muted pl-3 text-[10px] tracking-[0.02em] text-foreground">
      {label}
      <button
        type="button"
        onClick={() => {
          haptic(5);
          onClear();
        }}
        aria-label={`Remove filter ${label}`}
        className="grid h-8 w-8 place-items-center text-muted-foreground hover:text-foreground"
      >
        <X size={12} aria-hidden />
      </button>
    </span>
  );
}

/** Horizontal strip of applied filters with a clear-all affordance. */
export function MActiveFilters({
  chips,
  onClearAll,
}: {
  chips: { key: string; label: string; onClear: () => void }[];
  onClearAll: () => void;
}) {
  if (chips.length === 0) return null;
  return (
    <div className="scroll-smooth-list flex items-center gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {chips.map((c) => (
        <MChip key={c.key} label={c.label} onClear={c.onClear} />
      ))}
      <button
        type="button"
        onClick={onClearAll}
        className="shrink-0 rounded-full border border-border/70 bg-card px-3 py-1.5 text-[10px] tracking-[0.02em] text-muted-foreground hover:text-foreground"
      >
        Clear all
      </button>
    </div>
  );
}

/* ------------------------------------------------------- pull to refresh */

const PTR_THRESHOLD = 72;

/**
 * Native-feeling pull-to-refresh for a full-page mobile list. Only engages when
 * the document is already scrolled to the top so it never fights normal scroll.
 */
export function usePullToRefresh(onRefresh: () => void | Promise<void>, enabled = true) {
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const start = useRef<number | null>(null);
  const armed = useRef(false);

  const handlers = enabled
    ? {
        onTouchStart: (e: React.TouchEvent) => {
          if (refreshing) return;
          armed.current = window.scrollY <= 0;
          start.current = armed.current ? e.touches[0]!.clientY : null;
        },
        onTouchMove: (e: React.TouchEvent) => {
          if (start.current === null || refreshing) return;
          const d = e.touches[0]!.clientY - start.current;
          if (d <= 0) {
            setPull(0);
            return;
          }
          // Rubber-band: heavy resistance past the threshold.
          setPull(Math.min(PTR_THRESHOLD + 24, d * 0.5));
        },
        onTouchEnd: async () => {
          const hit = pull >= PTR_THRESHOLD * 0.75;
          start.current = null;
          if (!hit) {
            setPull(0);
            return;
          }
          haptic(10);
          setRefreshing(true);
          setPull(PTR_THRESHOLD * 0.75);
          try {
            await onRefresh();
          } finally {
            setRefreshing(false);
            setPull(0);
          }
        },
      }
    : {};

  return { pull, refreshing, ready: pull >= PTR_THRESHOLD * 0.75, handlers };
}

export function MPullIndicator({
  pull,
  refreshing,
  ready,
}: {
  pull: number;
  refreshing: boolean;
  ready: boolean;
}) {
  if (!pull && !refreshing) return null;
  return (
    <div
      aria-live="polite"
      style={{ height: Math.max(pull, refreshing ? 44 : 0) }}
      className="flex items-end justify-center overflow-hidden text-[10px] tracking-[0.08em] text-muted-foreground"
    >
      <span className="flex items-center gap-2 pb-2">
        <RotateCw size={13} aria-hidden className={refreshing ? "animate-spin" : ""} />
        {refreshing ? "Refreshing" : ready ? "Release to refresh" : "Pull to refresh"}
      </span>
    </div>
  );
}

/* --------------------------------------------------------- scroll to top */

export function MScrollTop({ threshold = 800 }: { threshold?: number }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const onScroll = () => setShow(window.scrollY > threshold);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [threshold]);
  if (!show) return null;
  return (
    <button
      type="button"
      onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
      aria-label="Scroll back to top"
      className="fixed bottom-[calc(env(safe-area-inset-bottom)+5.25rem)] right-4 z-40 grid h-11 w-11 place-items-center rounded-full border border-border/70 bg-card text-foreground shadow-[var(--shadow-soft-md)]"
    >
      <ArrowUp size={17} aria-hidden />
    </button>
  );
}

/* ------------------------------------------------------------ empty state */

export function MEmpty({
  title,
  hint,
  actionLabel,
  onAction,
}: {
  title: string;
  hint?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="rounded-[var(--radius-lg)] border border-border/70 bg-card p-8 text-center shadow-[var(--shadow-soft-sm)]">
      <SlidersHorizontal size={20} aria-hidden className="mx-auto mb-3 text-muted-foreground" />
      <p className="text-sm font-semibold">{title}</p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
      {actionLabel && onAction && (
        <MButton className="mt-4" onClick={onAction}>
          {actionLabel}
        </MButton>
      )}
    </div>
  );
}

/** Compact metric tile for the mobile list headers. */
export function MStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-[var(--radius-md)] border border-border/70 bg-card px-3 py-2 shadow-[var(--shadow-soft-sm)]">
      <p className="truncate text-[9px] tracking-[0.08em] text-muted-foreground">{label}</p>
      <p className="truncate text-sm font-semibold tabular-nums">{value}</p>
    </div>
  );
}

/* ------------------------------------------------------- perf & persistence */

/**
 * Containment hint for long list rows. The browser skips layout/paint for
 * off-screen cards (cheap virtualization) while keeping the DOM intact, so
 * search-in-page, anchors and accessibility all keep working on 100k+ lists.
 */
export const LIST_ITEM_CV =
  "[content-visibility:auto] [contain-intrinsic-size:auto_220px] list-row-gpu";

/**
 * State that survives navigation and app restarts, scoped per admin module.
 * Used for filters/sort so returning to a list restores the working context
 * instead of resetting to defaults on every visit.
 */
export function useStickyState<T>(scope: string, initial: T): [T, (v: T | ((p: T) => T)) => void] {
  const key = `elenorm.admin.mobile.state.${scope}`;
  const [value, setValue] = useState<T>(initial);
  const hydrated = useRef(false);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object" && typeof initial === "object" && initial !== null)
          setValue({ ...(initial as object), ...parsed } as T);
        else if (parsed !== null && parsed !== undefined) setValue(parsed as T);
      }
    } catch {
      /* ignore corrupt storage */
    }
    hydrated.current = true;
    // Scope key is the identity of this store; `initial` is only a fallback.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const set = useCallback(
    (v: T | ((p: T) => T)) => {
      setValue((prev) => {
        const next = typeof v === "function" ? (v as (p: T) => T)(prev) : v;
        try {
          window.localStorage.setItem(key, JSON.stringify(next));
        } catch {
          /* ignore quota */
        }
        return next;
      });
    },
    [key],
  );

  return [value, set];
}

/**
 * Guards against out-of-order responses: fast typing fires several list
 * requests and the slowest one used to win, showing results for a stale query.
 * `begin()` returns a token; `isCurrent(token)` is false once a newer request
 * has started, so the stale response is dropped.
 */
export function useLatestRequest() {
  const seq = useRef(0);
  const begin = useCallback(() => ++seq.current, []);
  const isCurrent = useCallback((token: number) => token === seq.current, []);
  return { begin, isCurrent };
}

/** Inline offline notice — writes are unsafe and refreshes will fail. */
export function MOfflineNotice({ online }: { online: boolean }) {
  if (online) return null;
  return (
    <p
      role="status"
      className="mb-3 rounded-[var(--radius-md)] border border-border/70 bg-muted px-3 py-2 text-[11px] text-muted-foreground"
    >
      Offline — showing the last loaded data
    </p>
  );
}
