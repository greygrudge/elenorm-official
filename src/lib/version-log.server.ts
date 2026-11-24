/**
 * Server-only helpers for the admin System Version Log.
 *
 * Two responsibilities:
 *  - `resequenceVersionLogs` keeps the version numbers gap-free. When an entry
 *    is deleted (or merged away) the next release takes the freed number and
 *    every later release shifts up, so the ledger never shows a hole.
 *  - `mergeVersionLogEntries` folds several similar releases into one, keeping
 *    the earliest version number and de-duplicating change notes and routes.
 */

type Row = {
  id: string;
  version: string;
  title: string;
  release_date: string;
  sort_index: number;
  category: string;
  author: string;
  impact_level: string;
  summary: string;
  changes: { type: string; text: string }[] | null;
  affected_routes: string[] | null;
};

const IMPACT_RANK: Record<string, number> = {
  "Patch / Bugfix": 0,
  "Feature Update": 1,
  "Major Release": 2,
};

/** Numeric-aware comparison of `v1.2.10`-style version strings. */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string) =>
    v
      .replace(/^v/i, "")
      .split(/[.\-+]/)
      .map((p) => (/^\d+$/.test(p) ? Number(p) : p));
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i];
    const y = pb[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (typeof x === "number" && typeof y === "number") {
      if (x !== y) return x - y;
    } else if (String(x) !== String(y)) {
      return String(x) < String(y) ? -1 : 1;
    }
  }
  return 0;
}

function chronoAsc(a: Row, b: Row): number {
  if (a.release_date !== b.release_date) return a.release_date < b.release_date ? -1 : 1;
  if (a.sort_index !== b.sort_index) return a.sort_index - b.sort_index;
  return compareVersions(a.version, b.version);
}

const SELECT =
  "id, version, title, release_date, sort_index, category, author, impact_level, summary, changes, affected_routes";

async function fetchAll(supabase: any): Promise<Row[]> {
  const { data, error } = await supabase.from("version_logs").select(SELECT).limit(1000);
  if (error) throw new Error(error.message);
  return (data ?? []) as Row[];
}

/**
 * Reassigns version numbers so the ledger is gap-free.
 *
 * `pool` is the list of version numbers that existed *before* any removal. The
 * lowest N numbers are handed out to the N surviving releases in chronological
 * order — i.e. a deleted release's number is inherited by the one after it.
 */
export async function resequenceVersionLogs(
  supabase: any,
  pool?: string[],
): Promise<{ updated: number }> {
  const rows = (await fetchAll(supabase)).sort(chronoAsc);
  const available = [...(pool ?? rows.map((r) => r.version))].sort(compareVersions);
  const targets = available.slice(0, rows.length);

  const plan = rows
    .map((r, i) => ({ id: r.id, index: i, from: r.version, to: targets[i] }))
    .filter((p) => !!p.to);

  const renames = plan.filter((p) => p.to !== p.from);

  // Version is UNIQUE, so park every rename on a temporary value first.
  for (const p of renames) {
    const { error } = await supabase
      .from("version_logs")
      .update({ version: `tmp-${p.id.slice(0, 8)}` })
      .eq("id", p.id);
    if (error) throw new Error(error.message);
  }
  for (const p of plan) {
    const { error } = await supabase
      .from("version_logs")
      .update({ version: p.to, sort_index: p.index })
      .eq("id", p.id);
    if (error) throw new Error(error.message);
  }
  return { updated: renames.length };
}

/**
 * Merges the given entries into one release (the earliest version number wins)
 * and then resequences so no version gaps remain.
 */
export async function mergeVersionLogEntries(
  supabase: any,
  ids: string[],
): Promise<{ keptId: string; keptVersion: string; removed: number; resequenced: number }> {
  const all = await fetchAll(supabase);
  const pool = all.map((r) => r.version);
  const group = all.filter((r) => ids.includes(r.id)).sort(chronoAsc);
  if (group.length < 2) throw new Error("Select at least two entries to combine");

  const keep = [...group].sort((a, b) => compareVersions(a.version, b.version))[0]!;

  const changes: { type: string; text: string }[] = [];
  const seen = new Set<string>();
  for (const r of group) {
    for (const c of r.changes ?? []) {
      const key = `${c.type}::${c.text.trim().toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      changes.push({ type: c.type, text: c.text.trim() });
    }
  }

  const routes = [
    ...new Set(
      group
        .flatMap((r) => r.affected_routes ?? [])
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ];

  const summary = [...new Set(group.map((r) => r.summary.trim()).filter(Boolean))]
    .join("\n\n")
    .slice(0, 2000);

  const impact = group.reduce(
    (best, r) =>
      (IMPACT_RANK[r.impact_level] ?? 0) > (IMPACT_RANK[best] ?? 0) ? r.impact_level : best,
    keep.impact_level,
  );

  const { error: upErr } = await supabase
    .from("version_logs")
    .update({
      title: keep.title,
      release_date: group[group.length - 1]!.release_date,
      category: keep.category,
      impact_level: impact,
      summary,
      changes,
      affected_routes: routes,
    })
    .eq("id", keep.id);
  if (upErr) throw new Error(upErr.message);

  const dropIds = group.filter((r) => r.id !== keep.id).map((r) => r.id);
  const { error: delErr } = await supabase.from("version_logs").delete().in("id", dropIds);
  if (delErr) throw new Error(delErr.message);

  const remainingPool = [...pool].sort(compareVersions).slice(0, pool.length - dropIds.length);
  const { updated } = await resequenceVersionLogs(supabase, remainingPool);

  return {
    keptId: keep.id,
    keptVersion: keep.version,
    removed: dropIds.length,
    resequenced: updated,
  };
}
