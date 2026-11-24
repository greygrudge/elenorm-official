/**
 * Shared UI primitives for the Security & Activity + Security Intelligence
 * admin pages. Kept small and tokenized (no hardcoded colors).
 */
import { Link } from "@tanstack/react-router";
import { csvCell } from "@/lib/csv";
import { useState } from "react";

export type RiskLevel = "low" | "medium" | "high" | "critical" | string | null | undefined;

/** Deterministic risk pill using semantic tokens + risk-scale utility classes. */
export function RiskBadge({ level, score }: { level?: RiskLevel; score?: number | null }) {
  const l = (level ?? (score != null ? scoreToLevel(score) : "low"))!.toString().toLowerCase();
  const styles: Record<string, string> = {
    low: "border-border text-muted-foreground",
    medium: "border-foreground/60 text-foreground",
    high: "border-foreground bg-foreground/10 text-foreground",
    critical: "border-foreground bg-foreground text-background",
  };
  const cls = styles[l] ?? styles.low;
  return (
    <span
      className={`inline-flex items-center gap-1 border px-2 py-0.5 text-[10px] font-medium uppercase tracking-[0.2em] ${cls}`}
      title={score != null ? `Risk score ${score}` : `Risk ${l}`}
    >
      {score != null ? <span className="tabular-nums">{score}</span> : null}
      <span>{l}</span>
    </span>
  );
}

export function scoreToLevel(score: number): RiskLevel {
  if (score >= 80) return "critical";
  if (score >= 60) return "high";
  if (score >= 30) return "medium";
  return "low";
}

/** Risk gauge (0–100) using CSS conic gradient. */
export function RiskGauge({ score, level }: { score: number; level?: RiskLevel }) {
  const s = Math.max(0, Math.min(100, score || 0));
  return (
    <div className="flex items-center gap-4">
      <div
        aria-label={`Risk score ${s}`}
        role="img"
        className="relative h-24 w-24 rounded-full"
        style={{
          background: `conic-gradient(hsl(var(--foreground)) ${s}%, hsl(var(--muted)) ${s}% 100%)`,
        }}
      >
        <div className="absolute inset-2 flex flex-col items-center justify-center rounded-full bg-background">
          <div className="text-2xl font-semibold tabular-nums">{s}</div>
          <div className="text-[9px] uppercase tracking-[0.2em] text-muted-foreground">score</div>
        </div>
      </div>
      <div>
        <RiskBadge level={level ?? scoreToLevel(s)} />
        <div className="mt-1 text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
          0–29 Low · 30–59 Med · 60–79 High · 80+ Critical
        </div>
      </div>
    </div>
  );
}

/** Copy-to-clipboard chip; graceful when clipboard API is unavailable. */
export function CopyChip({
  value,
  display,
  className,
}: {
  value: string | null | undefined;
  display?: string | null;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  if (!value) return <span className="text-muted-foreground">—</span>;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        void navigator.clipboard?.writeText(value);
        setCopied(true);
        setTimeout(() => setCopied(false), 1200);
      }}
      className={`font-mono text-xs underline-offset-4 hover:underline ${className ?? ""}`}
      title={copied ? "Copied" : `Copy ${value}`}
    >
      {copied ? "✓ copied" : (display ?? value)}
    </button>
  );
}

/** Deep-link into Security Intelligence with a pre-filled query. */
export function IntelLink({
  kind,
  value,
  children,
}: {
  kind: "ip" | "user" | "order";
  value: string | null | undefined;
  children: React.ReactNode;
}) {
  if (!value) return <>{children}</>;
  return (
    <Link
      to="/admin/security"
      search={{ tab: "intelligence", [kind]: value } as any}
      className="underline decoration-dotted underline-offset-4 hover:decoration-solid"
    >
      {children}
    </Link>
  );
}

/** Download an array of records as CSV. */
export function downloadCsv(filename: string, rows: Record<string, any>[]) {
  if (!rows.length) return;
  const cols = Array.from(
    rows.reduce<Set<string>>((s, r) => {
      Object.keys(r).forEach((k) => s.add(k));
      return s;
    }, new Set<string>()),
  );
  const esc = (v: any) => {
    if (v == null) return "";
    const s = typeof v === "string" ? v : JSON.stringify(v);
    const neutral = /^[\s]*[=+\-@]/.test(s) ? `'${s}` : s;
    return /[",\n]/.test(neutral) ? `"${neutral.replace(/"/g, '""')}"` : neutral;
  };
  const body = [cols.join(","), ...rows.map((r) => cols.map((c) => esc(r[c])).join(","))].join(
    "\n",
  );
  const blob = new Blob([body], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** Small button styled to match the admin design system. */
export function GhostButton({
  onClick,
  disabled,
  children,
  title,
}: {
  onClick?: () => void;
  disabled?: boolean;
  children: React.ReactNode;
  title?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      className="border border-border px-3 py-1.5 text-[10px] uppercase tracking-[0.2em] transition hover:bg-muted disabled:opacity-40"
    >
      {children}
    </button>
  );
}

/** Sparkline for hourly buckets — tokenized, no external deps. */
export function Sparkline({
  points,
  height = 32,
  ariaLabel,
}: {
  points: number[];
  height?: number;
  ariaLabel?: string;
}) {
  if (!points.length) {
    return <div className="text-xs text-muted-foreground">No data</div>;
  }
  const max = Math.max(1, ...points);
  const w = 200;
  const step = w / Math.max(1, points.length - 1);
  const path = points
    .map(
      (v, i) =>
        `${i === 0 ? "M" : "L"} ${(i * step).toFixed(1)} ${(height - (v / max) * height).toFixed(1)}`,
    )
    .join(" ");
  return (
    <svg
      viewBox={`0 0 ${w} ${height}`}
      width="100%"
      height={height}
      aria-label={ariaLabel}
      role="img"
    >
      <path d={path} fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

/** 7×24 risk heatmap grid. Data: [{dow, hour, weight}]. */
export function RiskHeatmap({
  cells,
}: {
  cells: Array<{ dow: number; hour: number; weight: number; events: number }>;
}) {
  const map = new Map<string, { weight: number; events: number }>();
  let max = 1;
  for (const c of cells) {
    map.set(`${c.dow}-${c.hour}`, { weight: c.weight, events: c.events });
    if (c.weight > max) max = c.weight;
  }
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full text-[9px]">
        <thead>
          <tr>
            <th className="px-1 py-0.5" />
            {Array.from({ length: 24 }).map((_, h) => (
              <th key={h} className="px-0.5 py-0.5 font-normal text-muted-foreground">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {days.map((d, dow) => (
            <tr key={d}>
              <td className="px-1 py-0.5 font-medium text-muted-foreground">{d}</td>
              {Array.from({ length: 24 }).map((_, h) => {
                const cell = map.get(`${dow}-${h}`);
                const intensity = cell ? cell.weight / max : 0;
                return (
                  <td key={h} className="p-0.5">
                    <div
                      title={
                        cell
                          ? `${d} ${h}:00 — ${cell.events} events, weight ${cell.weight}`
                          : `${d} ${h}:00`
                      }
                      className="h-4 w-4 border border-border"
                      style={{
                        backgroundColor: `hsl(var(--foreground) / ${intensity.toFixed(2)})`,
                      }}
                    />
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
