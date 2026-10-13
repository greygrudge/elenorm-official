/**
 * Live appearance preview used by Admin → Settings → Appearance.
 *
 * Renders a miniature storefront card + button + input using ONLY the `--ap-*`
 * token contract, with the selected preset's tokens applied inline to a scoped
 * wrapper. Because the tokens are inlined (not written to <html>), an admin can
 * evaluate a preset without changing what the rest of the app looks like.
 *
 * UI component. Import it with:
 *   import { AppearancePreview } from "@/components/admin/appearance-preview";
 */
import type { CSSProperties } from "react";
import type { AppearanceDefinition } from "@/lib/appearance/registry";
import { tokensToCssVars } from "@/lib/appearance/tokens";
import { hasOverrides, mergeTokens, overrideToTokens } from "@/lib/appearance/overrides";
import type { AppearanceOverride } from "@/lib/settings";

export function AppearancePreview({
  appearance,
  override,
}: {
  appearance: AppearanceDefinition;
  override?: AppearanceOverride | null;
}) {
  // Static presets declare their CSS in styles.css, so there is nothing to
  // inline for them — the preview inherits whatever the surface renders and
  // only the admin's customisation layer is applied on top.
  const base = appearance.static ? {} : appearance.tokens;
  const merged = mergeTokens(base, overrideToTokens(override));
  const style =
    appearance.static && !hasOverrides(override)
      ? undefined
      : (tokensToCssVars(merged) as unknown as CSSProperties);

  return (
    <div className="space-y-2">
      <p className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground">Live preview</p>
      <div
        style={style}
        className="border p-5"
        data-appearance-preview={appearance.id}
      >
        <div
          style={{
            background: "var(--ap-card-bg)",
            color: "var(--foreground)",
            borderColor: "var(--ap-card-border)",
            borderWidth: "var(--ap-border-width)",
            borderStyle: "solid",
            borderRadius: "var(--ap-card-radius)",
            boxShadow: "var(--ap-card-shadow)",
            padding: "calc(var(--ap-card-padding) * 1.5)",
          }}
          className="space-y-4"
        >
          <p
            style={{
              fontFamily: "var(--ap-font-ui)",
              letterSpacing: "var(--ap-eyebrow-tracking)",
              textTransform: "var(--ap-eyebrow-transform)" as CSSProperties["textTransform"],
              color: "var(--muted-foreground)",
              fontSize: "10px",
            }}
          >
            New arrival
          </p>
          <p
            style={{
              fontFamily: "var(--ap-font-display)",
              fontWeight: "var(--ap-display-weight)" as CSSProperties["fontWeight"],
              letterSpacing: "var(--ap-display-tracking)",
              textTransform: "var(--ap-display-transform)" as CSSProperties["textTransform"],
              fontSize: "22px",
              lineHeight: 1.2,
            }}
          >
            Essential Cotton Tee
          </p>
          <p
            style={{
              fontFamily: "var(--ap-font-body)",
              fontWeight: "var(--ap-body-weight)" as CSSProperties["fontWeight"],
              letterSpacing: "var(--ap-body-tracking)",
              lineHeight: "var(--ap-body-leading)",
              fontSize: "13px",
              color: "var(--muted-foreground)",
            }}
          >
            Body copy renders in the preset&rsquo;s body family, weight, tracking and leading so you
            can judge readability before applying it.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <span
              style={{
                background: "var(--primary)",
                color: "var(--primary-foreground)",
                borderRadius: "var(--ap-button-radius)",
                height: "var(--ap-button-height)",
                paddingInline: "var(--ap-button-padding-x)",
                fontFamily: "var(--ap-font-ui)",
                fontWeight: "var(--ap-button-weight)" as CSSProperties["fontWeight"],
                letterSpacing: "var(--ap-button-tracking)",
                textTransform: "var(--ap-button-transform)" as CSSProperties["textTransform"],
                boxShadow: "var(--ap-button-shadow)",
                fontSize: "11px",
              }}
              className="inline-flex items-center"
            >
              Add to bag
            </span>
            <span
              style={{
                border: "var(--ap-border-width) solid var(--ap-input-border)",
                background: "var(--ap-input-bg)",
                borderRadius: "var(--ap-input-radius)",
                height: "var(--ap-input-height)",
                boxShadow: "var(--ap-input-shadow)",
                fontFamily: "var(--ap-font-ui)",
                fontSize: "12px",
                color: "var(--muted-foreground)",
                paddingInline: "12px",
              }}
              className="inline-flex flex-1 items-center min-w-[140px]"
            >
              email@example.com
            </span>
            <span
              style={{
                border: "var(--ap-border-width) solid var(--ap-border-strong)",
                borderRadius: "var(--ap-badge-radius)",
                letterSpacing: "var(--ap-badge-tracking)",
                fontFamily: "var(--ap-font-ui)",
                fontSize: "9px",
                padding: "3px 8px",
                textTransform: "uppercase",
              }}
            >
              In stock
            </span>
          </div>

          {/* Merchandising + data surfaces (Phase 11 tokens): product media
              ratio/fit/background/radius and the table header tint. */}
          <div className="grid grid-cols-[80px_1fr] items-start gap-3">
            <div
              style={{
                aspectRatio: "var(--ap-product-media-ratio)",
                background: "var(--ap-product-media-bg)",
                borderRadius: "var(--ap-product-card-radius)",
              }}
              className="grid w-full place-items-center overflow-hidden"
            >
              <span
                style={{
                  fontFamily: "var(--ap-font-ui)",
                  letterSpacing: "var(--ap-eyebrow-tracking)",
                  fontSize: "8px",
                  color: "var(--muted-foreground)",
                }}
              >
                MEDIA
              </span>
            </div>
            <div
              style={{
                border: "var(--ap-border-width) solid var(--ap-divider-color)",
                borderRadius: "var(--ap-card-radius)",
                overflow: "hidden",
                fontFamily: "var(--ap-font-ui)",
                fontSize: "10px",
              }}
            >
              <div
                style={{
                  background: "var(--ap-table-header-bg)",
                  borderBottom: "var(--ap-border-width) solid var(--ap-divider-color)",
                  letterSpacing: "var(--ap-badge-tracking)",
                  padding: "6px 10px",
                }}
              >
                Order
              </div>
              <div style={{ padding: "6px 10px" }}>#1042 · Delivered</div>
            </div>
          </div>
        </div>

      </div>
    </div>
  );
}
