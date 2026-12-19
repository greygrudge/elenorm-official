/**
 * Enterprise homepage sections editor.
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 *
 * Features:
 *  - KPI stats strip (total / live / scheduled / hidden / expired)
 *  - Search + type filter
 *  - Drag-and-drop reordering (HTML5 dnd) + arrow controls
 *  - Bulk actions (enable / disable / delete)
 *  - Status chips (live · scheduled · expired · hidden)
 *  - Duplicate section
 *  - Visual block-type picker for new sections
 *  - Preview thumbnails for image / product blocks
 *  - Enhanced editor with validation, sticky footer, dirty-guard, unsaved indicator
 *  - Keyboard shortcut: N = new section
 *  - Confirm dialog instead of native confirm()
 */
import { createFileRoute } from "@tanstack/react-router";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { AdminShell } from "@/components/admin-shell";
import {
  AdminPageHeader,
  AdminStatCard,
  AdminConfirmDialog,
  AdminEmptyState,
} from "@/components/patterns/admin";
import {
  adminListHomepageBlocks,
  adminUpsertHomepageBlock,
  adminDeleteHomepageBlock,
  adminReorderHomepageBlocks,
  type HomepageBlockRow,
  type HomepageBlockType,
  type HomepageBlockConfig,
  type HomepageBlockItem,
  type CtaKind,
  type SourceKind,
} from "@/lib/homepage-blocks.functions";
import { adminListProducts } from "@/lib/admin.functions";

import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  ArrowUp,
  ArrowDown,
  Trash2,
  Eye,
  EyeOff,
  Pencil,
  X,
  Copy,
  GripVertical,
  Star,
  Award,
  Sparkles,
  Flame,
  Image as ImageIcon,
  MessageSquare,
  Megaphone,
  Layout as LayoutIcon,
  Mail,
  ShieldCheck,
  Clock,
  Search,
  ExternalLink,
  Filter,
  Plus,
  History,
  Smartphone,
  Layers,
  HelpCircle,
  BarChart3,
  Building2,
  Tablet,
  Monitor,
  FileText,
  Columns2,
  PlayCircle,
  Timer,
  AlertTriangle,
  Command,
} from "lucide-react";
import { EnterpriseImagePicker } from "@/components/enterprise-image-picker";
import { AdminModal } from "@/components/patterns/admin/AdminModal";
import { HomepageLivePreview } from "@/components/admin/homepage/HomepageLivePreview";
import { CAMPAIGN_BUNDLES, type CampaignBundle } from "@/components/admin/homepage/CampaignBundles";
import { SectionWireframeIcon } from "@/components/admin/homepage/SectionWireframeIcon";
import { BatchScheduleModal } from "@/components/admin/homepage/BatchScheduleModal";
import { KeyboardHelpModal } from "@/components/admin/homepage/KeyboardHelpModal";
import {
  ANIMATION_LABELS,
  SPACING_LABELS,
  SPACING_STEPS,
  describeSectionShell,
  normalizeAnchorId,
  type BlockAnimation,
  type BlockSpacingStep,
  BACKGROUND_LABELS,
  WIDTH_LABELS,
  DIVIDER_LABELS,
  HEADING_SIZE_LABELS,
  GAP_LABELS,
  describeSectionStyle,
  type BlockBackground,
  type BlockWidth,
  type BlockDivider,
  type BlockHeadingSize,
  type BlockGap,
} from "@/lib/homepage-blocks.presentation";

export const Route = createFileRoute("/_authenticated/admin/homepage")({
  head: () => ({
    meta: [{ title: "Homepage — ELENORM Admin" }, { name: "robots", content: "noindex" }],
  }),
  component: HomepageBlocksAdmin,
  errorComponent: adminErrorComponent("Homepage sections"),
  notFoundComponent: AdminNotFound,
});

type BlockCategory = "products" | "media" | "conversion" | "content";

type BlockTypeMeta = {
  id: HomepageBlockType;
  label: string;
  hasProducts: boolean;
  desc: string;
  category: BlockCategory;
  /** Fields an admin must fill for the section to render meaningfully. */
  requires: string[];
  /** Marked as a recommended / commonly used block in the picker. */
  recommended?: boolean;
  icon: React.ComponentType<{ size?: number; className?: string }>;
};

const CATEGORY_LABELS: Record<BlockCategory, string> = {
  products: "Product merchandising",
  media: "Banners & media",
  conversion: "Conversion & trust",
  content: "Content",
};

const CATEGORY_ORDER: BlockCategory[] = ["products", "media", "conversion", "content"];

const BLOCK_TYPES: BlockTypeMeta[] = [
  {
    id: "featured",
    label: "Featured products",
    hasProducts: true,
    icon: Star,
    category: "products",
    recommended: true,
    requires: ["Title", "Products or source"],
    desc: "Grid of products — pick manually or from a source.",
  },
  {
    id: "bestsellers",
    label: "Best sellers",
    hasProducts: true,
    icon: Award,
    category: "products",
    recommended: true,
    requires: ["Title"],
    desc: "Auto-ranked from real order data (last 60 days).",
  },
  {
    id: "new",
    label: "New arrivals",
    hasProducts: true,
    icon: Sparkles,
    category: "products",
    recommended: true,
    requires: ["Title"],
    desc: "Latest products, auto-refreshed.",
  },
  {
    id: "flashsale",
    label: "Flash sale",
    hasProducts: true,
    icon: Flame,
    category: "products",
    requires: ["Title"],
    desc: "Products currently on sale.",
  },
  {
    id: "recently_viewed",
    label: "Recently viewed",
    hasProducts: false,
    icon: History,
    category: "products",
    requires: ["Title"],
    desc: "Shows the visitor's recently viewed products.",
  },
  {
    id: "banner",
    label: "Promotional banner",
    hasProducts: false,
    icon: ImageIcon,
    category: "media",
    recommended: true,
    requires: ["Image", "Title"],
    desc: "Image + text, optionally a link.",
  },
  {
    id: "hero",
    label: "Hero",
    hasProducts: false,
    icon: LayoutIcon,
    category: "media",
    recommended: true,
    requires: ["Image"],
    desc: "Large full-width image block, usually first on the page.",
  },
  {
    id: "announcement",
    label: "Announcement",
    hasProducts: false,
    icon: Megaphone,
    category: "conversion",
    requires: ["Message"],
    desc: "One-line bar spanning the width — shipping offers, notices.",
  },
  {
    id: "newsletter",
    label: "Newsletter signup",
    hasProducts: false,
    icon: Mail,
    category: "conversion",
    recommended: true,
    requires: ["Title"],
    desc: "Renders the email newsletter capture form.",
  },
  {
    id: "trust_badges",
    label: "Trust badges",
    hasProducts: false,
    icon: ShieldCheck,
    category: "conversion",
    requires: [],
    desc: "Auto-renders the configured trust badges strip.",
  },
  {
    id: "testimonial",
    label: "Testimonial",
    hasProducts: false,
    icon: MessageSquare,
    category: "content",
    requires: ["Quote", "Author"],
    desc: "Single customer quote with attribution.",
  },
  {
    id: "faq",
    label: "FAQ accordion",
    hasProducts: false,
    icon: HelpCircle,
    category: "content",
    recommended: true,
    requires: ["Title", "Questions"],
    desc: "Expandable questions — also emits FAQ rich-result data for Google.",
  },
  {
    id: "stats",
    label: "Stats / proof points",
    hasProducts: false,
    icon: BarChart3,
    category: "content",
    requires: ["Figures"],
    desc: "Numbers strip — orders shipped, rating, delivery time.",
  },
  {
    id: "logo_strip",
    label: "Logo / press strip",
    hasProducts: false,
    icon: Building2,
    category: "content",
    requires: ["Logo images"],
    desc: "Row of partner or press logos, grayscale until hover.",
  },
  {
    id: "richtext",
    label: "Rich text",
    hasProducts: false,
    icon: FileText,
    category: "content",
    requires: ["Body copy"],
    desc: "Long-form copy at reading width — brand story, care notes, policies.",
  },
  {
    id: "split",
    label: "Image + text split",
    hasProducts: false,
    icon: Columns2,
    category: "media",
    recommended: true,
    requires: ["Image", "Body copy"],
    desc: "Editorial two-column layout — image one side, copy and link the other.",
  },
  {
    id: "video",
    label: "Video",
    hasProducts: false,
    icon: PlayCircle,
    category: "media",
    requires: ["Video URL"],
    desc: "Self-hosted mp4/webm or a YouTube / Vimeo link, lazy-loaded.",
  },
  {
    id: "countdown",
    label: "Countdown timer",
    hasProducts: false,
    icon: Timer,
    category: "conversion",
    requires: ["Deadline"],
    desc: "Live timer to a drop or sale deadline, with expired fallback copy.",
  },
];

/**
 * Starter content for the repeatable editorial sections. These are editable
 * placeholders to save typing — never treated as live copy, since the section
 * stays hidden until an admin fills in real values.
 */
const ITEM_TEMPLATES: Record<string, HomepageBlockItem[]> = {
  faq: [
    {
      title: "How long does delivery take?",
      body: "Inside Dhaka: 1–2 working days. Outside Dhaka: 2–4 working days. You get an SMS with tracking as soon as the parcel is dispatched.",
    },
    {
      title: "Can I exchange for a different size?",
      body: "Yes — request an exchange within 7 days of delivery as long as the tag is intact and the item is unworn.",
    },
    {
      title: "Do you offer cash on delivery?",
      body: "Cash on delivery is available nationwide, alongside bKash, Nagad and card payments at checkout.",
    },
  ],
  stats: [
    { value: "12,000+", title: "Orders delivered" },
    { value: "4.8/5", title: "Average customer rating" },
    { value: "48 hrs", title: "Typical delivery time" },
    { value: "7 days", title: "Easy exchange window" },
  ],
  logo_strip: [
    { title: "Pathao", image_url: "" },
    { title: "bKash", image_url: "" },
    { title: "Nagad", image_url: "" },
  ],
};

const TYPE_META = new Map(BLOCK_TYPES.map((t) => [t.id, t]));

const DEFAULT_SOURCE_BY_TYPE: Record<string, SourceKind> = {
  featured: "manual",
  bestsellers: "bestsellers",
  new: "newest",
  flashsale: "on_sale",
};

type Draft = {
  id?: string;
  type: HomepageBlockType;
  enabled: boolean;
  sort_order: number;
  config: HomepageBlockConfig;
  starts_at?: string | null;
  ends_at?: string | null;
};

const EMPTY: Draft = {
  type: "featured",
  enabled: true,
  sort_order: 0,
  starts_at: null,
  ends_at: null,
  config: {
    title: "",
    eyebrow: "",
    cta: { kind: "shop" },
    source: { kind: "manual", limit: 8 },
    columns: 4,
    product_ids: [],
  },
};

export type ProductLite = {
  id: string;
  name: string;
  slug: string;
  thumbnail: string | null;
  price_bdt: number;
  compare_at_price_bdt?: number | null;
  active?: boolean;
};

type BlockStatus = "live" | "scheduled" | "expired" | "hidden";

function computeStatus(b: HomepageBlockRow, now = Date.now()): BlockStatus {
  if (!b.enabled) return "hidden";
  const s = b.starts_at ? Date.parse(b.starts_at) : null;
  const e = b.ends_at ? Date.parse(b.ends_at) : null;
  if (s && s > now) return "scheduled";
  if (e && e < now) return "expired";
  return "live";
}

