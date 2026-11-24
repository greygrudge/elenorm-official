/**
 * Address picker that uses Pathao's live city/zone/area API (needed for courier dispatch).
 *
 * UI component. Import it from anywhere with:
 *   import { ... } from "@/components/pathao-address-picker";
 */
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect } from "react";
import { pathaoPublicCities, pathaoPublicZones, pathaoPublicAreas } from "@/lib/pathao.functions";

export type PathaoAddressValue = {
  city_id: number | null;
  city_name: string;
  zone_id: number | null;
  zone_name: string;
  area_id: number | null;
  area_name: string;
};

export const EMPTY_PATHAO_ADDRESS: PathaoAddressValue = {
  city_id: null,
  city_name: "",
  zone_id: null,
  zone_name: "",
  area_id: null,
  area_name: "",
};

type Props = {
  value: PathaoAddressValue;
  onChange: (v: PathaoAddressValue) => void;
  requireArea?: boolean;
  /** Gated by the `pathao_area_autocomplete` flag — hides the area step when off. */
  showArea?: boolean;
};

export function PathaoAddressPicker({ value, onChange, requireArea, showArea = true }: Props) {
  const listCities = useServerFn(pathaoPublicCities);
  const listZones = useServerFn(pathaoPublicZones);
  const listAreas = useServerFn(pathaoPublicAreas);

  const cities = useQuery({
    queryKey: ["pathao-pub-cities"],
    queryFn: () => listCities(),
    staleTime: 24 * 60 * 60 * 1000,
  });
  const zones = useQuery({
    queryKey: ["pathao-pub-zones", value.city_id],
    queryFn: () => listZones({ data: { city_id: value.city_id! } }),
    enabled: !!value.city_id,
    staleTime: 24 * 60 * 60 * 1000,
  });
  const areas = useQuery({
    queryKey: ["pathao-pub-areas", value.zone_id],
    queryFn: () => listAreas({ data: { zone_id: value.zone_id! } }),
    enabled: showArea && !!value.zone_id,
    staleTime: 24 * 60 * 60 * 1000,
  });

  // If server returns a matching row, fill missing name for what we already have (e.g. after refresh).
  useEffect(() => {
    if (value.city_id && !value.city_name && cities.data) {
      const c = cities.data.find((c: any) => c.city_id === value.city_id);
      if (c) onChange({ ...value, city_name: c.city_name });
    }
  }, [cities.data, value, onChange]);

  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <SelectField
        label="City *"
        disabled={cities.isLoading}
        value={value.city_id ?? ""}
        onChange={(id) => {
          const c = cities.data?.find((x: any) => x.city_id === id);
          onChange({
            city_id: id || null,
            city_name: c?.city_name ?? "",
            zone_id: null,
            zone_name: "",
            area_id: null,
            area_name: "",
          });
        }}
        options={(cities.data ?? []).map((c: any) => ({ id: c.city_id, label: c.city_name }))}
        placeholder={cities.isLoading ? "Loading…" : "Select city"}
        error={cities.isError ? (cities.error as any)?.message : undefined}
      />
      <SelectField
        label="Zone *"
        disabled={!value.city_id || zones.isLoading}
        value={value.zone_id ?? ""}
        onChange={(id) => {
          const z = zones.data?.find((x: any) => x.zone_id === id);
          onChange({
            ...value,
            zone_id: id || null,
            zone_name: z?.zone_name ?? "",
            area_id: null,
            area_name: "",
          });
        }}
        options={(zones.data ?? []).map((z: any) => ({ id: z.zone_id, label: z.zone_name }))}
        placeholder={
          !value.city_id ? "Select city first" : zones.isLoading ? "Loading…" : "Select zone"
        }
      />
      {showArea && (
        <SelectField
          label={requireArea ? "Area *" : "Area"}
          disabled={!value.zone_id || areas.isLoading}
          value={value.area_id ?? ""}
          onChange={(id) => {
            const a = areas.data?.find((x: any) => x.area_id === id);
            onChange({ ...value, area_id: id || null, area_name: a?.area_name ?? "" });
          }}
          options={(areas.data ?? []).map((a: any) => ({ id: a.area_id, label: a.area_name }))}
          placeholder={
            !value.zone_id
              ? "Select zone first"
              : areas.isLoading
                ? "Loading…"
                : requireArea
                  ? "Select area"
                  : "Any area"
          }
        />
      )}
    </div>
  );
}

function SelectField({
  label,
  value,
  onChange,
  options,
  placeholder,
  disabled,
  error,
}: {
  label: string;
  value: number | "";
  onChange: (id: number) => void;
  options: { id: number; label: string }[];
  placeholder: string;
  disabled?: boolean;
  error?: string;
}) {
  return (
    <label className="block">
      <span className="text-xs uppercase tracking-[0.15em]">{label}</span>
      <select
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(Number(e.target.value) || 0)}
        className="form-input mt-2 disabled:opacity-50"
      >
        <option value="">{placeholder}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
      {error && <span className="mt-1 block text-xs text-red-600">{error}</span>}
    </label>
  );
}
