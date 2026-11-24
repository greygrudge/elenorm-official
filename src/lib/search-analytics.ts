/**
 * Track what customers searched for (used by the admin search analytics page).
 *
 * Local-only after removal of collection-analytics; server-side search_query_log
 * writes still happen through the search server functions.
 */
import type { SearchEntityType } from "./search.functions";

type Rank = number;

// Search impression/click event tracking has been removed along with the
// collection-analytics pipeline. These helpers remain as no-ops so existing
// callers don't need to change.
export function trackSearchImpression(_args: {
  query: string;
  rank: Rank;
  entity_type: SearchEntityType;
  entity_id: string;
  entity_slug: string;
}) {}

export function trackSearchClick(_args: {
  query: string;
  rank: Rank;
  entity_type: SearchEntityType;
  entity_id: string;
  entity_slug: string;
}) {}

// ---------------- Local recent searches (guest fallback) ----------------

const LS_KEY = "elenorm_recent_searches";
const MAX_LOCAL = 8;

export function getLocalRecent(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? (arr as string[]).slice(0, MAX_LOCAL) : [];
  } catch {
    return [];
  }
}

export function addLocalRecent(q: string) {
  if (typeof window === "undefined") return;
  const trimmed = q.trim();
  if (!trimmed) return;
  try {
    const prev = getLocalRecent();
    const next = [trimmed, ...prev.filter((x) => x.toLowerCase() !== trimmed.toLowerCase())].slice(
      0,
      MAX_LOCAL,
    );
    localStorage.setItem(LS_KEY, JSON.stringify(next));
  } catch {
    /* best-effort */
  }
}

export function clearLocalRecent() {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(LS_KEY);
  } catch {
    /* best-effort */
  }
}
