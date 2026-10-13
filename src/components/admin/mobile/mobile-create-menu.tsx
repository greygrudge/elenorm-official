/**
 * Mobile create menu — the "+" action in the mobile admin app bar.
 *
 * Optimized for thumbs: a 44px target, long-press to repeat the last action,
 * and no sheet at all when only one action is available. Wired to real logic:
 * RBAC (`products:write` / `orders:write`) decides whether the button renders,
 * feature flags gate the AI tool, and the last-used action is remembered
 * per-device so repeat entry is one tap.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { History, PackagePlus, Plus, ReceiptText, Sparkles, Upload } from "lucide-react";
import { useCan } from "@/hooks/use-admin-caps";
import { useFeatureFlag } from "@/hooks/use-feature-flag";
import { MSheet, haptic } from "./ui";

type Item = {
  to: string;
  label: string;
  hint: string;
  icon: typeof Plus;
  /** Feature flag that must be enabled for this action to show. */
  flag?: string;
};

const PRODUCT_ITEMS: Item[] = [
  {
    to: "/admin/products/new",
    label: "New product",
    hint: "Create a product manually with variants and images",
    icon: PackagePlus,
  },
  {
    to: "/admin/products/from-images",
    label: "AI from images",
    hint: "Upload photos and let AI draft the product details",
    icon: Sparkles,
    flag: "ai_from_images",
  },
  {
    to: "/admin/products/import",
    label: "Import CSV",
    hint: "Bulk-create products from a spreadsheet",
    icon: Upload,
  },
];

const ORDER_ITEMS: Item[] = [
  {
    to: "/admin/orders/new",
    label: "Manual order",
    hint: "Record an in-person or phone sale — stock is deducted",
    icon: ReceiptText,
  },
];

const LS_KEY = (module: string) => `elenorm.admin.mobile.lastCreate.${module}`;

export function MobileCreateMenu({ module }: { module: "orders" | "products" }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [last, setLast] = useState<string | null>(null);
  const canWrite = useCan(module === "orders" ? "orders" : "products", "write");
  const aiMaster = useFeatureFlag("ai_master_switch");
  const aiFromImages = useFeatureFlag("ai_from_images");

  useEffect(() => {
    try {
      setLast(localStorage.getItem(LS_KEY(module)));
    } catch {
      /* private mode */
    }
  }, [module]);

  const go = useCallback(
    (to: string) => {
      try {
        localStorage.setItem(LS_KEY(module), to);
      } catch {
        /* ignore */
      }
      setLast(to);
      setOpen(false);
      navigate({ to: to as never });
    },
    [module, navigate],
  );

  // Long-press repeats the last action without opening the sheet.
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longFired = useRef(false);
  const clearPress = () => {
    if (pressTimer.current) clearTimeout(pressTimer.current);
    pressTimer.current = null;
  };

  if (!canWrite) return null;

  const items = (module === "orders" ? ORDER_ITEMS : PRODUCT_ITEMS).filter((it) => {
    if (!it.flag) return true;
    if (it.flag.startsWith("ai_") && !aiMaster.enabled) return false;
    return it.flag === "ai_from_images" ? aiFromImages.enabled : true;
  });

  if (items.length === 0) return null;

  const lastItem = items.find((i) => i.to === last) ?? null;
  const ordered = lastItem ? [lastItem, ...items.filter((i) => i !== lastItem)] : items;
  const single = items.length === 1 ? items[0]! : null;

  const primaryAction = () => {
    haptic(6);
    if (single) return go(single.to);
    setOpen(true);
  };

  return (
    <>
      <button
        type="button"
        onPointerDown={() => {
          longFired.current = false;
          if (single || !lastItem) return;
          pressTimer.current = setTimeout(() => {
            longFired.current = true;
            haptic([8, 30, 8]);
            go(lastItem.to);
          }, 480);
        }}
        onPointerUp={clearPress}
        onPointerLeave={clearPress}
        onPointerCancel={clearPress}
        onContextMenu={(e) => e.preventDefault()}
        onClick={() => {
          clearPress();
          if (longFired.current) return;
          primaryAction();
        }}
        aria-label={single ? single.label : "Create"}
        aria-haspopup={single ? undefined : "dialog"}
        aria-expanded={single ? undefined : open}
        title={
          lastItem && !single ? `Create — hold to repeat “${lastItem.label}”` : single?.label
        }
        className="inline-flex h-11 w-11 touch-manipulation select-none items-center justify-center rounded-full border border-border bg-foreground text-background shadow-[var(--shadow-soft-sm)] transition-transform active:scale-90"
      >
        <Plus size={18} />
      </button>

      <MSheet open={open} onClose={() => setOpen(false)} title="Create">
        <div className="space-y-2">
          {ordered.map((it) => {
            const isLast = it === lastItem;
            return (
              <button
                key={it.to}
                type="button"
                onClick={() => {
                  haptic(6);
                  go(it.to);
                }}
                className="flex w-full min-h-14 items-start gap-3 rounded-[var(--radius-md)] border border-border bg-card p-3 text-left shadow-[var(--shadow-soft-sm)] transition-transform active:scale-[0.98]"
              >
                <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted">
                  <it.icon size={16} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="text-sm font-medium">{it.label}</span>
                    {isLast && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">
                        <History size={10} /> Recent
                      </span>
                    )}
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">{it.hint}</span>
                </span>
              </button>
            );
          })}
          {lastItem && (
            <p className="pt-1 text-center text-[11px] text-muted-foreground">
              Tip: hold the + button to jump straight to “{lastItem.label}”.
            </p>
          )}
        </div>
      </MSheet>
    </>
  );
}
