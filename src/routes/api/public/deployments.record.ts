/**
 * Public webhook that CI/build tooling calls after every successful deploy.
 * Guarded by HMAC over the request body using DEPLOY_WEBHOOK_SECRET.
 *
 *   POST /api/public/deployments/record
 *   Header: x-deploy-signature: hex(hmacSHA256(body, DEPLOY_WEBHOOK_SECRET))
 *   Header (optional replay guard): x-deploy-timestamp: unix-ms or ISO-8601
 *   Body:   { version, commit_sha?, branch?, environment?, build_ms?, deployer?, notes?, meta? }
 */
import { createFileRoute } from "@tanstack/react-router";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { parseBoundedJson } from "@/lib/request-guards";

const MAX_WEBHOOK_BYTES = 65_536;
const REPLAY_WINDOW_MS = 5 * 60_000;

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
  const a = createHash("sha256").update(signatureHex, "utf8").digest();
  const b = createHash("sha256").update(expected, "utf8").digest();
  return timingSafeEqual(a, b);
}

export const Route = createFileRoute("/api/public/deployments/record")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { getApiKey } = await import("@/lib/api-keys.server");
        const secret =
          (await getApiKey("DEPLOY_WEBHOOK_SECRET")) ||
          process.env.DEPLOY_WEBHOOK_SECRET ||
          null;
        if (!secret) {
          return new Response("Server not configured", { status: 503 });
        }

        const tsHeader = request.headers.get("x-deploy-timestamp");
        if (tsHeader) {
          const parsedTs = /^\d+$/.test(tsHeader.trim())
            ? Number(tsHeader.trim())
            : Date.parse(tsHeader.trim());
          if (!Number.isFinite(parsedTs) || Math.abs(Date.now() - parsedTs) > REPLAY_WINDOW_MS) {
            return new Response("Stale timestamp", { status: 401 });
          }
        }

        const raw = await request.text();
        if (Buffer.byteLength(raw, "utf8") > MAX_WEBHOOK_BYTES) {
          return new Response("Payload too large", { status: 413 });
        }

        const sig = request.headers.get("x-deploy-signature") ?? "";
        if (!sig || !verify(sig, raw, secret)) {
          return new Response("Invalid signature", { status: 401 });
        }

        const bounded = parseBoundedJson(raw, { maxBytes: MAX_WEBHOOK_BYTES, maxDepth: 6 });
        if (!bounded.ok) {
          return new Response(bounded.error, { status: bounded.status });
        }

        const parsedRes = bodySchema.safeParse(bounded.data);
        if (!parsedRes.success) {
          return new Response("Invalid body", { status: 400 });
        }
        const parsed = parsedRes.data;

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const payloadHash = createHash("sha256").update(raw, "utf8").digest("hex");
        const { error: dedupErr } = await supabaseAdmin.from("webhook_events").insert({
          provider: "deploy",
          event_key: sig,
          payload_hash: payloadHash,
        });
        if (dedupErr) {
          if (dedupErr.code === "23505") {
            return Response.json({ ok: true, duplicate: true });
          }
          console.error("[deployments.record] webhook_events insert error", dedupErr);
          return Response.json({ error: "internal_error" }, { status: 500 });
        }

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
          console.error("[deployments.record] insert error", error);
          return Response.json({ error: "internal_error" }, { status: 500 });
        }
        return Response.json({ ok: true, deployment: data });
      },
    },
  },
});