function StatusChip({ status }: { status: BlockStatus }) {
  const styles: Record<BlockStatus, string> = {
    live: "border-emerald-600 bg-emerald-50 text-emerald-800",
    scheduled: "border-amber-600 bg-amber-50 text-amber-800",
    expired: "border-neutral-500 bg-neutral-100 text-neutral-700",
    hidden: "border-neutral-400 bg-neutral-50 text-neutral-500",
  };
  const dot: Record<BlockStatus, string> = {
    live: "bg-emerald-600",
    scheduled: "bg-amber-500",
    expired: "bg-neutral-500",
    hidden: "bg-neutral-400",
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.15em] ${styles[status]}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dot[status]}`} />
      {status}
    </span>
  );
}

/**
 * `<input type="datetime-local">` speaks *local* wall-clock time while we store
 * UTC ISO strings. Without these two helpers a schedule saved at 16:00 Dhaka
 * time reopened as 10:00 (the UTC instant), shifting every edit by the offset.
 */
function isoToLocalInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const d = new Date(t - new Date(t).getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 16);
}

function localInputToIso(value: string): string | null {
  if (!value) return null;
  const t = Date.parse(value);
  if (Number.isNaN(t)) return null;
  return new Date(t).toISOString();
}

function formatSchedule(b: HomepageBlockRow): string | null {
  if (!b.starts_at && !b.ends_at) return null;
  const fmt = (v: string | null) =>
    v ? new Date(v).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "—";
  if (b.starts_at && b.ends_at) return `${fmt(b.starts_at)} → ${fmt(b.ends_at)}`;
  if (b.starts_at) return `From ${fmt(b.starts_at)}`;
  return `Until ${fmt(b.ends_at)}`;
}

/**
 * Mirrors the storefront's "render nothing" guards so an admin can see, from
 * the list, that a section is enabled but silently invisible because a required
 * field is empty. Returns a short reason, or null when the section will render.
 */
function renderBlocker(b: HomepageBlockRow): string | null {
  const cfg = (b.config ?? {}) as Record<string, any>;
  const items = Array.isArray(cfg.items) ? cfg.items : [];
  const text = (v: unknown) => typeof v === "string" && v.trim().length > 0;

  switch (b.type) {
    case "featured":
    case "bestsellers":
    case "new":
    case "flashsale":
      return (cfg.source?.kind ?? "manual") === "manual" && (cfg.product_ids ?? []).length === 0
        ? "No products picked"
        : null;
    case "banner":
      return text(cfg.image_url) ? null : "No image";
    case "testimonial":
      return text(cfg.quote) ? null : "No quote";
    case "announcement":
      return text(cfg.body) ? null : "No message";
    case "hero":
      return text(cfg.title) || text(cfg.image_url) ? null : "No title or image";
    case "faq":
      return items.some((it: any) => text(it?.title) && text(it?.body)) ? null : "No complete Q&A";
    case "stats":
      return items.some((it: any) => text(it?.value)) ? null : "No figures";
    case "logo_strip":
      return items.some((it: any) => text(it?.image_url)) ? null : "No logos";
    case "richtext":
      return text(cfg.content) || text(cfg.body) ? null : "No copy";
    case "split":
      return text(cfg.image_url) || text(cfg.content) || text(cfg.body) ? null : "No image or copy";
    case "video":
      return text(cfg.video_url) ? null : "No video URL";
    case "countdown": {
      const iso = cfg.countdown_to ?? b.ends_at ?? "";
      return text(iso) && Number.isFinite(Date.parse(iso)) ? null : "No valid deadline";
    }
    default:
      return null;
  }
}

function HomepageBlocksAdmin() {
  const list = useServerFn(adminListHomepageBlocks);
  const save = useServerFn(adminUpsertHomepageBlock);
  const del = useServerFn(adminDeleteHomepageBlock);
  const reorder = useServerFn(adminReorderHomepageBlocks);
  const listProducts = useServerFn(adminListProducts);
  const qc = useQueryClient();

  const q = useQuery({ queryKey: ["admin-homepage-blocks"], queryFn: () => list() });
  const productsQ = useQuery({ queryKey: ["admin-products-lite"], queryFn: () => listProducts() });

  const [editing, setEditing] = useState<Draft | null>(null);
  const [creating, setCreating] = useState(false);
  const [confirm, setConfirm] = useState<
    | null
    | { kind: "delete-one"; id: string; title: string }
    | { kind: "delete-many"; ids: string[] }
  >(null);
  const [filter, setFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState<HomepageBlockType | "all">("all");
  const [statusFilter, setStatusFilter] = useState<BlockStatus | "all">("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);

  // Ergonomic Navigation & Real-Time Viewport Previews
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [previewTarget, setPreviewTarget] = useState<{
    type: HomepageBlockType;
    config: HomepageBlockConfig;
  } | null>(null);
  const [batchScheduleOpen, setBatchScheduleOpen] = useState(false);
  const [showKeyboardHelp, setShowKeyboardHelp] = useState(false);

  const blocks = (q.data ?? []) as HomepageBlockRow[];
  const sorted = useMemo(() => [...blocks].sort((a, b) => a.sort_order - b.sort_order), [blocks]);

  // Filtered view
  const now = Date.now();
  const isFiltered = Boolean(filter.trim() || typeFilter !== "all" || statusFilter !== "all");
  const filtered = useMemo(() => {
    const term = filter.trim().toLowerCase();
    return sorted.filter((b) => {
      if (typeFilter !== "all" && b.type !== typeFilter) return false;
      if (statusFilter !== "all" && computeStatus(b, now) !== statusFilter) return false;
      if (!term) return true;
      const hay = [b.config?.title, b.config?.eyebrow, b.config?.body, b.config?.quote, b.type]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(term);
    });
  }, [sorted, filter, typeFilter, statusFilter, now]);

  // Default focus to first item if current focused is gone
  useEffect(() => {
    if (filtered.length > 0 && (!focusedId || !filtered.some((b) => b.id === focusedId))) {
      setFocusedId(filtered[0].id);
    }
  }, [filtered, focusedId]);

  // Stats
  const stats = useMemo(() => {
    let live = 0,
      scheduled = 0,
      hidden = 0,
      expired = 0;
    for (const b of blocks) {
      const s = computeStatus(b, now);
      if (s === "live") live++;
      else if (s === "scheduled") scheduled++;
      else if (s === "hidden") hidden++;
      else expired++;
    }
    return { total: blocks.length, live, scheduled, hidden, expired };
  }, [blocks, now]);

  const productList: ProductLite[] = useMemo(() => {
    return (productsQ.data ?? []).map((p: any) => ({
      id: p.id,
      name: p.name,
      slug: p.slug,
      thumbnail: p.product_images?.[0]?.url ?? p.thumbnail ?? null,
      price_bdt: p.price_bdt,
      compare_at_price_bdt: p.compare_at_price_bdt ?? null,
      active: p.active !== false,
    }));
  }, [productsQ.data]);

  const productById = useMemo(() => new Map(productList.map((p) => [p.id, p])), [productList]);

  // Merchandising qualifying counts
  const onSaleCount = useMemo(
    () => productList.filter((p) => (p.compare_at_price_bdt ?? 0) > p.price_bdt).length,
    [productList],
  );
  const activeProductCount = useMemo(
    () => productList.filter((p) => p.active !== false).length,
    [productList],
  );

  async function persist(d: Draft) {
    try {
      await save({
        data: {
          id: d.id,
          type: d.type,
          enabled: d.enabled,
          sort_order: d.sort_order,
          config: d.config,
          starts_at: d.starts_at || null,
          ends_at: d.ends_at || null,
        },
      });
      toast.success(d.id ? "Section updated" : "Section created");
      setEditing(null);
      setCreating(false);
      qc.invalidateQueries({ queryKey: ["admin-homepage-blocks"] });
      qc.invalidateQueries({ queryKey: ["public-homepage-blocks"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    }
  }

  async function insertCampaignBundle(bundle: CampaignBundle) {
    try {
      let maxSort = sorted[sorted.length - 1]?.sort_order ?? 0;
      for (const blk of bundle.blocks) {
        maxSort += 10;
        await save({
          data: {
            type: blk.type,
            enabled: true,
            sort_order: maxSort,
            config: blk.config,
            starts_at: null,
            ends_at: null,
          },
        });
      }
      toast.success(`Bundle "${bundle.name}" deployed (${bundle.sectionCount} sections added)`);
      setCreating(false);
      qc.invalidateQueries({ queryKey: ["admin-homepage-blocks"] });
      qc.invalidateQueries({ queryKey: ["public-homepage-blocks"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to deploy bundle");
    }
  }

  async function batchSchedule(startsAt: string | null, endsAt: string | null) {
    const ids = Array.from(selected);
    if (!ids.length) return;
    try {
      for (const id of ids) {
        const row = blocks.find((b) => b.id === id);
        if (!row) continue;
        await save({
          data: {
            id: row.id,
            type: row.type,
            enabled: row.enabled,
            sort_order: row.sort_order,
            config: row.config,
            starts_at: startsAt,
            ends_at: endsAt,
          },
        });
      }
      toast.success(`Updated schedule for ${ids.length} sections`);
      setSelected(new Set());
      qc.invalidateQueries({ queryKey: ["admin-homepage-blocks"] });
      qc.invalidateQueries({ queryKey: ["public-homepage-blocks"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Schedule update failed");
    }
  }

  // Keyboard navigation & power-user shortcuts
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (
        editing ||
        creating ||
        confirm ||
        previewTarget ||
        batchScheduleOpen ||
        showKeyboardHelp
      ) {
        if (e.key === "Escape") {
          if (previewTarget) setPreviewTarget(null);
          if (batchScheduleOpen) setBatchScheduleOpen(false);
          if (showKeyboardHelp) setShowKeyboardHelp(false);
        }
        return;
      }
      const t = e.target as HTMLElement | null;
      if (t && ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName)) return;
      if (t?.isContentEditable) return;

      if (e.key === "n" || e.key === "N") {
        e.preventDefault();
        setCreating(true);
      } else if (e.key === "?" || (e.shiftKey && e.key === "/")) {
        e.preventDefault();
        setShowKeyboardHelp(true);
      } else if (e.key === "j" || (!e.shiftKey && e.key === "ArrowDown")) {
        e.preventDefault();
        if (!filtered.length) return;
        const curIdx = filtered.findIndex((b) => b.id === focusedId);
        const nextIdx = curIdx < 0 ? 0 : Math.min(filtered.length - 1, curIdx + 1);
        setFocusedId(filtered[nextIdx].id);
      } else if (e.key === "k" || (!e.shiftKey && e.key === "ArrowUp")) {
        e.preventDefault();
        if (!filtered.length) return;
        const curIdx = filtered.findIndex((b) => b.id === focusedId);
        const prevIdx = curIdx <= 0 ? 0 : curIdx - 1;
        setFocusedId(filtered[prevIdx].id);
      } else if (focusedId && (e.key === "J" || (e.shiftKey && e.key === "ArrowDown"))) {
        e.preventDefault();
        if (!isFiltered) move(focusedId, 1);
      } else if (focusedId && (e.key === "K" || (e.shiftKey && e.key === "ArrowUp"))) {
        e.preventDefault();
        if (!isFiltered) move(focusedId, -1);
      } else if (focusedId && e.key === " ") {
        e.preventDefault();
        const row = blocks.find((b) => b.id === focusedId);
        if (row) toggle(row);
      } else if (focusedId && (e.key === "e" || e.key === "E" || e.key === "Enter")) {
        e.preventDefault();
        const row = blocks.find((b) => b.id === focusedId);
        if (row) {
          setEditing({
            id: row.id,
            type: row.type,
            enabled: row.enabled,
            sort_order: row.sort_order,
            config: row.config ?? {},
            starts_at: row.starts_at,
            ends_at: row.ends_at,
          });
        }
      } else if (focusedId && (e.key === "p" || e.key === "P")) {
        e.preventDefault();
        const row = blocks.find((b) => b.id === focusedId);
        if (row) setPreviewTarget({ type: row.type, config: row.config ?? {} });
      } else if (focusedId && (e.key === "d" || e.key === "D")) {
        e.preventDefault();
        const row = blocks.find((b) => b.id === focusedId);
        if (row) duplicate(row);
      } else if (focusedId && (e.key === "x" || e.key === "X")) {
        e.preventDefault();
        setSelected((prev) => {
          const next = new Set(prev);
          if (next.has(focusedId)) next.delete(focusedId);
          else next.add(focusedId);
          return next;
        });
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    editing,
    creating,
    confirm,
    previewTarget,
    batchScheduleOpen,
    showKeyboardHelp,
    focusedId,
    filtered,
    blocks,
    isFiltered,
  ]);

  async function doDelete(ids: string[]) {
    try {
      for (const id of ids) await del({ data: { id } });
      toast.success(ids.length === 1 ? "Deleted" : `Deleted ${ids.length} sections`);
      setSelected((prev) => {
        const next = new Set(prev);
        ids.forEach((i) => next.delete(i));
        return next;
      });
      qc.invalidateQueries({ queryKey: ["admin-homepage-blocks"] });
      qc.invalidateQueries({ queryKey: ["public-homepage-blocks"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Delete failed");
    }
  }

  async function move(id: string, dir: -1 | 1) {
    const idx = sorted.findIndex((b) => b.id === id);
    const swap = idx + dir;
    if (idx < 0 || swap < 0 || swap >= sorted.length) return;
    const a = sorted[idx],
      b = sorted[swap];
    try {
      await reorder({
        data: {
          order: [
            { id: a.id, sort_order: b.sort_order },
            { id: b.id, sort_order: a.sort_order },
          ],
        },
      });
      qc.invalidateQueries({ queryKey: ["admin-homepage-blocks"] });
      qc.invalidateQueries({ queryKey: ["public-homepage-blocks"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Reorder failed");
    }
  }

  async function reorderDrag(fromId: string, toId: string) {
    if (fromId === toId) return;
    const arr = [...sorted];
    const from = arr.findIndex((b) => b.id === fromId);
    const to = arr.findIndex((b) => b.id === toId);
    if (from < 0 || to < 0) return;
    const [row] = arr.splice(from, 1);
    arr.splice(to, 0, row);
    // Reassign sort_order in steps of 10
    const payload = arr.map((r, i) => ({ id: r.id, sort_order: (i + 1) * 10 }));
    // Optimistic update
    qc.setQueryData<HomepageBlockRow[]>(["admin-homepage-blocks"], (prev) => {
      if (!prev) return prev;
      const bySort = new Map(payload.map((p) => [p.id, p.sort_order]));
      return prev.map((r) => ({ ...r, sort_order: bySort.get(r.id) ?? r.sort_order }));
    });
    try {
      await reorder({ data: { order: payload } });
      qc.invalidateQueries({ queryKey: ["admin-homepage-blocks"] });
      qc.invalidateQueries({ queryKey: ["public-homepage-blocks"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Reorder failed");
      qc.invalidateQueries({ queryKey: ["admin-homepage-blocks"] });
    }
  }

  async function toggle(row: HomepageBlockRow) {
    try {
      await save({
        data: {
          id: row.id,
          type: row.type,
          enabled: !row.enabled,
          sort_order: row.sort_order,
          config: row.config,
          starts_at: row.starts_at ?? null,
          ends_at: row.ends_at ?? null,
        },
      });
      qc.invalidateQueries({ queryKey: ["admin-homepage-blocks"] });
      qc.invalidateQueries({ queryKey: ["public-homepage-blocks"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Toggle failed");
    }
  }

  async function duplicate(row: HomepageBlockRow) {
    try {
      const cfg = { ...(row.config || {}) };
      if (cfg.title) cfg.title = `${cfg.title} (copy)`;
      const maxSort = sorted[sorted.length - 1]?.sort_order ?? 0;
      await save({
        data: {
          type: row.type,
          enabled: false, // duplicate is created disabled for safety
          sort_order: maxSort + 10,
          config: cfg,
          starts_at: null,
          ends_at: null,
        },
      });
      toast.success("Duplicated (created as disabled)");
      qc.invalidateQueries({ queryKey: ["admin-homepage-blocks"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Duplicate failed");
    }
  }

  async function bulkSetEnabled(enabled: boolean) {
    const ids = Array.from(selected);
    if (!ids.length) return;
    try {
      for (const id of ids) {
        const row = blocks.find((b) => b.id === id);
        if (!row) continue;
        await save({
          data: {
            id: row.id,
            type: row.type,
            enabled,
            sort_order: row.sort_order,
            config: row.config,
            starts_at: row.starts_at ?? null,
            ends_at: row.ends_at ?? null,
          },
        });
      }
      toast.success(
        `${enabled ? "Enabled" : "Disabled"} ${ids.length} section${ids.length > 1 ? "s" : ""}`,
      );
      setSelected(new Set());
      qc.invalidateQueries({ queryKey: ["admin-homepage-blocks"] });
      qc.invalidateQueries({ queryKey: ["public-homepage-blocks"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Bulk update failed");
    }
  }

  /**
   * Bulk duplicate. Copies keep their config but are created disabled and
   * appended in the original order, so a whole seasonal group can be cloned and
   * re-dated without rebuilding each section by hand.
   */
  async function bulkDuplicate() {
    const rows = sorted.filter((b) => selected.has(b.id));
    if (!rows.length) return;
    try {
      let maxSort = sorted[sorted.length - 1]?.sort_order ?? 0;
      for (const row of rows) {
        const cfg = { ...(row.config || {}) };
        if (cfg.title) cfg.title = `${cfg.title} (copy)`;
        maxSort += 10;
        await save({
          data: {
            type: row.type,
            enabled: false,
            sort_order: maxSort,
            config: cfg,
            starts_at: null,
            ends_at: null,
          },
        });
      }
      toast.success(`Duplicated ${rows.length} section${rows.length > 1 ? "s" : ""} (disabled)`);
      setSelected(new Set());
      qc.invalidateQueries({ queryKey: ["admin-homepage-blocks"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Bulk duplicate failed");
    }
  }

  const allFilteredSelected = filtered.length > 0 && filtered.every((b) => selected.has(b.id));

  return (
    <AdminShell>
      <AdminPageHeader
        className="mb-6"
        eyebrow="Storefront"
        title="Homepage Sections"
        description="Compose the storefront homepage. Reorder, schedule, and configure every section."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setShowKeyboardHelp(true)}
              className="inline-flex h-10 min-h-[40px] items-center gap-1.5 whitespace-nowrap border border-border px-3 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
              title="Keyboard Shortcuts Cheatsheet (?)"
            >
              <Command size={12} aria-hidden="true" /> Shortcuts
            </button>
            <a
              href="/"
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-10 min-h-[40px] items-center gap-1.5 whitespace-nowrap border border-border px-3 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
              title="Open storefront in a new tab"
            >
              <ExternalLink size={12} aria-hidden="true" /> View live
            </a>
            <button
              onClick={() => setCreating(true)}
              className="btn-elenorm inline-flex h-10 min-h-[40px] items-center gap-1.5 whitespace-nowrap py-0"
              title="Add a new section — shortcut: N"
            >
              <Plus size={14} aria-hidden="true" /> New section
            </button>
          </div>
        }
      />

      {/* KPI strip */}
      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-5">
        <AdminStatCard label="Total" value={stats.total} />
        <AdminStatCard label="Live" value={stats.live} hint="Visible now" />
        <AdminStatCard label="Scheduled" value={stats.scheduled} hint="Starts later" />
        <AdminStatCard label="Expired" value={stats.expired} hint="Past end date" />
        <div className="col-span-2 sm:col-span-1">
          <AdminStatCard label="Hidden" value={stats.hidden} hint="Disabled" />
        </div>
      </div>

      {/* Toolbar — sticky so search/filters stay reachable on long lists */}
      <div className="sticky top-0 z-20 -mx-1 mb-4 flex flex-wrap items-center gap-2 border-b border-border bg-background/95 px-1 py-2 backdrop-blur supports-[backdrop-filter]:bg-background/80">
        <div className="relative flex-1 min-w-[220px]">
          <Search
            size={14}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Search sections…"
            className="w-full border border-border bg-background pl-9 pr-3 py-2 text-sm"
          />
        </div>
        <div className="inline-flex items-center gap-1 text-xs">
          <Filter size={12} className="text-muted-foreground" />
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as HomepageBlockType | "all")}
            className="border border-border bg-background px-2 py-2 text-sm"
          >
            <option value="all">All types</option>
            {BLOCK_TYPES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as BlockStatus | "all")}
            className="border border-border bg-background px-2 py-2 text-sm"
          >
            <option value="all">All statuses</option>
            <option value="live">Live</option>
            <option value="scheduled">Scheduled</option>
            <option value="expired">Expired</option>
            <option value="hidden">Hidden</option>
          </select>
        </div>
      </div>

      {/* Bulk bar */}
      {selected.size > 0 && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border border-foreground bg-neutral-50 px-3 py-2 text-xs">
          <span>
            <strong>{selected.size}</strong> selected
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => bulkSetEnabled(true)}
              className="border border-border bg-white px-3 py-1 uppercase tracking-[0.15em] hover:bg-neutral-100"
            >
              Enable
            </button>
            <button
              onClick={() => bulkSetEnabled(false)}
              className="border border-border bg-white px-3 py-1 uppercase tracking-[0.15em] hover:bg-neutral-100"
            >
              Disable
            </button>
            <button
              onClick={() => bulkDuplicate}
              className="inline-flex items-center gap-1 border border-border bg-white px-3 py-1 uppercase tracking-[0.15em] hover:bg-neutral-100"
            >
              <Copy size={11} /> Duplicate
            </button>
            <button
              onClick={() => setBatchScheduleOpen(true)}
              className="inline-flex items-center gap-1 border border-border bg-white px-3 py-1 uppercase tracking-[0.15em] hover:bg-neutral-100"
            >
              <Clock size={11} /> Schedule
            </button>

            <button
              onClick={() => setConfirm({ kind: "delete-many", ids: Array.from(selected) })}
              className="border border-destructive px-3 py-1 uppercase tracking-[0.15em] text-destructive hover:bg-destructive hover:text-destructive-foreground"
            >
              Delete
            </button>
            <button
              onClick={() => setSelected(new Set())}
              className="text-muted-foreground underline"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {q.isPending ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : q.isError ? (
        <div className="border border-red-600 bg-red-50 p-4 text-sm text-red-800">
          <p className="font-medium">Couldn't load sections.</p>
          <p className="mt-1 text-xs">{q.error instanceof Error ? q.error.message : "Unknown"}</p>
          <button
            onClick={() => q.refetch()}
            className="mt-2 border border-red-700 px-3 py-1 text-xs uppercase tracking-[0.15em] hover:bg-red-100"
          >
            Retry
          </button>
        </div>
      ) : blocks.length === 0 ? (
        <AdminEmptyState
          title="No homepage sections yet"
          description="Add your first section to start composing the homepage."
          action={
            <button
              onClick={() => setCreating(true)}
              className="btn-elenorm inline-flex items-center gap-1"
            >
              <Plus size={14} /> Create section
            </button>
          }
        />
      ) : filtered.length === 0 ? (
        <div className="border border-border p-10 text-center text-sm text-muted-foreground">
          No sections match your filters.{" "}
          <button
            onClick={() => {
              setFilter("");
              setTypeFilter("all");
              setStatusFilter("all");
            }}
            className="underline"
          >
            Clear filters
          </button>
        </div>
      ) : (
        <>
          {/* Select all header */}
          <div className="mb-2 flex items-center justify-between gap-2 border border-border bg-neutral-50 px-3 py-2 text-[11px] uppercase tracking-[0.15em] text-muted-foreground">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={allFilteredSelected}
                onChange={(e) => {
                  const next = new Set(selected);
                  if (e.target.checked) filtered.forEach((b) => next.add(b.id));
                  else filtered.forEach((b) => next.delete(b.id));
                  setSelected(next);
                }}
                aria-label="Select all"
              />
              <span>
                Showing {filtered.length} of {blocks.length}
              </span>
            </label>
            {isFiltered && (
              <span className="normal-case tracking-normal text-[11px] text-muted-foreground">
                Reordering paused while filtered
              </span>
            )}
          </div>

          <div className="space-y-2">
            {filtered.map((b, i, arr) => {
              const meta = TYPE_META.get(b.type);
              const status = computeStatus(b, now);
              const blocker = status === "live" ? renderBlocker(b) : null;
              const isProduct = !!meta?.hasProducts;
              const isFocused = focusedId === b.id;

              const src = b.config?.source?.kind ?? "manual";
              const productCount = (b.config?.product_ids ?? []).length;
              let inventoryHint: React.ReactNode = null;
              let emptyWarning: string | null = null;

              if (isProduct) {
                if (src === "manual") {
                  inventoryHint = (
                    <span>
                      Source: <strong className="text-foreground">manual</strong> · {productCount}{" "}
                      picked
                    </span>
                  );
                  if (productCount === 0) {
                    emptyWarning = "0 items in manual selection";
                  }
                } else if (src === "on_sale") {
                  inventoryHint = (
                    <span>
                      Source: <strong className="text-foreground">on_sale</strong> · {onSaleCount}{" "}
                      qualify (limit {b.config?.source?.limit ?? 8})
                    </span>
                  );
                  if (onSaleCount === 0) {
                    emptyWarning = "0 products currently on sale";
                  }
                } else if (src === "newest") {
                  inventoryHint = (
                    <span>
                      Source: <strong className="text-foreground">newest</strong> ·{" "}
                      {activeProductCount} active catalog items (limit{" "}
                      {b.config?.source?.limit ?? 8})
                    </span>
                  );
                } else if (src === "bestsellers") {
                  inventoryHint = (
                    <span>
                      Source: <strong className="text-foreground">bestsellers</strong> ·{" "}
                      {activeProductCount} active items (limit {b.config?.source?.limit ?? 8})
                    </span>
                  );
                }
              } else if ((b.type === "banner" || b.type === "hero") && !b.config?.image_url) {
                emptyWarning = "Missing image banner";
              } else if (b.type === "testimonial" && !b.config?.quote) {
                emptyWarning = "Missing quote text";
              } else if (b.type === "announcement" && !b.config?.body) {
                emptyWarning = "Missing announcement text";
              }

              const cta = b.config?.cta;
              const ctaSummary =
                !cta || cta.kind === "none"
                  ? null
                  : cta.kind === "shop"
                    ? "→ /shop"
                    : cta.kind === "custom"
                      ? `→ ${cta.href || "?"}`
                      : null;

              // Preview thumbnail
              let thumbUrl: string | null = null;
              if ((b.type === "banner" || b.type === "hero") && b.config?.image_url) {
                thumbUrl = b.config.image_url;
              } else if (isProduct) {
                const firstId = (b.config?.product_ids ?? [])[0];
                if (firstId) thumbUrl = productById.get(firstId)?.thumbnail ?? null;
              } else if (b.type === "testimonial" && b.config?.avatar_url) {
                thumbUrl = b.config.avatar_url;
              }

              const schedule = formatSchedule(b);
              const Icon = meta?.icon ?? LayoutIcon;
              const isDragOver = dragOverId === b.id && dragId !== b.id;

              return (
                <div
                  key={b.id}
                  draggable={!isFiltered}
                  onClick={() => setFocusedId(b.id)}
                  onDragStart={(e) => {
                    if (isFiltered) {
                      e.preventDefault();
                      return;
                    }
                    setDragId(b.id);
                    e.dataTransfer.effectAllowed = "move";
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                    if (dragOverId !== b.id) setDragOverId(b.id);
                  }}
                  onDragLeave={() => {
                    if (dragOverId === b.id) setDragOverId(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragId && dragId !== b.id) reorderDrag(dragId, b.id);
                    setDragId(null);
                    setDragOverId(null);
                  }}
                  onDragEnd={() => {
                    setDragId(null);
                    setDragOverId(null);
                  }}
                  className={`group flex flex-wrap items-center gap-3 border bg-white p-3 transition-colors ${
                    isDragOver
                      ? "border-foreground bg-neutral-50"
                      : isFocused
                        ? "border-foreground ring-2 ring-foreground/20 bg-neutral-50/60"
                        : "border-border"
                  } ${dragId === b.id ? "opacity-40" : ""} ${selected.has(b.id) ? "ring-2 ring-foreground/40" : ""}`}
                >
                  {/* Select */}
                  <input
                    type="checkbox"
                    checked={selected.has(b.id)}
                    onChange={(e) => {
                      const next = new Set(selected);
                      if (e.target.checked) next.add(b.id);
                      else next.delete(b.id);
                      setSelected(next);
                    }}
                    aria-label="Select section"
                    className="mt-1"
                  />

                  {/* Drag handle */}
                  <div
                    className={`flex flex-col items-center gap-1 ${
                      isFiltered
                        ? "cursor-not-allowed opacity-25"
                        : "cursor-grab text-muted-foreground group-hover:text-foreground"
                    }`}
                    title={isFiltered ? "Clear filters to reorder" : "Drag to reorder"}
                    aria-label="Drag handle"
                  >
                    <GripVertical size={14} />
                  </div>

                  {/* Arrows */}
                  <div className="flex flex-col items-center gap-1">
                    <button
                      onClick={() => move(b.id, -1)}
                      disabled={isFiltered || i === 0}
                      title={isFiltered ? "Clear filters to reorder" : "Move up"}
                      className="flex h-7 w-7 sm:h-6 sm:w-6 touch-manipulation items-center justify-center border border-border hover:bg-muted disabled:opacity-30"
                      aria-label="Move up"
                    >
                      <ArrowUp size={12} />
                    </button>
                    <button
                      onClick={() => move(b.id, 1)}
                      disabled={isFiltered || i === arr.length - 1}
                      title={isFiltered ? "Clear filters to reorder" : "Move down"}
                      className="flex h-7 w-7 sm:h-6 sm:w-6 touch-manipulation items-center justify-center border border-border hover:bg-muted disabled:opacity-30"
                      aria-label="Move down"
                    >
                      <ArrowDown size={12} />
                    </button>
                  </div>

                  {/* Thumbnail */}
                  <div className="hidden h-14 w-14 shrink-0 items-center justify-center overflow-hidden border border-border bg-muted sm:flex">
                    {thumbUrl ? (
                      <img
                        src={thumbUrl}
                        alt=""
                        className="h-full w-full object-cover"
                        loading="lazy"
                      />
                    ) : (
                      <Icon size={20} className="text-muted-foreground" />
                    )}
                  </div>

                  {/* Info */}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                        <Icon size={11} />
                        {meta?.label ?? b.type}
                      </span>
                      <StatusChip status={status} />
                      {isFocused && (
                        <span className="hidden sm:inline-block border border-foreground/30 bg-neutral-100 px-1 py-0.5 text-[9px] uppercase tracking-widest text-foreground font-mono">
                          Focused
                        </span>
                      )}
                      {blocker && (
                        <span
                          title="This section is enabled but the storefront skips it until this is filled in."
                          className="inline-flex items-center gap-1 border border-amber-600 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.15em] text-amber-800"
                        >
                          <AlertTriangle size={10} /> {blocker}
                        </span>
                      )}
                      {emptyWarning && (
                        <span
                          title="The storefront will skip this section until this requirement is met."
                          className="inline-flex items-center gap-1 border border-amber-600 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.15em] text-amber-800"
                        >
                          <AlertTriangle size={10} /> {emptyWarning}
                        </span>
                      )}
                    </div>

                    <div className="mt-0.5 truncate font-medium">
                      {b.config?.title || (
                        <span className="text-muted-foreground italic">(untitled section)</span>
                      )}
                    </div>
                    <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
                      {inventoryHint}
                      {(b.type === "faq" || b.type === "stats" || b.type === "logo_strip") && (
                        <span>
                          {(b.config?.items ?? []).length}{" "}
                          {b.type === "faq" ? "question" : b.type === "stats" ? "figure" : "logo"}
                          {(b.config?.items ?? []).length === 1 ? "" : "s"}
                        </span>
                      )}
                      {ctaSummary && <span>{ctaSummary}</span>}
                      {schedule && (
                        <span className="inline-flex items-center gap-1">
                          <Clock size={10} /> {schedule}
                        </span>
                      )}
                      {[
                        ...describeSectionShell(b.config ?? {}),
                        ...describeSectionStyle(b.config?.style, b.config?.layout),
                      ].map((s) => (
                        <span key={s} className="inline-flex items-center gap-1">
                          <Layers size={10} /> {s}
                        </span>
                      ))}
                      <span className="opacity-60">#{b.sort_order}</span>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-1">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setPreviewTarget({ type: b.type, config: b.config ?? {} });
                      }}
                      title="Quick Viewport Preview (P)"
                      aria-label="Quick Viewport Preview"
                      className="flex h-8 w-8 items-center justify-center border border-border hover:bg-muted"
                    >
                      <Monitor size={14} />
                    </button>
                    <button
                      onClick={() => toggle(b)}
                      title={b.enabled ? "Disable" : "Enable"}
                      aria-label={b.enabled ? "Disable" : "Enable"}
                      className="flex h-8 w-8 items-center justify-center border border-border hover:bg-muted"
                    >
                      {b.enabled ? <Eye size={14} /> : <EyeOff size={14} />}
                    </button>
                    <button
                      onClick={() => duplicate(b)}
                      title="Duplicate"
                      aria-label="Duplicate"
                      className="flex h-8 w-8 items-center justify-center border border-border hover:bg-muted"
                    >
                      <Copy size={14} />
                    </button>
                    <button
                      onClick={() =>
                        setEditing({
                          id: b.id,
                          type: b.type,
                          enabled: b.enabled,
                          sort_order: b.sort_order,
                          config: b.config ?? {},
                          starts_at: b.starts_at,
                          ends_at: b.ends_at,
                        })
                      }
                      className="flex items-center gap-1 border border-border px-3 py-1.5 text-xs uppercase tracking-[0.15em] hover:bg-muted"
                    >
                      <Pencil size={12} /> Edit
                    </button>
                    <button
                      onClick={() =>
                        setConfirm({
                          kind: "delete-one",
                          id: b.id,
                          title: b.config?.title || meta?.label || "section",
                        })
                      }
                      title="Delete"
                      aria-label="Delete"
                      className="flex h-8 w-8 items-center justify-center border border-destructive text-destructive hover:bg-destructive hover:text-destructive-foreground"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Type picker for new sections */}
      {creating && (
        <TypePickerDialog
          onCancel={() => setCreating(false)}
          onPickBundle={insertCampaignBundle}
          onPick={(type) => {
            const newIsProduct = ["featured", "bestsellers", "new", "flashsale"].includes(type);
            setCreating(false);
            setEditing({
              ...EMPTY,
              type,
              sort_order: (sorted[sorted.length - 1]?.sort_order ?? 0) + 10,
              config: {
                title: "",
                eyebrow: "",
                cta: { kind: newIsProduct ? "shop" : "none" },
                source: newIsProduct
                  ? { kind: DEFAULT_SOURCE_BY_TYPE[type] ?? "manual", limit: 8 }
                  : undefined,
                columns: newIsProduct ? 4 : undefined,
                product_ids: newIsProduct ? [] : undefined,
              },
            });
          }}
        />
      )}

      {editing && (
        <BlockEditor
          draft={editing}
          products={productList}
          onCancel={() => setEditing(null)}
          onSave={persist}
        />
      )}

      {/* Standalone Quick Viewport Preview from Sections Ledger */}
      {previewTarget && (
        <HomepageLivePreview
          open={!!previewTarget}
          type={previewTarget.type}
          config={previewTarget.config}
          products={productList}
          onClose={() => setPreviewTarget(null)}
        />
      )}

      {/* Campaign Batch Scheduling */}
      <BatchScheduleModal
        open={batchScheduleOpen}
        selectedCount={selected.size}
        onClose={() => setBatchScheduleOpen(false)}
        onApply={batchSchedule}
      />

      {/* Keyboard Shortcuts Help */}
      <KeyboardHelpModal open={showKeyboardHelp} onClose={() => setShowKeyboardHelp(false)} />

      <AdminConfirmDialog
        open={!!confirm}
        title={confirm?.kind === "delete-many" ? "Delete sections?" : "Delete section?"}
        description={
          confirm?.kind === "delete-many"
            ? `Permanently remove ${confirm.ids.length} section${confirm.ids.length > 1 ? "s" : ""}? This cannot be undone.`
            : confirm?.kind === "delete-one"
              ? `Permanently remove "${confirm.title}"? This cannot be undone.`
              : ""
        }
        confirmLabel="Delete"
        destructive
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          if (!confirm) return;
          const ids = confirm.kind === "delete-one" ? [confirm.id] : confirm.ids;
          setConfirm(null);
          await doDelete(ids);
        }}
      />
    </AdminShell>
  );
}

// ---------------- Type picker ----------------

function TypePickerDialog({
  onCancel,
  onPick,
  onPickBundle,
}: {
  onCancel: () => void;
  onPick: (t: HomepageBlockType) => void;
  onPickBundle: (bundle: CampaignBundle) => void;
}) {
  const [mainTab, setMainTab] = useState<"single" | "bundles">("single");
  const [term, setTerm] = useState("");
  const [cat, setCat] = useState<BlockCategory | "all" | "recommended">("all");

  const matches = useMemo(() => {
    const t = term.trim().toLowerCase();
    return BLOCK_TYPES.filter((b) => {
      if (cat === "recommended" && !b.recommended) return false;
      if (cat !== "all" && cat !== "recommended" && b.category !== cat) return false;
      if (!t) return true;
      return `${b.label} ${b.desc} ${b.id}`.toLowerCase().includes(t);
    });
  }, [term, cat]);

  const grouped = useMemo(() => {
    return CATEGORY_ORDER.map((c) => ({
      category: c,
      items: matches.filter((m) => m.category === c),
    })).filter((g) => g.items.length > 0);
  }, [matches]);

  const chips: { id: BlockCategory | "all" | "recommended"; label: string }[] = [
    { id: "all", label: "All" },
    { id: "recommended", label: "Recommended" },
    ...CATEGORY_ORDER.map((c) => ({ id: c, label: CATEGORY_LABELS[c] })),
  ];

  return (
    <AdminModal
      open
      onClose={onCancel}
      title="Add a homepage section"
      description="Choose a standalone section layout or deploy a pre-configured multi-block campaign drop."
      size="xl"
    >
      <div className="space-y-4">
        {/* Main tabs */}
        <div className="flex border-b border-border text-xs uppercase tracking-[0.18em]">
          <button
            type="button"
            onClick={() => setMainTab("single")}
            className={`border-b-2 px-4 py-2 font-semibold transition-colors ${
              mainTab === "single"
                ? "border-foreground text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            Single Sections
          </button>
          <button
            type="button"
            onClick={() => setMainTab("bundles")}
            className={`inline-flex items-center gap-1.5 border-b-2 px-4 py-2 font-semibold transition-colors ${
              mainTab === "bundles"
                ? "border-foreground text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            <Sparkles size={12} />
            <span>Campaign Bundles</span>
            <span className="border border-border bg-neutral-100 px-1 py-0.5 text-[9px] font-normal">
              4 Drops
            </span>
          </button>
        </div>

        {mainTab === "bundles" ? (
          <div className="space-y-4 pt-1">
            <p className="text-xs text-muted-foreground">
              Deploy cohesive multi-section campaigns with 1 click. All sections are created enabled
              and appended in sequence.
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              {CAMPAIGN_BUNDLES.map((b) => (
                <div
                  key={b.id}
                  className="flex flex-col justify-between border border-border bg-white p-4 transition-colors hover:border-foreground"
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <h4 className="text-sm font-semibold uppercase tracking-wide">{b.name}</h4>
                      {b.badge && (
                        <span className="border border-foreground bg-foreground px-1.5 py-0.5 text-[9px] uppercase tracking-widest text-background">
                          {b.badge}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs font-medium text-neutral-800">{b.tagline}</p>
                    <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                      {b.description}
                    </p>

                    {/* Wireframe sequence */}
                    <div className="mt-3 border-t border-border pt-3">
                      <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">
                        Included Sections ({b.sectionCount})
                      </p>
                      <div className="flex items-center gap-2 overflow-x-auto pb-1">
                        {b.blocks.map((blk, idx) => (
                          <div key={idx} className="flex items-center gap-1 shrink-0">
                            <SectionWireframeIcon type={blk.type} className="h-8 w-12" />
                            {idx < b.blocks.length - 1 && (
                              <span className="text-[10px] text-muted-foreground">→</span>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 pt-2">
                    <button
                      type="button"
                      onClick={() => onPickBundle(b)}
                      className="w-full btn-elenorm py-2 text-xs"
                    >
                      Deploy Bundle ({b.sectionCount} Sections)
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <>
            {/* Search */}
            <div className="relative">
              <Search
                size={14}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
              />
              <input
                autoFocus
                value={term}
                onChange={(e) => setTerm(e.target.value)}
                placeholder="Search section types…"
                className="w-full border border-border bg-background py-2 pl-9 pr-3 text-sm"
              />
            </div>

            {/* Category chips — horizontally scrollable on mobile, never clipped */}
            <div className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
              {chips.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCat(c.id)}
                  className={`shrink-0 border px-3 py-1.5 text-[10px] uppercase tracking-[0.15em] transition-colors ${
                    cat === c.id
                      ? "border-foreground bg-foreground text-background"
                      : "border-border hover:bg-muted"
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>

            {grouped.length === 0 ? (
              <p className="border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
                No section types match “{term}”.
              </p>
            ) : (
              grouped.map((g) => (
                <div key={g.category}>
                  <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                    {CATEGORY_LABELS[g.category]}
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {g.items.map((t) => (
                      <button
                        key={t.id}
                        onClick={() => onPick(t.id)}
                        className="group flex items-start gap-3 border border-border bg-background p-3 text-left transition-colors hover:border-foreground hover:bg-muted/50"
                      >
                        <SectionWireframeIcon
                          type={t.id}
                          className="group-hover:border-foreground"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold">
                            {t.label}
                            {t.recommended && (
                              <span className="border border-border px-1 py-0.5 text-[9px] uppercase tracking-[0.15em] text-muted-foreground">
                                Popular
                              </span>
                            )}
                          </p>
                          <p className="mt-0.5 text-[11px] text-muted-foreground">{t.desc}</p>
                          <p className="mt-1 text-[10px] uppercase tracking-[0.13em] text-muted-foreground">
                            {t.requires.length
                              ? `Needs: ${t.requires.join(", ")}`
                              : "No setup needed"}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              ))
            )}
          </>
        )}
      </div>
    </AdminModal>
  );
}

// ---------------- Editor ----------------

function BlockEditor({
  draft,
  products,
  onCancel,
  onSave,
}: {
  draft: Draft;
  products: ProductLite[];
  onCancel: () => void;
  onSave: (d: Draft) => void;
}) {
  const [d, setD] = useState<Draft>(draft);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const initialRef = useRef(JSON.stringify(draft));
  const dirty = useMemo(() => JSON.stringify(d) !== initialRef.current, [d]);

  const typeInfo = TYPE_META.get(d.type);
  const isProduct = !!typeInfo?.hasProducts;
  const sourceKind = d.config?.source?.kind ?? "manual";
  const ctaKind: CtaKind = d.config?.cta?.kind ?? (isProduct ? "shop" : "none");

  const [filter, setFilter] = useState("");
  const selectedIds = useMemo(() => d.config?.product_ids ?? [], [d.config?.product_ids]);
  const selectedById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const setConfig = useCallback((patch: Partial<HomepageBlockConfig>) => {
    setD((prev) => ({ ...prev, config: { ...prev.config, ...patch } }));
  }, []);
  const setCta = useCallback((patch: Partial<NonNullable<HomepageBlockConfig["cta"]>>) => {
    setD((prev) => ({
      ...prev,
      config: { ...prev.config, cta: { ...(prev.config.cta ?? { kind: "none" }), ...patch } },
    }));
  }, []);
  const setStyle = useCallback((patch: Partial<NonNullable<HomepageBlockConfig["style"]>>) => {
    setD((prev) => ({
      ...prev,
      config: { ...prev.config, style: { ...(prev.config.style ?? {}), ...patch } },
    }));
  }, []);
  const setLayout = useCallback((patch: Partial<NonNullable<HomepageBlockConfig["layout"]>>) => {
    setD((prev) => ({
      ...prev,
      config: { ...prev.config, layout: { ...(prev.config.layout ?? {}), ...patch } },
    }));
  }, []);
  const setSource = useCallback((patch: Partial<NonNullable<HomepageBlockConfig["source"]>>) => {
    setD((prev) => ({
      ...prev,
      config: {
        ...prev.config,
        source: { ...(prev.config.source ?? { kind: "manual" }), ...patch },
      },
    }));
  }, []);

  // ---- Repeatable items (FAQ rows / stat figures / logo tiles) ----
  const isItemList = d.type === "faq" || d.type === "stats" || d.type === "logo_strip";
  const listItems: HomepageBlockItem[] = d.config?.items ?? [];
  const itemCopy =
    d.type === "faq"
      ? {
          heading: "Questions",
          noun: "question",
          hint: "Each row becomes an expandable question on the storefront.",
          titleLabel: "Question",
          titlePlaceholder: "How long does delivery take?",
        }
      : d.type === "stats"
        ? {
            heading: "Figures",
            noun: "figure",
            hint: "Short, verifiable numbers work best — avoid claims you can't back.",
            titleLabel: "Label",
            titlePlaceholder: "Orders delivered",
          }
        : {
            heading: "Logos",
            noun: "logo",
            hint: "Transparent PNG or SVG logos render best in the grayscale strip.",
            titleLabel: "Name (used as alt text)",
            titlePlaceholder: "Pathao",
          };

  function patchItem(idx: number, patch: Partial<HomepageBlockItem>) {
    setConfig({ items: listItems.map((it, i) => (i === idx ? { ...it, ...patch } : it)) });
  }
  function moveItem(idx: number, dir: -1 | 1) {
    const arr = [...listItems];
    const j = idx + dir;
    if (j < 0 || j >= arr.length) return;
    [arr[idx], arr[j]] = [arr[j], arr[idx]];
    setConfig({ items: arr });
  }

  function changeType(newType: HomepageBlockType) {
    const newIsProduct = ["featured", "bestsellers", "new", "flashsale"].includes(newType);
    setD((prev) => ({
      ...prev,
      type: newType,
      config: {
        ...prev.config,
        source: newIsProduct
          ? (prev.config.source ?? { kind: DEFAULT_SOURCE_BY_TYPE[newType] ?? "manual", limit: 8 })
          : undefined,
        cta: prev.config.cta ?? { kind: newIsProduct ? "shop" : "none" },
      },
    }));
  }

  function addProduct(id: string) {
    const cur = new Set(selectedIds);
    if (cur.has(id)) return;
    setConfig({ product_ids: [...selectedIds, id] });
  }
  function removeProduct(id: string) {
    setConfig({ product_ids: selectedIds.filter((x) => x !== id) });
  }
  function moveProduct(id: string, dir: -1 | 1) {
    const arr = [...selectedIds];
    const i = arr.indexOf(id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= arr.length) return;
    [arr[i], arr[j]] = [arr[j], arr[i]];
    setConfig({ product_ids: arr });
  }

  const available = products
    .filter(
      (p) =>
        !filter.trim() ||
        p.name.toLowerCase().includes(filter.toLowerCase()) ||
        p.slug.toLowerCase().includes(filter.toLowerCase()),
    )
    .filter((p) => !selectedIds.includes(p.id))
    .slice(0, 60);

  // Validation
  const issues: string[] = [];
  // trust_badges renders its own configured strip and never shows a heading, so
  // an empty title there is correct rather than a problem to flag. Rich text is
  // free-standing copy and may legitimately run without a heading too.
  if (d.type !== "trust_badges" && d.type !== "richtext" && !d.config?.title?.trim())
    issues.push("Section title is empty.");
  if ((d.type === "banner" || d.type === "hero") && !d.config?.image_url?.trim())
    issues.push("Image is required for banner/hero sections.");
  if ((d.type === "richtext" || d.type === "split") && !d.config?.content?.trim())
    issues.push("Body copy is required for this section.");
  if (d.type === "split" && !d.config?.image_url?.trim())
    issues.push("Image is required for a split section.");
  if (d.type === "video" && !d.config?.video_url?.trim()) issues.push("Video URL is required.");
  if (d.type === "countdown") {
    const to = (d.config?.countdown_to || "").trim();
    if (!to) issues.push("Pick the date and time the countdown ends.");
    else if (Number.isNaN(Date.parse(to))) issues.push("Countdown deadline is not a valid date.");
  }

  if (isProduct && sourceKind === "manual" && selectedIds.length === 0)
    issues.push("Manual product source has no products picked.");
  if (ctaKind === "custom") {
    const href = (d.config?.cta?.href || "").trim();
    if (!href) issues.push("Custom CTA has no URL.");
    else if (!href.startsWith("/") && !/^https?:\/\//i.test(href))
      issues.push("Custom CTA URL must start with '/' or 'http(s)://'.");
  }
  if (d.starts_at && d.ends_at && Date.parse(d.starts_at) >= Date.parse(d.ends_at))
    issues.push("Schedule end must be after start.");
  if (isItemList) {
    const usable = listItems.filter((it) =>
      d.type === "faq"
        ? it.title?.trim() && it.body?.trim()
        : d.type === "stats"
          ? it.value?.trim()
          : it.image_url?.trim(),
    );
    if (usable.length === 0)
      issues.push(
        d.type === "faq"
          ? "Add at least one question with an answer."
          : d.type === "stats"
            ? "Add at least one figure."
            : "Add at least one logo image.",
      );
  }

  function handleCancel() {
    if (dirty) {
      setConfirmDiscard(true);
      return;
    }
    onCancel();
  }

  // A brand-new section must always be savable: zero-config types such as
  // Trust badges start out "clean", which previously left Save permanently
  // disabled and made those sections impossible to create.
  const isNew = !d.id;
  const footer = (
    <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
      <span className="text-[11px] uppercase tracking-[0.15em] text-muted-foreground">
        {isNew ? "Not created yet" : dirty ? "Unsaved changes" : "All changes saved"}
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setPreviewOpen(true)}
          className="flex-1 inline-flex items-center justify-center gap-1.5 border border-border px-3 py-2 text-sm hover:bg-muted sm:flex-none"
          title="Open real-time viewport preview (Desktop / Tablet / Mobile)"
        >
          <Monitor size={14} /> Preview
        </button>
        <button
          onClick={handleCancel}
          className="flex-1 border border-border px-4 py-2 text-sm hover:bg-muted sm:flex-none"
        >
          Cancel
        </button>
        <button
          onClick={() => onSave(d)}
          disabled={!isNew && !dirty}
          className="btn-elenorm flex-1 disabled:cursor-not-allowed disabled:opacity-40 sm:flex-none"
        >
          {isNew ? "Create section" : "Save section"}
        </button>
      </div>
    </div>
  );

  return (
    <>
      <AdminModal
        open
        onClose={handleCancel}
        title={
          <div className="flex flex-wrap items-center gap-2">
            <span>{d.id ? "Edit section" : "New section"}</span>
            {dirty && (
              <span className="text-[10px] font-normal uppercase tracking-[0.18em] text-amber-700">
                · Unsaved
              </span>
            )}
            <button
              type="button"
              onClick={() => setPreviewOpen(true)}
              className="inline-flex items-center gap-1 border border-border bg-neutral-100 px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] hover:bg-neutral-200"
              title="Preview section across Desktop, Tablet, and Mobile"
            >
              <Monitor size={11} /> Live Preview
            </button>
          </div>
        }
        meta={typeInfo?.label}
        size="xl"
        footer={footer}
      >
        <div className="space-y-6">
          {/* Validation banner */}
          {issues.length > 0 && (
            <div className="border border-amber-500 bg-amber-50 p-3 text-xs text-amber-900">
              <p className="font-semibold uppercase tracking-[0.15em]">Review before saving</p>
              <ul className="mt-1 list-disc pl-5">
                {issues.map((issue, i) => (
                  <li key={i}>{issue}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Type */}
          <div>
            <label className="block text-xs uppercase tracking-widest text-muted-foreground">
              Type
            </label>
            <select
              value={d.type}
              onChange={(e) => changeType(e.target.value as HomepageBlockType)}
              className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
            >
              {BLOCK_TYPES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
            <p className="mt-1 text-[11px] text-muted-foreground">{typeInfo?.desc}</p>
          </div>

          {/* Header */}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="text-xs uppercase tracking-widest text-muted-foreground">
                Eyebrow (small label)
              </span>
              <input
                value={d.config?.eyebrow ?? ""}
                onChange={(e) => setConfig({ eyebrow: e.target.value })}
                className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-sm">
              <span className="text-xs uppercase tracking-widest text-muted-foreground">
                Section title
              </span>
              <input
                value={d.config?.title ?? ""}
                onChange={(e) => setConfig({ title: e.target.value })}
                placeholder={typeInfo?.label}
                className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
              />
            </label>
          </div>

          {/* Scheduling */}
          <div className="border border-border p-4">
            <p className="text-xs font-semibold uppercase tracking-[0.16em]">Schedule (optional)</p>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Leave empty to always show. Section only appears on the storefront between these
              dates.
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="text-xs uppercase tracking-widest text-muted-foreground">
                  Starts at
                </span>
                <input
                  type="datetime-local"
                  value={isoToLocalInput(d.starts_at)}
                  onChange={(e) =>
                    setD((p) => ({ ...p, starts_at: localInputToIso(e.target.value) }))
                  }
                  className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                />
              </label>
              <label className="block text-sm">
                <span className="text-xs uppercase tracking-widest text-muted-foreground">
                  Ends at
                </span>
                <input
                  type="datetime-local"
                  value={isoToLocalInput(d.ends_at)}
                  onChange={(e) =>
                    setD((p) => ({ ...p, ends_at: localInputToIso(e.target.value) }))
                  }
                  className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                />
              </label>
            </div>
            {(d.starts_at || d.ends_at) && (
              <button
                type="button"
                onClick={() => setD((p) => ({ ...p, starts_at: null, ends_at: null }))}
                className="mt-3 text-[11px] uppercase tracking-[0.15em] text-muted-foreground underline"
              >
                Clear schedule
              </button>
            )}
          </div>

          {/* Repeatable items — FAQ rows / stat figures / logo tiles */}
          {isItemList && (
            <div className="border border-border p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.16em]">
                    {itemCopy.heading}
                  </p>
                  <p className="mt-1 text-[11px] text-muted-foreground">{itemCopy.hint}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setConfig({ items: [...listItems, {}] })}
                  disabled={listItems.length >= 16}
                  className="inline-flex items-center gap-1 border border-border px-3 py-1.5 text-xs uppercase tracking-[0.15em] hover:bg-muted disabled:opacity-40"
                >
                  <Plus size={12} /> Add {itemCopy.noun}
                </button>
              </div>

              {listItems.length === 0 ? (
                <div className="mt-4 border border-dashed border-border px-4 py-6 text-center">
                  <p className="text-xs text-muted-foreground">
                    No {itemCopy.noun}s yet — this section stays hidden on the storefront until you
                    add one.
                  </p>
                  {ITEM_TEMPLATES[d.type as keyof typeof ITEM_TEMPLATES] && (
                    <button
                      type="button"
                      onClick={() =>
                        setConfig({
                          items: ITEM_TEMPLATES[d.type as keyof typeof ITEM_TEMPLATES].map((x) => ({
                            ...x,
                          })),
                        })
                      }
                      className="mt-3 inline-flex items-center gap-1 border border-border px-3 py-1.5 text-[11px] uppercase tracking-[0.15em] hover:bg-muted"
                    >
                      <Sparkles size={12} /> Start from template
                    </button>
                  )}
                </div>
              ) : (
                <div className="mt-4 space-y-3">
                  {listItems.map((it, idx) => (
                    <div key={idx} className="border border-border p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
                          {itemCopy.noun} {idx + 1}
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => moveItem(idx, -1)}
                            disabled={idx === 0}
                            aria-label="Move up"
                            className="flex h-6 w-6 items-center justify-center border border-border hover:bg-muted disabled:opacity-30"
                          >
                            <ArrowUp size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveItem(idx, 1)}
                            disabled={idx === listItems.length - 1}
                            aria-label="Move down"
                            className="flex h-6 w-6 items-center justify-center border border-border hover:bg-muted disabled:opacity-30"
                          >
                            <ArrowDown size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setConfig({ items: listItems.filter((_, i) => i !== idx) })
                            }
                            aria-label="Remove"
                            className="flex h-6 w-6 items-center justify-center border border-destructive text-destructive hover:bg-destructive hover:text-destructive-foreground"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>

                      <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        {d.type === "stats" && (
                          <label className="block text-sm">
                            <span className="text-[11px] uppercase tracking-widest text-muted-foreground">
                              Figure
                            </span>
                            <input
                              value={it.value ?? ""}
                              onChange={(e) => patchItem(idx, { value: e.target.value })}
                              placeholder="12,000+"
                              className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                            />
                          </label>
                        )}
                        <label className="block text-sm">
                          <span className="text-[11px] uppercase tracking-widest text-muted-foreground">
                            {itemCopy.titleLabel}
                          </span>
                          <input
                            value={it.title ?? ""}
                            onChange={(e) => patchItem(idx, { title: e.target.value })}
                            placeholder={itemCopy.titlePlaceholder}
                            className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                          />
                        </label>
                        {d.type === "logo_strip" && (
                          <>
                            <label className="block text-sm">
                              <span className="text-[11px] uppercase tracking-widest text-muted-foreground">
                                Logo image URL
                              </span>
                              <input
                                value={it.image_url ?? ""}
                                onChange={(e) => patchItem(idx, { image_url: e.target.value })}
                                placeholder="https://assets.elenormbd.shop/…"
                                className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                              />
                            </label>
                            <label className="block text-sm">
                              <span className="text-[11px] uppercase tracking-widest text-muted-foreground">
                                Link (optional)
                              </span>
                              <input
                                value={it.href ?? ""}
                                onChange={(e) => patchItem(idx, { href: e.target.value })}
                                placeholder="/shop or https://…"
                                className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                              />
                            </label>
                          </>
                        )}
                        {d.type !== "logo_strip" && (
                          <label className="block text-sm sm:col-span-2">
                            <span className="text-[11px] uppercase tracking-widest text-muted-foreground">
                              {d.type === "faq" ? "Answer" : "Sub-label (optional)"}
                            </span>
                            <textarea
                              value={it.body ?? ""}
                              onChange={(e) => patchItem(idx, { body: e.target.value })}
                              rows={d.type === "faq" ? 3 : 2}
                              className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                            />
                          </label>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {d.type === "faq" && (
                <label className="mt-4 flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={d.config?.faq_schema !== false}
                    onChange={(e) => setConfig({ faq_schema: e.target.checked })}
                  />
                  Emit FAQ structured data (helps Google show these as rich results)
                </label>
              )}
            </div>
          )}

          {/* Design: background · width · alignment · divider · heading size */}
          <details className="border border-border">
            <summary className="cursor-pointer list-none px-4 py-3">
              <span className="text-xs font-semibold uppercase tracking-[0.16em]">Design</span>
              <span className="ml-2 text-[11px] text-muted-foreground">
                {describeSectionStyle(d.config?.style, d.config?.layout).join(" · ") ||
                  "Store defaults"}
              </span>
            </summary>
            <div className="space-y-4 border-t border-border p-4">
              <p className="text-[11px] text-muted-foreground">
                Leave everything on its default to keep this section looking exactly as it does
                today. Changes apply to this section only.
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-sm">
                  <span className="text-[11px] uppercase tracking-widest text-muted-foreground">
                    Background
                  </span>
                  <select
                    value={d.config?.style?.background ?? "default"}
                    onChange={(e) => setStyle({ background: e.target.value as BlockBackground })}
                    className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                  >
                    {(["default", "muted", "inverted"] as BlockBackground[]).map((b) => (
                      <option key={b} value={b}>
                        {BACKGROUND_LABELS[b]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-sm">
                  <span className="text-[11px] uppercase tracking-widest text-muted-foreground">
                    Content width
                  </span>
                  <select
                    value={d.config?.style?.width ?? "default"}
                    onChange={(e) => setStyle({ width: e.target.value as BlockWidth })}
                    className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                  >
                    {(["narrow", "default", "wide", "full"] as BlockWidth[]).map((w) => (
                      <option key={w} value={w}>
                        {WIDTH_LABELS[w]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-sm">
                  <span className="text-[11px] uppercase tracking-widest text-muted-foreground">
                    Text alignment
                  </span>
                  <select
                    value={d.config?.style?.align ?? "left"}
                    onChange={(e) => setStyle({ align: e.target.value as "left" | "center" })}
                    className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                  >
                    <option value="left">Left</option>
                    <option value="center">Centered</option>
                  </select>
                </label>
                <label className="block text-sm">
                  <span className="text-[11px] uppercase tracking-widest text-muted-foreground">
                    Top divider
                  </span>
                  <select
                    value={d.config?.style?.divider ?? "default"}
                    onChange={(e) => setStyle({ divider: e.target.value as BlockDivider })}
                    className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                  >
                    {(["default", "none", "strong"] as BlockDivider[]).map((v) => (
                      <option key={v} value={v}>
                        {DIVIDER_LABELS[v]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-sm">
                  <span className="text-[11px] uppercase tracking-widest text-muted-foreground">
                    Heading size
                  </span>
                  <select
                    value={d.config?.style?.heading_size ?? "md"}
                    onChange={(e) => setStyle({ heading_size: e.target.value as BlockHeadingSize })}
                    className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                  >
                    {(["sm", "md", "lg"] as BlockHeadingSize[]).map((v) => (
                      <option key={v} value={v}>
                        {HEADING_SIZE_LABELS[v]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>
          </details>

          {/* Advanced: device visibility · spacing · animation · anchor */}
          <details className="border border-border">
            <summary className="cursor-pointer list-none px-4 py-3">
              <span className="text-xs font-semibold uppercase tracking-[0.16em]">
                Advanced layout
              </span>
              <span className="ml-2 text-[11px] text-muted-foreground">
                {describeSectionShell(d.config ?? {}).join(" · ") || "Defaults"}
              </span>
            </summary>
            <div className="space-y-4 border-t border-border p-4">
              {/* Device visibility */}
              <div>
                <p className="text-[11px] uppercase tracking-widest text-muted-foreground">
                  Show on devices
                </p>
                <div className="mt-2 grid gap-2 sm:grid-cols-3">
                  {(
                    [
                      ["mobile", "Mobile", Smartphone],
                      ["tablet", "Tablet", Tablet],
                      ["desktop", "Desktop", Monitor],
                    ] as const
                  ).map(([key, label, Icon]) => {
                    const on = d.config?.devices?.[key] !== false;
                    return (
                      <button
                        key={key}
                        type="button"
                        aria-pressed={on}
                        onClick={() =>
                          setConfig({
                            devices: { ...(d.config?.devices ?? {}), [key]: !on },
                          })
                        }
                        className={`flex items-center justify-center gap-2 border px-3 py-2 text-xs uppercase tracking-[0.15em] transition-colors ${
                          on
                            ? "border-foreground bg-foreground text-background"
                            : "border-border text-muted-foreground hover:bg-muted"
                        }`}
                      >
                        <Icon size={14} />
                        {label}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-1.5 text-[11px] text-muted-foreground">
                  Hidden devices use CSS breakpoints, so the section never flashes before
                  disappearing.
                </p>
              </div>

              {/* Spacing */}
              <div className="grid gap-3 sm:grid-cols-2">
                {(
                  [
                    ["top", "Extra space above"],
                    ["bottom", "Extra space below"],
                  ] as const
                ).map(([edge, label]) => (
                  <label key={edge} className="block text-sm">
                    <span className="text-[11px] uppercase tracking-widest text-muted-foreground">
                      {label}
                    </span>
                    <select
                      value={d.config?.spacing?.[edge] ?? ""}
                      onChange={(e) =>
                        setConfig({
                          spacing: {
                            ...(d.config?.spacing ?? {}),
                            [edge]: e.target.value
                              ? (e.target.value as BlockSpacingStep)
                              : undefined,
                          },
                        })
                      }
                      className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                    >
                      <option value="">Section default</option>
                      {SPACING_STEPS.map((s) => (
                        <option key={s} value={s}>
                          {SPACING_LABELS[s]}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>

              {/* Animation + anchor */}
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-sm">
                  <span className="text-[11px] uppercase tracking-widest text-muted-foreground">
                    Entrance animation
                  </span>
                  <select
                    value={d.config?.animation ?? "none"}
                    onChange={(e) => setConfig({ animation: e.target.value as BlockAnimation })}
                    className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                  >
                    {(["none", "fade", "rise"] as BlockAnimation[]).map((a) => (
                      <option key={a} value={a}>
                        {ANIMATION_LABELS[a]}
                      </option>
                    ))}
                  </select>
                  <span className="mt-1 block text-[11px] text-muted-foreground">
                    Respects the visitor's reduced-motion setting.
                  </span>
                </label>
                <label className="block text-sm">
                  <span className="text-[11px] uppercase tracking-widest text-muted-foreground">
                    Anchor link id
                  </span>
                  <input
                    value={d.config?.anchor_id ?? ""}
                    onChange={(e) => setConfig({ anchor_id: e.target.value })}
                    placeholder="new-arrivals"
                    className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                  />
                  <span className="mt-1 block text-[11px] text-muted-foreground">
                    {normalizeAnchorId(d.config?.anchor_id)
                      ? `Links to /#${normalizeAnchorId(d.config?.anchor_id)}`
                      : "Optional — lets you deep-link to this section."}
                  </span>
                </label>
              </div>
            </div>
          </details>

          {/* Products source */}
          {isProduct && (
            <div className="border border-border p-4">
              <p className="text-xs font-semibold uppercase tracking-[0.16em]">Products</p>
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                <label className="block text-sm sm:col-span-2">
                  <span className="text-xs uppercase tracking-widest text-muted-foreground">
                    Source
                  </span>
                  <select
                    value={sourceKind}
                    onChange={(e) => setSource({ kind: e.target.value as SourceKind })}
                    className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                  >
                    <option value="manual">Manual — I pick products</option>
                    <option value="newest">Newest — most recent products</option>
                    <option value="on_sale">On sale — active discounts</option>
                    <option value="bestsellers">Best sellers — from paid orders (60d)</option>
                  </select>
                </label>
                <label className="block text-sm">
                  <span className="text-xs uppercase tracking-widest text-muted-foreground">
                    Limit
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={24}
                    value={d.config?.source?.limit ?? 8}
                    onChange={(e) =>
                      setSource({
                        limit: Math.max(1, Math.min(24, parseInt(e.target.value || "8", 10))),
                      })
                    }
                    className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                  />
                </label>
              </div>

              {/* Dynamic Merchandising Inventory Intel */}
              {sourceKind === "on_sale" && (
                <div
                  className={`mt-3 flex items-center gap-2 p-2.5 text-xs border ${
                    products.filter((p) => (p.compare_at_price_bdt ?? 0) > p.price_bdt).length > 0
                      ? "border-neutral-300 bg-neutral-50 text-foreground"
                      : "border-amber-500 bg-amber-50 text-amber-900"
                  }`}
                >
                  <AlertTriangle
                    size={13}
                    className={
                      products.filter((p) => (p.compare_at_price_bdt ?? 0) > p.price_bdt).length > 0
                        ? "text-neutral-500"
                        : "text-amber-700"
                    }
                  />
                  <span>
                    <strong>
                      {products.filter((p) => (p.compare_at_price_bdt ?? 0) > p.price_bdt).length}
                    </strong>{" "}
                    product
                    {products.filter((p) => (p.compare_at_price_bdt ?? 0) > p.price_bdt).length ===
                    1
                      ? ""
                      : "s"}{" "}
                    currently qualify for on-sale (compare_at_price_bdt &gt; price_bdt).
                  </span>
                </div>
              )}
              {sourceKind === "newest" && (
                <div className="mt-3 flex items-center gap-2 border border-neutral-300 bg-neutral-50 p-2.5 text-xs text-foreground">
                  <span className="font-semibold uppercase tracking-[0.12em]">Live Catalog:</span>
                  <span>
                    <strong>{products.filter((p) => p.active !== false).length}</strong> active
                    products in catalog.
                  </span>
                </div>
              )}
              {sourceKind === "bestsellers" && (
                <div className="mt-3 flex items-center gap-2 border border-neutral-300 bg-neutral-50 p-2.5 text-xs text-foreground">
                  <span className="font-semibold uppercase tracking-[0.12em]">Live Catalog:</span>
                  <span>Sourced dynamically from paid orders over the trailing 60 days.</span>
                </div>
              )}

              {sourceKind === "manual" && (
                <div className="mt-4">
                  <p className="text-[11px] uppercase tracking-[0.15em] text-muted-foreground">
                    Selected ({selectedIds.length})
                  </p>
                  {selectedIds.length === 0 ? (
                    <p className="mt-2 border border-dashed border-border p-3 text-xs text-muted-foreground">
                      No products picked yet.
                    </p>
                  ) : (
                    <ul className="mt-2 divide-y divide-border border border-border">
                      {selectedIds.map((id, i) => {
                        const p = selectedById.get(id);
                        return (
                          <li key={id} className="flex items-center gap-3 p-2">
                            <span className="w-6 text-right text-[11px] text-muted-foreground">
                              {i + 1}
                            </span>
                            <div className="h-10 w-10 shrink-0 overflow-hidden border border-border bg-muted">
                              {p?.thumbnail && (
                                <img
                                  src={p.thumbnail}
                                  alt=""
                                  className="h-full w-full object-cover"
                                />
                              )}
                            </div>
                            <div className="min-w-0 flex-1 text-sm">
                              <p className="truncate">{p?.name ?? "(missing)"}</p>
                              <p className="truncate text-[11px] text-muted-foreground">
                                {p?.slug ?? id}
                              </p>
                            </div>
                            <button
                              onClick={() => moveProduct(id, -1)}
                              disabled={i === 0}
                              className="flex h-7 w-7 items-center justify-center border border-border disabled:opacity-30"
                              aria-label="Move up"
                            >
                              <ArrowUp size={12} />
                            </button>
                            <button
                              onClick={() => moveProduct(id, 1)}
                              disabled={i === selectedIds.length - 1}
                              className="flex h-7 w-7 items-center justify-center border border-border disabled:opacity-30"
                              aria-label="Move down"
                            >
                              <ArrowDown size={12} />
                            </button>
                            <button
                              onClick={() => removeProduct(id)}
                              className="flex h-7 w-7 items-center justify-center border border-border text-destructive"
                              aria-label="Remove"
                            >
                              <X size={12} />
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  <div className="mt-4">
                    <div className="flex items-center justify-between">
                      <p className="text-[11px] uppercase tracking-[0.15em] text-muted-foreground">
                        Add products
                      </p>
                      <input
                        value={filter}
                        onChange={(e) => setFilter(e.target.value)}
                        placeholder="Search…"
                        className="border border-border bg-background px-2 py-1 text-xs"
                      />
                    </div>
                    <div className="mt-2 max-h-64 overflow-y-auto border border-border">
                      {available.length === 0 ? (
                        <p className="p-3 text-xs text-muted-foreground">No matching products.</p>
                      ) : (
                        available.map((p) => (
                          <button
                            key={p.id}
                            onClick={() => addProduct(p.id)}
                            className="flex w-full items-center gap-3 border-b border-border p-2 text-left last:border-0 hover:bg-muted"
                          >
                            <div className="h-10 w-10 shrink-0 overflow-hidden border border-border bg-muted">
                              {p.thumbnail && (
                                <img
                                  src={p.thumbnail}
                                  alt=""
                                  className="h-full w-full object-cover"
                                />
                              )}
                            </div>
                            <div className="min-w-0 flex-1 text-sm">
                              <p className="truncate">{p.name}</p>
                              <p className="truncate text-[11px] text-muted-foreground">
                                {p.slug} · ৳{p.price_bdt}
                              </p>
                            </div>
                            <span className="text-[11px] uppercase tracking-[0.15em] text-muted-foreground">
                              Add +
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* CTA */}
          <div className="border border-border p-4">
            <p className="text-xs font-semibold uppercase tracking-[0.16em]">"View all" link</p>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Product cards already link to their own page. This link is a "See more" affordance
              next to the section title.
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="text-xs uppercase tracking-widest text-muted-foreground">
                  Behaviour
                </span>
                <select
                  value={ctaKind}
                  onChange={(e) => setCta({ kind: e.target.value as CtaKind })}
                  className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                >
                  <option value="none">None — no link</option>
                  <option value="shop">Link to /shop</option>
                  <option value="custom">Custom URL</option>
                </select>
              </label>
              {ctaKind !== "none" && (
                <label className="block text-sm">
                  <span className="text-xs uppercase tracking-widest text-muted-foreground">
                    Label (optional)
                  </span>
                  <input
                    value={d.config?.cta?.label ?? ""}
                    onChange={(e) => setCta({ label: e.target.value })}
                    placeholder={ctaKind === "shop" ? "View all" : "Learn more"}
                    className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                  />
                </label>
              )}
              {ctaKind === "custom" && (
                <label className="block text-sm sm:col-span-2">
                  <span className="text-xs uppercase tracking-widest text-muted-foreground">
                    URL
                  </span>
                  <input
                    value={d.config?.cta?.href ?? ""}
                    onChange={(e) => setCta({ href: e.target.value })}
                    placeholder="/pages/lookbook"
                    className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                  />
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    Must start with <code>/</code> or <code>http(s)://</code>.
                  </p>
                </label>
              )}
            </div>
          </div>

          {/* Non-product fields */}
          {!isProduct && (
            <div className="border border-border p-4 space-y-3">
              {(d.type === "banner" || d.type === "hero") && (
                <>
                  <EnterpriseImagePicker
                    label="Image"
                    value={d.config?.image_url ?? ""}
                    onChange={(v) => setConfig({ image_url: v })}
                    area="settings"
                    keyPrefix="settings/homepage"
                    aspect="banner"
                  />
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block text-sm">
                      <span className="text-xs uppercase tracking-widest text-muted-foreground">
                        Alt text
                      </span>
                      <input
                        value={d.config?.image_alt ?? ""}
                        onChange={(e) => setConfig({ image_alt: e.target.value })}
                        className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                      />
                    </label>
                    <label className="block text-sm">
                      <span className="text-xs uppercase tracking-widest text-muted-foreground">
                        Image link (optional)
                      </span>
                      <input
                        value={d.config?.link_href ?? ""}
                        onChange={(e) => setConfig({ link_href: e.target.value })}
                        placeholder="/shop"
                        className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                      />
                    </label>
                  </div>
                  <label className="block text-sm">
                    <span className="text-xs uppercase tracking-widest text-muted-foreground">
                      Body text
                    </span>
                    <textarea
                      rows={3}
                      value={d.config?.body ?? ""}
                      onChange={(e) => setConfig({ body: e.target.value })}
                      className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                    />
                  </label>
                </>
              )}
              {d.type === "testimonial" && (
                <>
                  <label className="block text-sm">
                    <span className="text-xs uppercase tracking-widest text-muted-foreground">
                      Quote
                    </span>
                    <textarea
                      rows={3}
                      value={d.config?.quote ?? ""}
                      onChange={(e) => setConfig({ quote: e.target.value })}
                      className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                    />
                  </label>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block text-sm">
                      <span className="text-xs uppercase tracking-widest text-muted-foreground">
                        Author
                      </span>
                      <input
                        value={d.config?.author ?? ""}
                        onChange={(e) => setConfig({ author: e.target.value })}
                        className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                      />
                    </label>
                    <label className="block text-sm">
                      <span className="text-xs uppercase tracking-widest text-muted-foreground">
                        Author role
                      </span>
                      <input
                        value={d.config?.author_role ?? ""}
                        onChange={(e) => setConfig({ author_role: e.target.value })}
                        className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                      />
                    </label>
                  </div>
                </>
              )}
              {d.type === "announcement" && (
                <label className="block text-sm">
                  <span className="text-xs uppercase tracking-widest text-muted-foreground">
                    Message
                  </span>
                  <input
                    value={d.config?.body ?? ""}
                    onChange={(e) => setConfig({ body: e.target.value })}
                    placeholder="Free shipping on orders over ৳2000"
                    className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                  />
                </label>
              )}
              {(d.type === "richtext" || d.type === "split") && (
                <label className="block text-sm">
                  <span className="text-xs uppercase tracking-widest text-muted-foreground">
                    Body copy
                  </span>
                  <textarea
                    rows={6}
                    value={d.config?.content ?? ""}
                    onChange={(e) => setConfig({ content: e.target.value })}
                    placeholder={"One paragraph per line.\n\nBlank lines separate paragraphs."}
                    className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                  />
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    Plain text — each blank-line-separated block becomes a paragraph.
                  </p>
                </label>
              )}
              {d.type === "split" && (
                <>
                  <EnterpriseImagePicker
                    label="Image"
                    value={d.config?.image_url ?? ""}
                    onChange={(v) => setConfig({ image_url: v })}
                    area="settings"
                    keyPrefix="settings/homepage"
                    aspect="banner"
                  />
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block text-sm">
                      <span className="text-xs uppercase tracking-widest text-muted-foreground">
                        Alt text
                      </span>
                      <input
                        value={d.config?.image_alt ?? ""}
                        onChange={(e) => setConfig({ image_alt: e.target.value })}
                        className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                      />
                    </label>
                    <label className="block text-sm">
                      <span className="text-xs uppercase tracking-widest text-muted-foreground">
                        Image side
                      </span>
                      <select
                        value={d.config?.media_side ?? "left"}
                        onChange={(e) =>
                          setConfig({ media_side: e.target.value as "left" | "right" })
                        }
                        className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                      >
                        <option value="left">Image left</option>
                        <option value="right">Image right</option>
                      </select>
                    </label>
                  </div>
                </>
              )}
              {d.type === "video" && (
                <>
                  <label className="block text-sm">
                    <span className="text-xs uppercase tracking-widest text-muted-foreground">
                      Video URL
                    </span>
                    <input
                      value={d.config?.video_url ?? ""}
                      onChange={(e) => setConfig({ video_url: e.target.value })}
                      placeholder="https://www.youtube.com/watch?v=… or https://assets.elenormbd.shop/…/clip.mp4"
                      className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                    />
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      YouTube and Vimeo links are embedded; direct <code>.mp4</code> /{" "}
                      <code>.webm</code> files play inline.
                    </p>
                  </label>
                  <EnterpriseImagePicker
                    label="Poster image (optional)"
                    value={d.config?.poster_url ?? ""}
                    onChange={(v) => setConfig({ poster_url: v })}
                    area="settings"
                    keyPrefix="settings/homepage"
                    aspect="banner"
                  />
                </>
              )}
              {d.type === "countdown" && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block text-sm">
                    <span className="text-xs uppercase tracking-widest text-muted-foreground">
                      Counts down to
                    </span>
                    <input
                      type="datetime-local"
                      value={d.config?.countdown_to ?? ""}
                      onChange={(e) => setConfig({ countdown_to: e.target.value })}
                      className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                    />
                  </label>
                  <label className="block text-sm">
                    <span className="text-xs uppercase tracking-widest text-muted-foreground">
                      Text after it ends
                    </span>
                    <input
                      value={d.config?.expired_text ?? ""}
                      onChange={(e) => setConfig({ expired_text: e.target.value })}
                      placeholder="This drop has ended"
                      className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                    />
                  </label>
                </div>
              )}
            </div>
          )}

          {/* Product layout */}
          {isProduct && (
            <div className="border border-border p-4">
              <p className="text-xs font-semibold uppercase tracking-[0.16em]">Product layout</p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Columns per breakpoint and card spacing. Carousel needs the{" "}
                <code>product_rails</code> feature flag on.
              </p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="block text-sm">
                  <span className="text-xs uppercase tracking-widest text-muted-foreground">
                    Presentation
                  </span>
                  <select
                    value={d.config?.layout?.mode ?? "grid"}
                    onChange={(e) => setLayout({ mode: e.target.value as "grid" | "rail" })}
                    className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                  >
                    <option value="grid">Grid</option>
                    <option value="rail">Carousel (horizontal snap rail)</option>
                  </select>
                </label>
                <label className="block text-sm">
                  <span className="text-xs uppercase tracking-widest text-muted-foreground">
                    Card spacing
                  </span>
                  <select
                    value={d.config?.layout?.gap ?? "md"}
                    onChange={(e) => setLayout({ gap: e.target.value as BlockGap })}
                    className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                  >
                    {(["sm", "md", "lg"] as BlockGap[]).map((g) => (
                      <option key={g} value={g}>
                        {GAP_LABELS[g]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-sm">
                  <span className="text-xs uppercase tracking-widest text-muted-foreground">
                    Mobile columns
                  </span>
                  <select
                    value={d.config?.layout?.cols_mobile ?? 2}
                    onChange={(e) =>
                      setLayout({ cols_mobile: parseInt(e.target.value, 10) as 1 | 2 })
                    }
                    className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                  >
                    <option value={1}>1 column</option>
                    <option value={2}>2 columns</option>
                  </select>
                </label>
                <label className="block text-sm">
                  <span className="text-xs uppercase tracking-widest text-muted-foreground">
                    Tablet columns
                  </span>
                  <select
                    value={d.config?.layout?.cols_tablet ?? ""}
                    onChange={(e) =>
                      setLayout({
                        cols_tablet: e.target.value
                          ? (parseInt(e.target.value, 10) as 2 | 3 | 4)
                          : undefined,
                      })
                    }
                    className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                  >
                    <option value="">Same as desktop</option>
                    <option value={2}>2 columns</option>
                    <option value={3}>3 columns</option>
                    <option value={4}>4 columns</option>
                  </select>
                </label>
                <label className="block text-sm">
                  <span className="text-xs uppercase tracking-widest text-muted-foreground">
                    Desktop columns
                  </span>
                  <select
                    value={d.config?.columns ?? 4}
                    onChange={(e) =>
                      setConfig({ columns: parseInt(e.target.value, 10) as 2 | 3 | 4 })
                    }
                    className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm"
                  >
                    <option value={2}>2 columns</option>
                    <option value={3}>3 columns</option>
                    <option value={4}>4 columns</option>
                  </select>
                </label>
              </div>
            </div>
          )}

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={d.enabled}
              onChange={(e) => setD({ ...d, enabled: e.target.checked })}
            />
            Enabled (show on homepage)
          </label>
        </div>
      </AdminModal>

      <AdminConfirmDialog
        open={confirmDiscard}
        title="Discard unsaved changes?"
        description="You have unsaved changes in this section editor. Are you sure you want to discard them?"
        confirmLabel="Discard"
        destructive
        onCancel={() => setConfirmDiscard(false)}
        onConfirm={() => {
          setConfirmDiscard(false);
          onCancel();
        }}
      />

      {previewOpen && (
        <HomepageLivePreview
          open={previewOpen}
          type={d.type}
          config={d.config ?? {}}
          products={products}
          onClose={() => setPreviewOpen(false)}
        />
      )}
    </>
  );
}
