/**
 * Single source of truth for store delivery, dispatch-cutoff, returns, and zone-rate display.
 *
 * Shared TypeScript module (client + server + tests).
 */
import { z } from "zod";

export const WORKING_DAYS = ["sat", "sun", "mon", "tue", "wed", "thu", "fri"] as const;
export type WorkingDay = (typeof WORKING_DAYS)[number];

export const WORKING_DAY_LABELS: Record<WorkingDay, string> = {
  sat: "Sat",
  sun: "Sun",
  mon: "Mon",
  tue: "Tue",
  wed: "Wed",
  thu: "Thu",
  fri: "Fri",
};

export const workingDaySchema = z.enum(WORKING_DAYS);

export const dispatchCutoffSchema = z.object({
  enabled: z.boolean(),
  localTime: z
    .string()
    .trim()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:mm 24-hour format (e.g. 16:00)"),
  timezone: z.string().trim().min(1).max(64).default("Asia/Dhaka"),
  workingDays: z.array(workingDaySchema).min(1, "Select at least one working day"),
});

export type DispatchCutoffConfig = z.infer<typeof dispatchCutoffSchema>;

export const policiesSettingsSchema = z.object({
  delivery: z.object({
    dhaka: z.object({
      etaText: z.string().trim().min(1).max(120),
    }),
    outside: z.object({
      etaText: z.string().trim().min(1).max(120),
    }),
    processingText: z.string().trim().min(1).max(300),
    dispatchCutoff: dispatchCutoffSchema,
  }),
  returns: z.object({
    windowHours: z.number().int().min(0).max(720),
    summaryShort: z.string().trim().min(1).max(240),
    exchangePolicyText: z.string().trim().min(1).max(600),
    finalSaleText: z.string().trim().min(1).max(400),
  }),
});

export type PoliciesSettings = z.infer<typeof policiesSettingsSchema>;

export const DEFAULT_POLICIES: PoliciesSettings = {
  delivery: {
    dhaka: {
      etaText: "4\u20135 business days",
    },
    outside: {
      etaText: "5\u20137 business days",
    },
    processingText: "Orders are processed within 1 business day of confirmation.",
    dispatchCutoff: {
      enabled: false,
      localTime: "16:00",
      timezone: "Asia/Dhaka",
      workingDays: ["sat", "sun", "mon", "tue", "wed", "thu"],
    },
  },
  returns: {
    windowHours: 48,
    summaryShort: "48-hour returns on damaged, defective, incorrect, or unused non-custom items",
    exchangePolicyText:
      "Eligible for return or exchange within 48 hours of delivery for damaged, defective, or incorrect items, as well as unused non-custom items in original condition with tags and packaging intact.",
    finalSaleText:
      "Custom-designed and personalised products are final sale and cannot be returned or exchanged.",
  },
};

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

function pickNonEmptyString(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : fallback;
}

/**
 * Safely merges partial or malformed DB policy JSON with `DEFAULT_POLICIES`
 * so missing keys never leak `undefined` or blank strings to the UI.
 */
export function normalizePolicies(raw: unknown): PoliciesSettings {
  const root = isRecord(raw) ? raw : {};
  const del = isRecord(root.delivery) ? root.delivery : {};
  const dhaka = isRecord(del.dhaka) ? del.dhaka : {};
  const outside = isRecord(del.outside) ? del.outside : {};
  const cutoff = isRecord(del.dispatchCutoff) ? del.dispatchCutoff : {};
  const ret = isRecord(root.returns) ? root.returns : {};

  const parsedWorkingDays = Array.isArray(cutoff.workingDays)
    ? cutoff.workingDays.filter((d): d is WorkingDay =>
        (WORKING_DAYS as readonly string[]).includes(String(d)),
      )
    : [];

  const parsedLocalTime =
    typeof cutoff.localTime === "string" &&
    /^([01]\d|2[0-3]):[0-5]\d$/.test(cutoff.localTime.trim())
      ? cutoff.localTime.trim()
      : DEFAULT_POLICIES.delivery.dispatchCutoff.localTime;

  const rawHours = ret.windowHours;
  const parsedHours =
    typeof rawHours === "number" && Number.isFinite(rawHours) && rawHours >= 0
      ? Math.min(720, Math.round(rawHours))
      : DEFAULT_POLICIES.returns.windowHours;

  return {
    delivery: {
      dhaka: {
        etaText: pickNonEmptyString(dhaka.etaText, DEFAULT_POLICIES.delivery.dhaka.etaText),
      },
      outside: {
        etaText: pickNonEmptyString(outside.etaText, DEFAULT_POLICIES.delivery.outside.etaText),
      },
      processingText: pickNonEmptyString(
        del.processingText,
        DEFAULT_POLICIES.delivery.processingText,
      ),
      dispatchCutoff: {
        enabled:
          typeof cutoff.enabled === "boolean"
            ? cutoff.enabled
            : DEFAULT_POLICIES.delivery.dispatchCutoff.enabled,
        localTime: parsedLocalTime,
        timezone: pickNonEmptyString(
          cutoff.timezone,
          DEFAULT_POLICIES.delivery.dispatchCutoff.timezone,
        ),
        workingDays:
          parsedWorkingDays.length > 0
            ? parsedWorkingDays
            : [...DEFAULT_POLICIES.delivery.dispatchCutoff.workingDays],
      },
    },
    returns: {
      windowHours: parsedHours,
      summaryShort: pickNonEmptyString(ret.summaryShort, DEFAULT_POLICIES.returns.summaryShort),
      exchangePolicyText: pickNonEmptyString(
        ret.exchangePolicyText,
        DEFAULT_POLICIES.returns.exchangePolicyText,
      ),
      finalSaleText: pickNonEmptyString(ret.finalSaleText, DEFAULT_POLICIES.returns.finalSaleText),
    },
  };
}

