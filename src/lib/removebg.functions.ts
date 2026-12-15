/**
 * Server function that removes an image background via AI.
 *
 * Server function module — all storage I/O routes through the centralized
 * Cloudflare R2 StorageService. Never touches Supabase Storage.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

// Removes the background from a custom-design image stored in R2 and writes
// the processed PNG next to the source. Persists the processed R2 key onto
// the order_items row.
export const removeCustomDesignBackground = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        orderItemId: z.string().uuid(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: allowed } = await context.supabase.rpc("has_area_access", {
      _user_id: context.userId,
      _area: "orders",
      _mode: "write",
    });
    if (!allowed) throw new Error("Forbidden");

    // Admin kill-switch — external paid API, must not fire when turned off.
    const { isFlagOn } = await import("./feature-flags.server");
    if (!(await isFlagOn("removebg")))
      throw new Error("Background removal is turned off in Admin → Features.");

    const apiKey = process.env.REMOVEBG_API_KEY;
    if (!apiKey) throw new Error("REMOVEBG_API_KEY is not configured");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { getStorage } = await import("./storage/r2.server");
    const storage = await getStorage();

    const { data: item, error } = await supabaseAdmin
      .from("order_items")
      .select("id, custom_design_file_path, custom_design_nobg_path")
      .eq("id", data.orderItemId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!item || !item.custom_design_file_path)
      throw new Error("No custom design file on this item");

    // Legacy rows may not carry the `custom-designs/` prefix; add it if missing.
    const srcKey = item.custom_design_file_path.startsWith("custom-designs/")
      ? item.custom_design_file_path
      : `custom-designs/${item.custom_design_file_path}`;

    // Download source from R2
    const buf = await storage.download(srcKey);

    // Call remove.bg
    const form = new FormData();
    form.append("image_file", new Blob([buf as BlobPart]), "design");
    form.append("size", "auto");
    form.append("format", "png");
    const res = await fetch("https://api.remove.bg/v1.0/removebg", {
      method: "POST",
      headers: { "X-Api-Key": apiKey },
      body: form,
      signal: AbortSignal.timeout(45000),
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`remove.bg failed [${res.status}]: ${errText.slice(0, 400)}`);
    }
    const outBytes = new Uint8Array(await res.arrayBuffer());

    // Write processed file next to original
    const nobgKey = srcKey.replace(/(\.[^./]+)?$/, "") + "-nobg.png";
    await storage.put({
      key: nobgKey,
      body: outBytes,
      contentType: "image/png",
      cacheControl: "private, max-age=0, no-store",
    });

    await supabaseAdmin
      .from("order_items")
      .update({ custom_design_nobg_path: nobgKey } as any)
      .eq("id", data.orderItemId);

    return { ok: true, path: nobgKey };
  });

// Signed URL for downloading a custom design (source or processed) from R2.
export const getCustomDesignSignedUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ path: z.string().min(3).max(500) }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: allowed } = await context.supabase.rpc("has_area_access", {
      _user_id: context.userId,
      _area: "orders",
      _mode: "read",
    });
    if (!allowed) throw new Error("Forbidden");
    const { safeStorageKey } = await import("./ssrf-rules");
    const key = safeStorageKey(data.path, "custom-designs/");
    const { getStorage } = await import("./storage/r2.server");
    const url = await (await getStorage()).presignRead({ key, expiresIn: 60 * 60 });
    return { url };
  });
