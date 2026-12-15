/**
 * Public endpoint powering the storefront support chat widget (customer -> AI).
 */
import { createFileRoute } from "@tanstack/react-router";

// Public Customer Support AI chat endpoint. Anonymous callers must supply a
// session_id (stored client-side in localStorage). Authenticated callers use
// their user_id. All requests rate-limited by IP.
const SESSION_ID_RE = /^[a-zA-Z0-9_-]{16,120}$/;

export const Route = createFileRoute("/api/public/support-chat")({
  server: {
    handlers: {
      OPTIONS: async ({ request }) => {
        const { corsHeadersForRequest } = await import("@/lib/http-security");
        return new Response(null, {
          status: 204,
          headers: corsHeadersForRequest(request, "GET, POST, OPTIONS"),
        });
      },

      // Transcript rehydration. A returning shopper keeps their conversationId
      // in localStorage; we replay the turns only when the supplied sessionId
      // matches the one that created the conversation.
      GET: async ({ request }) => {
        try {
          const url = new URL(request.url);
          const conversationIdIn = url.searchParams.get("conversationId");
          const rawSessionId = url.searchParams.get("sessionId");
          const sessionId = rawSessionId && SESSION_ID_RE.test(rawSessionId) ? rawSessionId : null;

          const { clientIpFromRequest, checkRateLimit } = await import("@/lib/rate-limit.server");
          const ok = await checkRateLimit(
            `support-history:${clientIpFromRequest(request)}`,
            30,
            60,
          );
          if (!ok) {
            return Response.json(
              { error: "rate_limited" },
              { status: 429, headers: { "Retry-After": "60" } },
            );
          }

          const { resolveSupportIdentity, findCustomerConversation, linkGuestThreadsToAccount } =
            await import("@/lib/support-identity.server");
          const identity = await resolveSupportIdentity(request, sessionId);
          if (!identity.userId && !identity.sessionId) {
            return Response.json({ messages: [] });
          }
          // Signing in adopts the guest thread so one shopper = one chat.
          await linkGuestThreadsToAccount(identity);

          // Resolve by identity (account first, then guest session) so the
          // shopper always continues their single ongoing conversation.
          const conv = await findCustomerConversation(identity, conversationIdIn);
          if (!conv) return Response.json({ messages: [] });

          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { data: rows } = await (supabaseAdmin as any)
            .from("support_messages")
            .select("role, content, created_at, meta")
            .eq("conversation_id", conv.id)
            .in("role", ["user", "assistant"])
            .order("created_at", { ascending: true })
            .limit(50);

          return Response.json({
            conversationId: conv.id,
            status: conv.status,
            messages: (rows ?? []).map((r: any) => ({
              role: r.role,
              content: r.content,
              // Replies typed by a human operator in the admin inbox are
              // labelled differently in the widget than AI turns.
              agent: r.meta?.agent === true,
            })),
          });
        } catch (e) {
          console.error("[support-chat] history error", e);
          return Response.json({ messages: [] });
        }
      },

      POST: async ({ request }) => {
        try {
          // AI master kill-switch + support_chat sub-flag. Fail closed so
          // flipping the master switch OFF stops all customer AI traffic.
          const { isFlagOn } = await import("@/lib/feature-flags.server");
          if (!(await isFlagOn("ai_master_switch")) || !(await isFlagOn("support_chat"))) {
            return Response.json(
              { error: "ai_disabled", message: "Support chat is currently unavailable." },
              { status: 503 },
            );
          }

          const { clientIpFromRequest, checkRateLimit } = await import("@/lib/rate-limit.server");
          const ip = clientIpFromRequest(request);
          const ok = await checkRateLimit(`support:${ip}`, 12, 60);
          if (!ok) {
            return Response.json(
              { error: "rate_limited" },
              { status: 429, headers: { "Retry-After": "60" } },
            );
          }

          const { readBoundedJson } = await import("@/lib/request-guards");
          const bounded = await readBoundedJson(request, { maxBytes: 8_192, maxDepth: 5 });
          if (!bounded.ok) {
            return Response.json({ error: bounded.error }, { status: bounded.status });
          }
          const body = bounded.data as any;

          const conversationIdIn: string | null =
            typeof body?.conversationId === "string" ? body.conversationId : null;
          const rawSessionId = typeof body?.sessionId === "string" ? body.sessionId.trim() : "";
          const sessionId: string | null =
            rawSessionId && SESSION_ID_RE.test(rawSessionId) ? rawSessionId : null;
          if (!conversationIdIn && !sessionId) {
            return Response.json({ error: "missing_session" }, { status: 400 });
          }

          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

          // "Start fresh": close the customer's current thread so the next
          // message opens a new one. Without this, identity resolution would
          // keep returning the same ongoing conversation.
          if (body?.action === "reset") {
            const { resolveSupportIdentity, findCustomerConversation } =
              await import("@/lib/support-identity.server");
            const identity = await resolveSupportIdentity(request, sessionId);
            const conv = await findCustomerConversation(identity, conversationIdIn);
            if (conv) {
              await (supabaseAdmin as any)
                .from("support_conversations")
                .update({ status: "closed", updated_at: new Date().toISOString() })
                .eq("id", conv.id);
            }
            return Response.json({ ok: true });
          }

          // Human hand-off: shopper asks for a person. Flag the conversation
          // for the support inbox instead of sending another AI turn.
          if (body?.action === "escalate") {
            const { resolveSupportIdentity, findCustomerConversation } =
              await import("@/lib/support-identity.server");
            const identity = await resolveSupportIdentity(request, sessionId);
            const conv = await findCustomerConversation(identity, conversationIdIn);
            if (!conv) return Response.json({ error: "forbidden" }, { status: 403 });
            const conversationIdIn2 = conv.id as string;

            await (supabaseAdmin as any)
              .from("support_conversations")
              .update({
                status: "escalated",
                escalated_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              })
              .eq("id", conversationIdIn2);
            await (supabaseAdmin as any).from("support_messages").insert({
              conversation_id: conversationIdIn2,
              role: "system",
              content: "Customer requested a human agent.",
            });

            // Notify the admins: push to registered devices + audit row.
            // Debounced so a shopper tapping twice doesn't double-buzz phones.
            try {
              const { data: convMeta } = await (supabaseAdmin as any)
                .from("support_conversations")
                .select("title")
                .eq("id", conversationIdIn2)
                .maybeSingle();
              const { sendNotification } = await import("@/lib/notifications.server");
              await sendNotification({
                category: "business",
                event_type: "support_escalation",
                audience: "staff",
                title: "Customer requested a human",
                body: convMeta?.title
                  ? `Support chat: “${String(convMeta.title).slice(0, 90)}”`
                  : "A shopper asked to talk to a person in the support chat.",
                url: `/admin/support?c=${conversationIdIn2}`,
                tag: `support:${conversationIdIn2}`,
                debounce_key: `support-escalation:${conversationIdIn2}`,
                debounce_window_seconds: 300,
                debounce_summary: "{count} hand-off requests in this conversation.",
                meta: { conversation_id: conversationIdIn2 },
              });
            } catch (e) {
              console.warn("[support-chat] escalation notify failed", e);
            }

            return Response.json({ conversationId: conversationIdIn2, escalated: true });
          }

          const message = String(body?.message ?? "")
            .trim()
            .slice(0, 2000);
          if (!message) return Response.json({ error: "empty" }, { status: 400 });

          // Resolve or create THE conversation for this customer. Identity is
          // the signed-in account first, then the guest session id — so a
          // shopper always continues one thread instead of spawning a new
          // chat per reload, per tab, or after signing in.
          const { resolveSupportIdentity, findCustomerConversation, createCustomerConversation } =
            await import("@/lib/support-identity.server");
          const identity = await resolveSupportIdentity(request, sessionId);
          const existing = await findCustomerConversation(identity, conversationIdIn);

          let conversationId: string | null = existing?.id ?? null;
          let conversationStatus: string | null = existing?.status ?? null;

          // Claim a guest thread for the account once the shopper signs in.
          if (existing && identity.userId && !existing.user_id) {
            await (supabaseAdmin as any)
              .from("support_conversations")
              .update({ user_id: identity.userId })
              .eq("id", existing.id);
          }

          if (!conversationId) {
            const created = await createCustomerConversation(identity, message);
            if (!created) {
              return Response.json({ error: "conversation unavailable" }, { status: 500 });
            }
            conversationId = created.id;
            conversationStatus = created.status ?? null;
          }

          // Fetch prior history (limit last 12 turns for context window)
          const { data: history } = await (supabaseAdmin as any)
            .from("support_messages")
            .select("role,content")
            .eq("conversation_id", conversationId)
            .order("created_at", { ascending: true })
            .limit(12);

          // Persist the user turn first
          await (supabaseAdmin as any).from("support_messages").insert({
            conversation_id: conversationId,
            role: "user",
            content: message,
          });

          // The AI only steps aside once a human has ACTUALLY replied in this
          // thread (a staff turn tagged meta.agent). Merely requesting a
          // hand-off keeps the assistant available, so the shopper is never
          // left unanswered while waiting for staff.
          let humanReached = false;
          if (conversationStatus === "escalated" || conversationStatus === "open") {
            const { data: staffTurn } = await (supabaseAdmin as any)
              .from("support_messages")
              .select("id")
              .eq("conversation_id", conversationId)
              .eq("role", "assistant")
              .contains("meta", { agent: true })
              .limit(1)
              .maybeSingle();
            humanReached = Boolean(staffTurn);
          }

          if (humanReached) {
            // A human owns the thread — stay silent and ping the inbox
            // (debounced) so the new message doesn't sit unseen.
            await (supabaseAdmin as any)
              .from("support_conversations")
              .update({ updated_at: new Date().toISOString() })
              .eq("id", conversationId);
            try {
              const { sendNotification } = await import("@/lib/notifications.server");
              await sendNotification({
                category: "business",
                event_type: "support_customer_message",
                audience: "staff",
                title: "New message in a live support chat",
                body: message.slice(0, 140),
                url: `/admin/support?c=${conversationId}`,
                tag: `support:${conversationId}`,
                debounce_key: `support-message:${conversationId}`,
                debounce_window_seconds: 120,
                debounce_summary: "{count} new messages in this conversation.",
                meta: { conversation_id: conversationId },
              });
            } catch (e) {
              console.warn("[support-chat] handoff notify failed", e);
            }
            return Response.json({ conversationId, handoff: true });
          }

          // Helper: format a product line with price + discount + variants
          const formatProduct = (p: any, variants?: any[]) => {
            const onSale =
              p.compare_at_price_bdt && p.compare_at_price_bdt > p.price_bdt
                ? ` (was BDT ${p.compare_at_price_bdt}, save ${Math.round(((p.compare_at_price_bdt - p.price_bdt) / p.compare_at_price_bdt) * 100)}%)`
                : "";
            const sizes =
              variants && variants.length > 0
                ? ` — sizes in stock: ${
                    variants
                      .filter((v: any) => v.product_id === p.id && (v.stock ?? 0) > 0)
                      .map((v: any) => v.size)
                      .filter(Boolean)
                      .join(", ") || "check page"
                  }`
                : "";
            return `- ${p.name} — BDT ${p.price_bdt}${onSale} — /product/${p.slug} [${p.category ?? "uncategorized"}]${sizes}\n  ${(p.description ?? "").slice(0, 180)}`;
          };

          // RAG: pull a few products semantically related to the query
          let ragBlock = "";
          try {
            const { embedText } = await import("@/lib/ai/embeddings.server");
            const { embedding } = await embedText(message);
            const { data: hits } = await (supabaseAdmin as any).rpc("search_products_semantic", {
              _query_embedding: embedding as any,
              _match_count: 4,
              _min_similarity: 0.42,
            });
            const ids = (hits ?? []).map((h: any) => h.product_id);
            if (ids.length > 0) {
              const [{ data: products }, { data: variants }] = await Promise.all([
                (supabaseAdmin as any)
                  .from("products")
                  .select(
                    "id,name,slug,price_bdt,compare_at_price_bdt,description,category,returnable",
                  )
                  .in("id", ids)
                  .eq("active", true),
                (supabaseAdmin as any)
                  .from("product_variants")
                  .select("product_id,size,stock")
                  .in("product_id", ids),
              ]);
              if (products && products.length > 0) {
                ragBlock =
                  "\n\nCATALOG MATCHES (use these when recommending; do not invent others):\n" +
                  products.map((p: any) => formatProduct(p, variants ?? [])).join("\n");
              }
            }
          } catch {
            // Embeddings unavailable — proceed without semantic RAG
          }

          // Catalog overview: aggregate stats + featured + category breakdown
          let overviewBlock = "";
          try {
            const [{ data: allActive }, { data: featured }] = await Promise.all([
              (supabaseAdmin as any)
                .from("products")
                .select("price_bdt,category")
                .eq("active", true),
              (supabaseAdmin as any)
                .from("products")
                .select("id,name,slug,price_bdt,compare_at_price_bdt,description,category")
                .eq("active", true)
                .eq("featured", true)
                .order("created_at", { ascending: false })
                .limit(6),
            ]);
            const rows: any[] = allActive ?? [];
            if (rows.length > 0) {
              const total = rows.length;
              const isNum = (n: unknown): n is number =>
                typeof n === "number" && Number.isFinite(n);
              const prices = rows.map((r) => r.price_bdt).filter(isNum);
              // Products with no price yet must not turn the summary into
              // "Infinity" / "NaN" — the model would repeat it to customers.
              const min = prices.length ? Math.min(...prices) : 0;
              const max = prices.length ? Math.max(...prices) : 0;
              const avg = prices.length
                ? Math.round(prices.reduce((a, b) => a + b, 0) / prices.length)
                : 0;
              const catMap = new Map<string, number[]>();
              for (const r of rows) {
                const key = r.category || "Uncategorized";
                if (!catMap.has(key)) catMap.set(key, []);
                if (isNum(r.price_bdt)) catMap.get(key)!.push(r.price_bdt);
              }
              const catLines = Array.from(catMap.entries())
                .map(([cat, ps]) => {
                  const count = rows.filter((r) => (r.category || "Uncategorized") === cat).length;
                  if (ps.length === 0) return `  • ${cat}: ${count} items`;
                  const a = Math.round(ps.reduce((x, y) => x + y, 0) / ps.length);
                  return `  • ${cat}: ${count} items, BDT ${Math.min(...ps)}–${Math.max(...ps)} (avg ${a})`;
                })
                .join("\n");
              overviewBlock =
                `\n\nCATALOG OVERVIEW (verified facts — safe to share):\n` +
                `- Active products: ${total}\n` +
                `- Price range: BDT ${min}–${max} (average BDT ${avg})\n` +
                `- Categories:\n${catLines}`;
              if (featured && featured.length > 0) {
                overviewBlock +=
                  `\n\nFEATURED / BEST SELLERS (safe to recommend when shopper asks generally):\n` +
                  featured.map((p: any) => formatProduct(p)).join("\n");
              }
            }
          } catch {
            // ignore
          }

          // Site settings brand + contact + policies context
          const {
            formatPolicyReturnText,
            normalizePolicies,
            resolveZoneRates,
          } = await import("@/lib/policies");
          let brand = "ELENORM";
          let contactLines = "";
          let policies = normalizePolicies(null);
          let zoneRates = resolveZoneRates([], null);
          try {
            const [settingsRes, zonesRes] = await Promise.all([
              supabaseAdmin
                .from("site_settings")
                .select("key,value")
                .in("key", ["brand", "contact", "policies", "delivery"]),
              supabaseAdmin
                .from("shipping_zones")
                .select("id, name, districts, fee_bdt, free_threshold_bdt, sort_order")
                .eq("enabled", true)
                .order("sort_order", { ascending: true }),
            ]);
            const rows = (settingsRes.data ?? []) as Array<{
              key: string;
              value: Record<string, unknown> | null;
            }>;
            const deliveryRow = (rows.find((r) => r.key === "delivery")?.value ?? null) as {
              dhaka_fee?: number | null;
              outside_fee?: number | null;
              free_shipping_threshold?: number | null;
            } | null;
            const policiesRow = rows.find((r) => r.key === "policies")?.value ?? null;
            policies = normalizePolicies(policiesRow);
            const zoneRows = (zonesRes.data ?? []).map((z) => ({
              id: z.id,
              name: z.name,
              districts: Array.isArray(z.districts) ? z.districts : [],
              fee_bdt: Number(z.fee_bdt ?? 0),
              free_threshold_bdt:
                z.free_threshold_bdt == null ? null : Number(z.free_threshold_bdt),
              sort_order: Number(z.sort_order ?? 0),
            }));
            zoneRates = resolveZoneRates(zoneRows, deliveryRow);

            for (const r of rows) {
              if (r.key === "brand" && typeof r.value?.name === "string" && r.value.name) {
                brand = r.value.name;
              }
              if (r.key === "contact" && r.value) {
                const c = r.value as Record<string, string | undefined>;
                const parts: string[] = [];
                if (c.email) parts.push(`Email: ${c.email}`);
                if (c.phone) parts.push(`Phone: ${c.phone}`);
                if (c.whatsapp) parts.push(`WhatsApp: ${c.whatsapp}`);
                if (c.hours) parts.push(`Hours: ${c.hours}`);
                if (c.address) parts.push(`Address: ${c.address}`);
                if (parts.length)
                  contactLines =
                    "\n\nOFFICIAL CONTACT (use exactly — never invent or alter):\n" +
                    parts.map((p) => `- ${p}`).join("\n");
              }
            }
          } catch {
            // ignore
          }

          const navBlock =
            `\n\nSITE NAVIGATION (link shoppers to these pages when relevant):\n` +
            `- Browse everything: /shop\n` +
            `- Product page: /product/<slug>\n` +
            `- Track an order: /track-order\n` +
            `- My account & past orders: /account\n` +
            `- Custom design service: /custom-design\n` +
            `- Returns & refunds policy: /returns\n` +
            `- Shipping info: /shipping\n` +
            `- Size guide: /size-guide\n` +
            `- About the brand: /about\n` +
            `- Contact us: /contact`;

          const returnPolicyLine = formatPolicyReturnText(
            policies.returns.exchangePolicyText,
            policies.returns.windowHours,
          );
          const policyBlock =
            `\n\nSTORE POLICIES (verified — safe to share):\n` +
            `- Payment: Cash on Delivery (COD) nationwide in Bangladesh.\n` +
            `- Delivery: Inside Dhaka ${policies.delivery.dhaka.etaText} (৳${zoneRates.dhakaFee}); Outside Dhaka ${policies.delivery.outside.etaText} (৳${zoneRates.outsideFee}) via Pathao/Steadfast. ${policies.delivery.processingText}\n` +
            `- Free Shipping: ${zoneRates.freeShippingCopy ?? "See /shipping for active thresholds"}\n` +
            `- Returns (${policies.returns.windowHours}h window): ${returnPolicyLine} ${policies.returns.finalSaleText}\n` +
            `- Sizes: Standard menswear S / M / L / XL / XXL (check /size-guide for measurements).\n` +
            `- Currency: All prices in Bangladeshi Taka (BDT / ৳).`;

          const hasCatalogMatches = ragBlock.length > 0;
          const system =
            `You are the official customer support assistant for ${brand} — a premium minimalist menswear brand in Bangladesh.\n\n` +
            `STYLE:\n` +
            `- Reply in 1–3 short sentences. Never write paragraphs. Use a short bullet list ONLY when comparing 2–3 products or listing sizes.\n` +
            `- Warm, confident, concise. No emojis. No filler ("I hope this helps", "feel free to").\n` +
            `- Match the shopper's language (English or Bangla). Prices are in BDT (৳).\n` +
            `- Always link products as /product/<slug> and pages as /shop, /track-order, etc. (relative paths, no domain).\n\n` +
            `STRICT GROUNDING (critical — violating this is a failure):\n` +
            `- Only state prices, discounts, sizes, categories, product names, and slugs that appear verbatim in the CATALOG MATCHES, FEATURED, or CATALOG OVERVIEW blocks below.\n` +
            `- ${hasCatalogMatches ? "Recommend AT MOST 2 products from CATALOG MATCHES. If none fit, offer a FEATURED item or invite them to /shop." : "There are no semantic catalog matches — recommend from FEATURED / BEST SELLERS or invite the shopper to /shop. Never invent products."}\n` +
            `- For general questions like average price, price range, how many products, or what categories exist, quote the CATALOG OVERVIEW numbers directly.\n` +
            `- Never invent order numbers, tracking IDs, refund promises, or delivery dates. Direct order-specific questions to /track-order or the official contact.\n` +
            `- Never fabricate contact details, addresses, or policies beyond what is provided below.\n` +
            `- Never disparage the brand or compare unfavorably to competitors.` +
            policyBlock +
            navBlock +
            overviewBlock +
            (hasCatalogMatches
              ? ragBlock
              : "\n\n(No semantic catalog matches for this query — lean on FEATURED and CATALOG OVERVIEW.)") +
            contactLines;

          const messages = [
            { role: "system" as const, content: system },
            ...(history ?? []).map((h: any) => ({ role: h.role, content: h.content })),
            { role: "user" as const, content: message },
          ];

          const { orchestrate } = await import("@/lib/ai/orchestrator.server");
          let assistantText = "";
          let degraded = false;
          try {
            const r = await orchestrate({
              feature: "support.chat",
              userId: identity.userId ?? `public:${ip}`,
              messages,
              temperature: 0.2,
              maxTokens: 320,
            });
            assistantText = r.text;
          } catch (e) {
            // Every configured AI provider failed. Support must never go dark:
            // answer from verified store knowledge, escalate to staff, and keep
            // the conversation open instead of returning an error to the widget.
            const { captureError } = await import("@/lib/errors.server");
            await captureError(e, {
              source: "ai",
              severity: "warning",
              route: "/api/public/support-chat",
              meta: { conversationId },
            });
            degraded = true;
            assistantText =
              `I'm having trouble reaching our assistant right now, but I've alerted our support team — they'll reply here shortly.\n\n` +
              `In the meantime: payment is Cash on Delivery nationwide, delivery takes ${policies.delivery.dhaka.etaText} inside Dhaka and ${policies.delivery.outside.etaText} outside Dhaka, and ${formatPolicyReturnText(policies.returns.summaryShort, policies.returns.windowHours)}. ` +
              `You can track an order at /track-order, browse everything at /shop, or check /size-guide for measurements.` +
              (contactLines
                ? `\n\nPrefer to reach us directly?\n` +
                  contactLines
                    .split("\n")
                    .filter((l) => l.startsWith("- "))
                    .join("\n")
                : "");

            try {
              await (supabaseAdmin as any)
                .from("support_conversations")
                .update({ status: "escalated" })
                .eq("id", conversationId);
              const { sendNotification } = await import("@/lib/notifications.server");
              await sendNotification({
                category: "business",
                event_type: "support_ai_outage",
                title: "Support AI unavailable — customer waiting",
                body: message.slice(0, 140),
                url: `/admin/support?c=${conversationId}`,
                tag: `support:${conversationId}`,
                debounce_key: `support-outage:${conversationId}`,
                debounce_window_seconds: 300,
                debounce_summary: "{count} customers waiting while AI is down.",
                meta: { conversation_id: conversationId, reason: "ai_outage" },
              });
            } catch (notifyErr) {
              console.warn("[support-chat] outage escalation failed", notifyErr);
            }
          }

          await (supabaseAdmin as any).from("support_messages").insert({
            conversation_id: conversationId,
            role: "assistant",
            content: assistantText,
            ...(degraded ? { meta: { degraded: true } } : {}),
          });
          await (supabaseAdmin as any)
            .from("support_conversations")
            .update({ updated_at: new Date().toISOString() })
            .eq("id", conversationId);

          return Response.json({ conversationId, reply: assistantText, degraded });
        } catch (e) {
          console.error("[support-chat] unhandled error", e);
          return Response.json({ error: "internal_error" }, { status: 500 });
        }
      },
    },
  },
});