/**
 * Formats return-policy text dynamically against `returns.windowHours`.
 * Supports explicit `{windowHours}` placeholder as well as updating the seeded `48-hour` / `within 48 hours` wording.
 */
export function formatPolicyReturnText(template: string, windowHours: number): string {
  const safeHours = Number.isFinite(windowHours) && windowHours >= 0 ? Math.round(windowHours) : 48;
  let out = template.replace(/\{windowHours\}/g, String(safeHours));
  if (safeHours !== 48) {
    out = out.replace(/\b48-hour\b/gi, `${safeHours}-hour`);
    out = out.replace(/\bwithin 48 hours\b/gi, `within ${safeHours} hours`);
    out = out.replace(/\b48 hours\b/gi, `${safeHours} hours`);
  }
  return out;
}

export function formatReturnWindowLabel(windowHours: number): string {
  const safeHours = Number.isFinite(windowHours) && windowHours >= 0 ? Math.round(windowHours) : 48;
  return `${safeHours} hours`;
}

export function formatReturnWindowTitle(windowHours: number): string {
  const safeHours = Number.isFinite(windowHours) && windowHours >= 0 ? Math.round(windowHours) : 48;
  return `${safeHours}-Hour Return & Exchange Window`;
}

export type DispatchCutoffStatus =
  | { kind: "same_day"; remainingText: string; hours: number; minutes: number }
  | { kind: "next_working_day"; text: string }
  | null;

const WEEKDAY_MAP: Record<string, WorkingDay> = {
  sat: "sat",
  sun: "sun",
  mon: "mon",
  tue: "tue",
  wed: "wed",
  thu: "thu",
  fri: "fri",
};

/**
 * Computes dispatch cutoff state in the configured timezone (`Asia/Dhaka` default).
 * Never returns negative durations; skips non-working days cleanly.
 */
export function computeDispatchCutoffStatus(
  now: Date,
  config: DispatchCutoffConfig,
): DispatchCutoffStatus {
  if (!config.enabled) return null;

  const tz = config.timezone || "Asia/Dhaka";
  let weekdayKey: WorkingDay | undefined;
  let hourNum = 0;
  let minNum = 0;

  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(now);

    for (const part of parts) {
      if (part.type === "weekday") {
        weekdayKey = WEEKDAY_MAP[part.value.slice(0, 3).toLowerCase()];
      } else if (part.type === "hour") {
        const parsed = parseInt(part.value, 10);
        hourNum = Number.isFinite(parsed) ? parsed % 24 : 0;
      } else if (part.type === "minute") {
        const parsed = parseInt(part.value, 10);
        minNum = Number.isFinite(parsed) ? parsed : 0;
      }
    }
  } catch {
    // Safe UTC+6 Asia/Dhaka fallback if an invalid IANA zone is ever stored
    const dhakaMs = now.getTime() + 6 * 60 * 60 * 1000;
    const d = new Date(dhakaMs);
    const utcDayMap: WorkingDay[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
    weekdayKey = utcDayMap[d.getUTCDay()];
    hourNum = d.getUTCHours();
    minNum = d.getUTCMinutes();
  }

  if (!weekdayKey || !config.workingDays.includes(weekdayKey)) {
    return { kind: "next_working_day", text: "Orders placed now ship next working day" };
  }

  const [cutoffHStr, cutoffMStr] = config.localTime.split(":");
  const cutoffH = parseInt(cutoffHStr ?? "16", 10);
  const cutoffM = parseInt(cutoffMStr ?? "0", 10);
  const cutoffTotalMinutes =
    (Number.isFinite(cutoffH) ? cutoffH : 16) * 60 + (Number.isFinite(cutoffM) ? cutoffM : 0);
  const currentTotalMinutes = hourNum * 60 + minNum;

  if (currentTotalMinutes >= cutoffTotalMinutes) {
    return { kind: "next_working_day", text: "Orders placed now ship next working day" };
  }

  const remainingMinutes = Math.max(1, cutoffTotalMinutes - currentTotalMinutes);
  const hours = Math.floor(remainingMinutes / 60);
  const minutes = remainingMinutes % 60;
  const remainingText = hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;

  return {
    kind: "same_day",
    hours,
    minutes,
    remainingText,
  };
}

