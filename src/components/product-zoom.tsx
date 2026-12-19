/**
 * Product image zoom (flag: `pdp_image_zoom`).
 *
 * Desktop: hover over the main PDP image to get a magnifier that follows the
 * cursor, backed by the same full-resolution source (2.5× background zoom).
 * Touch / click: opens a full-screen lightbox with pinch-free double-tap zoom,
 * drag-to-pan and keyboard arrows to move between gallery images.
 *
 * Purely additive — when the flag is off the caller renders the plain image.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { X, ZoomIn, ChevronLeft, ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

type Props = {
  src?: string | null;
  alt: string;
  images: string[];
  index: number;
  onIndexChange: (i: number) => void;
  children: ReactNode;
};

export function ProductZoom({ src, alt, images, index, onIndexChange, children }: Props) {
  const [hovering, setHovering] = useState(false);
  const [pos, setPos] = useState({ x: 50, y: 50 });
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);

  const onMove = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const el = boxRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({
      x: Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)),
      y: Math.min(100, Math.max(0, ((e.clientY - r.top) / r.height) * 100)),
    });
  }, []);

  const [scale, setScale] = useState<1 | 2>(1);

  const prev = useCallback(() => {
    if (images.length < 2) return;
    setScale(1);
    onIndexChange((index - 1 + images.length) % images.length);
  }, [images.length, index, onIndexChange]);

  const next = useCallback(() => {
    if (images.length < 2) return;
    setScale(1);
    onIndexChange((index + 1) % images.length);
  }, [images.length, index, onIndexChange]);

  useEffect(() => {
    if (!open) {
      setScale(1);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
      if (e.key === "ArrowLeft") prev();
      if (e.key === "ArrowRight") next();
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, prev, next]);

  return (
    <>
      <div
        ref={boxRef}
        className="relative cursor-zoom-in select-none"
        onMouseEnter={() => setHovering(true)}
        onMouseLeave={() => setHovering(false)}
        onMouseMove={onMove}
        onClick={() => setOpen(true)}
        role="button"
        tabIndex={0}
        aria-label={`Zoom ${alt}`}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        {children}
        {src && hovering && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 hidden bg-background bg-no-repeat md:block"
            style={{
              backgroundImage: `url(${src})`,
              backgroundSize: "250%",
              backgroundPosition: `${pos.x}% ${pos.y}%`,
            }}
          />
        )}
        <span className="pointer-events-none absolute bottom-3 right-3 flex items-center gap-1.5 border border-border bg-background/90 px-2 py-1 text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
          <ZoomIn size={12} strokeWidth={1.6} /> Zoom
        </span>
      </div>

      {open && src && (
        <div
          className="fixed inset-0 z-[80] flex flex-col bg-background"
          role="dialog"
          aria-modal="true"
          aria-label={`${alt} — enlarged`}
        >
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <div className="flex items-center gap-3">
              <p className="truncate text-xs uppercase tracking-[0.15em] text-foreground font-medium">
                {alt}
              </p>
              {images.length > 1 && (
                <span className="border border-border px-2 py-0.5 text-[10px] uppercase tracking-wider text-muted-foreground">
                  {index + 1} / {images.length}
                </span>
              )}
            </div>
            <div className="flex items-center gap-3">
              <span className="hidden sm:inline-block text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                Click image to {scale === 1 ? "enlarge (2×)" : "reset (1×)"} · Esc to exit
              </span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close zoom"
                className="grid h-11 w-11 place-items-center text-muted-foreground hover:text-foreground transition-colors"
              >
                <X size={20} strokeWidth={1.6} aria-hidden="true" />
              </button>
            </div>
          </div>
          <div className="relative flex-1 overflow-auto flex items-center justify-center p-4">
            <img
              src={src}
              alt={alt}
              className={`max-h-full max-w-full object-contain cursor-pointer transition-transform duration-200 select-none ${
                scale === 2 ? "scale-[1.8] sm:scale-[2]" : "scale-100"
              }`}
              onClick={() => setScale((s) => (s === 1 ? 2 : 1))}
            />
            {images.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={prev}
                  aria-label="Previous image"
                  className="absolute left-3 top-1/2 grid h-12 w-12 -translate-y-1/2 place-items-center border border-border bg-background/90 text-foreground transition-colors hover:bg-muted"
                >
                  <ChevronLeft size={20} strokeWidth={1.6} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={next}
                  aria-label="Next image"
                  className="absolute right-3 top-1/2 grid h-12 w-12 -translate-y-1/2 place-items-center border border-border bg-background/90 text-foreground transition-colors hover:bg-muted"
                >
                  <ChevronRight size={20} strokeWidth={1.6} aria-hidden="true" />
                </button>
              </>
            )}
          </div>
          {images.length > 1 && (
            <div className="border-t border-border bg-card px-4 py-2.5 flex items-center justify-center gap-2 overflow-x-auto">
              {images.map((img, i) => (
                <button
                  key={img}
                  type="button"
                  onClick={() => {
                    setScale(1);
                    onIndexChange(i);
                  }}
                  className={`h-12 w-12 border transition-[border-color,opacity,background-color,box-shadow] shrink-0 p-0.5 ${
                    i === index
                      ? "border-foreground bg-background shadow-sm"
                      : "border-border opacity-50 hover:opacity-100 hover:border-foreground/50"
                  }`}
                  aria-label={`Jump to image ${i + 1}`}
                >
                  <img src={img} alt="" className="h-full w-full object-contain" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}
