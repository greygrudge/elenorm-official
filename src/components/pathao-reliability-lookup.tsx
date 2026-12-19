/**
 * Small form to look up a phone number's Pathao delivery success rate (fraud check).
 *
 * UI component. Import it from anywhere with:
 *   import { ... } from "@/components/pathao-reliability-lookup";
 */
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useMutation } from "@tanstack/react-query";
import { ShieldCheck, ShieldAlert, ShieldX, Search } from "lucide-react";
import { pathaoCustomerReliability } from "@/lib/pathao.functions";

type Result = {
  ok: boolean;
  phone?: string;
  rating?: string | null;
  rating_label?: string | null;
  counts_available?: boolean;
  total_orders?: number | null;
  successful?: number | null;
  cancelled?: number | null;
  success_ratio?: number | null;
  ratio_is_estimate?: boolean;
  known_addresses?: number;
  customer_name?: string | null;
  store?: { total: number; delivered: number; failed: number; ratio: number | null };
  error?: string;
};

/**
 * Look up a customer's lifetime delivery record on the Pathao network by
 * phone number. Used to gauge order reliability (fraud, RTOs) before
 * dispatching COD. Data comes from Pathao's `/user/info` endpoint — the
 * numbers reflect Pathao's network only (not Steadfast/RedX). Bangladeshi
 * couriers each expose their own similar endpoint; Steadfast and RedX
 * require separate API contracts, which are not connected in this project.
 */
export function PathaoReliabilityLookup({
  initialPhone = "",
  compact = false,
}: {
  initialPhone?: string;
  compact?: boolean;
}) {
  const [phone, setPhone] = useState(initialPhone);
  const fn = useServerFn(pathaoCustomerReliability);
  const mut = useMutation<Result, Error, string>({
    mutationFn: (p) => fn({ data: { phone: p } }) as Promise<Result>,
  });

  // Client-side BD phone hint (matches server-side normalizer).
  const cleaned = phone.replace(/\D/g, "");
  const hasCorrectLen =
    /^01[3-9]\d{8}$/.test(cleaned) ||
    /^8801[3-9]\d{8}$/.test(cleaned) ||
    /^88801[3-9]\d{8}$/.test(cleaned) ||
    (cleaned.length === 10 && cleaned.startsWith("1"));
  const canSubmit = hasCorrectLen && !mut.isPending;

  function submit(e?: React.FormEvent) {
    e?.preventDefault();
    if (!canSubmit) return;
    mut.mutate(phone.trim());
  }

  const r = mut.data;
  const ratio = r?.success_ratio ?? null;
  const tone = ratio == null ? "muted" : ratio >= 90 ? "good" : ratio >= 70 ? "warn" : "bad";
  const Icon = tone === "good" ? ShieldCheck : tone === "bad" ? ShieldX : ShieldAlert;

  return (
    <div
      className={compact ? "min-w-0" : "min-w-0 overflow-hidden border border-border p-4 sm:p-5"}
    >
      {!compact && (
        <>
          <h2 className="text-xs uppercase tracking-[0.15em]">Customer reliability</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Look up a phone number's lifetime delivery record on the Pathao network.
          </p>
        </>
      )}
      <form onSubmit={submit} className="mt-3 grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
        <input
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          placeholder="01XXXXXXXXX"
          inputMode="tel"
          autoComplete="tel"
          maxLength={20}
          aria-label="Customer phone number"
          aria-invalid={phone.length > 0 && !hasCorrectLen}
          className="min-w-0 border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
        />
        <button
          type="submit"
          disabled={!canSubmit}
          className="inline-flex shrink-0 items-center justify-center gap-2 border border-foreground bg-foreground px-3 py-2 text-xs uppercase tracking-[0.12em] text-background disabled:opacity-50 sm:tracking-[0.15em]"
        >
          <Search size={13} /> {mut.isPending ? "Checking…" : "Check"}
        </button>
      </form>
      {phone.length > 0 && !hasCorrectLen && (
        <p className="mt-2 text-[11px] text-muted-foreground">
          Enter a valid BD number (11 digits, starts with 01).
        </p>
      )}

      {mut.isError && (
        <p className="mt-3 text-xs text-red-600">Lookup failed: {mut.error.message}</p>
      )}

      {r && !r.ok && (
        <div className="mt-3 min-w-0 overflow-hidden border border-border p-3">
          <p className="text-xs text-red-700">Pathao returned no data for this number.</p>
          {r.error && (
            <p className="mt-1 break-all text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
              {r.error}
            </p>
          )}
          <p className="mt-2 text-[10px] text-muted-foreground">
            Customer-info lookup depends on Pathao enabling it for your merchant account. If this
            keeps failing, verify credentials under Admin → Pathao and contact Pathao support to
            enable the Customer Info API.
          </p>
        </div>
      )}

      {r && r.ok && (
        <div className="mt-3 min-w-0 overflow-hidden border border-border p-3">
          <div className="flex min-w-0 items-center gap-2">
            <Icon
              size={16}
              className={
                tone === "good"
                  ? "text-green-700"
                  : tone === "warn"
                    ? "text-amber-700"
                    : tone === "bad"
                      ? "text-red-700"
                      : "text-muted-foreground"
              }
            />
            <p className="min-w-0 break-words text-xs uppercase tracking-[0.12em] sm:tracking-[0.15em]">
              {r.rating_label ? `Pathao: ${r.rating_label}` : "Pathao: no rating"}
              {ratio != null && ` — ${ratio}%${r.ratio_is_estimate ? " (indicative)" : ""}`}
            </p>
          </div>

          {r.counts_available ? (
            <div className="mt-2 grid min-w-0 grid-cols-3 gap-1 text-center sm:gap-2">
              <Stat label="Total" value={r.total_orders ?? 0} />
              <Stat label="Delivered" value={r.successful ?? 0} />
              <Stat label="Cancelled" value={r.cancelled ?? 0} />
            </div>
          ) : (
            <p className="mt-2 text-[10px] text-muted-foreground">
              Pathao does not share numeric delivery counts with this merchant account — only the
              rating bucket above. The percentage shown is derived from that bucket.
            </p>
          )}

          {(r.customer_name || (r.known_addresses ?? 0) > 0) && (
            <p className="mt-2 text-[11px] text-muted-foreground">
              {r.customer_name ? `Known to Pathao as “${r.customer_name}”. ` : ""}
              {(r.known_addresses ?? 0) > 0
                ? `${r.known_addresses} saved address${r.known_addresses === 1 ? "" : "es"} on the network.`
                : ""}
            </p>
          )}

          {r.store && (
            <div className="mt-3 border-t border-border pt-3">
              <p className="text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
                This store’s history
              </p>
              <div className="mt-2 grid min-w-0 grid-cols-3 gap-1 text-center sm:gap-2">
                <Stat label="Orders" value={r.store.total} />
                <Stat label="Delivered" value={r.store.delivered} />
                <Stat label="Failed" value={r.store.failed} />
              </div>
              {r.store.ratio != null && (
                <p className="mt-2 text-[11px] text-muted-foreground">
                  {r.store.ratio}% success with us.
                </p>
              )}
            </div>
          )}

          <p className="mt-2 text-[10px] uppercase tracking-[0.12em] text-muted-foreground sm:tracking-[0.15em]">
            Source: Pathao Merchant API (user/success) + local orders
          </p>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="min-w-0 border border-border p-2">
      <p className="text-lg font-medium tabular-nums">{value}</p>
      <p className="truncate text-[10px] uppercase tracking-[0.08em] text-muted-foreground sm:tracking-[0.15em]">
        {label}
      </p>
    </div>
  );
}
