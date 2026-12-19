/**
 * Bangladesh address picker (division / district / thana) from the built-in data file.
 *
 * UI component. Import it from anywhere with:
 *   import { ... } from "@/components/bd-address-picker";
 */
import { ALL_DISTRICTS } from "@/data/bd-geo";

type Props = {
  value: string;
  onChange: (v: string) => void;
  className?: string;
  id?: string;
  required?: boolean;
};

export function BDDistrictPicker({ value, onChange, className, id, required }: Props) {
  return (
    <select
      id={id}
      required={required}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={
        className ??
        "w-full border border-border bg-background px-3 py-3 text-sm outline-none focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
      }
    >
      <option value="">— Select district —</option>
      {ALL_DISTRICTS.map((d) => (
        <option key={d.name} value={d.name}>
          {d.name}
        </option>
      ))}
    </select>
  );
}
