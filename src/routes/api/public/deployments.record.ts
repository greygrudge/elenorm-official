/**
 * Public webhook that CI/build tooling calls after every successful deploy.
 * Guarded by HMAC over the request body using CRON_SECRET as the shared key.
 *
 *   POST /api/public/deployments/record
 *   Header: x-deploy-signature: hex(hmacSHA256(body, CRON_SECRET))
 *   Body:   { version, commit_sha?, branch?, environment?, build_ms?, deployer?, notes?, meta? }
 */
import { createFileRoute } from "@tanstack/react-router";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

const bodySchema = z.object({
  version: z.string().min(1).max(120),
  commit_sha: z.string().max(80).nullable().optional(),
  branch: z.string().max(120).nullable().optional(),
  environment: z.string().max(40).default("production"),
  build_ms: z.number().int().nonnegative().nullable().optional(),
  deployer: z.string().max(120).nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
  meta: z.record(z.string(), z.unknown()).optional(),
});

function verify(signatureHex: string, body: string, secret: string): boolean {
  const expected = createHmac("sha256", secret).update(body).digest("hex");
  const a = Buffer.from(signatureHex);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  try {
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export const Route = createFileRoute("/api/public/deployments/record")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { getApiKey } = await import("@/lib/api-keys.server");
        const secret = (await getApiKey("CRON_SECRET")) ?? null;
        if (!secret) {
          return new Response("Server not configured", { status: 503 });
        }
        const sig = request.headers.get("x-deploy-signature") ?? "";
        const raw = await request.text();
        if (!sig || !verify(sig, raw, secret)) {
          return new Response("Invalid signature", { status: 401 });
        }
        let parsed: z.infer<typeof bodySchema>;
        try {
          parsed = bodySchema.parse(JSON.parse(raw));
        } catch (e) {
          return new Response(`Invalid body: ${(e as Error).message}`, { status: 400 });
        }
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data, error } = await supabaseAdmin
          .from("deployments" as any)
          .insert({
            version: parsed.version,
            commit_sha: parsed.commit_sha ?? null,
            branch: parsed.branch ?? null,
            environment: parsed.environment,
            build_ms: parsed.build_ms ?? null,
            deployer: parsed.deployer ?? "ci",
            notes: parsed.notes ?? null,
            meta: parsed.meta ?? {},
          })
          .select("id, version, deployed_at")
          .single();
        if (error) {
          return Response.json({ error: error.message }, { status: 500 });
        }
        return Response.json({ ok: true, deployment: data });
      },
    },
  },
});
