/**
 * Multi-Surface Live Appearance Preview used by Admin → Settings → Appearance.
 *
 * Supports:
 * - Viewport switcher: Desktop vs Mobile (390px)
 * - Mode switcher: Light vs Dark (merging dark overrides on top of base tokens)
 * - Page Surface switcher: Storefront (Hero + Grid), PDP / Cart, Checkout Form, Admin Table
 * - Live Preview on Site Draft Mode toggle via sessionStorage
 */
import { useState, type CSSProperties } from "react";
import { Monitor, Smartphone, Sun, Moon, Eye, EyeOff } from "lucide-react";
import type { AppearanceDefinition } from "@/lib/appearance/registry";
import { tokensToCssVars } from "@/lib/appearance/tokens";
import {
  hasOverrides,
  mergeTokens,
  overrideToDarkTokens,
  overrideToTokens,
} from "@/lib/appearance/overrides";
import type {
  AppearanceOverride,
  ColorMode,
  LayoutStorefrontConfig,
} from "@/lib/settings";
import { APPEARANCE_DRAFT_STORAGE_KEY } from "@/components/theme-applier";

type PreviewViewport = "desktop" | "mobile";
type PreviewSurface = "storefront" | "pdp" | "checkout" | "admin";

export function AppearancePreview({
  appearance,
  override,
  storefrontConfig,
  scope = "storefront",
  colorMode = "light",
}: {
  appearance: AppearanceDefinition;
  override?: AppearanceOverride | null;
  storefrontConfig?: LayoutStorefrontConfig;
  scope?: "storefront" | "admin";
  colorMode?: ColorMode;
}) {
  const [viewport, setViewport] = useState<PreviewViewport>("desktop");
  const [darkPreview, setDarkPreview] = useState(colorMode === "dark");
  const [surface, setSurface] = useState<PreviewSurface>(
    scope === "admin" ? "admin" : "storefront",
  );
  const [draftActive, setDraftActive] = useState(() => {
    if (typeof window === "undefined") return false;
    try {
      return !!sessionStorage.getItem(APPEARANCE_DRAFT_STORAGE_KEY);
    } catch {
      return false;
    }
  });

  const base = appearance.static ? {} : appearance.tokens;
  const lightMerged = mergeTokens(base, overrideToTokens(override));
  const finalTokens = darkPreview
    ? mergeTokens(lightMerged, overrideToDarkTokens(override))
    : lightMerged;

  const baseVars =
    appearance.static && !hasOverrides(override)
      ? {}
      : (tokensToCssVars(finalTokens) as Record<string, string>);

  // When previewing Dark Mode inside the light admin shell, ensure preview-local
  // surface contrast variables reflect dark mode without polluting <html>.
  const darkSurfaceVars: Record<string, string> = darkPreview
    ? {
        "--background": finalTokens.colors?.background ?? "#09090b",
        "--foreground": finalTokens.colors?.foreground ?? "#f8fafc",
        "--card": finalTokens.colors?.card ?? "#111114",
        "--card-foreground": finalTokens.colors?.["card-foreground"] ?? "#f8fafc",
        "--muted": finalTokens.colors?.muted ?? "#18181b",
        "--muted-foreground": finalTokens.colors?.["muted-foreground"] ?? "#a1a1aa",
        "--border": finalTokens.colors?.border ?? "#27272a",
        "--primary": finalTokens.colors?.primary ?? "#f8fafc",
        "--primary-foreground": finalTokens.colors?.["primary-foreground"] ?? "#09090b",
        "--ap-card-bg": finalTokens.components?.["card-bg"] ?? "#111114",
        "--ap-card-border": finalTokens.components?.["card-border"] ?? "#27272a",
        "--ap-input-bg": finalTokens.components?.["input-bg"] ?? "#111114",
        "--ap-input-border": finalTokens.components?.["input-border"] ?? "#27272a",
        "--ap-product-media-bg": finalTokens.components?.["product-media-bg"] ?? "#18181b",
      }
    : {};

  const style = { ...baseVars, ...darkSurfaceVars } as unknown as CSSProperties;

  function toggleDraftPreview() {
    if (typeof window === "undefined") return;
    if (draftActive) {
      sessionStorage.removeItem(APPEARANCE_DRAFT_STORAGE_KEY);
      setDraftActive(false);
    } else {
      sessionStorage.setItem(
        APPEARANCE_DRAFT_STORAGE_KEY,
        JSON.stringify({
          surface: scope,
          theme: appearance.id,
          colorMode,
          override: override ?? {},
        }),
      );
      setDraftActive(true);
    }
    window.dispatchEvent(new Event("elenorm:appearance-draft"));
  }

  const sf = storefrontConfig ?? {};
  const cardBordered = sf.card_style === "bordered" || sf.card_style === "elevated";
  const heroPy =
    sf.hero_height === "compact" ? "18px" : sf.hero_height === "tall" ? "44px" : "28px";
  const heroAlign = sf.hero_align === "left" ? "left" : "center";

  return (
    <div className="space-y-3 border-t border-border pt-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
          Multi-surface live preview
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Surface Switcher */}
          <div className="inline-flex border border-border bg-background p-0.5 text-[10px] uppercase tracking-[0.12em]">
            {(
              [
                { id: "storefront", label: "Storefront" },
                { id: "pdp", label: "PDP / Bag" },
                { id: "checkout", label: "Checkout" },
                { id: "admin", label: "Admin" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSurface(tab.id)}
                className={`px-2 py-1 transition-colors ${
                  surface === tab.id
                    ? "bg-foreground text-background"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Viewport Switcher */}
          <div className="inline-flex border border-border bg-background p-0.5">
            <button
              type="button"
              onClick={() => setViewport("desktop")}
              aria-label="Desktop preview"
              title="Desktop (1280px)"
              className={`p-1.5 transition-colors ${
                viewport === "desktop"
                  ? "bg-foreground text-background"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Monitor size={13} />
            </button>
            <button
              type="button"
              onClick={() => setViewport("mobile")}
              aria-label="Mobile preview"
              title="Mobile (390px)"
              className={`p-1.5 transition-colors ${
                viewport === "mobile"
                  ? "bg-foreground text-background"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Smartphone size={13} />
            </button>
          </div>

          {/* Light / Dark Switcher */}
          <button
            type="button"
            onClick={() => setDarkPreview((d) => !d)}
            aria-label={darkPreview ? "Preview light mode" : "Preview dark mode"}
            className="inline-flex items-center gap-1.5 border border-border bg-background px-2.5 py-1 text-[10px] uppercase tracking-[0.15em] hover:border-foreground"
          >
            {darkPreview ? <Sun size={12} /> : <Moon size={12} />}
            {darkPreview ? "Light" : "Dark"}
          </button>

          {/* Draft on Live Site Toggle */}
          <button
            type="button"
            onClick={toggleDraftPreview}
            className={`inline-flex items-center gap-1.5 border px-2.5 py-1 text-[10px] uppercase tracking-[0.15em] transition-colors ${
              draftActive
                ? "border-foreground bg-foreground text-background"
                : "border-border bg-background hover:border-foreground"
            }`}
          >
            {draftActive ? <EyeOff size={12} /> : <Eye size={12} />}
            {draftActive ? "Exit Site Draft" : "Live Draft on Site"}
          </button>
        </div>
      </div>

      <div className="flex justify-center overflow-x-auto border border-border bg-muted/30 p-3">
        <div
          style={{
            ...style,
            background: "var(--background)",
            color: "var(--foreground)",
            width: viewport === "mobile" ? "390px" : "100%",
            maxWidth: "100%",
            fontFamily: "var(--ap-font-body)",
          }}
          data-appearance-preview={appearance.id}
          className={`border border-border transition-[width,background-color,color,border-color] duration-200 ${darkPreview ? "dark" : ""}`}
        >
          {/* Mini Header */}
          <div
            style={{
              borderBottom: "var(--ap-border-width, 1px) solid var(--border)",
              background:
                sf.header_surface === "frosted"
                  ? "color-mix(in oklab, var(--background) 85%, transparent)"
                  : "var(--background)",
            }}
            className={`flex items-center px-4 py-2.5 text-[10px] uppercase tracking-[0.2em] ${
              sf.header_layout === "left-logo" ? "justify-between" : "justify-between"
            }`}
          >
            {sf.header_layout === "left-logo" ? (
              <span className="font-semibold">ELENORM</span>
            ) : (
              <span className="text-muted-foreground">Menu</span>
            )}
            {sf.header_layout !== "left-logo" && <span className="font-semibold">ELENORM</span>}
            <span className="text-muted-foreground">Bag (2)</span>
          </div>

          {surface === "storefront" && (
            <div className="space-y-4 p-4">
              {/* Hero Preview */}
              <div
                style={{
                  paddingBlock: heroPy,
                  textAlign: heroAlign,
                  borderBottom: "1px solid var(--border)",
                }}
              >
                <p
                  style={{
                    fontFamily: "var(--ap-font-ui)",
                    letterSpacing: "var(--ap-eyebrow-tracking)",
                    textTransform: "var(--ap-eyebrow-transform)" as CSSProperties["textTransform"],
                    color: "var(--muted-foreground)",
                    fontSize: "9px",
                  }}
                >
                  New Collection
                </p>
                <p
                  style={{
                    fontFamily: "var(--ap-font-display)",
                    fontWeight: "var(--ap-display-weight)" as CSSProperties["fontWeight"],
                    letterSpacing: "var(--ap-display-tracking)",
                    textTransform: "var(--ap-display-transform)" as CSSProperties["textTransform"],
                    fontSize: viewport === "mobile" ? "20px" : "24px",
                  }}
                  className="mt-1"
                >
                  Essential Cotton Tees
                </p>
              </div>

              {/* Product Grid Preview */}
              <div
                className={`grid gap-3 ${
                  viewport === "mobile"
                    ? sf.grid_cols_mobile === 1
                      ? "grid-cols-1"
                      : "grid-cols-2"
                    : sf.grid_cols_desktop === 2
                      ? "grid-cols-2"
                      : sf.grid_cols_desktop === 3
                        ? "grid-cols-3"
                        : "grid-cols-4"
                }`}
              >
                {[1, 2].map((n) => (
                  <div
                    key={n}
                    style={{
                      background: cardBordered ? "var(--ap-card-bg)" : "transparent",
                      border: cardBordered
                        ? "var(--ap-border-width, 1px) solid var(--ap-card-border)"
                        : "none",
                      borderRadius: cardBordered ? "var(--ap-card-radius)" : "0px",
                      boxShadow: sf.card_style === "elevated" ? "var(--ap-card-shadow)" : "none",
                      padding: cardBordered ? "10px" : "0px",
                    }}
                    className="space-y-2"
                  >
                    <div
                      style={{
                        aspectRatio: "var(--ap-product-media-ratio, 4 / 5)",
                        background: "var(--ap-product-media-bg)",
                        borderRadius: "var(--ap-product-card-radius)",
                      }}
                      className="relative flex items-center justify-center overflow-hidden"
                    >
                      {sf.show_sale_badge !== false && n === 1 && (
                        <span
                          style={{
                            background: "var(--foreground)",
                            color: "var(--background)",
                            borderRadius: "var(--ap-badge-radius)",
                            letterSpacing: "var(--ap-badge-tracking)",
                          }}
                          className="absolute left-1.5 top-1.5 px-1.5 py-0.5 text-[9px]"
                        >
                          -20%
                        </span>
                      )}
                      <span className="text-[9px] uppercase tracking-[0.2em] text-muted-foreground">
                        Tee #{n}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-medium">Drop Shoulder</span>
                      {sf.show_rating_stars !== false && (
                        <span className="text-[10px] text-muted-foreground">★ 4.9</span>
                      )}
                    </div>
                    <p className="text-[11px] font-semibold">৳790</p>
                    {sf.show_quick_buy !== false && (
                      <span
                        style={{
                          background: "var(--primary)",
                          color: "var(--primary-foreground)",
                          borderRadius: "var(--ap-button-radius)",
                          textTransform: "var(--ap-button-transform)" as CSSProperties["textTransform"],
                          letterSpacing: "var(--ap-button-tracking)",
                        }}
                        className="flex h-8 w-full items-center justify-center text-[10px]"
                      >
                        Buy Now
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {surface === "pdp" && (
            <div className="space-y-3 p-4">
              <span
                style={{
                  border: "var(--ap-border-width, 1px) solid var(--border)",
                  borderRadius: "var(--ap-badge-radius)",
                  letterSpacing: "var(--ap-badge-tracking)",
                }}
                className="inline-block px-2 py-0.5 text-[9px] uppercase"
              >
                In stock · Heavyweight 240 GSM
              </span>
              <p
                style={{
                  fontFamily: "var(--ap-font-display)",
                  fontWeight: "var(--ap-display-weight)" as CSSProperties["fontWeight"],
                  fontSize: "20px",
                }}
              >
                Oversized Studio Tee
              </p>
              <p
                style={{
                  lineHeight: "var(--ap-body-leading)",
                  color: "var(--muted-foreground)",
                }}
                className="text-xs"
              >
                Combed ring-spun cotton jersey with dropped shoulders and bound collar.
              </p>
              <div className="flex gap-2">
                {["S", "M", "L", "XL"].map((sz) => (
                  <span
                    key={sz}
                    style={{
                      borderRadius: "var(--ap-badge-radius)",
                      border: "1px solid var(--border)",
                    }}
                    className="px-2.5 py-1 text-[11px]"
                  >
                    {sz}
                  </span>
                ))}
              </div>
              <span
                style={{
                  background: "var(--primary)",
                  color: "var(--primary-foreground)",
                  borderRadius: "var(--ap-button-radius)",
                  height: "var(--ap-button-height)",
                  boxShadow: "var(--ap-button-shadow)",
                }}
                className="flex w-full items-center justify-center text-xs uppercase tracking-[0.15em]"
              >
                Add to Shopping Bag — ৳890
              </span>
            </div>
          )}

          {surface === "checkout" && (
            <div
              style={{
                background: "var(--ap-card-bg)",
                borderRadius: "var(--ap-card-radius)",
                padding: "16px",
              }}
              className="space-y-3"
            >
              <p className="text-xs font-medium uppercase tracking-[0.15em]">Delivery Details</p>
              <div className="grid gap-2 sm:grid-cols-2">
                <div
                  style={{
                    border: "1px solid var(--ap-input-border)",
                    background: "var(--ap-input-bg)",
                    borderRadius: "var(--ap-input-radius)",
                    height: "var(--ap-input-height)",
                    boxShadow: "var(--ap-input-shadow)",
                  }}
                  className="flex items-center px-3 text-xs text-muted-foreground"
                >
                  Full Name
                </div>
                <div
                  style={{
                    border: "1px solid var(--ap-input-border)",
                    background: "var(--ap-input-bg)",
                    borderRadius: "var(--ap-input-radius)",
                    height: "var(--ap-input-height)",
                    boxShadow: "var(--ap-input-shadow)",
                  }}
                  className="flex items-center px-3 text-xs text-muted-foreground"
                >
                  01XXXXXXXXX
                </div>
              </div>
              <span
                style={{
                  background: "var(--primary)",
                  color: "var(--primary-foreground)",
                  borderRadius: "var(--ap-button-radius)",
                  height: "var(--ap-button-height)",
                }}
                className="flex w-full items-center justify-center text-xs uppercase tracking-[0.15em]"
              >
                Confirm Order (COD)
              </span>
            </div>
          )}

          {surface === "admin" && (
            <div className="p-4">
              <div
                style={{
                  border: "var(--ap-border-width, 1px) solid var(--border)",
                  borderRadius: "var(--ap-card-radius)",
                }}
                className="overflow-hidden text-xs"
              >
                <div
                  style={{ background: "var(--ap-table-header-bg)" }}
                  className="flex items-center justify-between border-b border-border px-3 py-2 text-[10px] uppercase tracking-[0.18em] text-muted-foreground"
                >
                  <span>Order #EN-402</span>
                  <span>Status</span>
                  <span>Total</span>
                </div>
                <div
                  style={{ background: "var(--ap-table-row-hover)" }}
                  className="flex items-center justify-between border-b border-border px-3 py-2"
                >
                  <span>Dhaka · COD</span>
                  <span
                    style={{
                      borderRadius: "var(--ap-badge-radius)",
                      border: "1px solid var(--border)",
                    }}
                    className="px-1.5 py-0.5 text-[10px]"
                  >
                    Confirmed
                  </span>
                  <span className="font-medium">৳1,580</span>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
