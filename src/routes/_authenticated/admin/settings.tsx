/**
 * Global site settings: brand, currency, layout preset, SEO defaults, coming-soon toggle.
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ChevronDown } from "lucide-react";

import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader } from "@/components/patterns/admin";

import { EnterpriseImagePicker } from "@/components/enterprise-image-picker";
import { appearancesForSurface, getAppearance } from "@/lib/appearance/registry";
import { AppearancePreview } from "@/components/admin/appearance-preview";
import { hasOverrides } from "@/lib/appearance/overrides";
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
import {
  contrastRatio,
  isSafeCssColor,
  sanitizeAppearanceOverride,
} from "@/lib/appearance/validate";
import type { AppearanceOverride } from "@/lib/settings";
import { DocumentsPanel } from "@/components/admin/settings/documents-panel";
import { MobileAdminPanel } from "@/components/admin/settings/mobile-admin-panel";
import { adminUpdateSetting } from "@/lib/settings.functions";
import { generateSiteSeo } from "@/lib/ai.functions";
import {
  DEFAULT_SETTINGS,
  settingsQueryOptions,
  type SiteSettings,
  type LayoutPreset,
  type ThemeMode,
  type AnnouncementStyle,
  type CookieCategoryKey,
  type CookieConsentSettings,
} from "@/lib/settings";

export const Route = createFileRoute("/_authenticated/admin/settings")({
  head: () => ({
    meta: [{ title: "Site Settings — ELENORM Admin" }, { name: "robots", content: "noindex" }],
  }),
  component: SettingsPage,
  errorComponent: ({ error, reset }) => (
    <AdminShell>
      <div className="mx-auto max-w-3xl px-6 py-10 text-sm">
        <p className="text-red-600">Failed to load Site Settings: {String(error)}</p>
        <button
          type="button"
          onClick={reset}
          className="mt-4 inline-flex items-center gap-2 border border-border px-3 py-2 text-xs uppercase tracking-widest hover:bg-neutral-50"
        >
          Retry
        </button>
      </div>
    </AdminShell>
  ),
  notFoundComponent: () => (
    <AdminShell>
      <div className="p-6 text-sm">Not found.</div>
    </AdminShell>
  ),
});

type TabId =
  | "brand"
  | "hero"
  | "featured"
  | "announcement"
  | "cookies"
  | "footer"
  | "socials"
  | "contact"
  | "delivery"
  | "shipping"
  | "returns"
  | "seo"
  | "appearance"
  | "store"
  | "catalog"
  | "analytics"
  | "loyalty"
  | "support"
  | "integrations"
  | "documents"
  | "admin_mobile"
  | "page_about"
  | "page_privacy"
  | "page_terms"
  | "page_shipping"
  | "page_size_guide";

type TabDef = { id: TabId; label: string; hint: string };
type TabGroup = { group: string; items: TabDef[] };

const GROUPS: TabGroup[] = [
  {
    group: "Business",
    items: [
      { id: "brand", label: "Brand", hint: "name tagline logo" },
      { id: "store", label: "Store & Invoicing", hint: "currency tax bin tin invoice legal" },
      {
        id: "documents",
        label: "Documents",
        hint: "invoice packing slip receipt label print pdf qr barcode numbering paper template",
      },
      { id: "contact", label: "Contact Info", hint: "email phone address hours map" },
      { id: "socials", label: "Social Links", hint: "facebook instagram tiktok youtube whatsapp" },
    ],
  },
  {
    group: "Storefront",
    items: [
      {
        id: "appearance",
        label: "Appearance",
        hint: "theme colours storefront admin rendering preset",
      },
      { id: "announcement", label: "Announcement Bar", hint: "marquee messages schedule" },
      { id: "hero", label: "Hero", hint: "headline cta banner" },
      { id: "featured", label: "Featured Section", hint: "eyebrow heading" },
      { id: "catalog", label: "Catalog & Grid", hint: "sort pagination stock badges" },
      { id: "footer", label: "Footer", hint: "about copyright tagline" },
      { id: "support", label: "Support Widget", hint: "chat greeting whatsapp response" },
      {
        id: "admin_mobile",
        label: "Mobile Admin",
        hint: "mobile phone admin experience cards bottom nav fab density",
      },
    ],
  },
  {
    group: "Commerce",
    items: [
      { id: "delivery", label: "Delivery & COD", hint: "fees free shipping threshold" },
      { id: "shipping", label: "Courier", hint: "pathao steadfast default" },
      { id: "returns", label: "Returns", hint: "window hours refund exchange" },
      { id: "loyalty", label: "Customer Tiers", hint: "vip frequent returning loyalty" },
    ],
  },
  {
    group: "Growth & Compliance",
    items: [
      { id: "seo", label: "SEO", hint: "title description og favicon verification" },
      { id: "analytics", label: "Analytics & Pixels", hint: "ga4 gtm meta tiktok clarity" },
      { id: "integrations", label: "Integrations", hint: "weather holiday disposable qr" },
      { id: "cookies", label: "Cookies & Privacy", hint: "consent gdpr banner" },
    ],
  },
  {
    group: "Legal pages",
    items: [
      { id: "page_about", label: "About Page", hint: "" },
      { id: "page_privacy", label: "Privacy Page", hint: "" },
      { id: "page_terms", label: "Terms Page", hint: "" },
      { id: "page_shipping", label: "Shipping Page", hint: "" },
      { id: "page_size_guide", label: "Size Guide", hint: "" },
    ],
  },
];

const ALL_TABS: TabDef[] = GROUPS.flatMap((g) => g.items);

/** Maps a tab to the site_settings key it persists, for dirty-state detection. */
const TAB_KEY: Record<TabId, string> = {
  brand: "brand",
  hero: "hero",
  featured: "featured_section",
  announcement: "announcement",
  cookies: "cookie_consent",
  footer: "footer",
  socials: "socials",
  contact: "contact",
  delivery: "delivery",
  shipping: "shipping",
  returns: "returns",
  seo: "seo",
  appearance: "layout",
  store: "store",
  catalog: "catalog",
  analytics: "analytics",
  loyalty: "loyalty",
  support: "support",
  integrations: "integrations",
  documents: "documents",
  admin_mobile: "admin_mobile",
  page_about: "page_about",
  page_privacy: "page_privacy",
  page_terms: "page_terms",
  page_shipping: "page_shipping",
  page_size_guide: "page_size_guide",
};

