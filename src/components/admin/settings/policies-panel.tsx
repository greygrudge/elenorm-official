/**
 * Policies CMS tab in /admin/settings — single source of truth for delivery ETAs,
 * dispatch cutoff countdown, and return/exchange rules.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { shippingZonesQueryOptions } from "@/lib/settings";
import {
  WORKING_DAYS,
  WORKING_DAY_LABELS,
  normalizePolicies,
  policiesSettingsSchema,
  resolveZoneRates,
  type PoliciesSettings,
  type WorkingDay,
} from "@/lib/policies";

type PoliciesPanelProps = {
  value: PoliciesSettings;
  onChange: (next: PoliciesSettings) => void;
  onSave: () => Promise<void> | void;
  busy: boolean;
};

export function PoliciesPanel({ value, onChange, onSave, busy }: PoliciesPanelProps) {
  const policies = normalizePolicies(value);
  const zonesQ = useQuery(shippingZonesQueryOptions);
  const zoneRates = resolveZoneRates(zonesQ.data ?? [], null);
  const [validationError, setValidationError] = useState<string | null>(null);

  function updateDelivery(patch: Partial<PoliciesSettings["delivery"]>) {
    setValidationError(null);
    onChange({
      ...policies,
      delivery: { ...policies.delivery, ...patch },
    });
  }

  function updateCutoff(patch: Partial<PoliciesSettings["delivery"]["dispatchCutoff"]>) {
    setValidationError(null);
    onChange({
      ...policies,
      delivery: {
        ...policies.delivery,
        dispatchCutoff: { ...policies.delivery.dispatchCutoff, ...patch },
      },
    });
  }

  function updateReturns(patch: Partial<PoliciesSettings["returns"]>) {
    setValidationError(null);
    onChange({
      ...policies,
      returns: { ...policies.returns, ...patch },
    });
  }

  function toggleWorkingDay(day: WorkingDay) {
    const current = policies.delivery.dispatchCutoff.workingDays;
    const exists = current.includes(day);
    const next = exists ? current.filter((d) => d !== day) : [...current, day];
    // Order consistently by canonical WORKING_DAYS sequence
    const ordered = WORKING_DAYS.filter((d) => next.includes(d));
    updateCutoff({ workingDays: ordered.length > 0 ? ordered : [day] });
  }

  async function handleSave() {
    const parsed = policiesSettingsSchema.safeParse(policies);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      setValidationError(
        firstIssue
          ? `${firstIssue.path.join(".")}: ${firstIssue.message}`
          : "Invalid policy values.",
      );
      return;
    }
    setValidationError(null);
    onChange(parsed.data);
    await onSave();
  }

  return (
    <div className="space-y-8">
      {/* Live shipping_zones summary (read-only; fees stay in shipping_zones) */}
      <div className="border border-neutral-300 bg-neutral-50 p-4 rounded-none">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-black">
          Shipping Zone Rates (from shipping_zones)
        </p>
        <p className="mt-1 text-xs text-neutral-600">
          Delivery fees and free-shipping thresholds live in <code>public.shipping_zones</code> and
          are never duplicated in policy text.
        </p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 text-xs text-black">
          <div className="border border-neutral-300 bg-white px-3 py-2 rounded-none">
            <span className="font-medium">Inside Dhaka:</span> ৳{zoneRates.dhakaFee}
            {zoneRates.dhakaFreeThreshold !== null
              ? ` · Free over ৳${zoneRates.dhakaFreeThreshold.toLocaleString("en-BD")}`
              : ""}
          </div>
          <div className="border border-neutral-300 bg-white px-3 py-2 rounded-none">
            <span className="font-medium">Outside Dhaka:</span> ৳{zoneRates.outsideFee}
            {zoneRates.outsideFreeThreshold !== null
              ? ` · Free over ৳${zoneRates.outsideFreeThreshold.toLocaleString("en-BD")}`
              : ""}
          </div>
        </div>
      </div>

      {/* Delivery Timelines & Processing */}
      <fieldset className="space-y-4 border border-neutral-300 bg-white p-5 rounded-none">
        <legend className="px-2 text-xs font-semibold uppercase tracking-[0.18em] text-black">
          Delivery Timelines &amp; Processing
        </legend>

        <div className="grid gap-4 md:grid-cols-2">
          <label className="block">
            <span className="text-xs font-medium uppercase tracking-[0.15em] text-black">
              Inside Dhaka ETA
            </span>
            <input
              type="text"
              value={policies.delivery.dhaka.etaText}
              onChange={(e) => updateDelivery({ dhaka: { etaText: e.target.value } })}
              placeholder="e.g. 4–5 business days"
              className="mt-2 w-full border border-neutral-300 bg-white px-3 py-2 text-sm text-black rounded-none focus:border-black focus:outline-none focus-visible:ring-1 focus-visible:ring-black"
            />
            <span className="mt-1.5 block text-xs text-neutral-600">
              Appears on product pages, /shipping, /cart, /track-order, order confirmation, and
              shipped emails.
            </span>
          </label>

          <label className="block">
            <span className="text-xs font-medium uppercase tracking-[0.15em] text-black">
              Outside Dhaka ETA
            </span>
            <input
              type="text"
              value={policies.delivery.outside.etaText}
              onChange={(e) => updateDelivery({ outside: { etaText: e.target.value } })}
              placeholder="e.g. 5–7 business days"
              className="mt-2 w-full border border-neutral-300 bg-white px-3 py-2 text-sm text-black rounded-none focus:border-black focus:outline-none focus-visible:ring-1 focus-visible:ring-black"
            />
            <span className="mt-1.5 block text-xs text-neutral-600">
              Appears on product pages, /shipping, /cart, /track-order, order confirmation, and
              shipped emails.
            </span>
          </label>
        </div>

        <label className="block">
          <span className="text-xs font-medium uppercase tracking-[0.15em] text-black">
            Order Processing Copy
          </span>
          <input
            type="text"
            value={policies.delivery.processingText}
            onChange={(e) => updateDelivery({ processingText: e.target.value })}
            placeholder="Orders are processed within 1 business day of confirmation."
            className="mt-2 w-full border border-neutral-300 bg-white px-3 py-2 text-sm text-black rounded-none focus:border-black focus:outline-none focus-visible:ring-1 focus-visible:ring-black"
          />
          <span className="mt-1.5 block text-xs text-neutral-600">
            Appears in product delivery card, /shipping zone details, /checkout summary, and order
            confirmed emails.
          </span>
        </label>
      </fieldset>

      {/* Dispatch Cutoff Countdown */}
      <fieldset className="space-y-4 border border-neutral-300 bg-white p-5 rounded-none">
        <legend className="px-2 text-xs font-semibold uppercase tracking-[0.18em] text-black">
          Dispatch Cutoff Countdown
        </legend>

        <label className="flex items-start gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={policies.delivery.dispatchCutoff.enabled}
            onChange={(e) => updateCutoff({ enabled: e.target.checked })}
            className="mt-0.5 h-4 w-4 border border-black accent-black rounded-none"
          />
          <span>
            <span className="block text-sm font-medium text-black">
              Show dispatch cutoff timer on product pages
            </span>
            <span className="block text-xs text-neutral-600">
              Disabled until courier cutoff is strictly enforced. Rendered client-side only in
              Asia/Dhaka to avoid hydration mismatch.
            </span>
          </span>
        </label>

        <div className="grid gap-4 md:grid-cols-2">
          <label className="block">
            <span className="text-xs font-medium uppercase tracking-[0.15em] text-black">
              Cutoff Time (24h HH:mm)
            </span>
            <input
              type="text"
              value={policies.delivery.dispatchCutoff.localTime}
              onChange={(e) => updateCutoff({ localTime: e.target.value })}
              placeholder="16:00"
              className="mt-2 w-full border border-neutral-300 bg-white px-3 py-2 text-sm text-black rounded-none focus:border-black focus:outline-none focus-visible:ring-1 focus-visible:ring-black"
            />
            <span className="mt-1.5 block text-xs text-neutral-600">
              After this local time, product pages show &ldquo;Orders placed now ship next working
              day&rdquo;.
            </span>
          </label>

          <label className="block">
            <span className="text-xs font-medium uppercase tracking-[0.15em] text-black">
              Timezone
            </span>
            <input
              type="text"
              value={policies.delivery.dispatchCutoff.timezone}
              onChange={(e) => updateCutoff({ timezone: e.target.value })}
              placeholder="Asia/Dhaka"
              className="mt-2 w-full border border-neutral-300 bg-white px-3 py-2 text-sm text-black rounded-none focus:border-black focus:outline-none focus-visible:ring-1 focus-visible:ring-black"
            />
            <span className="mt-1.5 block text-xs text-neutral-600">
              IANA timezone used for countdown math (default: Asia/Dhaka).
            </span>
          </label>
        </div>

        <div>
          <span className="block text-xs font-medium uppercase tracking-[0.15em] text-black">
            Dispatch Working Days
          </span>
          <div className="mt-2 flex flex-wrap gap-2">
            {WORKING_DAYS.map((day) => {
              const checked = policies.delivery.dispatchCutoff.workingDays.includes(day);
              return (
                <button
                  key={day}
                  type="button"
                  aria-pressed={checked}
                  onClick={() => toggleWorkingDay(day)}
                  className={`min-h-[38px] border px-3 py-1.5 text-xs uppercase tracking-[0.12em] rounded-none transition-colors ${
                    checked
                      ? "border-black bg-black text-white"
                      : "border-neutral-300 bg-white text-black hover:border-black"
                  }`}
                >
                  {WORKING_DAY_LABELS[day]}
                </button>
              );
            })}
          </div>
          <p className="mt-1.5 text-xs text-neutral-600">
            Days when courier handoff operates. Off-days show next-working-day dispatch copy.
          </p>
        </div>
      </fieldset>

      {/* Returns & Exchanges */}
      <fieldset className="space-y-4 border border-neutral-300 bg-white p-5 rounded-none">
        <legend className="px-2 text-xs font-semibold uppercase tracking-[0.18em] text-black">
          Returns &amp; Exchanges
        </legend>

        <label className="block max-w-xs">
          <span className="text-xs font-medium uppercase tracking-[0.15em] text-black">
            Return Window (Hours)
          </span>
          <input
            type="number"
            min={0}
            max={720}
            value={policies.returns.windowHours}
            onChange={(e) => {
              const parsed = parseInt(e.target.value, 10);
              updateReturns({ windowHours: Number.isFinite(parsed) && parsed >= 0 ? parsed : 0 });
            }}
            className="mt-2 w-full border border-neutral-300 bg-white px-3 py-2 text-sm text-black rounded-none focus:border-black focus:outline-none focus-visible:ring-1 focus-visible:ring-black"
          />
          <span className="mt-1.5 block text-xs text-neutral-600">
            Controls return eligibility checks and window labels on product pages, /shipping,
            /contact, cart, checkout, and emails.
          </span>
        </label>

        <label className="block">
          <span className="text-xs font-medium uppercase tracking-[0.15em] text-black">
            One-Line Summary
          </span>
          <input
            type="text"
            value={policies.returns.summaryShort}
            onChange={(e) => updateReturns({ summaryShort: e.target.value })}
            className="mt-2 w-full border border-neutral-300 bg-white px-3 py-2 text-sm text-black rounded-none focus:border-black focus:outline-none focus-visible:ring-1 focus-visible:ring-black"
          />
          <span className="mt-1.5 block text-xs text-neutral-600">
            Appears in product spec table (&ldquo;Returns&rdquo; row), /contact trust strip, /cart,
            and /checkout. Supports {"{windowHours}"}.
          </span>
        </label>

        <label className="block">
          <span className="text-xs font-medium uppercase tracking-[0.15em] text-black">
            Exchange &amp; Return Policy Copy
          </span>
          <textarea
            rows={3}
            value={policies.returns.exchangePolicyText}
            onChange={(e) => updateReturns({ exchangePolicyText: e.target.value })}
            className="mt-2 w-full border border-neutral-300 bg-white px-3 py-2 text-sm text-black rounded-none focus:border-black focus:outline-none focus-visible:ring-1 focus-visible:ring-black"
          />
          <span className="mt-1.5 block text-xs text-neutral-600">
            Appears in the product feature block, /shipping return box, /shipping FAQ schema, and
            order confirmation. Supports {"{windowHours}"}.
          </span>
        </label>

        <label className="block">
          <span className="text-xs font-medium uppercase tracking-[0.15em] text-black">
            Final Sale Notice (Custom Products)
          </span>
          <textarea
            rows={2}
            value={policies.returns.finalSaleText}
            onChange={(e) => updateReturns({ finalSaleText: e.target.value })}
            className="mt-2 w-full border border-neutral-300 bg-white px-3 py-2 text-sm text-black rounded-none focus:border-black focus:outline-none focus-visible:ring-1 focus-visible:ring-black"
          />
          <span className="mt-1.5 block text-xs text-neutral-600">
            Appears on custom-designed products, /shipping, /contact, and return eligibility
            notices.
          </span>
        </label>
      </fieldset>

      {validationError && (
        <div
          role="alert"
          className="border border-black bg-neutral-100 px-4 py-3 text-xs font-medium text-black rounded-none"
        >
          {validationError}
        </div>
      )}

      <div className="pt-2">
        <button
          type="button"
          onClick={handleSave}
          disabled={busy}
          className="inline-flex min-h-[44px] items-center justify-center border border-black bg-black px-6 py-2.5 text-xs font-medium uppercase tracking-[0.18em] text-white rounded-none transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {busy ? "Saving…" : "Save Policies"}
        </button>
      </div>
    </div>
  );
}
