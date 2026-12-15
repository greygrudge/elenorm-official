#!/usr/bin/env node
/**
 * ELENORM Client Bundle Secret & Server-Import Leak Scanner
 *
 * Scans compiled client browser JS chunks in `.output/public/` to ensure:
 *  1. No live server secret value from `.env` (or `process.env`) is baked into client JS.
 *  2. No `process.env.<SECRET_KEY>` reference exists in browser chunks.
 *  3. No credential / private key patterns (PEM private keys, service_role JWTs,
 *     Resend `re_...`, Firecrawl `fc-...`, OpenAI/Anthropic `sk-...`) appear in client JS.
 *  4. No server-only modules (`client.server`, `supabaseAdmin`) leaked into client chunks.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SECRET_ENV_NAME_RE =
  /(SERVICE_ROLE|SECRET|PRIVATE_KEY|API_KEY|ACCESS_KEY|TOKEN|PASSWORD|CRON_SECRET|FIRECRAWL|RESEND|BREVO|PATHAO_CLIENT_SECRET|STEADFAST_SECRET|VAPID_PRIVATE)/i;

const FORBIDDEN_PROCESS_ENV_KEYS = [
  "SUPABASE_SERVICE_ROLE_KEY",
  "SUPABASE_SECRET_KEY",
  "R2_SECRET_ACCESS_KEY",
  "R2_ACCESS_KEY_ID",
  "RESEND_API_KEY",
  "BREVO_API_KEY",
  "FIRECRAWL_API_KEY",
  "CRON_SECRET",
  "CRON_SECRET_V2",
  "ADMIN_SUBDOMAIN_ACCESS_KEY",
  "ADMIN_SUBDOMAIN_GATE_SECRET_CURRENT",
  "ADMIN_SUBDOMAIN_GATE_SECRET_PREVIOUS",
  "CLARITY_API_TOKEN",
  "META_CAPI_ACCESS_TOKEN",
  "DEPLOY_WEBHOOK_SECRET",
  "STEADFAST_WEBHOOK_SECRET",
  "STEADFAST_SECRET_KEY",
  "PATHAO_CLIENT_SECRET",
  "VAPID_PRIVATE_KEY",
  "UNSUBSCRIBE_HMAC_SECRET",
];

const PEM_PRIVATE_KEY_RE = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/;
const RESEND_KEY_RE = /\bre_[A-Za-z0-9]{20,}\b/;
const FIRECRAWL_KEY_RE = /\bfc-[0-9a-f]{24,}\b/i;
const SK_API_KEY_RE = /\bsk-(?:proj-|live-|ant-)[A-Za-z0-9_-]{20,}\b/;
const JWT_TOKEN_RE = /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g;

function parseEnvSecrets(envPath) {
  const secrets = [];
  if (!fs.existsSync(envPath)) return secrets;
  const content = fs.readFileSync(envPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    const val = line
      .slice(eq + 1)
      .trim()
      .replace(/^["']|["']$/g, "");
    if (!key || val.length < 8) continue;
    if (key.startsWith("VITE_") || key.includes("PUBLIC_")) continue;
    if (SECRET_ENV_NAME_RE.test(key)) {
      secrets.push({ key, val });
    }
  }
  return secrets;
}

function collectJsFiles(rootDir) {
  const files = [];
  if (!fs.existsSync(rootDir)) return files;
  const stack = [rootDir];
  while (stack.length > 0) {
    const current = stack.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (entry.isFile() && /\.(?:m?js|cjs)$/i.test(entry.name)) {
        files.push(fullPath);
      }
    }
  }
  return files.sort();
}

function decodeJwtPayloadRole(token) {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const payloadB64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = payloadB64 + "=".repeat((4 - (payloadB64.length % 4)) % 4);
    const json = JSON.parse(Buffer.from(padded, "base64").toString("utf8"));
    return typeof json?.role === "string" ? json.role : null;
  } catch {
    return null;
  }
}

export function scanClientBundle(opts = {}) {
  const { publicDir = path.resolve(".output/public"), envPath = path.resolve(".env"), strictMissing = true } =
    opts;

  if (!fs.existsSync(publicDir)) {
    if (strictMissing) {
      return {
        ok: false,
        skipped: false,
        filesScanned: 0,
        findings: [`Build output directory missing: ${publicDir} (run npm run build first)`],
      };
    }
    return { ok: true, skipped: true, filesScanned: 0, findings: [] };
  }

  const files = collectJsFiles(publicDir);
  if (files.length === 0) {
    return {
      ok: false,
      skipped: false,
      filesScanned: 0,
      findings: [`No client JS files found under ${publicDir}`],
    };
  }

  const envSecrets = parseEnvSecrets(envPath);
  const findings = [];

  for (const filePath of files) {
    const rel = path.relative(process.cwd(), filePath).replace(/\\/g, "/");
    const content = fs.readFileSync(filePath, "utf8");

    // 1. Live .env secret value check (never log the secret value itself)
    for (const { key, val } of envSecrets) {
      if (content.includes(val)) {
        findings.push(`[${rel}] Live secret value for env var "${key}" leaked into client bundle`);
      }
    }

    // 2. process.env.<SECRET_KEY> reference check
    for (const envKey of FORBIDDEN_PROCESS_ENV_KEYS) {
      const dotRef = `process.env.${envKey}`;
      const bracketDouble = `process.env["${envKey}"]`;
      const bracketSingle = `process.env['${envKey}']`;
      if (
        content.includes(dotRef) ||
        content.includes(bracketDouble) ||
        content.includes(bracketSingle)
      ) {
        findings.push(`[${rel}] Forbidden process.env reference for "${envKey}" in client bundle`);
      }
    }

    // 3. Credential & private-key pattern scan
    if (PEM_PRIVATE_KEY_RE.test(content)) {
      findings.push(`[${rel}] PEM private key material detected in client bundle`);
    }
    if (RESEND_KEY_RE.test(content)) {
      findings.push(`[${rel}] Resend-shaped API key (re_...) detected in client bundle`);
    }
    if (FIRECRAWL_KEY_RE.test(content)) {
      findings.push(`[${rel}] Firecrawl-shaped API key (fc-...) detected in client bundle`);
    }
    if (SK_API_KEY_RE.test(content)) {
      findings.push(`[${rel}] Provider sk-... API key detected in client bundle`);
    }

    const jwts = content.match(JWT_TOKEN_RE);
    if (jwts) {
      for (const jwt of jwts) {
        const role = decodeJwtPayloadRole(jwt);
        if (role && role.toLowerCase() === "service_role") {
          findings.push(`[${rel}] Supabase service_role JWT detected in client bundle`);
        }
      }
    }

    // 4. Server-only module / admin client leak check
    if (content.includes("client.server") || /\bsupabaseAdmin\b/.test(content)) {
      findings.push(`[${rel}] Server-only Supabase admin symbol/module leaked into client bundle`);
    }
  }

  return {
    ok: findings.length === 0,
    skipped: false,
    filesScanned: files.length,
    envSecretsChecked: envSecrets.length,
    findings,
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const result = scanClientBundle({ strictMissing: true });
  if (result.ok) {
    console.log(
      `✔ PASS Client bundle clean (${result.filesScanned} JS files scanned against ${result.envSecretsChecked} server secrets & token patterns)`,
    );
    process.exit(0);
  } else {
    console.error("✖ FAIL Client bundle leak scan found security issues:");
    for (const f of result.findings) {
      console.error(`  - ${f}`);
    }
    process.exit(1);
  }
}
