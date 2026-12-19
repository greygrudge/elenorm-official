/**
 * Admin → Site Settings → Mobile Admin panel.
 *
 * Configures the Mobile Admin Experience v2 (feature-flagged). Every option
 * here is presentation-only; permissions, data and business logic are untouched.
 */
import { Link } from "@tanstack/react-router";
import { useFeatureFlag } from "@/hooks/use-feature-flag";
import { readMobileOverride, writeMobileOverride } from "@/hooks/use-mobile-admin";
import { DEFAULT_ADMIN_MOBILE, type AdminMobileSettings } from "@/lib/settings";

function Row({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-2 border-b border-border py-4 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <div className="min-w-0">
        <p className="text-sm font-medium">{label}</p>
        {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      </div>
      <div className="sm:justify-self-end">{children}</div>
    </div>
  );
}

function Toggle({
  value,
  onChange,
  label,
}: {
  value: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={value}
      aria-label={label}
      onClick={() => onChange(!value)}
      className={`min-h-11 border px-4 text-[11px] uppercase tracking-[0.18em] ${
        value
          ? "border-foreground bg-foreground text-background"
          : "border-border bg-background text-muted-foreground"
      }`}
    >
      {value ? "On" : "Off"}
    </button>
  );
}

function Choice<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  label: string;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={`min-h-11 border px-3 text-[11px] uppercase tracking-[0.14em] ${
            value === o.value
              ? "border-foreground bg-foreground text-background"
              : "border-border bg-background text-muted-foreground"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function MobileAdminPanel({
  value,
  onChange,
  onSave,
  busy,
}: {
  value: AdminMobileSettings | undefined;
  onChange: (v: AdminMobileSettings) => void;
  onSave: () => void;
  busy?: boolean;
}) {
  const cfg: AdminMobileSettings = { ...DEFAULT_ADMIN_MOBILE, ...(value ?? {}) };
  const flag = useFeatureFlag("admin_mobile_experience_v2");
  const flagOn = !!flag.flag?.enabled && !flag.flag?.archived;
  const set = <K extends keyof AdminMobileSettings>(k: K, v: AdminMobileSettings[K]) =>
    onChange({ ...cfg, [k]: v });

  return (
    <div className="space-y-6">
      <div className="border border-border p-4">
        <p className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
          Feature flag
        </p>
        <p className="mt-1 text-sm">
          The mobile admin is{" "}
          <span className="font-semibold">{flagOn ? "enabled" : "disabled"}</span> by{" "}
          <span className="font-mono text-xs">admin_mobile_experience_v2</span>. Nothing below has
          any effect while the flag is off, and the desktop admin is never modified.
        </p>
        <Link
          to="/admin/features"
          search={{ q: "admin_mobile_experience_v2" }}
          className="mt-3 inline-block border border-foreground bg-foreground px-4 py-2 text-[11px] uppercase tracking-[0.18em] text-background"
        >
          Manage flag
        </Link>
      </div>

      <div className="border border-border p-4">
        <h3 className="text-xs font-semibold uppercase tracking-[0.2em]">Layout</h3>
        <div className="mt-2">
          <Row
            label="Layout mode"
            hint="Automatic detection uses viewport width. Force options override it for every staff device."
          >
            <Choice
              label="Layout mode"
              value={cfg.layout_mode}
              onChange={(v) => set("layout_mode", v)}
              options={[
                { value: "auto", label: "Automatic" },
                { value: "force_mobile", label: "Force mobile" },
                { value: "force_desktop", label: "Force desktop" },
              ]}
            />
          </Row>
          <Row
            label="Include tablets"
            hint="Treat 768–1023px as mobile instead of responsive desktop."
          >
            <Toggle
              label="Include tablets"
              value={cfg.include_tablet}
              onChange={(v) => set("include_tablet", v)}
            />
          </Row>
          <Row
            label="This device"
            hint="Per-device override stored locally; does not affect other staff."
          >
            <Choice
              label="This device"
              value={readMobileOverride()}
              onChange={(v) => writeMobileOverride(v)}
              options={[
                { value: "auto", label: "Follow settings" },
                { value: "mobile", label: "Mobile" },
                { value: "desktop", label: "Desktop" },
              ]}
            />
          </Row>
        </div>
      </div>

      <div className="border border-border p-4">
        <h3 className="text-xs font-semibold uppercase tracking-[0.2em]">Navigation & actions</h3>
        <div className="mt-2">
          <Row
            label="Navigation"
            hint="Mobile admin uses the hamburger menu and the shared admin drawer — there is no bottom bar."
          >
            <span className="text-xs text-muted-foreground">Hamburger menu (☰)</span>
          </Row>

          <Row label="Floating action button" hint="Create order / add product shortcut.">
            <Toggle
              label="Floating action button"
              value={cfg.floating_action_button}
              onChange={(v) => set("floating_action_button", v)}
            />
          </Row>
          <Row label="Sticky search">
            <Toggle
              label="Sticky search"
              value={cfg.sticky_search}
              onChange={(v) => set("sticky_search", v)}
            />
          </Row>
          <Row label="Sticky filters" hint="Keeps the segmented quick filters under the app bar.">
            <Toggle
              label="Sticky filters"
              value={cfg.sticky_filters}
              onChange={(v) => set("sticky_filters", v)}
            />
          </Row>
        </div>
      </div>

      <div className="border border-border p-4">
        <h3 className="text-xs font-semibold uppercase tracking-[0.2em]">Cards</h3>
        <div className="mt-2">
          <Row label="Card density">
            <Choice
              label="Card density"
              value={cfg.card_density}
              onChange={(v) => set("card_density", v)}
              options={[
                { value: "compact", label: "Compact" },
                { value: "comfortable", label: "Comfortable" },
                { value: "large", label: "Large" },
              ]}
            />
          </Row>
          <Row label="Thumbnail size">
            <Choice
              label="Thumbnail size"
              value={cfg.thumbnail_size}
              onChange={(v) => set("thumbnail_size", v)}
              options={[
                { value: "sm", label: "Small" },
                { value: "md", label: "Medium" },
                { value: "lg", label: "Large" },
              ]}
            />
          </Row>
          <Row label="Badge style">
            <Choice
              label="Badge style"
              value={cfg.badge_style}
              onChange={(v) => set("badge_style", v)}
              options={[
                { value: "outline", label: "Outline" },
                { value: "solid", label: "Solid" },
              ]}
            />
          </Row>
          <Row
            label="Animations"
            hint="Respects the operating-system reduced-motion setting either way."
          >
            <Toggle
              label="Animations"
              value={cfg.animations}
              onChange={(v) => set("animations", v)}
            />
          </Row>
        </div>
      </div>

      <div className="border border-border p-4">
        <h3 className="text-xs font-semibold uppercase tracking-[0.2em]">Data & defaults</h3>
        <div className="mt-2">
          <Row
            label="Items per load"
            hint="Rows fetched per page while infinite scrolling (5–100)."
          >
            <input
              type="number"
              min={5}
              max={100}
              value={cfg.items_per_load}
              onChange={(e) =>
                set("items_per_load", Math.max(5, Math.min(100, Number(e.target.value) || 25)))
              }
              aria-label="Items per load"
              className="min-h-11 w-24 border border-border bg-background px-3 text-sm focus:border-foreground focus:outline-none"
            />
          </Row>
          <Row label="Default order sort">
            <Choice
              label="Default order sort"
              value={cfg.orders_default_sort}
              onChange={(v) => set("orders_default_sort", v)}
              options={[
                { value: "newest", label: "Newest" },
                { value: "oldest", label: "Oldest" },
                { value: "amount_desc", label: "High ৳" },
                { value: "amount_asc", label: "Low ৳" },
              ]}
            />
          </Row>
          <Row label="Default order status filter">
            <Choice
              label="Default order status filter"
              value={cfg.orders_default_status}
              onChange={(v) => set("orders_default_status", v)}
              options={[
                { value: "all", label: "All" },
                { value: "pending", label: "Pending" },
                { value: "confirmed", label: "Confirmed" },
                { value: "shipped", label: "Shipped" },
              ]}
            />
          </Row>
          <Row label="Default product sort">
            <Choice
              label="Default product sort"
              value={cfg.products_default_sort}
              onChange={(v) => set("products_default_sort", v)}
              options={[
                { value: "newest", label: "Newest" },
                { value: "name", label: "Name" },
                { value: "price_asc", label: "Price ↑" },
                { value: "price_desc", label: "Price ↓" },
                { value: "stock_asc", label: "Stock ↑" },
              ]}
            />
          </Row>
          <Row label="Default product status filter">
            <Choice
              label="Default product status filter"
              value={cfg.products_default_status}
              onChange={(v) => set("products_default_status", v)}
              options={[
                { value: "all", label: "All" },
                { value: "active", label: "Live" },
                { value: "hidden", label: "Hidden" },
                { value: "low", label: "Low stock" },
              ]}
            />
          </Row>
        </div>
      </div>

      <button
        type="button"
        onClick={onSave}
        disabled={busy}
        className="border border-foreground bg-foreground px-5 py-3 text-[11px] uppercase tracking-[0.2em] text-background disabled:opacity-50"
      >
        {busy ? "Saving…" : "Save mobile admin settings"}
      </button>
    </div>
  );
}