function SettingsPage() {
  const { data, isLoading } = useQuery(settingsQueryOptions);
  const qc = useQueryClient();
  const save = useServerFn(adminUpdateSetting);
  const genSiteSeo = useServerFn(generateSiteSeo);
  const [seoBusy, setSeoBusy] = useState(false);

  async function draftSiteSeo() {
    setSeoBusy(true);
    try {
      const r = await genSiteSeo({
        data: {
          brand_name: draft.brand?.name ?? "ELENORM",
          current_title: draft.seo.site_title ?? "",
          current_description: draft.seo.description ?? "",
          tagline: [draft.hero?.eyebrow, draft.hero?.heading, draft.hero?.subheading]
            .filter(Boolean)
            .join(" — "),
        },
      });
      set("seo", { ...draft.seo, site_title: r.site_title, description: r.description });
      toast.success("AI drafted SEO copy. Review and click Save.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "AI failed");
    } finally {
      setSeoBusy(false);
    }
  }
  const [tab, setTab] = useState<TabId>("brand");
  const [draft, setDraft] = useState<SiteSettings>(DEFAULT_SETTINGS);
  const [busy, setBusy] = useState(false);
  const [navQuery, setNavQuery] = useState("");

  useEffect(() => {
    if (data) setDraft(data);
  }, [data]);

  function set<K extends keyof SiteSettings>(k: K, v: SiteSettings[K]) {
    setDraft((d) => ({ ...d, [k]: v }));
  }

  /** A tab is dirty when its underlying settings key differs from the saved copy. */
  function isDirty(id: TabId): boolean {
    if (!data) return false;
    const key = TAB_KEY[id];
    if (!key) return false;
    return JSON.stringify((draft as any)[key]) !== JSON.stringify((data as any)[key]);
  }
  const dirtyTabs = ALL_TABS.filter((t) => isDirty(t.id));

  async function persist(key: keyof SiteSettings | string) {
    setBusy(true);
    try {
      await save({ data: { key: String(key), value: (draft as any)[key] } });
      await qc.invalidateQueries({ queryKey: ["site-settings"] });
      toast.success("Saved");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    } finally {
      setBusy(false);
    }
  }

  const q = navQuery.trim().toLowerCase();
  const groups = GROUPS.map((g) => ({
    ...g,
    items: q
      ? g.items.filter(
          (i) => i.label.toLowerCase().includes(q) || (i.hint ?? "").toLowerCase().includes(q),
        )
      : g.items,
  })).filter((g) => g.items.length > 0);

  const active = ALL_TABS.find((t) => t.id === tab);

  return (
    <AdminShell>
      <AdminPageHeader
        className="mb-6"
        eyebrow="Configuration"
        title="Site Settings"
        description="Edit anything on your storefront — brand, commerce rules, analytics tags, contact info, delivery fees, legal pages — without touching code."
        actions={
          dirtyTabs.length > 0 ? (
            <span className="inline-flex items-center gap-2 border border-amber-500/60 bg-amber-50 px-3 py-1.5 text-[10px] uppercase tracking-[0.2em] text-amber-800">
              {dirtyTabs.length} unsaved section{dirtyTabs.length > 1 ? "s" : ""}
            </span>
          ) : undefined
        }
      />

      <div className="grid gap-6 lg:gap-8 lg:grid-cols-[240px_minmax(0,1fr)]">
        {/* Mobile Category Dropdown Selector */}
        <div className="block lg:hidden">
          <label
            htmlFor="mobile-settings-tab"
            className="block text-[10px] uppercase tracking-[0.2em] text-muted-foreground mb-1.5 font-medium"
          >
            Settings Category
          </label>
          <div className="relative">
            <select
              id="mobile-settings-tab"
              value={tab}
              onChange={(e) => setTab(e.target.value as TabId)}
              className="w-full border border-border bg-white px-3.5 py-2.5 text-xs uppercase tracking-[0.12em] font-medium appearance-none focus:border-foreground focus:outline-none"
            >
              {GROUPS.map((g) => (
                <optgroup key={g.group} label={g.group}>
                  {g.items.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label} {isDirty(t.id) ? "● (Unsaved)" : ""}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-3 text-muted-foreground">
              <ChevronDown size={14} />
            </div>
          </div>
        </div>

        {/* Desktop Categorized Navigation Aside */}
        <aside className="hidden lg:block lg:sticky lg:top-4 lg:self-start">
          <input
            value={navQuery}
            onChange={(e) => setNavQuery(e.target.value)}
            placeholder="Search settings…"
            aria-label="Search settings"
            className="w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none"
          />
          <nav className="mt-4 max-h-[70vh] space-y-4 overflow-y-auto pr-1">
            {groups.map((g) => (
              <div key={g.group}>
                <p className="px-1 pb-1 text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
                  {g.group}
                </p>
                <div className="space-y-0.5">
                  {g.items.map((t) => (
                    <button
                      key={t.id}
                      onClick={() => setTab(t.id)}
                      aria-current={tab === t.id ? "page" : undefined}
                      className={`flex w-full items-center justify-between gap-2 border-l-2 px-3 py-2 text-left text-xs tracking-wide transition-colors ${
                        tab === t.id
                          ? "border-foreground bg-muted/50 font-medium"
                          : "border-transparent text-muted-foreground hover:border-border hover:text-foreground"
                      }`}
                    >
                      <span className="truncate">{t.label}</span>
                      {isDirty(t.id) && (
                        <span
                          title="Unsaved changes"
                          className="h-1.5 w-1.5 flex-shrink-0 rounded-full bg-amber-500"
                        />
                      )}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            {groups.length === 0 && (
              <p className="px-1 text-xs text-muted-foreground">No settings match “{navQuery}”.</p>
            )}
          </nav>
        </aside>

        <div>
          {active && (
            <h2 className="mb-4 text-sm uppercase tracking-[0.2em]">
              {active.label}
              {isDirty(active.id) && (
                <span className="ml-2 text-[10px] normal-case tracking-normal text-amber-700">
                  unsaved
                </span>
              )}
            </h2>
          )}
          {isLoading ? (
            <p className="mt-8 text-sm text-muted-foreground">Loading…</p>
          ) : (
            <div className={`mt-8 space-y-5 ${tab === "documents" ? "max-w-6xl" : "max-w-3xl"}`}>
              {tab === "brand" && (
                <Section onSave={() => persist("brand")} busy={busy}>
                  <Text
                    label="Brand name"
                    value={draft.brand.name}
                    onChange={(v) => set("brand", { ...draft.brand, name: v })}
                  />
                  <Text
                    label="Logo text (header/footer)"
                    value={draft.brand.logo_text}
                    onChange={(v) => set("brand", { ...draft.brand, logo_text: v })}
                  />
                  <Text
                    label="Tagline"
                    value={draft.brand.tagline}
                    onChange={(v) => set("brand", { ...draft.brand, tagline: v })}
                  />
                </Section>
              )}

              {tab === "appearance" && (
                <Section onSave={() => persist("layout")} busy={busy}>
                  <ThemeStudio
                    draft={draft.layout}
                    onChange={(patch) => set("layout", { ...draft.layout, ...patch })}
                  />
                </Section>
              )}

              {tab === "announcement" && (
                <Section onSave={() => persist("announcement")} busy={busy}>
                  <Check
                    label="Show announcement bar"
                    value={draft.announcement.enabled}
                    onChange={(v) => set("announcement", { ...draft.announcement, enabled: v })}
                  />
                  <div className="grid gap-3 md:grid-cols-3">
                    <label className="block">
                      <span className="text-xs uppercase tracking-[0.15em]">Animation type</span>
                      <select
                        value={draft.announcement.style ?? "marquee"}
                        onChange={(e) =>
                          set("announcement", {
                            ...draft.announcement,
                            style: e.target.value as AnnouncementStyle,
                          })
                        }
                        className="mt-2 w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none"
                      >
                        <option value="marquee">Continuous marquee</option>
                        <option value="static">Static centred</option>
                        <option value="fade">Fade between messages</option>
                      </select>
                    </label>
                    <Num
                      label="Rotation interval (seconds)"
                      value={draft.announcement.rotate_seconds ?? 5}
                      onChange={(v) =>
                        set("announcement", {
                          ...draft.announcement,
                          rotate_seconds: Math.max(2, Math.min(60, v)),
                        })
                      }
                    />
                    <Num
                      label="Marquee speed (px/sec)"
                      value={draft.announcement.speed_pps ?? 60}
                      onChange={(v) =>
                        set("announcement", {
                          ...draft.announcement,
                          speed_pps: Math.max(20, Math.min(240, v)),
                        })
                      }
                    />
                  </div>
                  <div className="grid gap-3 md:grid-cols-2">
                    <Check
                      label="Pause on hover / touch"
                      value={draft.announcement.pause_on_hover !== false}
                      onChange={(v) =>
                        set("announcement", { ...draft.announcement, pause_on_hover: v })
                      }
                    />
                    <Check
                      label="Show close button"
                      value={draft.announcement.dismissible !== false}
                      onChange={(v) =>
                        set("announcement", { ...draft.announcement, dismissible: v })
                      }
                    />
                  </div>
                  <div className="grid gap-3 md:grid-cols-3">
                    <label className="block">
                      <span className="text-xs uppercase tracking-[0.15em]">Background colour</span>
                      <input
                        type="text"
                        placeholder="theme default"
                        value={draft.announcement.background_color ?? ""}
                        onChange={(e) =>
                          set("announcement", {
                            ...draft.announcement,
                            background_color: e.target.value,
                          })
                        }
                        className="mt-2 w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none"
                      />
                    </label>
                    <label className="block">
                      <span className="text-xs uppercase tracking-[0.15em]">Text colour</span>
                      <input
                        type="text"
                        placeholder="theme default"
                        value={draft.announcement.text_color ?? ""}
                        onChange={(e) =>
                          set("announcement", { ...draft.announcement, text_color: e.target.value })
                        }
                        className="mt-2 w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none"
                      />
                    </label>
                    <label className="block">
                      <span className="text-xs uppercase tracking-[0.15em]">
                        Icon (emoji / short glyph)
                      </span>
                      <input
                        type="text"
                        maxLength={4}
                        value={draft.announcement.icon ?? ""}
                        onChange={(e) =>
                          set("announcement", { ...draft.announcement, icon: e.target.value })
                        }
                        className="mt-2 w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none"
                      />
                    </label>
                  </div>
                  <div className="grid gap-3 md:grid-cols-2">
                    <label className="block">
                      <span className="text-xs uppercase tracking-[0.15em]">
                        Schedule start (optional)
                      </span>
                      <input
                        type="datetime-local"
                        value={toLocal(draft.announcement.starts_at)}
                        onChange={(e) =>
                          set("announcement", {
                            ...draft.announcement,
                            starts_at: fromLocal(e.target.value),
                          })
                        }
                        className="mt-2 w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none"
                      />
                    </label>
                    <label className="block">
                      <span className="text-xs uppercase tracking-[0.15em]">
                        Schedule end (optional)
                      </span>
                      <input
                        type="datetime-local"
                        value={toLocal(draft.announcement.ends_at)}
                        onChange={(e) =>
                          set("announcement", {
                            ...draft.announcement,
                            ends_at: fromLocal(e.target.value),
                          })
                        }
                        className="mt-2 w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none"
                      />
                    </label>
                  </div>

                  <div className="mt-4 border-t border-border pt-4">
                    <p className="text-xs uppercase tracking-[0.15em]">Messages</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Add one or more messages. Multiple messages auto-rotate at the interval above.
                    </p>
                    <div className="mt-3 space-y-3">
                      {(draft.announcement.messages ?? []).map((m, i) => (
                        <div key={i} className="border border-border bg-white p-3">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                              Message {i + 1}
                            </span>
                            <div className="flex gap-1">
                              <button
                                type="button"
                                disabled={i === 0}
                                onClick={() => moveMsg(draft, set, i, -1)}
                                className="border border-border px-2 py-0.5 text-[10px] uppercase tracking-[0.15em] disabled:opacity-30"
                              >
                                Up
                              </button>
                              <button
                                type="button"
                                disabled={i === (draft.announcement.messages ?? []).length - 1}
                                onClick={() => moveMsg(draft, set, i, 1)}
                                className="border border-border px-2 py-0.5 text-[10px] uppercase tracking-[0.15em] disabled:opacity-30"
                              >
                                Down
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const next = [...(draft.announcement.messages ?? [])];
                                  next.splice(i, 1);
                                  set("announcement", { ...draft.announcement, messages: next });
                                }}
                                className="border border-border px-2 py-0.5 text-[10px] uppercase tracking-[0.15em] text-red-700"
                              >
                                Remove
                              </button>
                            </div>
                          </div>
                          <input
                            value={m.text}
                            onChange={(e) => updateMsg(draft, set, i, { text: e.target.value })}
                            placeholder="Free shipping over ৳2500"
                            className="mt-2 w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none"
                          />
                          <div className="mt-2 grid gap-2 md:grid-cols-2">
                            <input
                              value={m.link_url ?? ""}
                              onChange={(e) =>
                                updateMsg(draft, set, i, { link_url: e.target.value })
                              }
                              placeholder="Link URL (optional)"
                              className="w-full border border-border bg-white px-3 py-2 text-xs focus:border-foreground focus:outline-none"
                            />
                            <input
                              value={m.link_label ?? ""}
                              onChange={(e) =>
                                updateMsg(draft, set, i, { link_label: e.target.value })
                              }
                              placeholder="Link label (default: Learn more)"
                              className="w-full border border-border bg-white px-3 py-2 text-xs focus:border-foreground focus:outline-none"
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        set("announcement", {
                          ...draft.announcement,
                          messages: [
                            ...(draft.announcement.messages ?? []),
                            { text: "", link_url: "", link_label: "" },
                          ],
                        })
                      }
                      className="mt-3 border border-border px-3 py-2 text-xs uppercase tracking-[0.15em] hover:bg-muted"
                    >
                      + Add message
                    </button>
                  </div>
                </Section>
              )}

              {tab === "cookies" && (
                <CookieConsentEditor
                  value={draft.cookie_consent ?? DEFAULT_SETTINGS.cookie_consent!}
                  onChange={(v) => set("cookie_consent", v)}
                  onSave={() => persist("cookie_consent")}
                  busy={busy}
                />
              )}

              {tab === "hero" && (
                <Section onSave={() => persist("hero")} busy={busy}>
                  <Text
                    label="Eyebrow (small label)"
                    value={draft.hero.eyebrow}
                    onChange={(v) => set("hero", { ...draft.hero, eyebrow: v })}
                  />
                  <Text
                    label="Heading"
                    value={draft.hero.heading}
                    onChange={(v) => set("hero", { ...draft.hero, heading: v })}
                  />
                  <TextArea
                    label="Subheading"
                    value={draft.hero.subheading}
                    onChange={(v) => set("hero", { ...draft.hero, subheading: v })}
                  />
                  <Grid2>
                    <Text
                      label="Primary button label"
                      value={draft.hero.cta_label}
                      onChange={(v) => set("hero", { ...draft.hero, cta_label: v })}
                    />
                    <Text
                      label="Primary button link"
                      value={draft.hero.cta_href}
                      onChange={(v) => set("hero", { ...draft.hero, cta_href: v })}
                    />
                    <Text
                      label="Secondary button label"
                      value={draft.hero.secondary_label}
                      onChange={(v) => set("hero", { ...draft.hero, secondary_label: v })}
                    />
                    <Text
                      label="Secondary button link"
                      value={draft.hero.secondary_href}
                      onChange={(v) => set("hero", { ...draft.hero, secondary_href: v })}
                    />
                  </Grid2>
                  <EnterpriseImagePicker
                    label="Hero image (leave blank to use first featured product)"
                    value={draft.hero.image_url ?? ""}
                    onChange={(v) => set("hero", { ...draft.hero, image_url: v })}
                    area="settings"
                    keyPrefix="settings/hero"
                    aspect="banner"
                  />
                </Section>
              )}

              {tab === "featured" && (
                <Section onSave={() => persist("featured_section")} busy={busy}>
                  <Text
                    label="Eyebrow"
                    value={draft.featured_section.eyebrow}
                    onChange={(v) =>
                      set("featured_section", { ...draft.featured_section, eyebrow: v })
                    }
                  />
                  <Text
                    label="Heading"
                    value={draft.featured_section.heading}
                    onChange={(v) =>
                      set("featured_section", { ...draft.featured_section, heading: v })
                    }
                  />
                </Section>
              )}

              {tab === "footer" && (
                <Section onSave={() => persist("footer")} busy={busy}>
                  <TextArea
                    label="Footer about text"
                    value={draft.footer.about}
                    onChange={(v) => set("footer", { ...draft.footer, about: v })}
                  />
                  <Text
                    label="Copyright line"
                    value={draft.footer.copyright}
                    onChange={(v) => set("footer", { ...draft.footer, copyright: v })}
                  />
                  <Text
                    label="Right-side tagline"
                    value={draft.footer.tagline}
                    onChange={(v) => set("footer", { ...draft.footer, tagline: v })}
                  />
                </Section>
              )}

              {tab === "socials" && (
                <Section onSave={() => persist("socials")} busy={busy}>
                  <Text
                    label="Facebook URL"
                    value={draft.socials.facebook}
                    onChange={(v) => set("socials", { ...draft.socials, facebook: v })}
                  />
                  <Text
                    label="Instagram URL"
                    value={draft.socials.instagram}
                    onChange={(v) => set("socials", { ...draft.socials, instagram: v })}
                  />
                  <Text
                    label="YouTube URL"
                    value={draft.socials.youtube}
                    onChange={(v) => set("socials", { ...draft.socials, youtube: v })}
                  />
                  <Text
                    label="TikTok URL"
                    value={draft.socials.tiktok}
                    onChange={(v) => set("socials", { ...draft.socials, tiktok: v })}
                  />
                  <Text
                    label="WhatsApp number"
                    value={draft.socials.whatsapp}
                    onChange={(v) => set("socials", { ...draft.socials, whatsapp: v })}
                  />
                </Section>
              )}

              {tab === "contact" && (
                <Section onSave={() => persist("contact")} busy={busy}>
                  <Text
                    label="Email"
                    value={draft.contact.email}
                    onChange={(v) => set("contact", { ...draft.contact, email: v })}
                  />
                  <Text
                    label="Phone"
                    value={draft.contact.phone}
                    onChange={(v) => set("contact", { ...draft.contact, phone: v })}
                  />
                  <Text
                    label="WhatsApp"
                    value={draft.contact.whatsapp}
                    onChange={(v) => set("contact", { ...draft.contact, whatsapp: v })}
                  />
                  <TextArea
                    label="Address"
                    value={draft.contact.address}
                    onChange={(v) => set("contact", { ...draft.contact, address: v })}
                  />
                  <Text
                    label="Customer support hours"
                    value={draft.contact.hours}
                    onChange={(v) => set("contact", { ...draft.contact, hours: v })}
                  />
                  <Text
                    label="Google Maps embed URL (optional)"
                    value={draft.contact.map_embed_url}
                    onChange={(v) => set("contact", { ...draft.contact, map_embed_url: v })}
                  />
                </Section>
              )}

              {tab === "delivery" && (
                <Section onSave={() => persist("delivery")} busy={busy}>
                  <Grid2>
                    <Num
                      label="Dhaka delivery fee (৳)"
                      value={draft.delivery.dhaka_fee}
                      onChange={(v) => set("delivery", { ...draft.delivery, dhaka_fee: v })}
                    />
                    <Num
                      label="Outside Dhaka fee (৳)"
                      value={draft.delivery.outside_fee}
                      onChange={(v) => set("delivery", { ...draft.delivery, outside_fee: v })}
                    />
                    <Num
                      label="Free shipping above subtotal (৳; 0 = off)"
                      value={draft.delivery.free_shipping_threshold}
                      onChange={(v) =>
                        set("delivery", { ...draft.delivery, free_shipping_threshold: v })
                      }
                    />
                  </Grid2>
                  <TextArea
                    label="COD note shown at checkout"
                    value={draft.delivery.cod_note}
                    onChange={(v) => set("delivery", { ...draft.delivery, cod_note: v })}
                  />
                </Section>
              )}

              {tab === "shipping" && (
                <Section onSave={() => persist("shipping" as any)} busy={busy}>
                  <div>
                    <span className="text-xs uppercase tracking-[0.15em]">Default courier</span>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Which courier is pre-selected on the order dispatch panel. You can still
                      switch on a per-order basis.
                    </p>
                    <div className="mt-2 flex gap-2">
                      {(["pathao", "steadfast"] as const).map((v) => {
                        const active = ((draft as any).shipping?.default_courier ?? "pathao") === v;
                        return (
                          <button
                            key={v}
                            type="button"
                            onClick={() => set("shipping" as any, { default_courier: v } as any)}
                            className={`px-4 py-2 text-xs uppercase tracking-[0.15em] border ${active ? "border-foreground bg-foreground text-background" : "border-border hover:border-foreground"}`}
                          >
                            {v}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Steadfast credentials are provisioned. Pathao is the default until you flip this
                    switch.
                  </p>
                </Section>
              )}

              {tab === "returns" && (
                <Section onSave={() => persist("returns")} busy={busy}>
                  <Num
                    label="Return window (hours from order creation)"
                    value={draft.returns?.window_hours ?? 24}
                    onChange={(v) => set("returns", { window_hours: Math.max(0, v | 0) })}
                  />
                  <p className="text-xs text-muted-foreground">
                    Customers can submit a return, exchange, or refund request within this many
                    hours of their order being placed (and only after it's marked delivered).
                    Per-product "final sale" flags still override this window.
                  </p>
                </Section>
              )}

              {tab === "seo" && (
                <Section onSave={() => persist("seo")} busy={busy}>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={draftSiteSeo}
                      disabled={seoBusy}
                      className="text-xs px-3 py-1.5 border border-border hover:bg-muted disabled:opacity-50"
                    >
                      {seoBusy ? "Drafting…" : "✨ AI Suggest (title + description)"}
                    </button>
                  </div>
                  <Text
                    label={`Default site title (${(draft.seo.site_title ?? "").length}/60)`}
                    value={draft.seo.site_title}
                    onChange={(v) => set("seo", { ...draft.seo, site_title: v })}
                  />
                  <TextArea
                    label={`Default description (${(draft.seo.description ?? "").length}/155)`}
                    value={draft.seo.description}
                    onChange={(v) => set("seo", { ...draft.seo, description: v })}
                  />
                  <EnterpriseImagePicker
                    label="OG image (1200×630)"
                    value={draft.seo.og_image_url ?? ""}
                    onChange={(v) => set("seo", { ...draft.seo, og_image_url: v })}
                    area="settings"
                    keyPrefix="settings/seo"
                    aspect="banner"
                  />
                  <EnterpriseImagePicker
                    label="Favicon"
                    value={draft.seo.favicon_url ?? ""}
                    onChange={(v) => set("seo", { ...draft.seo, favicon_url: v })}
                    area="settings"
                    keyPrefix="settings/favicon"
                    aspect="square"
                  />
                  <Text
                    label="Google Search Console verification code (paste the content= value)"
                    value={draft.seo.google_verification}
                    onChange={(v) => set("seo", { ...draft.seo, google_verification: v })}
                  />
                  <Text
                    label="Bing Webmaster verification code"
                    value={draft.seo.bing_verification}
                    onChange={(v) => set("seo", { ...draft.seo, bing_verification: v })}
                  />
                  <p className="text-xs text-muted-foreground">
                    AI drafts populate the fields above but do not auto-save — click Save changes to
                    persist.
                  </p>
                </Section>
              )}

              {(tab === "page_about" ||
                tab === "page_privacy" ||
                tab === "page_terms" ||
                tab === "page_shipping" ||
                tab === "page_size_guide") && (
                <Section onSave={() => persist(tab)} busy={busy}>
                  <Text
                    label="Page title"
                    value={(draft[tab] as any).title}
                    onChange={(v) => set(tab as any, { ...(draft[tab] as any), title: v })}
                  />
                  <TextArea
                    label="Page body (plain text, line breaks preserved)"
                    rows={16}
                    value={(draft[tab] as any).body}
                    onChange={(v) => set(tab as any, { ...(draft[tab] as any), body: v })}
                  />
                </Section>
              )}

              {tab === "store" && (
                <Section onSave={() => persist("store")} busy={busy}>
                  <p className="text-xs text-muted-foreground">
                    Used on invoices, receipts and price formatting across the storefront and admin.
                  </p>
                  <Grid2>
                    <Text
                      label="Legal business name"
                      value={draft.store.business_legal_name}
                      onChange={(v) => set("store", { ...draft.store, business_legal_name: v })}
                    />
                    <Text
                      label="Business phone"
                      value={draft.store.business_phone}
                      onChange={(v) => set("store", { ...draft.store, business_phone: v })}
                    />
                  </Grid2>
                  <TextArea
                    label="Business address (invoice header)"
                    rows={3}
                    value={draft.store.business_address}
                    onChange={(v) => set("store", { ...draft.store, business_address: v })}
                  />
                  <Grid2>
                    <Text
                      label="BIN"
                      value={draft.store.bin}
                      onChange={(v) => set("store", { ...draft.store, bin: v })}
                    />
                    <Text
                      label="TIN"
                      value={draft.store.tin}
                      onChange={(v) => set("store", { ...draft.store, tin: v })}
                    />
                    <Text
                      label="Currency code"
                      value={draft.store.currency}
                      placeholder="BDT"
                      onChange={(v) => set("store", { ...draft.store, currency: v.toUpperCase() })}
                    />
                    <Text
                      label="Currency symbol"
                      value={draft.store.currency_symbol}
                      placeholder="৳"
                      onChange={(v) => set("store", { ...draft.store, currency_symbol: v })}
                    />
                    <Text
                      label="Invoice number prefix"
                      value={draft.store.invoice_prefix}
                      placeholder="INV-"
                      onChange={(v) => set("store", { ...draft.store, invoice_prefix: v })}
                    />
                    <Num
                      label="Tax rate (%)"
                      value={draft.store.tax_rate}
                      onChange={(v) => set("store", { ...draft.store, tax_rate: v })}
                    />
                    <Num
                      label="Minimum order value (৳, 0 = none)"
                      value={draft.store.min_order_bdt}
                      onChange={(v) => set("store", { ...draft.store, min_order_bdt: v })}
                    />
                    <Num
                      label="Max quantity per item"
                      value={draft.store.max_qty_per_item}
                      onChange={(v) => set("store", { ...draft.store, max_qty_per_item: v })}
                    />
                    <Num
                      label="Low stock alert threshold"
                      value={draft.store.low_stock_threshold}
                      onChange={(v) => set("store", { ...draft.store, low_stock_threshold: v })}
                    />
                  </Grid2>
                </Section>
              )}

              {tab === "catalog" && (
                <Section onSave={() => persist("catalog")} busy={busy}>
                  <p className="text-xs text-muted-foreground">
                    Controls how the shop grid behaves for customers.
                  </p>
                  <Grid2>
                    <Num
                      label="Products per page"
                      value={draft.catalog.products_per_page}
                      onChange={(v) =>
                        set("catalog", {
                          ...draft.catalog,
                          products_per_page: Math.min(96, Math.max(4, v)),
                        })
                      }
                    />
                    <label className="block">
                      <span className="text-xs uppercase tracking-[0.15em]">Default sort</span>
                      <select
                        value={draft.catalog.default_sort}
                        onChange={(e) =>
                          set("catalog", { ...draft.catalog, default_sort: e.target.value as any })
                        }
                        className="mt-2 w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none"
                      >
                        <option value="featured">Featured</option>
                        <option value="newest">Newest</option>
                        <option value="price-asc">Price: low to high</option>
                        <option value="price-desc">Price: high to low</option>
                      </select>
                    </label>
                    <Num
                      label="“New” badge window (days)"
                      value={draft.catalog.new_badge_days}
                      onChange={(v) => set("catalog", { ...draft.catalog, new_badge_days: v })}
                    />
                  </Grid2>
                  <Check
                    label="Hide out-of-stock products from the shop grid"
                    value={draft.catalog.hide_out_of_stock}
                    onChange={(v) => set("catalog", { ...draft.catalog, hide_out_of_stock: v })}
                  />
                  <Check
                    label="Show review stars on product cards"
                    value={draft.catalog.show_review_stars}
                    onChange={(v) => set("catalog", { ...draft.catalog, show_review_stars: v })}
                  />
                </Section>
              )}

              {tab === "analytics" && (
                <Section onSave={() => persist("analytics")} busy={busy}>
                  <p className="text-xs text-muted-foreground">
                    While the cookie banner is active, tags load only after a visitor accepts the
                    analytics category. If the banner (or its analytics category) is switched off,
                    tags load for every visitor. Leave a field blank to disable that provider.
                  </p>

                  <Grid2>
                    <Text
                      label="GA4 measurement ID"
                      placeholder="G-XXXXXXXXXX"
                      value={draft.analytics.ga4_measurement_id}
                      onChange={(v) =>
                        set("analytics", { ...draft.analytics, ga4_measurement_id: v.trim() })
                      }
                    />
                    <Text
                      label="Google Tag Manager ID"
                      placeholder="GTM-XXXXXXX"
                      value={draft.analytics.gtm_id}
                      onChange={(v) => set("analytics", { ...draft.analytics, gtm_id: v.trim() })}
                    />
                    <Text
                      label="Meta Pixel ID"
                      value={draft.analytics.meta_pixel_id}
                      onChange={(v) =>
                        set("analytics", { ...draft.analytics, meta_pixel_id: v.trim() })
                      }
                    />
                    <Text
                      label="TikTok Pixel ID"
                      value={draft.analytics.tiktok_pixel_id}
                      onChange={(v) =>
                        set("analytics", { ...draft.analytics, tiktok_pixel_id: v.trim() })
                      }
                    />
                    <Text
                      label="Microsoft Clarity ID"
                      value={draft.analytics.clarity_id}
                      onChange={(v) =>
                        set("analytics", { ...draft.analytics, clarity_id: v.trim() })
                      }
                    />
                    <Text
                      label="Meta domain verification token"
                      placeholder="e.g. a1b2c3d4e5f6g7h8i9"
                      value={draft.analytics.meta_domain_verification}
                      onChange={(v) =>
                        set("analytics", { ...draft.analytics, meta_domain_verification: v.trim() })
                      }
                    />
                  </Grid2>
                  <p className="text-xs text-muted-foreground">
                    Meta Business Suite → Brand Safety → Domains gives you a verification string.
                    Paste only the token (not the whole meta tag); it is rendered server-side on
                    every storefront page so Meta can claim the domain and link it to the pixel.
                  </p>
                </Section>
              )}

              {tab === "loyalty" && (
                <Section onSave={() => persist("loyalty")} busy={busy}>
                  <p className="text-xs text-muted-foreground">
                    Thresholds used to label customers in the CRM. A customer earns the highest tier
                    they qualify for.
                  </p>
                  <Grid2>
                    <Num
                      label="Returning — minimum orders"
                      value={draft.loyalty.returning_min}
                      onChange={(v) => set("loyalty", { ...draft.loyalty, returning_min: v })}
                    />
                    <Num
                      label="Frequent — minimum orders"
                      value={draft.loyalty.frequent_min}
                      onChange={(v) => set("loyalty", { ...draft.loyalty, frequent_min: v })}
                    />
                    <Num
                      label="VIP — minimum orders"
                      value={draft.loyalty.vip_min_orders}
                      onChange={(v) => set("loyalty", { ...draft.loyalty, vip_min_orders: v })}
                    />
                    <Num
                      label="VIP — minimum lifetime spend (৳)"
                      value={draft.loyalty.vip_min_spend_bdt}
                      onChange={(v) => set("loyalty", { ...draft.loyalty, vip_min_spend_bdt: v })}
                    />
                  </Grid2>
                </Section>
              )}

              {tab === "support" && (
                <Section onSave={() => persist("support")} busy={busy}>
                  <Check
                    label="Show the customer support widget on the storefront"
                    value={draft.support.enabled}
                    onChange={(v) => set("support", { ...draft.support, enabled: v })}
                  />
                  <Grid2>
                    <Text
                      label="Widget headline"
                      value={draft.support.headline}
                      onChange={(v) => set("support", { ...draft.support, headline: v })}
                    />
                    <Text
                      label="Response time note"
                      value={draft.support.response_time}
                      onChange={(v) => set("support", { ...draft.support, response_time: v })}
                    />
                  </Grid2>
                  <TextArea
                    label="Intro message"
                    rows={3}
                    value={draft.support.intro}
                    onChange={(v) => set("support", { ...draft.support, intro: v })}
                  />
                  <Check
                    label="Offer WhatsApp hand-off (uses the contact WhatsApp number)"
                    value={draft.support.whatsapp_enabled}
                    onChange={(v) => set("support", { ...draft.support, whatsapp_enabled: v })}
                  />
                </Section>
              )}

              {tab === "integrations" && (
                <Section onSave={() => persist("integrations")} busy={busy}>
                  <p className="text-xs text-muted-foreground">
                    Optional enhancements powered by free public APIs. Turning one off disables it
                    everywhere immediately — no code change required.
                  </p>
                  <Check
                    label="Holiday-aware delivery estimates"
                    hint="Checkout ETA skips Fridays and Bangladesh public holidays (date.nager.at)."
                    value={draft.integrations.holiday_eta}
                    onChange={(v) => set("integrations", { ...draft.integrations, holiday_eta: v })}
                  />
                  <Check
                    label="Weather advisory on orders"
                    hint="Shows a rain/heat delivery warning on the courier dispatch panel (Open-Meteo)."
                    value={draft.integrations.weather_advisory}
                    onChange={(v) =>
                      set("integrations", { ...draft.integrations, weather_advisory: v })
                    }
                  />
                  <Check
                    label="Block disposable email addresses"
                    hint="Rejects throwaway inboxes at order placement."
                    value={draft.integrations.block_disposable_email}
                    onChange={(v) =>
                      set("integrations", { ...draft.integrations, block_disposable_email: v })
                    }
                  />
                  <Check
                    label="Live courier shipping cost lookup"
                    hint="Fetches the real courier price at checkout instead of the flat delivery fee."
                    value={draft.integrations.live_shipping_cost}
                    onChange={(v) =>
                      set("integrations", { ...draft.integrations, live_shipping_cost: v })
                    }
                  />
                  <Check
                    label="Invoice tracking QR code"
                    hint="Prints a scannable QR on invoices linking to the public order-tracking page."
                    value={draft.integrations.qr_codes !== false}
                    onChange={(v) => set("integrations", { ...draft.integrations, qr_codes: v })}
                  />
                </Section>
              )}

              {tab === "admin_mobile" && (
                <MobileAdminPanel
                  value={draft.admin_mobile}
                  onChange={(v) => set("admin_mobile", v)}
                  onSave={() => persist("admin_mobile")}
                  busy={busy}
                />
              )}

              {tab === "documents" && (
                <DocumentsPanel
                  value={draft.documents}
                  onChange={(v) => set("documents", v)}
                  siteSettings={draft}
                  onSave={() => persist("documents")}
                  busy={busy}
                />
              )}
            </div>
          )}
        </div>
      </div>
    </AdminShell>
  );
}

function Section({
  children,
  onSave,
  busy,
}: {
  children: React.ReactNode;
  onSave: () => void;
  busy: boolean;
}) {
  return (
    <div className="space-y-5">
      {children}
      <div className="flex justify-end pt-2">
        <button onClick={onSave} disabled={busy} className="btn-elenorm disabled:opacity-50">
          {busy ? "Saving…" : "Save changes"}
        </button>
      </div>
    </div>
  );
}
function Grid2({ children }: { children: React.ReactNode }) {
  return <div className="grid gap-4 md:grid-cols-2">{children}</div>;
}
function Text({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <label className="block">
      <span className="text-xs uppercase tracking-[0.15em]">{label}</span>
      <input
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="mt-2 w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none"
      />
    </label>
  );
}
function TextArea({
  label,
  value,
  onChange,
  rows = 4,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  rows?: number;
}) {
  return (
    <label className="block">
      <span className="text-xs uppercase tracking-[0.15em]">{label}</span>
      <textarea
        value={value ?? ""}
        rows={rows}
        onChange={(e) => onChange(e.target.value)}
        className="mt-2 w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none"
      />
    </label>
  );
}
function Num({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="block">
      <span className="text-xs uppercase tracking-[0.15em]">{label}</span>
      <input
        type="number"
        min={0}
        value={value ?? 0}
        onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))}
        className="mt-2 w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none"
      />
    </label>
  );
}
function Check({
  label,
  value,
  onChange,
  hint,
}: {
  label: string;
  value: boolean;
  onChange: (v: boolean) => void;
  hint?: string;
}) {
  return (
    <label className="flex items-start gap-2 text-sm">
      <input
        type="checkbox"
        className="mt-1"
        checked={!!value}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>
        {label}
        {hint && <span className="mt-0.5 block text-xs text-muted-foreground">{hint}</span>}
      </span>
    </label>
  );
}

const PRESETS: { id: LayoutPreset; label: string; description: string }[] = [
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

function toLocal(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function fromLocal(v: string): string | null {
  if (!v) return null;
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d.toISOString();
}
function updateMsg(
  draft: SiteSettings,
  set: <K extends keyof SiteSettings>(k: K, v: SiteSettings[K]) => void,
  i: number,
  patch: Partial<{ text: string; link_url: string; link_label: string }>,
) {
  const next = [...(draft.announcement.messages ?? [])];
  next[i] = { ...next[i], ...patch };
  set("announcement", { ...draft.announcement, messages: next });
}
function moveMsg(
  draft: SiteSettings,
  set: <K extends keyof SiteSettings>(k: K, v: SiteSettings[K]) => void,
  i: number,
  dir: -1 | 1,
) {
  const next = [...(draft.announcement.messages ?? [])];
  const j = i + dir;
  if (j < 0 || j >= next.length) return;
  [next[i], next[j]] = [next[j], next[i]];
  set("announcement", { ...draft.announcement, messages: next });
}

// ---------------- Appearance ----------------
// The theme catalogue now comes from the appearance registry
// (`src/lib/appearance/registry.ts`) so every preset added in a later phase
// shows up here automatically with its name, description, philosophy,
// recommended industries and preview swatches — no edit to this file needed.

/**
 * Customisation layer for the selected appearance. Every control is optional —
 * "Preset default" leaves the preset's own token untouched — so an admin can
 * nudge one dimension (say, corner style) without forking a whole theme.
 * Values persist to `layout.appearance_overrides` / `admin_appearance_overrides`
 * and are applied at runtime by the appearance engine.
 */
function AppearanceCustomizer({
  value,
  onChange,
  presetTokens,
}: {
  value: AppearanceOverride;
  onChange: (patch: Partial<AppearanceOverride>) => void;
  /** Tokens of the selected preset — used to show the real inherited value. */
  presetTokens?: AppearanceTokens;
}) {
  const selects: {
    key: keyof AppearanceOverride;
    label: string;
    hint: string;
    options: { value: string; label: string }[];
  }[] = [
    {
      key: "radius",
      label: "Corner style",
      hint: "Applies across cards, inputs, badges, modals and product media.",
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
      hint: "Spacing rhythm and section padding.",
      options: [
        { value: "compact", label: "Compact" },
        { value: "default", label: "Default" },
        { value: "spacious", label: "Spacious" },
      ],
    },
    {
      key: "display_font",
      label: "Heading font",
      hint: "Bundled families only — no extra downloads.",
      options: [
        { value: "poppins", label: "Poppins" },
        { value: "inter", label: "Inter" },
        { value: "fraunces", label: "Fraunces" },
      ],
    },
    {
      key: "body_font",
      label: "Body font",
      hint: "Also drives UI labels and buttons.",
      options: [
        { value: "poppins", label: "Poppins" },
        { value: "inter", label: "Inter" },
        { value: "fraunces", label: "Fraunces" },
      ],
    },
    {
      key: "button_style",
      label: "Button shape",
      hint: "Corner radius of primary actions.",
      options: [
        { value: "square", label: "Square" },
        { value: "rounded", label: "Rounded" },
        { value: "pill", label: "Pill" },
      ],
    },
    {
      key: "button_case",
      label: "Button label",
      hint: "Casing and letter-spacing.",
      options: [
        { value: "upper", label: "Uppercase, wide" },
        { value: "normal", label: "Sentence case" },
      ],
    },
    {
      key: "elevation",
      label: "Elevation",
      hint: "Shadow strength on cards and modals.",
      options: [
        { value: "flat", label: "Flat" },
        { value: "subtle", label: "Subtle" },
        { value: "raised", label: "Raised" },
      ],
    },
  ];

  // Validation + accessibility feedback for the two free-text colour fields.
  const primaryInvalid = !!value.primary?.trim() && !isSafeCssColor(value.primary);
  const fgInvalid = !!value.primary_foreground?.trim() && !isSafeCssColor(value.primary_foreground);
  const ratio = contrastRatio(value.primary, value.primary_foreground);

  return (
    <div className="space-y-3 border-t border-border pt-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
            Customise this appearance
          </p>
          <p className="text-xs text-muted-foreground">
            Optional tweaks layered on top of the preset. Anything left on “Preset default” keeps
            the preset’s own value. Fonts, corner style and button shape apply to real pages —
            headings, body text and every button read the same tokens.
          </p>
        </div>
        {hasOverrides(value) && (
          <button
            type="button"
            onClick={() =>
              onChange({
                primary: "",
                primary_foreground: "",
                radius: "",
                density: "",
                display_font: "",
                body_font: "",
                button_style: "",
                button_case: "",
                elevation: "",
                tokens: {},
              })
            }
            className="border border-border px-3 py-1.5 text-[10px] uppercase tracking-[0.2em] hover:border-foreground"
          >
            Reset to preset
          </button>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1.5">
          <span className="text-xs font-medium">Brand colour</span>
          <span className="flex items-center gap-2">
            <input
              type="color"
              aria-label="Brand colour"
              value={
                isSafeCssColor(value.primary) && value.primary!.trim().startsWith("#")
                  ? value.primary!.trim()
                  : "#000000"
              }
              onChange={(e) => onChange({ primary: e.target.value })}
              className="h-9 w-12 cursor-pointer border border-border bg-transparent p-1"
            />
            <input
              type="text"
              placeholder="Preset default"
              value={value.primary ?? ""}
              onChange={(e) => onChange({ primary: e.target.value })}
              aria-invalid={primaryInvalid || undefined}
              className={`h-9 flex-1 border bg-background px-2 text-xs ${primaryInvalid ? "border-destructive" : "border-border"}`}
            />
          </span>
          <span className="block text-[11px] text-muted-foreground">
            {primaryInvalid
              ? "Not a valid colour — use #hex, rgb() or hsl(). Invalid values are ignored."
              : "Primary buttons, active states and focus rings."}
          </span>
        </label>

        <label className="space-y-1.5">
          <span className="text-xs font-medium">Text on brand colour</span>
          <span className="flex items-center gap-2">
            <input
              type="color"
              aria-label="Text on brand colour"
              value={
                isSafeCssColor(value.primary_foreground) &&
                value.primary_foreground!.trim().startsWith("#")
                  ? value.primary_foreground!.trim()
                  : "#ffffff"
              }
              onChange={(e) => onChange({ primary_foreground: e.target.value })}
              className="h-9 w-12 cursor-pointer border border-border bg-transparent p-1"
            />
            <input
              type="text"
              placeholder="Preset default"
              value={value.primary_foreground ?? ""}
              onChange={(e) => onChange({ primary_foreground: e.target.value })}
              aria-invalid={fgInvalid || undefined}
              className={`h-9 flex-1 border bg-background px-2 text-xs ${fgInvalid ? "border-destructive" : "border-border"}`}
            />
          </span>
          <span className="block text-[11px] text-muted-foreground">
            {fgInvalid
              ? "Not a valid colour — use #hex, rgb() or hsl(). Invalid values are ignored."
              : ratio != null
                ? `Contrast ${ratio.toFixed(2)}:1 — ${ratio >= 4.5 ? "passes WCAG AA" : "below the 4.5:1 minimum"}.`
                : "Keep contrast at 4.5:1 or better for accessibility."}
          </span>
        </label>

        {selects.map((f) => (
          <label key={f.key} className="space-y-1.5">
            <span className="text-xs font-medium">{f.label}</span>
            <select
              value={(value[f.key] as string) ?? ""}
              onChange={(e) => onChange({ [f.key]: e.target.value } as Partial<AppearanceOverride>)}
              className="h-9 w-full border border-border bg-background px-2 text-xs"
            >
              <option value="">Preset default</option>
              {f.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            <span className="block text-[11px] text-muted-foreground">{f.hint}</span>
          </label>
        ))}
      </div>

      <AdvancedTokenEditor
        tokens={value.tokens ?? {}}
        presetTokens={presetTokens}
        onChange={(tokens) => onChange({ tokens })}
      />
    </div>
  );
}

/**
 * Advanced customisation: every design token the appearance engine understands,
 * grouped and individually editable. Empty means "inherit from the preset", and
 * the placeholder shows the value actually inherited. Invalid entries are
 * flagged inline and dropped again server-side by `sanitizeAppearanceOverride`,
 * so nothing unsafe can reach the emitted stylesheet.
 */
function AdvancedTokenEditor({
  tokens,
  presetTokens,
  onChange,
}: {
  tokens: Record<string, string>;
  presetTokens?: AppearanceTokens;
  onChange: (next: Record<string, string>) => void;
}) {
  const [open, setOpen] = useState(false);
  const [group, setGroup] = useState<AppearanceTokenGroup>("colors");

  const setToken = (field: AppearanceTokenField, raw: string) => {
    const next = { ...tokens };
    if (raw.trim() === "") delete next[field.key];
    else next[field.key] = raw;
    onChange(next);
  };

  /** What the token resolves to today when the admin leaves the field blank. */
  const inherited = (f: AppearanceTokenField) => {
    const fromPreset = (presetTokens as Record<string, Record<string, string>> | undefined)?.[
      f.group
    ]?.[f.token];
    if (!fromPreset) return f.fallback;
    return f.kind === "font" ? (fontKeyForStack(fromPreset) ?? fromPreset) : fromPreset;
  };

  const count = Object.keys(tokens).length;
  const fields = APPEARANCE_TOKEN_SCHEMA.filter((f) => f.group === group);

  return (
    <div className="border-t border-border pt-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
            Advanced tokens
          </p>
          <p className="text-xs text-muted-foreground">
            Edit any individual design token. Blank inherits the preset value shown as placeholder.
            {count > 0 ? ` ${count} token${count === 1 ? "" : "s"} customised.` : ""}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {count > 0 && (
            <button
              type="button"
              onClick={() => onChange({})}
              className="border border-border px-3 py-1.5 text-[10px] uppercase tracking-[0.2em] hover:border-foreground"
            >
              Clear tokens
            </button>
          )}
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            className="border border-border px-3 py-1.5 text-[10px] uppercase tracking-[0.2em] hover:border-foreground"
          >
            {open ? "Hide" : "Customise"}
          </button>
        </div>
      </div>

      {open && (
        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap gap-x-5 gap-y-2 border-b border-border">
            {APPEARANCE_GROUP_ORDER.map((g) => {
              const n = Object.keys(tokens).filter((k) => k.startsWith(`${g}.`)).length;
              return (
                <button
                  key={g}
                  type="button"
                  onClick={() => setGroup(g)}
                  aria-current={g === group || undefined}
                  className={`-mb-px border-b-2 pb-2 text-[11px] uppercase tracking-[0.18em] transition-colors ${
                    g === group
                      ? "border-foreground text-foreground"
                      : "border-transparent text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {APPEARANCE_GROUP_LABELS[g]}
                  {n > 0 ? ` (${n})` : ""}
                </button>
              );
            })}
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {fields.map((f) => {
              const raw = tokens[f.key] ?? "";
              const invalid = raw.trim() !== "" && !isValidTokenValue(f, raw);
              const placeholder = inherited(f);
              const isHex = f.kind === "color" && raw.trim().startsWith("#");
              return (
                <label key={f.key} className="space-y-1.5">
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium">{f.label}</span>
                    {raw.trim() !== "" && (
                      <button
                        type="button"
                        onClick={() => setToken(f, "")}
                        className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground hover:text-foreground"
                      >
                        Reset
                      </button>
                    )}
                  </span>
                  {f.kind === "select" || f.kind === "font" ? (
                    <select
                      value={raw}
                      onChange={(e) => setToken(f, e.target.value)}
                      className="h-9 w-full border border-border bg-background px-2 text-xs"
                    >
                      <option value="">Preset default ({placeholder})</option>
                      {(f.options ?? []).map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="flex items-center gap-2">
                      {f.kind === "color" && (
                        <input
                          type="color"
                          aria-label={`${f.label} colour picker`}
                          value={isHex ? raw.trim() : "#000000"}
                          onChange={(e) => setToken(f, e.target.value)}
                          className="h-9 w-12 shrink-0 cursor-pointer border border-border bg-transparent p-1"
                        />
                      )}
                      <input
                        type="text"
                        value={raw}
                        placeholder={placeholder}
                        onChange={(e) => setToken(f, e.target.value)}
                        aria-invalid={invalid || undefined}
                        className={`h-9 w-full min-w-0 border bg-background px-2 font-mono text-xs ${
                          invalid ? "border-destructive" : "border-border"
                        }`}
                      />
                    </span>
                  )}
                  <span
                    className={`block text-[11px] ${invalid ? "text-destructive" : "text-muted-foreground"}`}
                  >
                    {invalid ? tokenKindHint(f) : (f.hint ?? tokenKindHint(f))}
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Appearance transfer: export the current surface's appearance (preset id +
 * customisation) as JSON, import one back, or copy it to the other surface.
 *
 * Imports run through `sanitizeAppearanceOverride`, so a pasted file can only
 * ever contain known enum values and validated colour literals — the same
 * guarantee the server enforces on save. Unknown preset ids are rejected.
 */
function AppearanceTransfer({
  scope,
  theme,
  override,
  onApply,
  onCopyToOtherSurface,
}: {
  scope: "storefront" | "admin";
  theme: string;
  override: AppearanceOverride;
  onApply: (next: { theme: string; override: AppearanceOverride }) => void;
  onCopyToOtherSurface: () => void;
}) {
  const [text, setText] = useState("");
  const payload = JSON.stringify({ version: 1, theme, override }, null, 2);
  const other = scope === "admin" ? "storefront" : "admin panel";

  const doImport = () => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      toast.error("That is not valid JSON.");
      return;
    }
    const obj = (parsed ?? {}) as { theme?: unknown; override?: unknown };
    const id = typeof obj.theme === "string" ? obj.theme : "";
    if (!id || getAppearance(id).id !== id) {
      toast.error("Unknown appearance preset in that configuration.");
      return;
    }
    onApply({ theme: id, override: sanitizeAppearanceOverride(obj.override) });
    setText("");
    toast.success("Appearance configuration loaded — review it, then Save.");
  };

  return (
    <div className="space-y-3 border-t border-border pt-5">
      <div>
        <p className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
          Transfer configuration
        </p>
        <p className="text-xs text-muted-foreground">
          Move this appearance between surfaces or environments. Imported values are validated
          before they are applied.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => {
            navigator.clipboard
              ?.writeText(payload)
              .then(() => toast.success("Configuration copied to clipboard."))
              .catch(() => toast.error("Clipboard unavailable — copy it from the box below."));
          }}
          className="border border-border px-3 py-1.5 text-[10px] uppercase tracking-[0.2em] hover:border-foreground"
        >
          Copy JSON
        </button>
        <button
          type="button"
          onClick={onCopyToOtherSurface}
          className="border border-border px-3 py-1.5 text-[10px] uppercase tracking-[0.2em] hover:border-foreground"
        >
          Apply to {other}
        </button>
      </div>
      <pre className="max-h-40 overflow-auto border border-border bg-muted/30 p-3 text-[11px] leading-relaxed">
        {payload}
      </pre>
      <div className="space-y-2">
        <label className="block space-y-1.5">
          <span className="text-xs font-medium">Import configuration</span>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={3}
            placeholder='{"version":1,"theme":"luxury-minimal","override":{}}'
            className="w-full border border-border bg-background p-2 font-mono text-[11px]"
          />
        </label>
        <button
          type="button"
          onClick={doImport}
          disabled={!text.trim()}
          className="border border-border px-3 py-1.5 text-[10px] uppercase tracking-[0.2em] hover:border-foreground disabled:opacity-40"
        >
          Load configuration
        </button>
      </div>
    </div>
  );
}

/**

 * Unified Appearance panel.
 *
 * One scope switch (Storefront / Admin) drives everything shown below it, so
 * theme and layout options are never duplicated per surface. The storefront
 * additionally exposes the rendering preset (`site_preset`), which is read by
 * `useSitePreset()` on the product grid and product page. The admin surface has
 * no rendering preset — nothing consumes one — so it is not offered.
 */
function ThemeStudio({
  draft,
  onChange,
}: {
  draft: SiteSettings["layout"];
  onChange: (patch: Partial<SiteSettings["layout"]>) => void;
}) {
  const [scope, setScope] = useState<"storefront" | "admin">("storefront");
  const themeKey = scope === "admin" ? "admin_theme" : "theme";
  const current = (draft[themeKey] ?? "classic") as ThemeMode;
  const overrideKey = scope === "admin" ? "admin_appearance_overrides" : "appearance_overrides";
  const override = (draft[overrideKey] ?? {}) as AppearanceOverride;
  const setOverride = (patch: Partial<AppearanceOverride>) =>
    onChange({ [overrideKey]: { ...override, ...patch } } as Partial<SiteSettings["layout"]>);

  return (
    <div className="space-y-6">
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
              onClick={() => setScope(s.id)}
              className={`-mb-px border-b-2 pb-2 text-xs uppercase tracking-[0.15em] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground ${
                scope === s.id
                  ? "border-foreground text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          Storefront and admin are styled independently. Changes apply live after Save.
        </p>
      </div>

      <div className="space-y-2">
        <p className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground">Appearance</p>
        <p className="text-xs text-muted-foreground">
          Each appearance is a full design system — palette, typography, radius, spacing, elevation
          and component styling — applied to the selected surface.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          {appearancesForSurface(scope === "admin" ? "admin" : "site").map((t) => {
            const active = current === t.id;
            return (
              <button
                key={t.id}
                type="button"
                aria-pressed={active}
                onClick={() => onChange({ [themeKey]: t.id } as Partial<SiteSettings["layout"]>)}
                className={`flex flex-col gap-3 border p-4 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground ${
                  active
                    ? "border-foreground bg-foreground text-background"
                    : "border-border bg-white hover:border-foreground"
                }`}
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
                  {active && <span className="text-[10px] uppercase tracking-[0.2em]">Active</span>}
                </span>
                <span
                  className={`text-[11px] ${active ? "text-background/80" : "text-muted-foreground"}`}
                >
                  {t.description}
                </span>
                <span
                  className={`text-[11px] leading-relaxed ${active ? "text-background/70" : "text-muted-foreground"}`}
                >
                  {t.philosophy}
                </span>
                <span
                  className={`text-[10px] uppercase tracking-[0.12em] ${
                    active ? "text-background/70" : "text-muted-foreground"
                  }`}
                >
                  {t.industries.join(" · ")}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <AppearanceCustomizer
        value={override}
        onChange={setOverride}
        presetTokens={getAppearance(current).tokens}
      />

      <AppearanceTransfer
        scope={scope}
        theme={current}
        override={override}
        onApply={(next) =>
          onChange({
            [themeKey]: next.theme,
            [overrideKey]: next.override,
          } as Partial<SiteSettings["layout"]>)
        }
        onCopyToOtherSurface={() =>
          onChange({
            [scope === "admin" ? "theme" : "admin_theme"]: current,
            [scope === "admin" ? "appearance_overrides" : "admin_appearance_overrides"]: override,
          } as Partial<SiteSettings["layout"]>)
        }
      />

      <AppearancePreview appearance={getAppearance(current)} override={override} />

      {scope === "storefront" && (
        <div className="space-y-2 border-t border-border pt-5">
          <p className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
            Rendering preset
          </p>
          <p className="text-xs text-muted-foreground">
            Controls how product imagery and secondary bundles are loaded on the storefront.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            {PRESETS.map((p) => {
              const active = (draft.site_preset ?? "modern") === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onChange({ site_preset: p.id })}
                  className={`border p-4 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground ${
                    active
                      ? "border-foreground bg-foreground text-background"
                      : "border-border bg-white hover:border-foreground"
                  }`}
                >
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="text-xs uppercase tracking-[0.15em]">{p.label}</span>
                    {active && (
                      <span className="text-[10px] uppercase tracking-[0.2em]">Active</span>
                    )}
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

function CookieConsentEditor({
  value,
  onChange,
  onSave,
  busy,
}: {
  value: CookieConsentSettings;
  onChange: (v: CookieConsentSettings) => void;
  onSave: () => void;
  busy: boolean;
}) {
  const CATS: { key: CookieCategoryKey; label: string }[] = [
    { key: "functional", label: "Functional" },
    { key: "analytics", label: "Analytics" },
    { key: "marketing", label: "Marketing" },
  ];
  return (
    <Section onSave={onSave} busy={busy}>
      <Check
        label="Show cookie banner"
        value={value.enabled}
        onChange={(v) => onChange({ ...value, enabled: v })}
      />
      <div className="grid gap-3 md:grid-cols-3">
        <Text
          label="Consent version"
          value={value.version}
          onChange={(v) => onChange({ ...value, version: v })}
        />
        <Num
          label="Expiration (days)"
          value={value.expiration_days}
          onChange={(v) => onChange({ ...value, expiration_days: Math.max(1, Math.min(730, v)) })}
        />
        <label className="block">
          <span className="text-xs uppercase tracking-[0.15em]">Position</span>
          <select
            value={value.position}
            onChange={(e) =>
              onChange({ ...value, position: e.target.value as CookieConsentSettings["position"] })
            }
            className="mt-2 w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none"
          >
            <option value="bottom-left">Bottom left</option>
            <option value="bottom-center">Bottom centre</option>
            <option value="bottom-right">Bottom right</option>
          </select>
        </label>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <Text
          label="Privacy Policy URL"
          value={value.privacy_url}
          onChange={(v) => onChange({ ...value, privacy_url: v })}
        />
        <Text
          label="Terms URL"
          value={value.terms_url}
          onChange={(v) => onChange({ ...value, terms_url: v })}
        />
      </div>
      <Check
        label="Emit Google Consent Mode v2 signals"
        value={value.google_consent_mode}
        onChange={(v) => onChange({ ...value, google_consent_mode: v })}
      />
      <label className="block">
        <span className="text-xs uppercase tracking-[0.15em]">
          Measurement before the visitor answers
        </span>
        <select
          value={value.tracking_policy ?? "opt_in"}
          onChange={(e) =>
            onChange({
              ...value,
              tracking_policy: e.target.value as CookieConsentSettings["tracking_policy"],
            })
          }
          className="mt-2 w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none"
        >
          <option value="opt_in">Opt-in — measure nothing until accepted (strictest)</option>
          <option value="implied">Implied — measure until the visitor declines</option>
        </select>
        <span className="mt-2 block text-xs text-muted-foreground">
          Opt-in keeps pixels loaded but revoked, so visitors who ignore the banner — and
          Meta&apos;s own pixel checker — are never measured. Implied honours an explicit decline
          immediately. Session recording always needs an explicit yes.
        </span>
      </label>

      <div className="mt-4 border-t border-border pt-4">
        <p className="text-xs uppercase tracking-[0.15em]">Categories</p>
        <p className="mt-1 text-xs text-muted-foreground">
          Strictly necessary cookies are always active and cannot be disabled.
        </p>
        <div className="mt-3 space-y-3">
          {CATS.map(({ key, label }) => {
            const c = value.categories[key];
            return (
              <div key={key} className="border border-border bg-white p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs uppercase tracking-[0.15em]">{label}</span>
                  <Check
                    label="Enabled by default"
                    value={c.enabled}
                    onChange={(v) =>
                      onChange({
                        ...value,
                        categories: { ...value.categories, [key]: { ...c, enabled: v } },
                      })
                    }
                  />
                </div>
                <TextArea
                  label="Description shown in the preferences modal"
                  value={c.description}
                  onChange={(v) =>
                    onChange({
                      ...value,
                      categories: { ...value.categories, [key]: { ...c, description: v } },
                    })
                  }
                  rows={2}
                />
              </div>
            );
          })}
        </div>
      </div>
    </Section>
  );
}
