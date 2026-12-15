/**
 * Server functions for custom-design orders (customer uploads their own artwork).
 *
 * Server function module — writes directly into Cloudflare R2 via the
 * centralized StorageService. Never touches Supabase Storage.
 */
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { checkRateLimit, clientIpFromRequest } from "./rate-limit.server";

const ALLOWED_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "application/pdf",
] as const;

const schema = z.object({
  productSlug: z
    .string()
    .min(1)
    .max(120)
    .regex(/^[a-z0-9-]+$/),
  filename: z.string().min(1).max(200),
  contentType: z.enum(ALLOWED_TYPES),
  dataBase64: z.string().min(16).max(15_000_000),
});

/**
 * Magic-byte check. Confirms the uploaded bytes really are the declared
 * format rather than trusting the browser-supplied MIME string.
 */
function matchesDeclaredType(buf: Buffer, contentType: (typeof ALLOWED_TYPES)[number]): boolean {
  const b = (i: number) => buf[i];
  const startsWith = (sig: number[], offset = 0) =>
    buf.byteLength >= offset + sig.length && sig.every((v, i) => b(offset + i) === v);
  switch (contentType) {
    case "image/jpeg":
      return startsWith([0xff, 0xd8, 0xff]);
    case "image/png":
      return startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case "image/gif":
      return startsWith([0x47, 0x49, 0x46, 0x38]);
    case "image/webp":
      // "RIFF" .... "WEBP"
      return startsWith([0x52, 0x49, 0x46, 0x46]) && startsWith([0x57, 0x45, 0x42, 0x50], 8);
    case "application/pdf":
      return startsWith([0x25, 0x50, 0x44, 0x46]);
    default:
      return false;
  }
}

// Guest checkout is supported, so uploads can't require auth. Instead the
// server proxies the write through R2 with size/mime/path validation, plus
// per-IP rate limiting to prevent storage-cost / bandwidth abuse.
export const uploadCustomDesign = createServerFn({ method: "POST" })
  .validator((d: unknown) => schema.parse(d))
  .handler(async ({ data }): Promise<{ path: string }> => {
    // Admin kill-switch: turning `custom_design_upload` off stops all new
    // artwork uploads immediately (existing orders keep their files).
    const { isFlagOn } = await import("./feature-flags.server");
    if (!(await isFlagOn("custom_design_upload"))) {
      throw new Error("Custom design uploads are currently unavailable.");
    }
    const ip = clientIpFromRequest(getRequest());
    // 20 uploads per 10 minutes per IP, and 100 per day per IP.
    const shortOk = await checkRateLimit(`custom_design_upload:short:${ip}`, 20, 600);
    if (!shortOk) throw new Error("Too many uploads. Please try again shortly.");
    const dayOk = await checkRateLimit(`custom_design_upload:day:${ip}`, 100, 86_400);
    if (!dayOk) throw new Error("Daily upload limit reached. Please try again tomorrow.");

    const bytes = Buffer.from(data.dataBase64, "base64");
    if (bytes.byteLength === 0) throw new Error("Empty file");
    if (bytes.byteLength > 10 * 1024 * 1024) throw new Error("File too large (max 10MB)");
    // The declared contentType is client-supplied, so verify the actual file
    // signature before storing. Otherwise arbitrary bytes can be parked in the
    // bucket under a trusted image MIME type.
    if (!matchesDeclaredType(bytes, data.contentType)) {
      throw new Error("File contents don't match the file type. Upload a valid image or PDF.");
    }
    const { getStorage } = await import("./storage/r2.server");
    const safeName = data.filename.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120);
    const key = `custom-designs/${data.productSlug}/${Date.now()}-${crypto.randomUUID()}-${safeName}`;
    await (await getStorage()).put({
      key,
      body: new Uint8Array(bytes),
      contentType: data.contentType,
      // Custom designs are order-scoped and not cacheable long-term.
      cacheControl: "private, max-age=0, no-store",
    });
    return { path: key };
  });
