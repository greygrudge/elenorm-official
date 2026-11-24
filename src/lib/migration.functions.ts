/**
 * Storage Migration Engine — provider-agnostic.
 *
 * Administrative utility only. NEVER import from storefront, checkout,
 * product pages, upload pipeline, or the StorageService runtime.
 * Only reached via `/admin/migration` (staff-gated).
 *
 * Detects legacy assets from any registered provider (Supabase Storage,
 * AWS S3, Cloudflare R2 foreign accounts, Backblaze B2, GCS, Azure Blob,
 * DigitalOcean Spaces) via `src/lib/storage-migration/providers.ts` and
 * rewrites the DB rows to point at the current R2 target.
 *
 * Backwards-compatible exports (`previewR2Migration`, `runR2Migration`,
 * `listMigrationJobs`) remain — the admin UI still calls them.
 */

import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import {
  PROVIDERS,
  detectProvider,
  isAlreadyOnTarget,
  parseObject,
} from "./storage-migration/providers";

type MigrationError = {
  target: string;
  url: string;
  provider?: string;
  message: string;
};

type PerProvider = Record<string, { productImages: number; reviewImages: number; total: number }>;

async function assertAdmin(supabase: any, userId: string) {
  const { data, error } = await supabase.rpc("has_role", { _user_id: userId, _role: "admin" });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden");
}

function targetBases(): string[] {
  const publicBase = (process.env.R2_PUBLIC_URL || "").replace(/\/+$/, "");
  const endpoint = (process.env.R2_ENDPOINT || "").replace(/\/+$/, "");
  const bucket = process.env.R2_BUCKET || "";
  const bases = [publicBase];
  if (endpoint && bucket) bases.push(`${endpoint}/${bucket}`);
  return bases.filter(Boolean);
}

/** True when this URL is a legacy asset that should be migrated. */
function isLegacyUrl(url: string | null | undefined, bases: string[]): boolean {
  if (!url || typeof url !== "string") return false;
  if (isAlreadyOnTarget(url, bases)) return false;
  return !!detectProvider(url);
}

function extForContentType(ct: string): string {
  const m = /^image\/([a-z0-9]+)/i.exec(ct || "");
  if (!m) return "bin";
  const t = m[1].toLowerCase();
  return t === "jpeg" ? "jpg" : t;
}

/**
 * Preview: scan `product_images` + `reviews.images` and count legacy assets
 * grouped by detected source provider. Returns a full breakdown for the UI.
 */
export const previewR2Migration = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const bases = targetBases();

    const perProvider: PerProvider = {};
    const bumpProv = (id: string, field: "productImages" | "reviewImages") => {
      const p = (perProvider[id] ||= { productImages: 0, reviewImages: 0, total: 0 });
      p[field] += 1;
      p.total += 1;
    };

    // Product images — scan everything so we can detect any legacy provider.
    let productImagesTotal = 0;
    {
      const pageSize = 1000;
      let from = 0;
      // Safety cap: 100k rows.
      for (let i = 0; i < 100; i++) {
        const { data, error } = await supabaseAdmin
          .from("product_images")
          .select("id, url")
          .range(from, from + pageSize - 1);
        if (error) throw new Error(error.message);
        if (!data || data.length === 0) break;
        for (const row of data) {
          const url = (row as any).url as string | null;
          if (!isLegacyUrl(url, bases)) continue;
          const prov = detectProvider(url!);
          if (!prov) continue;
          productImagesTotal += 1;
          bumpProv(prov.id, "productImages");
        }
        if (data.length < pageSize) break;
        from += pageSize;
      }
    }

    // Review images.
    let reviewImagesTotal = 0;
    {
      const { data: reviewsWithImages } = await supabaseAdmin
        .from("reviews")
        .select("id, images");
      for (const r of reviewsWithImages ?? []) {
        const imgs = ((r as any).images as string[] | null) ?? [];
        for (const u of imgs) {
          if (!isLegacyUrl(u, bases)) continue;
          const prov = detectProvider(u);
          if (!prov) continue;
          reviewImagesTotal += 1;
          bumpProv(prov.id, "reviewImages");
        }
      }
    }

    return {
      productImages: productImagesTotal,
      reviewImages: reviewImagesTotal,
      total: productImagesTotal + reviewImagesTotal,
      byProvider: perProvider,
      providerLabels: Object.fromEntries(PROVIDERS.map((p) => [p.id, p.label])),
    };
  });

