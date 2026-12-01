/**
 * Pro Live Appearance Studio used by Admin → Settings → Appearance.
 *
 * Groups every customisation surface into clean tabs:
 *   1. Presets (Built-in + Custom CRUD: Save as New, Update, Rename, Duplicate, Delete, JSON Transfer)
 *   2. Colors (Independent Light & Dark mode colours, Color Mode selector, WCAG AA/AAA Contrast Checker)
 *   3. Typography & Fonts (Families, weights, tracking, casing, leading)
 *   4. Geometry & Elevation (Radius, density, elevation, button style/case)
 *   5. Layout & Header (Sticky/static/hide-on-scroll, surface, logo alignment, announcement bar, hero, footer)
 *   6. Product Cards (Grid cols desktop/mobile, card style, hover effect, granular card element toggles)
 *   7. Advanced Tokens (Full schema-driven Light & Dark `--ap-*` token editor)
 *   8. History (Last 10 saved snapshots with 1-click restore)
 */
import { useState } from "react";
import { toast } from "sonner";
import { Plus, Copy, Trash2, RotateCcw, AlertTriangle, CheckCircle2 } from "lucide-react";
import {
  DEFAULT_SETTINGS,
  type AppearanceOverride,
  type AppearanceSnapshot,
  type ColorMode,
  type CustomAppearancePreset,
  type LayoutPreset,
  type LayoutStorefrontConfig,
  type SiteSettings,
  type ThemeMode,
} from "@/lib/settings";
import { appearancesForSurface, getAppearance } from "@/lib/appearance/registry";
import { hasOverrides } from "@/lib/appearance/overrides";
import { contrastRatio, isSafeCssColor, sanitizeAppearanceOverride } from "@/lib/appearance/validate";
import {
  APPEARANCE_GROUP_LABELS,
  APPEARANCE_GROUP_ORDER,
  APPEARANCE_TOKEN_SCHEMA,
  fontKeyForStack,
  isValidTokenValue,
  tokenKindHint,
  type AppearanceTokenField,
  type AppearanceTokenGroup,
} from "@/lib/appearance/schema";
import type { AppearanceTokens } from "@/lib/appearance/tokens";
import { AppearancePreview } from "@/components/admin/appearance-preview";

const RENDERING_PRESETS: { id: LayoutPreset; label: string; description: string }[] = [
  {
    id: "modern",
    label: "Modern — performance",
    description:
      "Hero imagery loads eagerly with high fetch priority, product pages prefetch on hover, and reviews / size guide are code-split. Recommended.",
  },
  {
    id: "classic",
    label: "Classic — compatibility",
    description:
      "Everything loads lazily and ships in the initial bundle. Use only to roll back if the performance build causes an issue.",
  },
];

type StudioTab =
  | "presets"
  | "colors"
  | "typography"
  | "geometry"
  | "layout"
  | "cards"
  | "advanced"
  | "history";

const TABS: { id: StudioTab; label: string; storefrontOnly?: boolean }[] = [
  { id: "presets", label: "Presets" },
  { id: "colors", label: "Colors (Light & Dark)" },
  { id: "typography", label: "Typography" },
  { id: "geometry", label: "Geometry & Elevation" },
  { id: "layout", label: "Layout & Header", storefrontOnly: true },
  { id: "cards", label: "Product Cards", storefrontOnly: true },
  { id: "advanced", label: "Advanced Tokens" },
  { id: "history", label: "History" },
];

function ContrastBadge({ fg, bg, label }: { fg?: string; bg?: string; label: string }) {
  const ratio = contrastRatio(fg, bg);
  if (ratio == null) return null;
  const passAA = ratio >= 4.5;
  const passAAA = ratio >= 7;
  return (
    <div
      className={`flex items-center gap-2 border px-2.5 py-1.5 text-[11px] ${
        passAA
          ? "border-border bg-muted/40 text-foreground"
          : "border-destructive bg-destructive/10 text-destructive"
      }`}
    >
      {passAA ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />}
      <span>
        {label}: <strong>{ratio.toFixed(2)}:1</strong>{" "}
        {passAAA ? "(WCAG AAA)" : passAA ? "(WCAG AA)" : "(Below 4.5:1 — improve contrast)"}
      </span>
    </div>
  );
}

