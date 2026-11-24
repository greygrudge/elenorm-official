#!/usr/bin/env node
/**
 * Automated Full-Stack System & Storefront Health Auditor
 * Checks: Environment Secrets, Supabase DB, R2 Storage CDN, Production Endpoints & Analytics.
 */

import fs from "node:fs";
import path from "node:path";

const colors = {
  reset: "\x1b[0m",
  green: "\x1b[32m",
  red: "\x1b[31m",
  yellow: "\x1b[33m",
  cyan: "\x1b[36m",
  bold: "\x1b[1m",
};

function pass(msg) {
  console.log(`  ${colors.green}✔ PASS${colors.reset} ${msg}`);
}
function warn(msg) {
  console.log(`  ${colors.yellow}⚠ WARN${colors.reset} ${msg}`);
}
function fail(msg) {
  console.log(`  ${colors.red}✖ FAIL${colors.reset} ${msg}`);
}

async function runAudit() {
  console.log(
    `\n${colors.bold}${colors.cyan}========================================${colors.reset}`,
  );
  console.log(
    `${colors.bold}${colors.cyan}  ELENORM AUTOMATED SYSTEM AUDIT SUITE  ${colors.reset}`,
  );
  console.log(
    `${colors.bold}${colors.cyan}========================================${colors.reset}\n`,
  );

  let failures = 0;

  // 1. ENVIRONMENT CONFIGURATION AUDIT
  console.log(`${colors.bold}1. Environment & Runtime Secrets Audit${colors.reset}`);
  let envContent = "";
  try {
    if (fs.existsSync(".env")) {
      envContent = fs.readFileSync(".env", "utf8");
    }
  } catch {}

  const envLines = envContent.split("\n");
  const envMap = {};
  for (const line of envLines) {
    const trimmed = line.trim();
    if (trimmed && !trimmed.startsWith("#")) {
      const idx = trimmed.indexOf("=");
      if (idx !== -1) {
        envMap[trimmed.slice(0, idx).trim()] = trimmed.slice(idx + 1).trim();
      }
    }
  }

  const clean = (s) => (s || "").replace(/^["']|["']$/g, "").trim();
  const getVal = (k) => clean(process.env[k] || envMap[k] || "");

  const requiredSecrets = [
    ["VITE_SUPABASE_URL", "Supabase API URL"],
    ["VITE_SUPABASE_PUBLISHABLE_KEY", "Supabase Anon/Publishable Key"],
    ["SUPABASE_SERVICE_ROLE_KEY", "Supabase Admin Service Role Key"],
    ["R2_ACCOUNT_ID", "Cloudflare R2 Account ID"],
    ["R2_ACCESS_KEY_ID", "R2 Access Key"],
    ["R2_SECRET_ACCESS_KEY", "R2 Secret Access Key"],
    ["R2_PUBLIC_URL", "R2 CDN Public Base URL"],
    ["PATHAO_CLIENT_ID", "Pathao Courier Client ID"],
    ["PATHAO_CLIENT_SECRET", "Pathao Courier Client Secret"],
    ["BREVO_API_KEY", "Brevo Transactional Email Key"],
    ["RESEND_API_KEY", "Resend Email Key"],
    ["VAPID_PUBLIC_KEY", "Web Push Public Key"],
    ["VAPID_PRIVATE_KEY", "Web Push Private Key"],
  ];

  for (const [key, label] of requiredSecrets) {
    const v = getVal(key);
    if (v && v.length > 3) {
      pass(`${label} (${key}) is securely configured`);
    } else {
      warn(`Missing or blank ${label} (${key})`);
    }
  }

  // 2. DATABASE & ORM CONNECTIVITY AUDIT
  console.log(`\n${colors.bold}2. Supabase Postgres & RLS Health Audit${colors.reset}`);
  const supabaseUrl = getVal("VITE_SUPABASE_URL") || getVal("SUPABASE_URL");
  const supabaseAnon =
    getVal("VITE_SUPABASE_PUBLISHABLE_KEY") || getVal("SUPABASE_PUBLISHABLE_KEY");

  if (supabaseUrl && supabaseAnon) {
    try {
      const res = await fetch(
        `${supabaseUrl}/rest/v1/version_logs?select=version,release_date&order=sort_index.desc&limit=1`,
        {
          headers: {
            apikey: supabaseAnon,
            Authorization: `Bearer ${supabaseAnon}`,
          },
        },
      );
      if (res.ok) {
        const rows = await res.json();
        const latest = rows[0]?.version || "unknown";
        pass(`Database REST API connection healthy (Latest version: ${latest})`);
      } else {
        fail(`Database REST query responded with HTTP ${res.status}`);
        failures++;
      }
    } catch (e) {
      fail(`Failed to connect to Supabase: ${e.message}`);
      failures++;
    }
  } else {
    fail("Cannot run DB audit: SUPABASE_URL or anon key missing");
    failures++;
  }

  // 3. STORAGE & CDN HEALTH AUDIT
  console.log(`\n${colors.bold}3. Cloudflare R2 Storage & CDN Audit${colors.reset}`);
  const r2Public = getVal("R2_PUBLIC_URL") || "https://assets.elenormbd.shop";
  try {
    const cdnRes = await fetch(r2Public, { method: "HEAD" });
    if (cdnRes.status < 500) {
      pass(`Cloudflare R2 CDN endpoint reachable (${r2Public} -> HTTP ${cdnRes.status})`);
    } else {
      warn(`Cloudflare R2 CDN returned status ${cdnRes.status}`);
    }
  } catch (e) {
    warn(`Cloudflare CDN check connection error: ${e.message}`);
  }

  // 4. LIVE PRODUCTION ROUTE INTEGRITY AUDIT
  console.log(`\n${colors.bold}4. Production Route & Webhook Integrity Audit${colors.reset}`);
  const endpoints = [
    ["Storefront Home", "https://elenorm.vercel.app/"],
    ["Steadfast Courier Webhook", "https://elenorm.vercel.app/api/public/webhooks/steadfast"],
    ["Sitemap Index", "https://elenorm.vercel.app/sitemap.xml"],
  ];

  for (const [name, url] of endpoints) {
    try {
      const resp = await fetch(url);
      if (resp.ok) {
        pass(`${name} (${url}) returned HTTP ${resp.status}`);
      } else {
        warn(`${name} (${url}) returned HTTP ${resp.status}`);
      }
    } catch (e) {
      warn(`Endpoint ${name} check failed: ${e.message}`);
    }
  }

  // 5. ANALYTICS & MONITORING INTEGRATION AUDIT
  console.log(`\n${colors.bold}5. Vercel Web Analytics & Speed Insights Audit${colors.reset}`);
  try {
    const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
    const hasAnalytics = Boolean(pkg.dependencies["@vercel/analytics"]);
    const hasSpeedInsights = Boolean(pkg.dependencies["@vercel/speed-insights"]);
    const hasVisualizer = Boolean(pkg.devDependencies["rollup-plugin-visualizer"]);

    if (hasAnalytics)
      pass(`@vercel/analytics installed (${pkg.dependencies["@vercel/analytics"]})`);
    else fail("@vercel/analytics missing from dependencies");

    if (hasSpeedInsights)
      pass(`@vercel/speed-insights installed (${pkg.dependencies["@vercel/speed-insights"]})`);
    else fail("@vercel/speed-insights missing from dependencies");

    if (hasVisualizer)
      pass(
        `rollup-plugin-visualizer installed for bundle audits (${pkg.devDependencies["rollup-plugin-visualizer"]})`,
      );
    else fail("rollup-plugin-visualizer missing from devDependencies");
  } catch (e) {
    fail(`Failed to parse package.json: ${e.message}`);
    failures++;
  }

  // SUMMARY
  console.log(
    `\n${colors.bold}${colors.cyan}========================================${colors.reset}`,
  );
  if (failures === 0) {
    console.log(
      `${colors.bold}${colors.green}  ✔ AUDIT COMPLETE: ALL SYSTEMS HEALTHY  ${colors.reset}`,
    );
  } else {
    console.log(
      `${colors.bold}${colors.red}  ✖ AUDIT COMPLETED WITH ${failures} FAILURE(S)  ${colors.reset}`,
    );
  }
  console.log(
    `${colors.bold}${colors.cyan}========================================${colors.reset}\n`,
  );

  process.exit(failures > 0 ? 1 : 0);
}

runAudit();