export const listMigrationJobs = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("migration_jobs")
      .select("*")
      .eq("kind", "storage_migration")
      .or("kind.eq.supabase_to_r2")
      .order("started_at", { ascending: false })
      .limit(20);
    if (error) throw new Error(error.message);
    return data ?? [];
  });

/**
 * Run a migration batch. Idempotent:
 * - URLs already on the R2 target are skipped.
 * - Failed rows are left untouched so the next pass retries them.
 * - Dry-run performs no writes; returns a plan report.
 */
export const runR2Migration = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        batchSize: z.number().int().min(1).max(500).optional(),
        dryRun: z.boolean().optional(),
        providerFilter: z.string().optional(),
      })
      .parse(data ?? {}),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { getStorage } = await import("./storage/r2.server");
    const storage = await getStorage();
    const bases = targetBases();

    const batchSize = data.batchSize ?? 100;
    const dryRun = data.dryRun ?? false;
    const providerFilter = data.providerFilter?.trim() || null;

    // Detected source-provider ids for this batch (for reporting).
    const detectedProviders = new Set<string>();

    // Create job row.
    const { data: job, error: jobErr } = await supabaseAdmin
      .from("migration_jobs")
      .insert({
        kind: "storage_migration",
        status: dryRun ? "dry_run" : "running",
        created_by: context.userId,
        source_host: providerFilter || "auto",
        target_host: "r2",
      })
      .select("*")
      .single();
    if (jobErr || !job) throw new Error(jobErr?.message || "Failed to create job");

    const errors: MigrationError[] = [];
    const planSample: Array<{ target: string; url: string; provider: string; toKey: string }> = [];
    let done = 0;
    let failed = 0;
    const skipped = 0;
    let bytesTransferred = 0;

    async function fetchAndUpload(
      url: string,
      targetKeyPrefix: string,
    ): Promise<{ publicUrl: string; bytes: number }> {
      const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
      if (!res.ok) throw new Error(`fetch ${res.status}`);
      const ct = res.headers.get("content-type") || "application/octet-stream";
      const buf = new Uint8Array(await res.arrayBuffer());
      const ext = extForContentType(ct);
      const detected = parseObject(url);
      const originalName =
        detected?.parsed.filename?.split("?")[0] || `${crypto.randomUUID()}.${ext}`;
      const safeName = originalName.replace(/[^a-zA-Z0-9._-]/g, "_");
      const key = `${targetKeyPrefix}/${safeName}`;
      const up = await storage.put({ key, body: buf, contentType: ct });
      // Best-effort verification: HEAD the new URL and compare byte size.
      try {
        const head = await fetch(up.publicUrl, {
          method: "HEAD",
          signal: AbortSignal.timeout(10000),
        });
        const len = Number(head.headers.get("content-length") || "0");
        if (head.ok && len > 0 && len !== buf.byteLength) {
          throw new Error(`verify size mismatch: uploaded ${buf.byteLength}, remote ${len}`);
        }
      } catch (e: any) {
        // Only rethrow explicit size mismatch; network errors on HEAD are non-fatal.
        if (String(e?.message || "").includes("size mismatch")) throw e;
      }
      return { publicUrl: up.publicUrl, bytes: buf.byteLength };
    }

    function pickRow(url: string): { provider: string; toKeyPrefix: string } | null {
      const det = detectProvider(url);
      if (!det) return null;
      if (providerFilter && det.id !== providerFilter) return null;
      return { provider: det.id, toKeyPrefix: "" };
    }

    try {
      // ---- Product images ------------------------------------------------
      const { data: pImgs, error: pErr } = await supabaseAdmin
        .from("product_images")
        .select("id, url, product_id")
        .limit(batchSize * 3); // over-fetch; we filter by provider client-side
      if (pErr) throw new Error(pErr.message);

      const workablePImgs = (pImgs ?? []).filter((row: any) => {
        if (!isLegacyUrl(row.url, bases)) return false;
        const picked = pickRow(row.url);
        return !!picked;
      });

      const productBudget = Math.min(batchSize, workablePImgs.length);
      for (let i = 0; i < productBudget; i++) {
        const row: any = workablePImgs[i];
        const det = detectProvider(row.url)!;
        detectedProviders.add(det.id);
        const prefix = `products/${row.product_id}`;
        if (dryRun) {
          planSample.push({
            target: `product_images:${row.id}`,
            url: row.url,
            provider: det.id,
            toKey: `${prefix}/${row.url.split("/").pop()?.split("?")[0] || "asset"}`,
          });
          done += 1;
          continue;
        }
        try {
          const { publicUrl, bytes } = await fetchAndUpload(row.url, prefix);
          const { error: upErr } = await supabaseAdmin
            .from("product_images")
            .update({ url: publicUrl, storage_path: null })
            .eq("id", row.id);
          if (upErr) throw new Error(upErr.message);
          done += 1;
          bytesTransferred += bytes;
        } catch (e: any) {
          failed += 1;
          errors.push({
            target: `product_images:${row.id}`,
            url: row.url,
            provider: det.id,
            message: e?.message || String(e),
          });
        }
        if ((done + failed) % 5 === 0) {
          await supabaseAdmin
            .from("migration_jobs")
            .update({ done, failed, errors: errors.slice(0, 100) })
            .eq("id", job.id);
        }
      }

      // ---- Review images -------------------------------------------------
      let reviewBudget = Math.max(0, batchSize - productBudget);
      if (reviewBudget > 0) {
        const { data: reviews, error: rErr } = await supabaseAdmin
          .from("reviews")
          .select("id, images")
          .not("images", "eq", "{}");
        if (rErr) throw new Error(rErr.message);
        const reviewsNeedingWork = (reviews ?? []).filter((r: any) =>
          ((r.images as string[]) || []).some((u) => {
            if (!isLegacyUrl(u, bases)) return false;
            const picked = pickRow(u);
            return !!picked;
          }),
        );

        for (const r of reviewsNeedingWork) {
          if (reviewBudget <= 0) break;
          const original = ((r as any).images as string[]) || [];
          const next: string[] = [];
          let mutated = false;
          for (const u of original) {
            if (!isLegacyUrl(u, bases) || !pickRow(u)) {
              next.push(u);
              continue;
            }
            if (reviewBudget <= 0) {
              next.push(u);
              continue;
            }
            const det = detectProvider(u)!;
            detectedProviders.add(det.id);
            const prefix = `reviews/${(r as any).id}`;
            if (dryRun) {
              planSample.push({
                target: `reviews:${(r as any).id}`,
                url: u,
                provider: det.id,
                toKey: `${prefix}/${u.split("/").pop()?.split("?")[0] || "asset"}`,
              });
              next.push(u);
              done += 1;
              reviewBudget -= 1;
              continue;
            }
            try {
              const { publicUrl, bytes } = await fetchAndUpload(u, prefix);
              next.push(publicUrl);
              mutated = true;
              done += 1;
              bytesTransferred += bytes;
            } catch (e: any) {
              failed += 1;
              errors.push({
                target: `reviews:${(r as any).id}`,
                url: u,
                provider: det.id,
                message: e?.message || String(e),
              });
              next.push(u);
            }
            reviewBudget -= 1;
          }
          if (mutated && !dryRun) {
            const { error: upErr } = await supabaseAdmin
              .from("reviews")
              .update({ images: next })
              .eq("id", (r as any).id);
            if (upErr) {
              failed += 1;
              errors.push({
                target: `reviews:${(r as any).id}`,
                url: "(row update)",
                message: upErr.message,
              });
            }
          }
        }
      }

      const total = done + failed;
      const status = dryRun
        ? "dry_run_complete"
        : failed === 0
          ? "succeeded"
          : "completed_with_errors";

      // Report is stored inside the errors JSON column under a `_report` entry
      // (keeps the schema unchanged; the UI understands both shapes).
      const report = {
        _report: true,
        dryRun,
        skipped,
        bytesTransferred,
        detectedProviders: Array.from(detectedProviders),
        providerLabels: Object.fromEntries(PROVIDERS.map((p) => [p.id, p.label])),
        planSample: planSample.slice(0, 25),
      };

      await supabaseAdmin
        .from("migration_jobs")
        .update({
          total,
          done,
          failed,
          errors: [...errors.slice(0, 100), report as any],
          status,
          finished_at: new Date().toISOString(),
        })
        .eq("id", job.id);

      return {
        jobId: job.id,
        total,
        done,
        failed,
        skipped,
        status,
        dryRun,
        bytesTransferred,
        detectedProviders: Array.from(detectedProviders),
        errors: errors.slice(0, 20),
        planSample: planSample.slice(0, 25),
      };
    } catch (fatal: any) {
      await supabaseAdmin
        .from("migration_jobs")
        .update({
          status: "failed",
          errors: [
            ...errors,
            { target: "fatal", url: "", message: fatal?.message || String(fatal) },
          ].slice(0, 100),
          done,
          failed,
          total: done + failed,
          finished_at: new Date().toISOString(),
        })
        .eq("id", job.id);
      throw fatal;
    }
  });
