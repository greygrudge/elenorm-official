/**
 * Global site settings: brand, currency, layout preset, SEO defaults, coming-soon toggle.
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ChevronDown, ExternalLink, Info, RotateCcw, Save } from "lucide-react";

import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader } from "@/components/patterns/admin";

import { EnterpriseImagePicker } from "@/components/enterprise-image-picker";
import { ThemeStudio } from "@/components/admin/appearance-studio";
import { DocumentsPanel } from "@/components/admin/settings/documents-panel";
import { MobileAdminPanel } from "@/components/admin/settings/mobile-admin-panel";
import { PoliciesPanel } from "@/components/admin/settings/policies-panel";
import { ClarityStatusCard } from "@/components/admin/clarity-health-panel";
import { isValidClarityId } from "@/lib/analytics/clarity";
import { adminUpdateSetting } from "@/lib/settings.functions";
import { generateSiteSeo } from "@/lib/ai.functions";
import {
  DEFAULT_SETTINGS,
  adminSettingsQueryOptions,
  type SiteSettings,
  type AnnouncementStyle,
  type CookieCategoryKey,
  type CookieConsentSettings,
} from "@/lib/settings";

export const Route = createFileRoute("/_authenticated/admin/settings")({
  validateSearch: (search: Record<string, unknown>): { tab?: string } =>
    typeof search.tab === "string" ? { tab: search.tab } : {},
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
  | "policies"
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
      {
        id: "policies",
        label: "Policies",
        hint: "delivery eta dispatch cutoff return window exchange final sale",
      },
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
  policies: "policies",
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
  const { data, isLoading } = useQuery(adminSettingsQueryOptions);
  const qc = useQueryClient();
  const navigate = useNavigate({ from: Route.fullPath });
  const search = Route.useSearch();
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
  const initialTab: TabId =
    search.tab && search.tab in TAB_KEY ? (search.tab as TabId) : "brand";
  const [tab, setTabState] = useState<TabId>(initialTab);
  const [draft, setDraft] = useState<SiteSettings>(DEFAULT_SETTINGS);
  const [busy, setBusy] = useState(false);
  const [navQuery, setNavQuery] = useState("");

  useEffect(() => {
    if (search.tab && search.tab in TAB_KEY && search.tab !== tab) {
      setTabState(search.tab as TabId);
    }
  }, [search.tab, tab]);

  function setTab(next: TabId) {
    setTabState(next);
    navigate({ search: { tab: next }, replace: true });
  }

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

  function discardTab(id: TabId) {
    if (!data) return;
    const key = TAB_KEY[id] as keyof SiteSettings;
    setDraft((d) => ({ ...d, [key]: (data as any)[key] }));
    toast.message("Reverted unsaved changes");
  }

  async function persist(key: keyof SiteSettings | string) {
    if (key === "analytics") {
      const cid = String(draft.analytics.clarity_id ?? "").trim();
      if (cid && !isValidClarityId(cid)) {
        toast.error("Invalid Microsoft Clarity ID — must be 6–20 alphanumeric characters.");
        return;
      }
    }
    setBusy(true);
    try {
      await save({ data: { key: String(key), value: (draft as any)[key] } });
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["admin-site-settings"] }),
        qc.invalidateQueries({ queryKey: ["site-settings"] }),
      ]);
      toast.success("Saved");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    } finally {
      setBusy(false);
    }
  }

  // Warn before leaving if any tab has unsaved edits, and support Ctrl/Cmd+S.
  useEffect(() => {
    if (dirtyTabs.length === 0) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirtyTabs.length]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (!busy && isDirty(tab)) {
          void persist(TAB_KEY[tab]);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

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
              className="w-full border border-border bg-white px-3.5 py-2.5 text-xs uppercase tracking-[0.12em] font-medium appearance-none focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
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
            className="w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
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
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
              <h2 className="text-sm font-medium uppercase tracking-[0.2em]">
                {active.label}
                {isDirty(active.id) && (
                  <span className="ml-2 inline-flex items-center gap-1 border border-amber-500/50 bg-amber-50 px-2 py-0.5 text-[10px] normal-case tracking-normal text-amber-800">
                    Unsaved changes
                  </span>
                )}
              </h2>
              {isDirty(active.id) && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => discardTab(active.id)}
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 border border-border px-2.5 py-1 text-[11px] uppercase tracking-[0.14em] text-muted-foreground hover:border-foreground hover:text-foreground disabled:opacity-50"
                  >
                    <RotateCcw size={11} /> Discard
                  </button>
                  <button
                    type="button"
                    onClick={() => void persist(TAB_KEY[active.id])}
                    disabled={busy}
                    className="btn-elenorm inline-flex items-center gap-1.5 px-3 py-1 text-[11px] disabled:opacity-50"
                  >
                    <Save size={11} /> {busy ? "Saving…" : "Save"}
                  </button>
                </div>
              )}
            </div>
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
                        className="mt-2 w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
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
                        className="mt-2 w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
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
                        className="mt-2 w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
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
                        className="mt-2 w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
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
                        className="mt-2 w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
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
                        className="mt-2 w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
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
                            className="mt-2 w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
                          />
                          <div className="mt-2 grid gap-2 md:grid-cols-2">
                            <input
                              value={m.link_url ?? ""}
                              onChange={(e) =>
                                updateMsg(draft, set, i, { link_url: e.target.value })
                              }
                              placeholder="Link URL (optional)"
                              className="w-full border border-border bg-white px-3 py-2 text-xs focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
                            />
                            <input
                              value={m.link_label ?? ""}
                              onChange={(e) =>
                                updateMsg(draft, set, i, { link_label: e.target.value })
                              }
                              placeholder="Link label (default: Learn more)"
                              className="w-full border border-border bg-white px-3 py-2 text-xs focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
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
                  <div className="flex items-start gap-2.5 border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
                    <Info size={14} className="mt-0.5 shrink-0 text-foreground" />
                    <div>
                      These fields drive the storefront homepage (<code className="font-mono">/</code>) hero eyebrow, H1 heading, H2 description, CTAs, and optional background artwork.
                    </div>
                  </div>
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
                    label="Hero image (optional)"
                    value={draft.hero.image_url ?? ""}
                    onChange={(v) => set("hero", { ...draft.hero, image_url: v })}
                    area="settings"
                    keyPrefix="settings/hero"
                    aspect="banner"
                  />
                  <Text
                    label="Hero image alt text"
                    value={draft.hero.image_alt ?? ""}
                    onChange={(v) => set("hero", { ...draft.hero, image_alt: v })}
                  />
                </Section>
              )}

              {tab === "featured" && (
                <Section onSave={() => persist("featured_section")} busy={busy}>
                  <div className="flex items-start gap-2.5 border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
                    <Info size={14} className="mt-0.5 shrink-0 text-foreground" />
                    <div>
                      Homepage product sections and headings are managed in{" "}
                      <strong className="font-medium text-foreground">Admin → Homepage</strong>.
                      These legacy fields are retained for fallback compatibility.
                    </div>
                  </div>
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
                  <p className="text-xs text-muted-foreground">
                    Links entered here appear in the storefront footer, navigation drawer, and
                    search-engine structured data.
                  </p>
                  <SocialUrlField
                    label="Facebook URL"
                    value={draft.socials.facebook}
                    onChange={(v) => set("socials", { ...draft.socials, facebook: v })}
                  />
                  <SocialUrlField
                    label="Instagram URL"
                    value={draft.socials.instagram}
                    onChange={(v) => set("socials", { ...draft.socials, instagram: v })}
                  />
                  <SocialUrlField
                    label="YouTube URL"
                    value={draft.socials.youtube}
                    onChange={(v) => set("socials", { ...draft.socials, youtube: v })}
                  />
                  <SocialUrlField
                    label="TikTok URL"
                    value={draft.socials.tiktok}
                    onChange={(v) => set("socials", { ...draft.socials, tiktok: v })}
                  />
                  <Text
                    label="WhatsApp number"
                    placeholder="+8801XXXXXXXXX"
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
                  <div className="mt-4 space-y-4 border-t border-border pt-4">
                    <p className="text-xs font-medium uppercase tracking-[0.18em]">
                      Business Identity (Trust Signals)
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Optional verified legal details shown on /contact, /about, and footer when filled in.
                    </p>
                    <Grid2>
                      <Text
                        label="Legal business name"
                        value={draft.contact.legalName ?? ""}
                        onChange={(v) => set("contact", { ...draft.contact, legalName: v })}
                      />
                      <Text
                        label="Trade licence no."
                        value={draft.contact.tradeLicenseNo ?? ""}
                        onChange={(v) => set("contact", { ...draft.contact, tradeLicenseNo: v })}
                      />
                    </Grid2>
                    <Text
                      label="TIN / BIN (optional)"
                      value={draft.contact.tinOrBin ?? ""}
                      onChange={(v) => set("contact", { ...draft.contact, tinOrBin: v })}
                    />
                    <TextArea
                      label="Registered address"
                      value={draft.contact.registeredAddress ?? ""}
                      onChange={(v) => set("contact", { ...draft.contact, registeredAddress: v })}
                    />
                    <TextArea
                      label="Physical studio / pickup address"
                      value={draft.contact.physicalAddress ?? ""}
                      onChange={(v) => set("contact", { ...draft.contact, physicalAddress: v })}
                    />
                    <Check
                      label="Show verified business identity in storefront footer"
                      value={Boolean(draft.contact.showOnFooter)}
                      onChange={(v) => set("contact", { ...draft.contact, showOnFooter: v })}
                    />
                  </div>
                </Section>
              )}

              {tab === "delivery" && (
                <Section onSave={() => persist("delivery")} busy={busy}>
                  <div className="flex flex-wrap items-center gap-2 border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                    <span>Active rates:</span>
                    <span className="font-mono text-foreground">
                      Dhaka {draft.store.currency_symbol || "৳"}
                      {draft.delivery.dhaka_fee}
                    </span>
                    <span>·</span>
                    <span className="font-mono text-foreground">
                      Outside {draft.store.currency_symbol || "৳"}
                      {draft.delivery.outside_fee}
                    </span>
                    <span>·</span>
                    <span className="font-mono text-foreground">
                      {draft.delivery.free_shipping_threshold > 0
                        ? `Free ≥ ${draft.store.currency_symbol || "৳"}${draft.delivery.free_shipping_threshold}`
                        : "Free shipping off"}
                    </span>
                  </div>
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
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-muted-foreground">
                      Applied to the storefront homepage and default meta tags.
                    </span>
                    <button
                      type="button"
                      onClick={draftSiteSeo}
                      disabled={seoBusy}
                      className="text-xs px-3 py-1.5 border border-border hover:bg-muted disabled:opacity-50"
                    >
                      {seoBusy ? "Drafting…" : "✨ AI Suggest (title + description)"}
                    </button>
                  </div>
                  <div className="border border-border bg-muted/30 p-3.5">
                    <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                      Search Snippet Preview
                    </p>
                    <p className="mt-1.5 truncate text-sm font-medium text-blue-700">
                      {draft.seo.site_title?.trim() ||
                        "ELENORM — Premium Minimalist Men's T-Shirts | Bangladesh"}
                    </p>
                    <p className="text-[11px] text-emerald-700">https://www.elenormbd.shop</p>
                    <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                      {draft.seo.description?.trim() ||
                        "Discover ELENORM premium minimalist men's t-shirts. Cash on Delivery across Bangladesh."}
                    </p>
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
                        className="mt-2 w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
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
                    <Num
                      label="Homepage products per section"
                      value={draft.catalog.homepage_section_limit ?? 8}
                      onChange={(v) =>
                        set("catalog", {
                          ...draft.catalog,
                          homepage_section_limit: Math.min(24, Math.max(1, v)),
                        })
                      }
                    />
                    <Num
                      label="Best Sellers window (days)"
                      value={draft.catalog.bestsellers_window_days ?? 90}
                      onChange={(v) =>
                        set("catalog", {
                          ...draft.catalog,
                          bestsellers_window_days: Math.min(365, Math.max(1, v)),
                        })
                      }
                    />
                    <Num
                      label="Best Sellers minimum units sold"
                      value={draft.catalog.bestsellers_min_units ?? 5}
                      onChange={(v) =>
                        set("catalog", {
                          ...draft.catalog,
                          bestsellers_min_units: Math.min(500, Math.max(1, v)),
                        })
                      }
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
                    <div className="space-y-1.5">
                      <Text
                        label="Microsoft Clarity ID"
                        placeholder="e.g. zt0x6r735z"
                        value={draft.analytics.clarity_id}
                        onChange={(v) =>
                          set("analytics", { ...draft.analytics, clarity_id: v.trim() })
                        }
                      />
                      {draft.analytics.clarity_id.trim() &&
                      !isValidClarityId(draft.analytics.clarity_id) ? (
                        <p className="text-[11px] text-red-600">
                          Must be 6–20 alphanumeric characters (letters and digits only).
                        </p>
                      ) : (
                        <p className="text-[11px] text-muted-foreground">
                          6–20 alphanumeric project ID (loaded on storefront only after explicit opt-in).
                        </p>
                      )}
                    </div>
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
                  <ClarityStatusCard clarityIdOverride={draft.analytics.clarity_id} compact />
                </Section>
              )}

              {tab === "policies" && (
                <PoliciesPanel
                  value={draft.policies}
                  onChange={(next) => set("policies", next)}
                  onSave={() => persist("policies")}
                  busy={busy}
                />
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
    <div className="space-y-5 border border-border bg-white p-5 sm:p-6">
      {children}
      <div className="flex items-center justify-between border-t border-border pt-4">
        <span className="hidden text-[11px] text-muted-foreground sm:inline">
          Tip: Press <kbd className="border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px]">Ctrl</kbd> +{" "}
          <kbd className="border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px]">S</kbd> to save
        </span>
        <button
          onClick={onSave}
          disabled={busy}
          className="btn-elenorm ml-auto inline-flex items-center gap-2 disabled:opacity-50"
        >
          <Save size={13} /> {busy ? "Saving…" : "Save changes"}
        </button>
      </div>
    </div>
  );
}
function SocialUrlField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const validUrl = /^https?:\/\/.+/i.test((value ?? "").trim());
  return (
    <label className="block">
      <div className="flex items-center justify-between">
        <span className="text-xs uppercase tracking-[0.15em]">{label}</span>
        {validUrl && (
          <a
            href={value.trim()}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[10px] uppercase tracking-[0.15em] text-muted-foreground hover:text-foreground"
          >
            Open <ExternalLink size={10} />
          </a>
        )}
      </div>
      <input
        type="url"
        value={value ?? ""}
        placeholder="https://…"
        onChange={(e) => onChange(e.target.value)}
        className="mt-2 w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
      />
    </label>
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
        className="mt-2 w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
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
        className="mt-2 w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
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
        className="mt-2 w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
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
            className="mt-2 w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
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
          className="mt-2 w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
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