export type PublicShippingZone = {
  id: string;
  name: string;
  districts: string[];
  fee_bdt: number;
  free_threshold_bdt: number | null;
  sort_order: number;
};

export type ResolvedZoneRates = {
  dhakaFee: number;
  outsideFee: number;
  dhakaFreeThreshold: number | null;
  outsideFreeThreshold: number | null;
  sameFreeThreshold: number | null;
  freeShippingCopy: string | null;
  zones: PublicShippingZone[];
};

const FALLBACK_DELIVERY_RATES = {
  dhaka_fee: 70,
  outside_fee: 130,
  free_shipping_threshold: 2500,
};

/**
 * Deduplicates `shipping_zones` rows by lowercase name (preserving `sort_order`),
 * derives fees & free-shipping thresholds per zone, and avoids stating a single
 * sitewide threshold if the two zones ever differ.
 */
export function resolveZoneRates(
  zones: PublicShippingZone[],
  fallbackDelivery?: {
    dhaka_fee?: number | null;
    outside_fee?: number | null;
    free_shipping_threshold?: number | null;
  } | null,
): ResolvedZoneRates {
  const seen = new Set<string>();
  const deduped: PublicShippingZone[] = [];

  const sorted = [...zones].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  for (const z of sorted) {
    const key = z.name.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    deduped.push(z);
  }

  const dhakaZone =
    deduped.find((z) => z.name.toLowerCase().includes("inside")) ??
    deduped.find((z) => z.name.toLowerCase().includes("dhaka"));
  const outsideZone =
    deduped.find((z) => z.name.toLowerCase().includes("outside")) ??
    deduped.find((z) => z !== dhakaZone);

  const fbDhaka =
    typeof fallbackDelivery?.dhaka_fee === "number" && fallbackDelivery.dhaka_fee >= 0
      ? fallbackDelivery.dhaka_fee
      : FALLBACK_DELIVERY_RATES.dhaka_fee;
  const fbOutside =
    typeof fallbackDelivery?.outside_fee === "number" && fallbackDelivery.outside_fee >= 0
      ? fallbackDelivery.outside_fee
      : FALLBACK_DELIVERY_RATES.outside_fee;
  const fbThreshold =
    typeof fallbackDelivery?.free_shipping_threshold === "number" &&
    fallbackDelivery.free_shipping_threshold > 0
      ? fallbackDelivery.free_shipping_threshold
      : FALLBACK_DELIVERY_RATES.free_shipping_threshold;

  const dhakaFee = dhakaZone ? Number(dhakaZone.fee_bdt) : fbDhaka;
  const outsideFee = outsideZone ? Number(outsideZone.fee_bdt) : fbOutside;

  const normalizeThreshold = (v: number | null | undefined): number | null =>
    typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null;

  const dhakaFreeThreshold = dhakaZone
    ? normalizeThreshold(dhakaZone.free_threshold_bdt)
    : fbThreshold;
  const outsideFreeThreshold = outsideZone
    ? normalizeThreshold(outsideZone.free_threshold_bdt)
    : fbThreshold;

  const sameFreeThreshold =
    dhakaFreeThreshold !== null &&
    outsideFreeThreshold !== null &&
    dhakaFreeThreshold === outsideFreeThreshold
      ? dhakaFreeThreshold
      : null;

  let freeShippingCopy: string | null = null;
  if (sameFreeThreshold !== null) {
    freeShippingCopy = `Free shipping on orders over ৳${sameFreeThreshold.toLocaleString("en-BD")}`;
  } else if (dhakaFreeThreshold !== null || outsideFreeThreshold !== null) {
    const parts: string[] = [];
    if (dhakaFreeThreshold !== null) {
      parts.push(`Inside Dhaka over ৳${dhakaFreeThreshold.toLocaleString("en-BD")}`);
    }
    if (outsideFreeThreshold !== null) {
      parts.push(`Outside Dhaka over ৳${outsideFreeThreshold.toLocaleString("en-BD")}`);
    }
    freeShippingCopy = `Free shipping: ${parts.join(" · ")}`;
  }

  return {
    dhakaFee,
    outsideFee,
    dhakaFreeThreshold,
    outsideFreeThreshold,
    sameFreeThreshold,
    freeShippingCopy,
    zones: deduped,
  };
}
