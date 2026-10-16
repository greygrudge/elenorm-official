/**
 * Reverse index from an object storage key to the database rows that reference it.
 *
 * Server-only module (never imported by the browser).
 */
// Used by the Storage console so staff can see the blast radius of a delete
// or move before performing it, and by the integrity scanner to detect
// database rows that point at objects which no longer exist in the bucket.

export type StorageReference = {
  table: string;
  column: string;
  id: string;
  label: string;
};

/** Registry of every DB column that can hold an object URL or storage path. */
const URL_SOURCES: Array<{
  table: string;
  column: string;
  idColumn: string;
  labelColumn?: string;
  /** Column holds an array of URLs rather than a single value. */
  array?: boolean;
}> = [
  { table: "product_images", column: "url", idColumn: "id" },
  { table: "product_images", column: "storage_path", idColumn: "id" },
  { table: "cms_media", column: "url", idColumn: "id", labelColumn: "alt_text" },
  { table: "reviews", column: "images", idColumn: "id", array: true },
  { table: "order_items", column: "custom_design_file_path", idColumn: "id" },
  { table: "order_items", column: "custom_design_nobg_path", idColumn: "id" },
  { table: "pwa_screenshots", column: "url", idColumn: "id" },
  { table: "trust_badges", column: "icon_url", idColumn: "id" },
];

function publicBase(): string {
  return (process.env.R2_PUBLIC_URL || "https://assets.elenormbd.shop").replace(/\/+$/, "");
}

/** Extract the bucket key from a stored value, whether it's a URL or a raw path. */
export function keyFromValue(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const raw = value.trim();
  let candidate = raw;

  const base = publicBase();
  if (base && raw.startsWith(base + "/")) {
    candidate = raw.slice(base.length + 1);
  } else if (/^https?:\/\//i.test(raw)) {
    // Legacy Supabase public URL: /storage/v1/object/public/<bucket>/<path>
    const marker = "/storage/v1/object/public/";
    const idx = raw.indexOf(marker);
    if (idx === -1) return null;
    candidate = raw.slice(idx + marker.length);
    const slash = candidate.indexOf("/");
    if (slash === -1) return null;
    const bucket = candidate.slice(0, slash);
    const rest = candidate.slice(slash + 1);
    const prefixByBucket: Record<string, string> = {
      "product-images": "products/",
      "review-images": "reviews/",
      "custom-designs": "custom-designs/",
    };
    candidate = (prefixByBucket[bucket] ?? "") + rest;
  }

  candidate = candidate.split("?")[0].split("#")[0].replace(/^\/+/, "");
  try {
    candidate = decodeURIComponent(candidate);
  } catch {
    /* keep raw */
  }
  return candidate || null;
}

async function loadAdmin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

/**
 * Every database row currently pointing at `key`.
 * Runs one narrow select per registered source and matches on the derived key
 * so it works for both R2 CDN URLs and legacy Supabase URLs.
 */
export async function findReferences(key: string): Promise<StorageReference[]> {
  const admin = await loadAdmin();
  const target = key.replace(/^\/+/, "");
  const out: StorageReference[] = [];

  await Promise.all(
    URL_SOURCES.map(async (src) => {
      const cols = [src.idColumn, src.column, src.labelColumn].filter(Boolean).join(", ");
      const { data, error } = await (admin as any).from(src.table).select(cols).limit(5000);
      if (error || !data) return;
      for (const row of data as any[]) {
        const raw = row[src.column];
        const values: unknown[] = src.array ? (Array.isArray(raw) ? raw : []) : [raw];
        for (const v of values) {
          if (keyFromValue(v) === target) {
            out.push({
              table: src.table,
              column: src.column,
              id: String(row[src.idColumn]),
              label: src.labelColumn ? String(row[src.labelColumn] ?? "") : "",
            });
            break;
          }
        }
      }
    }),
  );

  return out;
}

export type BrokenReference = StorageReference & { key: string; value: string };

/**
 * Integrity scan: walk every referencing column, resolve each value to a key,
 * and report the ones with no matching object in the bucket. This is the
 * inverse of the orphan scan (which walks the bucket looking for unreferenced
 * objects) and catches broken images in the storefront.
 */
export async function scanBrokenReferences(limitPerTable = 5000): Promise<{
  checked: number;
  broken: BrokenReference[];
}> {
  const admin = await loadAdmin();
  const { getStorage } = await import("./storage/r2.server");
  const storage = await getStorage();

  // Build the full set of live keys once (cheaper than a HEAD per reference).
  const live = new Set<string>();
  let token: string | undefined;
  let pages = 0;
  do {
    const res = await storage.list({ maxKeys: 1000, continuationToken: token });
    for (const o of res.objects) live.add(o.key);
    token = res.nextToken;
    pages += 1;
  } while (token && pages < 100);

  const seen = new Map<string, BrokenReference>();
  let checked = 0;

  await Promise.all(
    URL_SOURCES.map(async (src) => {
      const cols = [src.idColumn, src.column, src.labelColumn].filter(Boolean).join(", ");
      const { data, error } = await (admin as any)
        .from(src.table)
        .select(cols)
        .limit(limitPerTable);
      if (error || !data) return;
      for (const row of data as any[]) {
        const raw = row[src.column];
        const values: unknown[] = src.array ? (Array.isArray(raw) ? raw : []) : [raw];
        for (const v of values) {
          const k = keyFromValue(v);
          if (!k) continue;
          checked += 1;
          if (live.has(k)) continue;
          const dedupe = `${src.table}:${src.column}:${row[src.idColumn]}:${k}`;
          if (seen.has(dedupe)) continue;
          seen.set(dedupe, {
            table: src.table,
            column: src.column,
            id: String(row[src.idColumn]),
            label: src.labelColumn ? String(row[src.labelColumn] ?? "") : "",
            key: k,
            value: String(v),
          });
        }
      }
    }),
  );

  return { checked, broken: Array.from(seen.values()) };
}
