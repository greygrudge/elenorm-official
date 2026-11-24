import React from "react";
import type { HomepageBlockType } from "@/lib/homepage-blocks.functions";

interface SectionWireframeIconProps {
  type: HomepageBlockType;
  className?: string;
}

/**
 * Micro-silhouette wireframes representing section layouts in pure CSS/SVG.
 * Conforms to ELENORM's locked monochrome design system (rounded-none, high contrast).
 */
export function SectionWireframeIcon({ type, className = "" }: SectionWireframeIconProps) {
  const base = `relative h-10 w-16 shrink-0 border border-border bg-neutral-50 overflow-hidden flex flex-col justify-center p-1 select-none ${className}`;

  switch (type) {
    case "hero":
      return (
        <div className={base} title="Hero Layout">
          <div className="mx-auto h-1.5 w-10 bg-neutral-800" />
          <div className="mx-auto mt-1 h-1 w-6 bg-neutral-400" />
          <div className="mx-auto mt-1.5 flex gap-1">
            <div className="h-1.5 w-4 bg-foreground" />
            <div className="h-1.5 w-4 border border-foreground bg-white" />
          </div>
        </div>
      );

    case "banner":
      return (
        <div className={base} title="Banner Layout">
          <div className="absolute inset-0 bg-neutral-200" />
          <div className="relative z-10 flex flex-col justify-center h-full px-1.5">
            <div className="h-1.5 w-8 bg-neutral-800" />
            <div className="mt-1 h-1 w-5 bg-neutral-600" />
            <div className="mt-1 h-1.5 w-3.5 bg-foreground" />
          </div>
        </div>
      );

    case "featured":
    case "bestsellers":
    case "new":
    case "flashsale":
      return (
        <div className={base} title="Product Grid Layout">
          <div className="grid grid-cols-4 gap-0.5 w-full h-full">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex flex-col border border-border bg-white p-0.5">
                <div className="flex-1 bg-neutral-200" />
                <div className="mt-0.5 h-0.5 w-full bg-neutral-400" />
              </div>
            ))}
          </div>
        </div>
      );

    case "split":
      return (
        <div className={base} title="Split 50/50 Layout">
          <div className="grid grid-cols-2 gap-1 w-full h-full">
            <div className="border border-border bg-neutral-300" />
            <div className="flex flex-col justify-center gap-1">
              <div className="h-1.5 w-5 bg-neutral-800" />
              <div className="h-0.5 w-6 bg-neutral-400" />
              <div className="h-0.5 w-4 bg-neutral-300" />
              <div className="mt-0.5 h-1.5 w-3 bg-foreground" />
            </div>
          </div>
        </div>
      );

    case "countdown":
      return (
        <div className={base} title="Countdown Timer Layout">
          <div className="mx-auto h-1 w-8 bg-neutral-600" />
          <div className="mt-1 flex justify-center gap-0.5">
            {["D", "H", "M", "S"].map((t) => (
              <div
                key={t}
                className="flex h-3 w-2.5 items-center justify-center border border-border bg-white text-[6px] font-mono font-bold text-foreground"
              >
                0
              </div>
            ))}
          </div>
          <div className="mx-auto mt-1 h-1 w-4 bg-foreground" />
        </div>
      );

    case "faq":
      return (
        <div className={base} title="FAQ Accordion Layout">
          <div className="flex flex-col gap-0.5 w-full">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="flex items-center justify-between border-b border-border py-0.5"
              >
                <div className="h-1 w-8 bg-neutral-700" />
                <div className="h-1 w-1 bg-neutral-400" />
              </div>
            ))}
          </div>
        </div>
      );

    case "stats":
      return (
        <div className={base} title="Key Figures Layout">
          <div className="grid grid-cols-3 gap-0.5 w-full h-full items-center text-center">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex flex-col items-center">
                <div className="h-1.5 w-3 bg-foreground" />
                <div className="mt-0.5 h-0.5 w-2.5 bg-neutral-400" />
              </div>
            ))}
          </div>
        </div>
      );

    case "logo_strip":
      return (
        <div className={base} title="Logo Strip Layout">
          <div className="flex items-center justify-between gap-1 w-full h-full">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-3 flex-1 border border-dashed border-neutral-300 bg-white"
              />
            ))}
          </div>
        </div>
      );

    case "testimonial":
      return (
        <div className={base} title="Testimonial Quote Layout">
          <div className="text-center font-serif text-[10px] leading-none text-neutral-400">
            &ldquo;
          </div>
          <div className="mx-auto -mt-0.5 h-1 w-10 bg-neutral-700" />
          <div className="mx-auto mt-0.5 h-0.5 w-7 bg-neutral-400" />
          <div className="mx-auto mt-1 h-0.5 w-4 bg-neutral-300" />
        </div>
      );

    case "announcement":
      return (
        <div className={base} title="Announcement Bar Layout">
          <div className="flex h-3 w-full items-center justify-center border border-border bg-neutral-900 px-1">
            <div className="h-0.5 w-10 bg-white" />
          </div>
        </div>
      );

    case "trust_badges":
      return (
        <div className={base} title="Trust Badges Layout">
          <div className="grid grid-cols-3 gap-0.5 w-full h-full items-center">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="flex flex-col items-center border border-border bg-white p-0.5"
              >
                <div className="h-1.5 w-1.5 bg-foreground" />
                <div className="mt-0.5 h-0.5 w-2 bg-neutral-400" />
              </div>
            ))}
          </div>
        </div>
      );

    case "newsletter":
      return (
        <div className={base} title="Newsletter Layout">
          <div className="mx-auto h-1 w-8 bg-neutral-700" />
          <div className="mt-1 flex gap-0.5 w-full">
            <div className="flex-1 border border-border bg-white h-2" />
            <div className="w-3 bg-foreground h-2" />
          </div>
        </div>
      );

    case "richtext":
      return (
        <div className={base} title="Editorial Story Layout">
          <div className="h-1.5 w-7 bg-neutral-800" />
          <div className="mt-1 h-0.5 w-12 bg-neutral-400" />
          <div className="mt-0.5 h-0.5 w-10 bg-neutral-300" />
          <div className="mt-0.5 h-0.5 w-8 bg-neutral-300" />
        </div>
      );

    case "video":
      return (
        <div className={base} title="Video Layout">
          <div className="relative flex-1 bg-neutral-200 flex items-center justify-center">
            <div className="h-0 w-0 border-y-[3px] border-y-transparent border-l-[6px] border-l-neutral-800" />
          </div>
        </div>
      );

    case "recently_viewed":
      return (
        <div className={base} title="Recently Viewed Layout">
          <div className="grid grid-cols-3 gap-0.5 w-full h-full">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="border border-border bg-neutral-100 p-0.5 flex flex-col justify-end"
              >
                <div className="h-0.5 w-full bg-neutral-400" />
              </div>
            ))}
          </div>
        </div>
      );

    default:
      return (
        <div className={base}>
          <div className="h-1.5 w-8 bg-neutral-500" />
        </div>
      );
  }
}