export function ThemeStudio({
  draft,
  onChange,
}: {
  draft: SiteSettings["layout"];
  onChange: (patch: Partial<SiteSettings["layout"]>) => void;
}) {
  const [scope, setScope] = useState<"storefront" | "admin">("storefront");
  const [tab, setTab] = useState<StudioTab>("presets");
  const [newPresetName, setNewPresetName] = useState("");
  const [newPresetDesc, setNewPresetDesc] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState("");
  const [importText, setImportText] = useState("");
  const [tokenMode, setTokenMode] = useState<"light" | "dark">("light");
  const [tokenGroup, setTokenGroup] = useState<AppearanceTokenGroup>("colors");

  const themeKey = scope === "admin" ? "admin_theme" : "theme";
  const colorModeKey = scope === "admin" ? "admin_color_mode" : "color_mode";
  const overrideKey = scope === "admin" ? "admin_appearance_overrides" : "appearance_overrides";

  const currentTheme = (draft[themeKey] ?? "classic") as ThemeMode;
  const currentColorMode = (draft[colorModeKey] ?? "light") as ColorMode;
  const override = (draft[overrideKey] ?? {}) as AppearanceOverride;
  const customPresets = draft.custom_presets ?? [];
  const history = draft.appearance_history ?? [];
  const storefrontCfg: LayoutStorefrontConfig = {
    ...DEFAULT_SETTINGS.layout.storefront,
    ...(draft.storefront ?? {}),
  };

  const setOverride = (patch: Partial<AppearanceOverride>) =>
    onChange({ [overrideKey]: { ...override, ...patch } } as Partial<SiteSettings["layout"]>);

  const setStorefront = (patch: Partial<LayoutStorefrontConfig>) =>
    onChange({ storefront: { ...storefrontCfg, ...patch } });

  const presetTokens = getAppearance(currentTheme).tokens;

  function saveAsNewPreset() {
    const name = newPresetName.trim();
    if (!name) {
      toast.error("Enter a preset name first.");
      return;
    }
    const base = getAppearance(currentTheme);
    const sw1 =
      (override.primary && isSafeCssColor(override.primary) ? override.primary : null) ??
      base.swatch[0] ??
      "#000000";
    const sw2 =
      (override.primary_foreground && isSafeCssColor(override.primary_foreground)
        ? override.primary_foreground
        : null) ??
      base.swatch[1] ??
      "#ffffff";
    const id = `custom-${name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 28)}-${Date.now().toString(36).slice(-4)}`;
    const now = new Date().toISOString();
    const created: CustomAppearancePreset = {
      id,
      name,
      description: newPresetDesc.trim() || `Based on ${base.name}`,
      swatch: [sw1, sw2],
      base_theme: currentTheme,
      override: sanitizeAppearanceOverride(override),
      created_at: now,
      updated_at: now,
    };
    onChange({ custom_presets: [created, ...customPresets] });
    setNewPresetName("");
    setNewPresetDesc("");
    toast.success(`Saved "${name}" to custom presets (click Save to persist).`);
  }

  function duplicatePreset(name: string, baseTheme: ThemeMode, ov: AppearanceOverride) {
    const copyName = `${name} Copy`.slice(0, 58);
    const base = getAppearance(baseTheme);
    const id = `custom-${copyName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 28)}-${Date.now().toString(36).slice(-4)}`;
    const now = new Date().toISOString();
    const created: CustomAppearancePreset = {
      id,
      name: copyName,
      description: `Duplicated from ${name}`,
      swatch: base.swatch.slice(0, 3),
      base_theme: baseTheme,
      override: sanitizeAppearanceOverride(ov),
      created_at: now,
      updated_at: now,
    };
    onChange({ custom_presets: [created, ...customPresets] });
    toast.success(`Duplicated "${name}".`);
  }

  function applyCustomPreset(p: CustomAppearancePreset) {
    onChange({
      [themeKey]: p.base_theme,
      [overrideKey]: sanitizeAppearanceOverride(p.override),
    } as Partial<SiteSettings["layout"]>);
    toast.success(`Applied custom preset "${p.name}".`);
  }

  function updateCustomPreset(id: string) {
    onChange({
      custom_presets: customPresets.map((p) =>
        p.id === id
          ? {
              ...p,
              base_theme: currentTheme,
              override: sanitizeAppearanceOverride(override),
              updated_at: new Date().toISOString(),
            }
          : p,
      ),
    });
    toast.success("Updated custom preset with current settings.");
  }

  function commitRename(id: string) {
    const trimmed = renameText.trim();
    if (!trimmed) return;
    onChange({
      custom_presets: customPresets.map((p) =>
        p.id === id ? { ...p, name: trimmed, updated_at: new Date().toISOString() } : p,
      ),
    });
    setRenamingId(null);
    setRenameText("");
  }

  function deleteCustomPreset(id: string) {
    onChange({ custom_presets: customPresets.filter((p) => p.id !== id) });
    toast.success("Deleted custom preset.");
  }

  function restoreSnapshot(snap: AppearanceSnapshot) {
    const targetThemeKey = snap.surface === "admin" ? "admin_theme" : "theme";
    const targetOverrideKey =
      snap.surface === "admin" ? "admin_appearance_overrides" : "appearance_overrides";
    onChange({
      [targetThemeKey]: snap.theme,
      [targetOverrideKey]: sanitizeAppearanceOverride(snap.override),
      ...(snap.storefront ? { storefront: snap.storefront } : {}),
    } as Partial<SiteSettings["layout"]>);
    toast.success("Restored snapshot into draft — click Save to publish.");
  }

  const transferPayload = JSON.stringify(
    { version: 2, theme: currentTheme, colorMode: currentColorMode, override },
    null,
    2,
  );

  function doImportJson() {
    let parsed: unknown;
    try {
      parsed = JSON.parse(importText);
    } catch {
      toast.error("Invalid JSON.");
      return;
    }
    const obj = (parsed ?? {}) as { theme?: unknown; colorMode?: unknown; override?: unknown };
    const id = typeof obj.theme === "string" ? obj.theme : "";
    if (!id || getAppearance(id).id !== id) {
      toast.error("Unknown appearance preset in JSON.");
      return;
    }
    onChange({
      [themeKey]: id,
      ...(typeof obj.colorMode === "string" ? { [colorModeKey]: obj.colorMode } : {}),
      [overrideKey]: sanitizeAppearanceOverride(obj.override),
    } as Partial<SiteSettings["layout"]>);
    setImportText("");
    toast.success("Configuration imported into draft — review and Save.");
  }

  const visibleTabs = TABS.filter((t) => !(scope === "admin" && t.storefrontOnly));

  const activeTokenMap =
    tokenMode === "dark" ? (override.dark_tokens ?? {}) : (override.tokens ?? {});
  const setActiveTokenMap = (next: Record<string, string>) =>
    setOverride(tokenMode === "dark" ? { dark_tokens: next } : { tokens: next });

  const setTokenField = (f: AppearanceTokenField, raw: string) => {
    const next = { ...activeTokenMap };
    if (raw.trim() === "") delete next[f.key];
    else next[f.key] = raw;
    setActiveTokenMap(next);
  };

  const inheritedVal = (f: AppearanceTokenField) => {
    const fromPreset = (presetTokens as Record<string, Record<string, string>> | undefined)?.[
      f.group
    ]?.[f.token];
    if (!fromPreset) return f.fallback;
    return f.kind === "font" ? (fontKeyForStack(fromPreset) ?? fromPreset) : fromPreset;
  };

  const lightPrimary = override.primary?.trim() || "#000000";
  const lightFg = override.primary_foreground?.trim() || "#ffffff";
  const darkPrimary = override.dark_primary?.trim() || "#ffffff";
  const darkFg = override.dark_primary_foreground?.trim() || "#09090b";

  return (
    <div className="space-y-6">
      {/* Surface Switcher */}
      <div className="space-y-2">
        <p className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground">Surface</p>
        <div
          role="radiogroup"
          aria-label="Appearance surface"
          className="flex items-center gap-6 border-b border-border"
        >
          {(
            [
              { id: "storefront", label: "Storefront" },
              { id: "admin", label: "Admin panel" },
            ] as const
          ).map((s) => (
            <button
              key={s.id}
              type="button"
              role="radio"
              aria-checked={scope === s.id}
              onClick={() => {
                setScope(s.id);
                if (s.id === "admin" && (tab === "layout" || tab === "cards")) {
                  setTab("presets");
                }
              }}
              className={`-mb-px border-b-2 pb-2 text-xs uppercase tracking-[0.15em] transition-colors ${
                scope === s.id
                  ? "border-foreground text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {/* Studio Section Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-border pb-3">
        {visibleTabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`border px-3 py-1.5 text-[11px] uppercase tracking-[0.14em] transition-colors ${
              tab === t.id
                ? "border-foreground bg-foreground text-background"
                : "border-border bg-background text-muted-foreground hover:border-foreground hover:text-foreground"
            }`}
          >
            {t.label}
          </button>
        ))}
        {hasOverrides(override) && (
          <button
            type="button"
            onClick={() =>
              onChange({ [overrideKey]: {} } as Partial<SiteSettings["layout"]>)
            }
            className="ml-auto border border-border px-3 py-1.5 text-[11px] uppercase tracking-[0.14em] text-muted-foreground hover:border-foreground hover:text-foreground"
          >
            Reset overrides
          </button>
        )}
      </div>

      {/* TAB 1: PRESETS */}
      {tab === "presets" && (
        <div className="space-y-6">
          <div className="grid gap-3 sm:grid-cols-2">
            {appearancesForSurface(scope === "admin" ? "admin" : "site").map((t) => {
              const active = currentTheme === t.id;
              return (
                <div
                  key={t.id}
                  className={`flex flex-col justify-between gap-3 border p-4 transition-colors ${
                    active
                      ? "border-foreground bg-foreground text-background"
                      : "border-border bg-card hover:border-foreground"
                  }`}
                >
                  <button
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      onChange({ [themeKey]: t.id } as Partial<SiteSettings["layout"]>)
                    }
                    className="flex flex-col gap-2 text-left"
                  >
                    <span className="flex items-center gap-2">
                      {t.swatch.map((c) => (
                        <span
                          key={c}
                          aria-hidden
                          className="h-4 w-4 border border-border"
                          style={{ backgroundColor: c }}
                        />
                      ))}
                    </span>
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="text-xs uppercase tracking-[0.15em]">{t.name}</span>
                      {active && (
                        <span className="text-[10px] uppercase tracking-[0.2em]">Active</span>
                      )}
                    </span>
                    <span
                      className={`text-[11px] ${active ? "text-background/80" : "text-muted-foreground"}`}
                    >
                      {t.description}
                    </span>
                  </button>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => duplicatePreset(t.name, t.id, {})}
                      className={`inline-flex items-center gap-1 text-[10px] uppercase tracking-[0.15em] ${
                        active ? "text-background/80 hover:text-background" : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <Copy size={11} /> Duplicate
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Save Current as New Custom Preset */}
          <div className="space-y-3 border border-border p-4">
            <p className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
              Custom presets ({customPresets.length})
            </p>
            <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
              <input
                type="text"
                placeholder="Preset name (e.g. Editorial Slate)"
                value={newPresetName}
                onChange={(e) => setNewPresetName(e.target.value)}
                className="h-9 border border-border bg-background px-3 text-xs"
              />
              <input
                type="text"
                placeholder="Short description (optional)"
                value={newPresetDesc}
                onChange={(e) => setNewPresetDesc(e.target.value)}
                className="h-9 border border-border bg-background px-3 text-xs"
              />
              <button
                type="button"
                onClick={saveAsNewPreset}
                className="inline-flex h-9 items-center gap-1.5 border border-foreground bg-foreground px-3 text-[11px] uppercase tracking-[0.15em] text-background"
              >
                <Plus size={13} /> Save as Preset
              </button>
            </div>

            {customPresets.length > 0 && (
              <div className="grid gap-2 pt-2 sm:grid-cols-2">
                {customPresets.map((cp) => (
                  <div key={cp.id} className="space-y-2 border border-border bg-card p-3">
                    <div className="flex items-center justify-between gap-2">
                      {renamingId === cp.id ? (
                        <div className="flex flex-1 items-center gap-1">
                          <input
                            type="text"
                            value={renameText}
                            onChange={(e) => setRenameText(e.target.value)}
                            className="h-7 flex-1 border border-border bg-background px-2 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => commitRename(cp.id)}
                            className="border border-foreground px-2 py-1 text-[10px] uppercase"
                          >
                            OK
                          </button>
                        </div>
                      ) : (
                        <span className="text-xs font-medium">{cp.name}</span>
                      )}
                      <span className="flex items-center gap-1">
                        {cp.swatch.map((c, idx) => (
                          <span
                            key={`${c}-${idx}`}
                            className="h-3.5 w-3.5 border border-border"
                            style={{ backgroundColor: c }}
                          />
                        ))}
                      </span>
                    </div>
                    {cp.description && (
                      <p className="text-[11px] text-muted-foreground">{cp.description}</p>
                    )}
                    <div className="flex flex-wrap gap-1.5 pt-1 text-[10px] uppercase tracking-[0.12em]">
                      <button
                        type="button"
                        onClick={() => applyCustomPreset(cp)}
                        className="border border-foreground bg-foreground px-2 py-1 text-background"
                      >
                        Apply
                      </button>
                      <button
                        type="button"
                        onClick={() => updateCustomPreset(cp.id)}
                        className="border border-border px-2 py-1 hover:border-foreground"
                      >
                        Update
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRenamingId(cp.id);
                          setRenameText(cp.name);
                        }}
                        className="border border-border px-2 py-1 hover:border-foreground"
                      >
                        Rename
                      </button>
                      <button
                        type="button"
                        onClick={() => duplicatePreset(cp.name, cp.base_theme, cp.override)}
                        className="border border-border px-2 py-1 hover:border-foreground"
                      >
                        Duplicate
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteCustomPreset(cp.id)}
                        aria-label={`Delete ${cp.name}`}
                        className="ml-auto border border-border px-2 py-1 text-destructive hover:border-destructive"
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Export / Import JSON & Copy Across Surfaces */}
          <div className="space-y-3 border border-border p-4">
            <p className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
              Export / Import JSON
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  navigator.clipboard
                    ?.writeText(transferPayload)
                    .then(() => toast.success("Copied JSON."))
                    .catch(() => toast.error("Clipboard unavailable."))
                }
                className="border border-border px-3 py-1.5 text-[10px] uppercase tracking-[0.18em] hover:border-foreground"
              >
                Copy JSON
              </button>
              <button
                type="button"
                onClick={() =>
                  onChange({
                    [scope === "admin" ? "theme" : "admin_theme"]: currentTheme,
                    [scope === "admin" ? "appearance_overrides" : "admin_appearance_overrides"]:
                      override,
                  } as Partial<SiteSettings["layout"]>)
                }
                className="border border-border px-3 py-1.5 text-[10px] uppercase tracking-[0.18em] hover:border-foreground"
              >
                Copy to {scope === "admin" ? "Storefront" : "Admin"}
              </button>
            </div>
            <div className="flex gap-2">
              <textarea
                rows={2}
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                placeholder='Paste {"theme":"uiverse","override":{...}} JSON'
                className="flex-1 border border-border bg-background p-2 font-mono text-[11px]"
              />
              <button
                type="button"
                onClick={doImportJson}
                disabled={!importText.trim()}
                className="border border-border px-3 text-[10px] uppercase tracking-[0.18em] hover:border-foreground disabled:opacity-40"
              >
                Import
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: COLORS (LIGHT & DARK) */}
      {tab === "colors" && (
        <div className="space-y-5">
          <div className="space-y-1.5">
            <label className="text-xs font-medium">Color mode behavior</label>
            <select
              value={currentColorMode}
              onChange={(e) =>
                onChange({ [colorModeKey]: e.target.value as ColorMode } as Partial<
                  SiteSettings["layout"]
                >)
              }
              className="h-9 w-full max-w-sm border border-border bg-background px-2 text-xs"
            >
              <option value="light">Always Light</option>
              <option value="dark">Always Dark</option>
              <option value="system">Match Visitor System (prefers-color-scheme)</option>
              <option value="visitor-toggle">Visitor Theme Toggle (Header &amp; Footer)</option>
            </select>
          </div>

          <div className="grid gap-6 md:grid-cols-2">
            {/* Light Mode Colors */}
            <div className="space-y-3 border border-border p-4">
              <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                Light mode brand colours
              </p>
              <label className="block space-y-1">
                <span className="text-xs">Brand / Primary</span>
                <span className="flex items-center gap-2">
                  <input
                    type="color"
                    value={
                      isSafeCssColor(override.primary) && override.primary!.trim().startsWith("#")
                        ? override.primary!.trim()
                        : "#000000"
                    }
                    onChange={(e) => setOverride({ primary: e.target.value })}
                    className="h-9 w-11 border border-border p-0.5"
                  />
                  <input
                    type="text"
                    placeholder="Preset default"
                    value={override.primary ?? ""}
                    onChange={(e) => setOverride({ primary: e.target.value })}
                    className="h-9 flex-1 border border-border bg-background px-2 text-xs"
                  />
                </span>
              </label>
              <label className="block space-y-1">
                <span className="text-xs">Text on Primary</span>
                <span className="flex items-center gap-2">
                  <input
                    type="color"
                    value={
                      isSafeCssColor(override.primary_foreground) &&
                      override.primary_foreground!.trim().startsWith("#")
                        ? override.primary_foreground!.trim()
                        : "#ffffff"
                    }
                    onChange={(e) => setOverride({ primary_foreground: e.target.value })}
                    className="h-9 w-11 border border-border p-0.5"
                  />
                  <input
                    type="text"
                    placeholder="Preset default"
                    value={override.primary_foreground ?? ""}
                    onChange={(e) => setOverride({ primary_foreground: e.target.value })}
                    className="h-9 flex-1 border border-border bg-background px-2 text-xs"
                  />
                </span>
              </label>
              <ContrastBadge fg={lightFg} bg={lightPrimary} label="Light Primary Pair" />
            </div>

            {/* Dark Mode Colors */}
            <div className="space-y-3 border border-border p-4">
              <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                Dark mode brand colours (independent)
              </p>
              <label className="block space-y-1">
                <span className="text-xs">Dark Brand / Primary</span>
                <span className="flex items-center gap-2">
                  <input
                    type="color"
                    value={
                      isSafeCssColor(override.dark_primary) &&
                      override.dark_primary!.trim().startsWith("#")
                        ? override.dark_primary!.trim()
                        : "#ffffff"
                    }
                    onChange={(e) => setOverride({ dark_primary: e.target.value })}
                    className="h-9 w-11 border border-border p-0.5"
                  />
                  <input
                    type="text"
                    placeholder="Inherit dark preset"
                    value={override.dark_primary ?? ""}
                    onChange={(e) => setOverride({ dark_primary: e.target.value })}
                    className="h-9 flex-1 border border-border bg-background px-2 text-xs"
                  />
                </span>
              </label>
              <label className="block space-y-1">
                <span className="text-xs">Dark Text on Primary</span>
                <span className="flex items-center gap-2">
                  <input
                    type="color"
                    value={
                      isSafeCssColor(override.dark_primary_foreground) &&
                      override.dark_primary_foreground!.trim().startsWith("#")
                        ? override.dark_primary_foreground!.trim()
                        : "#09090b"
                    }
                    onChange={(e) => setOverride({ dark_primary_foreground: e.target.value })}
                    className="h-9 w-11 border border-border p-0.5"
                  />
                  <input
                    type="text"
                    placeholder="Inherit dark preset"
                    value={override.dark_primary_foreground ?? ""}
                    onChange={(e) => setOverride({ dark_primary_foreground: e.target.value })}
                    className="h-9 flex-1 border border-border bg-background px-2 text-xs"
                  />
                </span>
              </label>
              <ContrastBadge fg={darkFg} bg={darkPrimary} label="Dark Primary Pair" />
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: TYPOGRAPHY */}
      {tab === "typography" && (
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-1.5">
            <span className="text-xs font-medium">Heading font</span>
            <select
              value={override.display_font ?? ""}
              onChange={(e) =>
                setOverride({ display_font: e.target.value as AppearanceOverride["display_font"] })
              }
              className="h-9 w-full border border-border bg-background px-2 text-xs"
            >
              <option value="">Preset default</option>
              <option value="poppins">Poppins</option>
              <option value="inter">Inter</option>
              <option value="fraunces">Fraunces</option>
            </select>
          </label>
          <label className="space-y-1.5">
            <span className="text-xs font-medium">Body &amp; UI font</span>
            <select
              value={override.body_font ?? ""}
              onChange={(e) =>
                setOverride({ body_font: e.target.value as AppearanceOverride["body_font"] })
              }
              className="h-9 w-full border border-border bg-background px-2 text-xs"
            >
              <option value="">Preset default</option>
              <option value="poppins">Poppins</option>
              <option value="inter">Inter</option>
              <option value="fraunces">Fraunces</option>
            </select>
          </label>
          <label className="space-y-1.5">
            <span className="text-xs font-medium">Heading case</span>
            <select
              value={override.tokens?.["typography.display-transform"] ?? ""}
              onChange={(e) => {
                const next = { ...(override.tokens ?? {}) };
                if (!e.target.value) delete next["typography.display-transform"];
                else next["typography.display-transform"] = e.target.value;
                setOverride({ tokens: next });
              }}
              className="h-9 w-full border border-border bg-background px-2 text-xs"
            >
              <option value="">Preset default</option>
              <option value="none">Normal</option>
              <option value="uppercase">Uppercase</option>
              <option value="capitalize">Capitalize</option>
            </select>
          </label>
          <label className="space-y-1.5">
            <span className="text-xs font-medium">Eyebrow tracking</span>
            <input
              type="text"
              placeholder="0.2em"
              value={override.tokens?.["typography.eyebrow-tracking"] ?? ""}
              onChange={(e) => {
                const next = { ...(override.tokens ?? {}) };
                if (!e.target.value.trim()) delete next["typography.eyebrow-tracking"];
                else next["typography.eyebrow-tracking"] = e.target.value;
                setOverride({ tokens: next });
              }}
              className="h-9 w-full border border-border bg-background px-2 text-xs"
            />
          </label>
        </div>
      )}

      {/* TAB 4: GEOMETRY & ELEVATION */}
      {tab === "geometry" && (
        <div className="grid gap-4 sm:grid-cols-2">
          {(
            [
              {
                key: "radius",
                label: "Corner style",
                options: [
                  { value: "sharp", label: "Sharp (0px)" },
                  { value: "subtle", label: "Subtle (6px)" },
                  { value: "soft", label: "Soft (12px)" },
                  { value: "round", label: "Round (18px)" },
                ],
              },
              {
                key: "density",
                label: "Density",
                options: [
                  { value: "compact", label: "Compact" },
                  { value: "default", label: "Default" },
                  { value: "spacious", label: "Spacious" },
                ],
              },
              {
                key: "elevation",
                label: "Elevation",
                options: [
                  { value: "flat", label: "Flat" },
                  { value: "subtle", label: "Subtle" },
                  { value: "raised", label: "Raised" },
                ],
              },
              {
                key: "button_style",
                label: "Button shape",
                options: [
                  { value: "square", label: "Square" },
                  { value: "rounded", label: "Rounded" },
                  { value: "pill", label: "Pill" },
                ],
              },
              {
                key: "button_case",
                label: "Button label casing",
                options: [
                  { value: "upper", label: "Uppercase, wide" },
                  { value: "normal", label: "Sentence case" },
                ],
              },
            ] as const
          ).map((f) => (
            <label key={f.key} className="space-y-1.5">
              <span className="text-xs font-medium">{f.label}</span>
              <select
                value={(override[f.key] as string) ?? ""}
                onChange={(e) =>
                  setOverride({ [f.key]: e.target.value } as Partial<AppearanceOverride>)
                }
                className="h-9 w-full border border-border bg-background px-2 text-xs"
              >
                <option value="">Preset default</option>
                {f.options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      )}

      {/* TAB 5: LAYOUT & HEADER */}
      {tab === "layout" && scope === "storefront" && (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="space-y-1.5">
              <span className="text-xs font-medium">Header behavior</span>
              <select
                value={storefrontCfg.header_behavior ?? "sticky"}
                onChange={(e) =>
                  setStorefront({
                    header_behavior: e.target.value as LayoutStorefrontConfig["header_behavior"],
                  })
                }
                className="h-9 w-full border border-border bg-background px-2 text-xs"
              >
                <option value="sticky">Sticky</option>
                <option value="static">Static</option>
                <option value="hide-on-scroll">Hide on scroll down</option>
              </select>
            </label>
            <label className="space-y-1.5">
              <span className="text-xs font-medium">Header surface</span>
              <select
                value={storefrontCfg.header_surface ?? "solid"}
                onChange={(e) =>
                  setStorefront({
                    header_surface: e.target.value as LayoutStorefrontConfig["header_surface"],
                  })
                }
                className="h-9 w-full border border-border bg-background px-2 text-xs"
              >
                <option value="solid">Solid</option>
                <option value="frosted">Frosted Glass</option>
                <option value="transparent-hero">Transparent over Hero</option>
              </select>
            </label>
            <label className="space-y-1.5">
              <span className="text-xs font-medium">Header logo alignment</span>
              <select
                value={storefrontCfg.header_layout ?? "center-logo"}
                onChange={(e) =>
                  setStorefront({
                    header_layout: e.target.value as LayoutStorefrontConfig["header_layout"],
                  })
                }
                className="h-9 w-full border border-border bg-background px-2 text-xs"
              >
                <option value="center-logo">Centered Wordmark</option>
                <option value="left-logo">Left Wordmark + Nav</option>
              </select>
            </label>
            <label className="space-y-1.5">
              <span className="text-xs font-medium">Hero height</span>
              <select
                value={storefrontCfg.hero_height ?? "standard"}
                onChange={(e) =>
                  setStorefront({
                    hero_height: e.target.value as LayoutStorefrontConfig["hero_height"],
                  })
                }
                className="h-9 w-full border border-border bg-background px-2 text-xs"
              >
                <option value="compact">Compact</option>
                <option value="standard">Standard</option>
                <option value="tall">Tall Editorial</option>
              </select>
            </label>
            <label className="space-y-1.5">
              <span className="text-xs font-medium">Hero alignment</span>
              <select
                value={storefrontCfg.hero_align ?? "center"}
                onChange={(e) =>
                  setStorefront({
                    hero_align: e.target.value as LayoutStorefrontConfig["hero_align"],
                  })
                }
                className="h-9 w-full border border-border bg-background px-2 text-xs"
              >
                <option value="center">Center</option>
                <option value="left">Left</option>
              </select>
            </label>
            <label className="space-y-1.5">
              <span className="text-xs font-medium">Footer layout</span>
              <select
                value={storefrontCfg.footer_layout ?? "columns"}
                onChange={(e) =>
                  setStorefront({
                    footer_layout: e.target.value as LayoutStorefrontConfig["footer_layout"],
                  })
                }
                className="h-9 w-full border border-border bg-background px-2 text-xs"
              >
                <option value="columns">Multi-Column + Newsletter</option>
                <option value="minimal">Minimal Compact</option>
              </select>
            </label>
          </div>
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={storefrontCfg.show_announcement_bar !== false}
              onChange={(e) => setStorefront({ show_announcement_bar: e.target.checked })}
            />
            Show announcement bar above header
          </label>
        </div>
      )}

      {/* TAB 6: PRODUCT CARDS */}
      {tab === "cards" && scope === "storefront" && (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="space-y-1.5">
              <span className="text-xs font-medium">Desktop grid columns</span>
              <select
                value={storefrontCfg.grid_cols_desktop ?? 4}
                onChange={(e) =>
                  setStorefront({
                    grid_cols_desktop: Number(e.target.value) as 2 | 3 | 4,
                  })
                }
                className="h-9 w-full border border-border bg-background px-2 text-xs"
              >
                <option value={2}>2 Columns</option>
                <option value={3}>3 Columns</option>
                <option value={4}>4 Columns</option>
              </select>
            </label>
            <label className="space-y-1.5">
              <span className="text-xs font-medium">Mobile grid columns</span>
              <select
                value={storefrontCfg.grid_cols_mobile ?? 2}
                onChange={(e) =>
                  setStorefront({
                    grid_cols_mobile: Number(e.target.value) as 1 | 2,
                  })
                }
                className="h-9 w-full border border-border bg-background px-2 text-xs"
              >
                <option value={1}>1 Column</option>
                <option value={2}>2 Columns</option>
              </select>
            </label>
            <label className="space-y-1.5">
              <span className="text-xs font-medium">Card style</span>
              <select
                value={storefrontCfg.card_style ?? "minimal"}
                onChange={(e) =>
                  setStorefront({
                    card_style: e.target.value as LayoutStorefrontConfig["card_style"],
                  })
                }
                className="h-9 w-full border border-border bg-background px-2 text-xs"
              >
                <option value="minimal">Minimal (Borderless)</option>
                <option value="bordered">Bordered Frame</option>
                <option value="elevated">Elevated Card</option>
              </select>
            </label>
            <label className="space-y-1.5">
              <span className="text-xs font-medium">Image hover effect</span>
              <select
                value={storefrontCfg.card_hover_effect ?? "zoom"}
                onChange={(e) =>
                  setStorefront({
                    card_hover_effect: e.target.value as LayoutStorefrontConfig["card_hover_effect"],
                  })
                }
                className="h-9 w-full border border-border bg-background px-2 text-xs"
              >
                <option value="zoom">Smooth Zoom</option>
                <option value="swap-second-image">Swap Second Image / Zoom</option>
                <option value="none">None</option>
              </select>
            </label>
          </div>
          <div className="grid gap-2 pt-1 sm:grid-cols-2">
            {(
              [
                ["show_quick_buy", "Show Buy Now CTA on cards"],
                ["show_wishlist_button", "Show wishlist heart button"],
                ["show_size_bar", "Show quick-select size bar"],
                ["show_sale_badge", "Show sale & new badges"],
                ["show_rating_stars", "Show review rating stars"],
              ] as const
            ).map(([k, label]) => (
              <label key={k} className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={storefrontCfg[k] !== false}
                  onChange={(e) => setStorefront({ [k]: e.target.checked })}
                />
                {label}
              </label>
            ))}
          </div>
        </div>
      )}

      {/* TAB 7: ADVANCED TOKENS */}
      {tab === "advanced" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex border border-border p-0.5 text-[11px] uppercase tracking-[0.14em]">
              <button
                type="button"
                onClick={() => setTokenMode("light")}
                className={`px-3 py-1 ${tokenMode === "light" ? "bg-foreground text-background" : "text-muted-foreground"}`}
              >
                Light Tokens ({Object.keys(override.tokens ?? {}).length})
              </button>
              <button
                type="button"
                onClick={() => setTokenMode("dark")}
                className={`px-3 py-1 ${tokenMode === "dark" ? "bg-foreground text-background" : "text-muted-foreground"}`}
              >
                Dark Tokens ({Object.keys(override.dark_tokens ?? {}).length})
              </button>
            </div>
            {Object.keys(activeTokenMap).length > 0 && (
              <button
                type="button"
                onClick={() => setActiveTokenMap({})}
                className="border border-border px-2.5 py-1 text-[10px] uppercase tracking-[0.15em] hover:border-foreground"
              >
                Clear {tokenMode} tokens
              </button>
            )}
          </div>

          <div className="flex flex-wrap gap-x-4 gap-y-2 border-b border-border">
            {APPEARANCE_GROUP_ORDER.map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setTokenGroup(g)}
                className={`-mb-px border-b-2 pb-2 text-[11px] uppercase tracking-[0.15em] ${
                  tokenGroup === g
                    ? "border-foreground text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                {APPEARANCE_GROUP_LABELS[g]}
              </button>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {APPEARANCE_TOKEN_SCHEMA.filter((f) => f.group === tokenGroup).map((f) => {
              const raw = activeTokenMap[f.key] ?? "";
              const invalid = raw.trim() !== "" && !isValidTokenValue(f, raw);
              const ph = inheritedVal(f);
              return (
                <label key={f.key} className="space-y-1">
                  <span className="flex items-center justify-between text-xs">
                    <span className="font-medium">{f.label}</span>
                    <code className="text-[10px] text-muted-foreground">{f.key}</code>
                  </span>
                  {f.options ? (
                    <select
                      value={raw}
                      onChange={(e) => setTokenField(f, e.target.value)}
                      className="h-9 w-full border border-border bg-background px-2 text-xs"
                    >
                      <option value="">Inherited ({ph})</option>
                      {f.options.map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      placeholder={ph}
                      value={raw}
                      onChange={(e) => setTokenField(f, e.target.value)}
                      className={`h-9 w-full border bg-background px-2 text-xs ${
                        invalid ? "border-destructive" : "border-border"
                      }`}
                    />
                  )}
                  {invalid && (
                    <span className="block text-[10px] text-destructive">
                      {tokenKindHint(f)}
                    </span>
                  )}
                </label>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 8: HISTORY */}
      {tab === "history" && (
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">
            Last 10 saved appearance snapshots. Restore any snapshot in 1 click, then Save to publish.
          </p>
          {history.length === 0 ? (
            <div className="border border-border p-4 text-xs text-muted-foreground">
              No saved appearance snapshots recorded yet. Save a change to record the first snapshot.
            </div>
          ) : (
            <div className="divide-y divide-border border border-border">
              {history.map((snap) => (
                <div key={snap.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
                  <div>
                    <p className="font-medium">
                      {getAppearance(snap.theme).name} ({snap.surface})
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {new Date(snap.timestamp).toLocaleString()} · {snap.actor}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => restoreSnapshot(snap)}
                    className="inline-flex items-center gap-1.5 border border-border px-2.5 py-1 text-[10px] uppercase tracking-[0.15em] hover:border-foreground"
                  >
                    <RotateCcw size={11} /> Restore
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Multi-Surface Live Preview */}
      <AppearancePreview
        appearance={getAppearance(currentTheme)}
        override={override}
        storefrontConfig={storefrontCfg}
        scope={scope}
        colorMode={currentColorMode}
      />

      {/* Rendering preset (kept for storefront image/bundle loading) */}
      {scope === "storefront" && (
        <div className="space-y-2 border-t border-border pt-5">
          <p className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
            Rendering preset
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            {RENDERING_PRESETS.map((p) => {
              const active = (draft.site_preset ?? "modern") === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onChange({ site_preset: p.id })}
                  className={`border p-4 text-left transition-colors ${
                    active
                      ? "border-foreground bg-foreground text-background"
                      : "border-border bg-card hover:border-foreground"
                  }`}
                >
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="text-xs uppercase tracking-[0.15em]">{p.label}</span>
                    {active && <span className="text-[10px] uppercase tracking-[0.2em]">Active</span>}
                  </span>
                  <span
                    className={`mt-2 block text-[11px] ${active ? "text-background/80" : "text-muted-foreground"}`}
                  >
                    {p.description}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
