/**
 * Wrappers for free public APIs we use (QR codes, weather, holidays, disposable-email check).
 *
 * Server function module.
 */
// Small free-API helpers exposed as server functions.
// All are best-effort: any failure returns a safe fallback so the UI never breaks.

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

// ---------- Disposable email check (checkout guard) ----------
// Uses disposable.debounce.io (no key). Silent-pass on failure.
export async function isDisposableEmail(email: string): Promise<boolean> {
  const domain = email.split("@")[1]?.toLowerCase().trim();
  if (!domain) return false;
  try {
    const res = await fetch(`https://disposable.debounce.io/?email=${encodeURIComponent(email)}`, {
      signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) return false;
    const j: any = await res.json();
    return j?.disposable === "true" || j?.disposable === true;
  } catch {
    return false;
  }
}

// ---------- BD public holidays (date.nager.at, no key) ----------
// Cached in site_settings.bd_holidays_cache for 30 days.
async function getHolidays(): Promise<string[]> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const year = new Date().getUTCFullYear();
  const { data: row } = await supabaseAdmin
    .from("site_settings")
    .select("value")
    .eq("key", "bd_holidays_cache")
    .maybeSingle();
  const cache: any = row?.value ?? {};
  const fresh =
    cache.year === year &&
    cache.fetched_at &&
    Date.now() - new Date(cache.fetched_at).getTime() < 30 * 24 * 60 * 60 * 1000;
  if (fresh && Array.isArray(cache.dates)) return cache.dates;

  try {
    const res = await fetch(`https://date.nager.at/api/v3/PublicHolidays/${year}/BD`, {
      signal: AbortSignal.timeout(3000),
    });
    const list: any[] = res.ok ? await res.json() : [];
    const dates: string[] = list.map((h) => h.date).filter(Boolean);
    await supabaseAdmin.from("site_settings").upsert(
      {
        key: "bd_holidays_cache",
        value: { year, dates, fetched_at: new Date().toISOString() } as any,
      },
      { onConflict: "key" },
    );
    return dates;
  } catch {
    return Array.isArray(cache.dates) ? cache.dates : [];
  }
}

// Add N business days to today, skipping Fridays (BD weekend) + BD public holidays.
function addBusinessDays(start: Date, days: number, holidays: Set<string>): Date {
  const d = new Date(start);
  let added = 0;
  while (added < days) {
    d.setDate(d.getDate() + 1);
    const iso = d.toISOString().slice(0, 10);
    const dow = d.getDay(); // 0=Sun ... 5=Fri
    if (dow === 5 || holidays.has(iso)) continue;
    added++;
  }
  return d;
}

export const getDeliveryEta = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        area: z.enum(["dhaka", "outside"]).default("dhaka"),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const holidays = new Set(await getHolidays());
    const baseDays = data.area === "dhaka" ? 5 : 6;
    const eta = addBusinessDays(new Date(), baseDays, holidays);
    return {
      eta_iso: eta.toISOString().slice(0, 10),
      eta_label: eta.toLocaleDateString("en-BD", {
        weekday: "short",
        day: "numeric",
        month: "short",
      }),
      business_days: baseDays,
      accounted_holidays: holidays.size,
    };
  });

// ---------- Open-Meteo weather advisory ----------
// Returns a short human-readable delivery-day forecast for a Pathao city.
const CITY_COORDS: Record<string, { lat: number; lon: number }> = {
  Dhaka: { lat: 23.8103, lon: 90.4125 },
  Chattogram: { lat: 22.3569, lon: 91.7832 },
  Chittagong: { lat: 22.3569, lon: 91.7832 },
  Sylhet: { lat: 24.8949, lon: 91.8687 },
  Khulna: { lat: 22.8456, lon: 89.5403 },
  Rajshahi: { lat: 24.3745, lon: 88.6042 },
  Barishal: { lat: 22.701, lon: 90.3535 },
  Rangpur: { lat: 25.7439, lon: 89.2752 },
  Mymensingh: { lat: 24.7471, lon: 90.4203 },
  Comilla: { lat: 23.4607, lon: 91.1809 },
};

export const getWeatherAdvisory = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        city: z.string().trim().min(1).max(80),
        days_ahead: z.number().int().min(0).max(7).default(2),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const key = Object.keys(CITY_COORDS).find((k) => k.toLowerCase() === data.city.toLowerCase());
    const coords = key ? CITY_COORDS[key] : CITY_COORDS.Dhaka;
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${coords.lat}&longitude=${coords.lon}&daily=weather_code,precipitation_sum,temperature_2m_max&timezone=Asia%2FDhaka&forecast_days=${data.days_ahead + 1}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
      if (!res.ok) return null;
      const j: any = await res.json();
      const daily = j?.daily;
      if (!daily) return null;
      const i = Math.min(data.days_ahead, (daily.time?.length ?? 1) - 1);
      const code = daily.weather_code?.[i];
      const precip = daily.precipitation_sum?.[i] ?? 0;
      const tmax = daily.temperature_2m_max?.[i];
      const label = weatherLabel(code, precip);
      return {
        date: daily.time?.[i] ?? null,
        label,
        precipitation_mm: precip,
        temp_max_c: tmax,
        advisory:
          precip >= 20
            ? `Heavy rain forecast (${precip}mm) — consider protective packaging.`
            : precip >= 5
              ? `Light rain forecast (${precip}mm).`
              : null,
      };
    } catch {
      return null;
    }
  });

function weatherLabel(code: number | undefined, precip: number) {
  if (code == null) return "Unknown";
  if ([0].includes(code)) return "Clear";
  if ([1, 2, 3].includes(code)) return "Partly cloudy";
  if ([45, 48].includes(code)) return "Fog";
  if ([51, 53, 55, 56, 57].includes(code)) return "Drizzle";
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return precip >= 20 ? "Heavy rain" : "Rain";
  if ([71, 73, 75, 77, 85, 86].includes(code)) return "Snow";
  if ([95, 96, 99].includes(code)) return "Thunderstorm";
  return "Mixed";
}

// ---------- Currency conversion (open.er-api.com, no key) ----------
// Returns BDT → USD/EUR/GBP/INR/AED conversion rates. Cached in-memory per worker for 12h.
let _rateCache: { fetched: number; rates: Record<string, number> } | null = null;

export const getBdtRates = createServerFn({ method: "GET" }).handler(async () => {
  const now = Date.now();
  if (_rateCache && now - _rateCache.fetched < 12 * 60 * 60 * 1000) return _rateCache.rates;
  try {
    const res = await fetch("https://open.er-api.com/v6/latest/BDT", {
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return _rateCache?.rates ?? {};
    const j: any = await res.json();
    const wanted = ["USD", "EUR", "GBP", "INR", "AED", "SAR"];
    const rates: Record<string, number> = {};
    for (const k of wanted) if (j?.rates?.[k]) rates[k] = j.rates[k];
    _rateCache = { fetched: now, rates };
    return rates;
  } catch {
    return _rateCache?.rates ?? {};
  }
});
