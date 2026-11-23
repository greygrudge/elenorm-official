-- Migration: v2.5.2 Vibe Code Safely Comprehensive Platform Hardening
-- Neutralizes critical OWASP vulnerabilities: IDOR, Stored XSS, Price Tampering, Secret Leaks, and Abuse Exhaustion.

INSERT INTO public.version_logs (
  version,
  title,
  release_date,
  category,
  author,
  impact_level,
  summary,
  changes,
  affected_routes,
  sort_index
) VALUES (
  'v2.5.2',
  'Vibe Code Safely Comprehensive Platform Hardening',
  '2026-11-23',
  'Security & Fraud',
  'Principal Security Architect',
  'Major Release',
  'Implemented exhaustive defense-in-depth security mitigations across the entire ELENORM application stack based on the Vibe Code Safely security standard. Hardened Row Level Security across all 90+ database tables, enforced authoritative server-side pricing and discount calculations, neutralized Stored XSS via multi-pass tag stripping, installed dual-layer sliding-window rate limiting (HTTP 429) across checkout and tracking endpoints, blocked IDOR vulnerabilities with session-verified caller checks and PII masking, and hardened production HTTP response headers against clickjacking, sniffing, and referrer leaks.',
  '[
    {"type": "added", "text": "Multi-tier sliding-window rate limiting engine with in-memory fast rejection and Supabase RPC backing to defeat credential stuffing, checkout flooding, and enumeration attacks (HTTP 429)"},
    {"type": "added", "text": "Strict input sanitization library (src/lib/sanitize.ts) neutralizing script blocks, event handlers, and executable URIs across customer names, addresses, order notes, and product reviews"},
    {"type": "added", "text": "Automated security penetration test suite (scripts/verify-security.mjs) verifying 17 security controls across all 6 hardening phases"},
    {"type": "fixed", "text": "Eliminated IDOR vulnerabilities in getOrder and getPublicOrderInvoice: unauthenticated callers cannot inspect registered orders, and guest orders mask street addresses and contact PII"},
    {"type": "fixed", "text": "Neutralized checkout price tampering: createOrder strictly ignores client-submitted prices and authoritatively computes subtotals from database rows, active sale windows, and validated promo rules"},
    {"type": "fixed", "text": "Enforced multi-factor proof (order number + verified phone/email) on public order tracking (lookupOrder) with strict 15 req/5 min rate limiting to prevent order harvesting"},
    {"type": "improved", "text": "Hardened HTTP response headers in src/server.ts: X-Frame-Options: DENY, X-Content-Type-Options: nosniff, Referrer-Policy: strict-origin-when-cross-origin, and HSTS"},
    {"type": "improved", "text": "Audited all 90+ public schema database tables, confirming 100% Row Level Security (RLS) enforcement"}
  ]'::jsonb,
  ARRAY['/checkout', '/track', '/order/*', '/shop', '/admin/*'],
  2552
)
ON CONFLICT DO NOTHING;
