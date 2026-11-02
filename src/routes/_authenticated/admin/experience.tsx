/**
 * Admin — CXP Experience Settings. Site-wide layout knobs that shape
 * how every content page renders (container width, spacing, motion,
 * default card style, performance mode).
 */
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Save } from "lucide-react";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader } from "@/components/patterns/admin/AdminPageHeader";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import {
  getExperienceSettingsAdmin,
  saveExperienceSettings,
  type ExperienceSettingsRow,
} from "@/lib/cms/experience.functions";

export const Route = createFileRoute("/_authenticated/admin/experience")({
  head: () => ({
    meta: [
      { title: "Experience — ELENORM Admin" },
      { name: "robots", content: "noindex" },
    ],
  }),
  errorComponent: adminErrorComponent("Experience settings"),
  notFoundComponent: AdminNotFound,
  component: ExperiencePage,
});

function ExperiencePage() {
  const load = useServerFn(getExperienceSettingsAdmin);
  const save = useServerFn(saveExperienceSettings);
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: ["admin-cxp-settings"],
    queryFn: () => load(),
  });

  const [form, setForm] = useState<Partial<ExperienceSettingsRow>>({});
  useEffect(() => {
    if (query.data) setForm(query.data);
  }, [query.data]);

  const mut = useMutation({
    mutationFn: async () => save({ data: form as never }),
    onSuccess: (row) => {
      toast.success("Saved");
      setForm(row);
      qc.invalidateQueries({ queryKey: ["admin-cxp-settings"] });
    },
    onError: (e) => toast.error((e as Error).message),
  });

  function set<K extends keyof ExperienceSettingsRow>(k: K, v: ExperienceSettingsRow[K]) {
    setForm((f) => ({ ...f, [k]: v }));
  }

  if (query.isLoading || !form) {
    return (
      <AdminShell>
        <div className="p-10 text-center text-sm text-muted-foreground">Loading…</div>
      </AdminShell>
    );
  }

  return (
    <AdminShell>
      <AdminPageHeader
        title="Experience settings"
        description="Global layout and motion defaults applied across every content page."
        actions={
          <button
            onClick={() => mut.mutate()}
            disabled={mut.isPending}
            className="inline-flex items-center gap-2 border border-foreground bg-foreground text-background px-4 py-2 text-xs uppercase tracking-[0.25em] disabled:opacity-50"
          >
            <Save className="h-4 w-4" /> Save
          </button>
        }
      />

      <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Section title="Layout">
          <NumberField
            label="Container max width (px)"
            value={form.container_max_width}
            min={640}
            max={1920}
            onChange={(v) => set("container_max_width", v)}
          />
          <SelectField
            label="Section spacing"
            value={form.section_spacing}
            options={["xs", "sm", "md", "lg", "xl"]}
            onChange={(v) => set("section_spacing", v)}
          />
          <SelectField
            label="Typography scale"
            value={form.typography_scale}
            options={["sm", "md", "lg"]}
            onChange={(v) => set("typography_scale", v)}
          />
        </Section>

        <Section title="Motion">
          <SelectField
            label="Animation intensity"
            value={form.animation_intensity}
            options={["none", "soft", "standard"]}
            onChange={(v) => set("animation_intensity", v)}
          />
          <NumberField
            label="Transition speed (ms)"
            value={form.transition_speed_ms}
            min={0}
            max={1200}
            onChange={(v) => set("transition_speed_ms", v)}
          />
          <SelectField
            label="Scroll behaviour"
            value={form.scroll_behaviour}
            options={["auto", "smooth"]}
            onChange={(v) => set("scroll_behaviour", v)}
          />
          <CheckboxField
            label="Respect prefers-reduced-motion"
            value={form.reduced_motion_respect}
            onChange={(v) => set("reduced_motion_respect", v)}
          />
        </Section>

        <Section title="Product cards">
          <SelectField
            label="Default card style"
            value={form.default_card_variant}
            options={["compact", "standard", "luxury", "editorial", "large", "minimal"]}
            onChange={(v) => set("default_card_variant", v)}
          />
          <SelectField
            label="Default image aspect"
            value={form.default_image_aspect}
            options={["4/5", "3/4", "1/1", "16/9"]}
            onChange={(v) => set("default_image_aspect", v)}
          />
          <SelectField
            label="Skeleton style"
            value={form.skeleton_style}
            options={["shimmer", "pulse", "none"]}
            onChange={(v) => set("skeleton_style", v)}
          />
        </Section>

        <Section title="Performance">
          <SelectField
            label="Performance mode"
            value={form.performance_mode}
            options={["quality", "balanced", "fast"]}
            onChange={(v) => set("performance_mode", v)}
          />
          <p className="text-xs text-muted-foreground">
            Fast reduces image sizes and disables non-critical animations. Quality preserves the
            richest imagery and motion. Balanced picks per device.
          </p>
        </Section>
      </div>
    </AdminShell>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border border-border p-5 space-y-4">
      <h2 className="text-xs uppercase tracking-[0.25em] text-muted-foreground">{title}</h2>
      {children}
    </section>
  );
}

function NumberField({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number | undefined;
  min?: number;
  max?: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="block">
      <span className="block text-xs uppercase tracking-[0.2em] text-muted-foreground mb-1">
        {label}
      </span>
      <input
        type="number"
        value={value ?? ""}
        min={min}
        max={max}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full border border-input bg-background px-3 py-2"
      />
    </label>
  );
}

function SelectField<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T | undefined;
  options: readonly T[];
  onChange: (v: T) => void;
}) {
  return (
    <label className="block">
      <span className="block text-xs uppercase tracking-[0.2em] text-muted-foreground mb-1">
        {label}
      </span>
      <select
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value as T)}
        className="w-full border border-input bg-background px-3 py-2"
      >
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </label>
  );
}

function CheckboxField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean | undefined;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex items-center gap-2">
      <input
        type="checkbox"
        checked={!!value}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4"
      />
      <span className="text-sm">{label}</span>
    </label>
  );
}
