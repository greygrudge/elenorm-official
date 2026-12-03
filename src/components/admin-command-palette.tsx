/**
 * Cmd/Ctrl+K command palette for admin. Lists every admin route the
 * current user can reach and jumps on Enter. Presentation-only —
 * touches no server functions.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Search, ArrowRight, Clock } from "lucide-react";
import { useAdminCaps } from "@/hooks/use-admin-caps";
import { useFeatureFlag } from "@/hooks/use-feature-flag";
import { initRustEngine, rankDocumentsSync } from "@/lib/rust/engine";

export type PaletteEntry = {
  to: string;
  label: string;
  group: string;
  area: string;
  adminOnly?: boolean;
};

const RECENT_KEY = "admin_recent_routes";
const RECENT_MAX = 6;

export function pushRecent(path: string) {
  if (typeof window === "undefined") return;
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    const arr: string[] = raw ? JSON.parse(raw) : [];
    const next = [path, ...arr.filter((p) => p !== path)].slice(0, RECENT_MAX);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
}

function readRecent(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function AdminCommandPalette({
  open,
  onClose,
  entries,
}: {
  open: boolean;
  onClose: () => void;
  entries: PaletteEntry[];
}) {
  const flag = useFeatureFlag("admin_command_palette");
  const navigate = useNavigate();
  const caps = useAdminCaps();
  const [q, setQ] = useState("");
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const visible = useMemo(() => {
    return entries.filter((e) => {
      if (e.adminOnly && !caps.isAdmin) return false;
      if (!caps.loading && (caps.can[e.area] ?? "") === "") return false;
      return true;
    });
  }, [entries, caps]);

  useEffect(() => {
    if (open) {
      void initRustEngine();
    }
  }, [open]);

  const filtered = useMemo(() => {
    const needle = q.trim();
    if (!needle) return visible;
    const docs = visible.map((e) => ({
      id: e.to,
      title: e.label,
      category: e.group,
      tags: e.area,
      body: e.to,
    }));
    const hits = rankDocumentsSync(needle, docs);
    if (hits.length === 0) return [];
    const byId = new Map(visible.map((e) => [e.to, e]));
    return hits.map((h) => byId.get(h.id)).filter((e): e is PaletteEntry => Boolean(e));
  }, [visible, q]);

  const recent = useMemo(() => {
    if (q.trim()) return [] as PaletteEntry[];
    const paths = readRecent();
    return paths
      .map((p) => visible.find((e) => e.to === p))
      .filter((e): e is PaletteEntry => Boolean(e));
  }, [visible, q, open]);

  const list = q.trim() ? filtered : [...recent, ...filtered.filter((e) => !recent.includes(e))];

  useEffect(() => {
    if (open) {
      setQ("");
      setCursor(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  useEffect(() => setCursor(0), [q]);

  function jumpTo(to: string) {
    pushRecent(to);
    if (to.includes("?")) {
      const [path, queryString] = to.split("?");
      const searchObj = Object.fromEntries(new URLSearchParams(queryString).entries());
      navigate({ to: path as any, search: searchObj as any });
    } else {
      navigate({ to: to as any });
    }
    onClose();
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setCursor((c) => Math.min(list.length - 1, c + 1));
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setCursor((c) => Math.max(0, c - 1));
      }
      if (e.key === "Enter") {
        const item = list[cursor];
        if (item) {
          jumpTo(item.to);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, list, cursor, navigate, onClose]);

  if (!open || !flag.enabled) return null;
  return (
    <div className="fixed inset-0 z-[100] flex items-start justify-center bg-black/40 p-4 pt-[10vh] animate-fade-in">
      <div
        className="w-full max-w-lg border border-border bg-white shadow-2xl"
        role="dialog"
        aria-label="Command palette"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-border px-3">
          <Search size={16} className="text-muted-foreground" />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Jump to page…"
            className="flex-1 bg-transparent px-1 py-3 text-sm focus:outline-none"
            aria-label="Command palette input"
          />
          <kbd className="border border-border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">
            Esc
          </kbd>
        </div>
        <div className="max-h-[50vh] overflow-y-auto py-1">
          {list.length === 0 ? (
            <p className="px-4 py-6 text-center text-xs uppercase tracking-[0.15em] text-muted-foreground">
              No matches
            </p>
          ) : (
            list.map((entry, i) => {
              const isRecent = !q.trim() && recent.includes(entry);
              const showRecentHeader = !q.trim() && isRecent && i === 0;
              const showAllHeader = !q.trim() && !isRecent && i === recent.length;
              return (
                <div key={`${entry.to}-${i}`}>
                  {showRecentHeader && (
                    <p className="px-4 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
                      Recent
                    </p>
                  )}
                  {showAllHeader && (
                    <p className="px-4 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
                      All pages
                    </p>
                  )}
                  <button
                    onClick={() => jumpTo(entry.to)}
                    onMouseEnter={() => setCursor(i)}
                    className={`flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm transition-colors ${
                      cursor === i ? "bg-foreground text-background" : "hover:bg-neutral-100"
                    }`}
                  >
                    {isRecent ? (
                      <Clock size={13} className="shrink-0 opacity-70" />
                    ) : (
                      <ArrowRight size={13} className="shrink-0 opacity-70" />
                    )}
                    <span className="flex-1 truncate">
                      <span className="text-[10px] uppercase tracking-[0.18em] opacity-60">
                        {entry.group}
                      </span>
                      <span className="ml-2">{entry.label}</span>
                    </span>
                    <span className="text-[10px] uppercase tracking-[0.15em] opacity-60">
                      {entry.to.replace("/admin", "") || "/"}
                    </span>
                  </button>
                </div>
              );
            })
          )}
        </div>
        <div className="flex items-center justify-between border-t border-border px-3 py-2 text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
          <span>↑↓ Navigate · ↵ Open</span>
          <span>
            <kbd className="border border-border px-1 py-0.5">⌘</kbd>{" "}
            <kbd className="border border-border px-1 py-0.5">K</kbd>
          </span>
        </div>
      </div>
    </div>
  );
}
