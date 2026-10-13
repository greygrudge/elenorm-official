/**
 * Client helper: keep a list of recently viewed product IDs in localStorage.
 *
 * Shared TypeScript module.
 */
import { useCallback, useEffect, useState } from "react";

const KEY = "elenorm_recent_v1";
const MAX = 8;
const EVENT = "elenorm-recent-change";

function read(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function write(ids: string[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(ids.slice(0, MAX)));
  } catch {
    /* quota exceeded / storage disabled — non-critical */
  }
  window.dispatchEvent(new CustomEvent(EVENT));
}

export function pushRecentlyViewed(id: string) {
  const current = read();
  const next = [id, ...current.filter((x) => x !== id)].slice(0, MAX);
  write(next);
}

export function useRecentlyViewed() {
  const [ids, setIds] = useState<string[]>([]);
  useEffect(() => {
    setIds(read());
    const handler = () => setIds(read());
    window.addEventListener(EVENT, handler);
    window.addEventListener("storage", handler);
    return () => {
      window.removeEventListener(EVENT, handler);
      window.removeEventListener("storage", handler);
    };
  }, []);
  const clear = useCallback(() => write([]), []);
  return { ids, clear };
}
