#!/usr/bin/env node
/**
 * Automated Admin Domain & Subdomain Route Integrity Auditor
 * Audits https://admin.elenormbd.shop for DNS, TLS, Security Headers,
 * Route Gating, PWA Manifest, and HTML Rendering.
 */

import dns from "node:dns/promises";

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
    `\n${colors.bold}${colors.cyan}======================================================${colors.reset}`,
  );
  console.log(
    `${colors.bold}${colors.cyan}  ELENORM ADMIN DOMAIN (admin.elenormbd.shop) AUDIT  ${colors.reset}`,
  );
  console.log(
    `${colors.bold}${colors.cyan}======================================================${colors.reset}\n`,
  );

  let failures = 0;
  const domain = "admin.elenormbd.shop";
  const baseUrl = `https://${domain}`;

  // 1. DNS RESOLUTION AUDIT
  console.log(`${colors.bold}1. DNS & Edge Infrastructure Audit${colors.reset}`);
  try {
    const lookup = await dns.lookup(domain, { all: true });
    if (lookup && lookup.length > 0) {
      pass(
        `DNS resolved successfully: ${lookup.map((l) => `${l.address} (${l.family === 4 ? "IPv4" : "IPv6"})`).join(", ")}`,
      );
    } else {
      fail(`DNS lookup for ${domain} returned empty.`);
      failures++;
    }
  } catch (err) {
    fail(`DNS resolution failed for ${domain}: ${err.message}`);
    failures++;
  }

  try {
    const cname = await dns.resolveCname(domain);
    if (cname && cname.length > 0) {
      pass(`CNAME configured to Vercel edge: ${cname.join(", ")}`);
    }
  } catch (err) {
    // If apex or flattened A record, resolveCname might throw ENODATA or queryA
    warn(`CNAME query note: ${err.code || err.message} (handled by DNS flattening or A records)`);
  }

  // 2. SSL/TLS & SECURITY HEADERS AUDIT
  console.log(`\n${colors.bold}2. SSL/TLS & Security Headers Audit${colors.reset}`);
  try {
    const headRes = await fetch(`${baseUrl}/admin/login`, {
      method: "HEAD",
      headers: { "User-Agent": "ELENORM-Auditor/2.1" },
      redirect: "manual",
    });

    if (headRes.ok) {
      pass(`HTTPS connection established (HTTP ${headRes.status} ${headRes.statusText})`);
    } else {
      fail(`Initial HTTPS connection returned HTTP ${headRes.status}`);
      failures++;
    }

    const xfo = headRes.headers.get("x-frame-options");
    if (xfo && xfo.toUpperCase() === "DENY") {
      pass(`Strict anti-clickjacking active: X-Frame-Options: ${xfo}`);
    } else {
      fail(`X-Frame-Options is not DENY (received: ${xfo})`);
      failures++;
    }

    const robots = headRes.headers.get("x-robots-tag");
    if (robots && robots.includes("noindex")) {
      pass(`Search engine indexation blocked: X-Robots-Tag: ${robots}`);
    } else {
      fail(`X-Robots-Tag missing or does not include noindex (received: ${robots})`);
      failures++;
    }

    const hsts = headRes.headers.get("strict-transport-security");
    if (hsts) {
      pass(`HSTS active: ${hsts}`);
    } else {
      warn("Strict-Transport-Security header not observed");
    }

    const server = headRes.headers.get("server");
    if (server) {
      pass(`Served via Vercel Edge: Server: ${server}`);
    }
  } catch (err) {
    fail(`HTTPS request to ${baseUrl}/admin/login failed: ${err.message}`);
    failures++;
  }

  // 3. ROUTE GATING & INTERCEPTION AUDIT
  console.log(`\n${colors.bold}3. Route Gating & Storefront Interception Audit${colors.reset}`);
  const redirectTests = [
    {
      path: "/",
      expectedStatus: 302,
      expectedLocation: "/admin",
      desc: "Root domain bounce to admin entry",
    },
    {
      path: "/login",
      expectedStatus: 302,
      expectedLocation: "/admin/login",
      desc: "Friendly /login rewritten to /admin/login",
    },
    {
      path: "/orders",
      expectedStatus: 302,
      expectedLocation: "/admin/orders",
      desc: "Friendly /orders redirected to /admin/orders",
    },
    {
      path: "/products",
      expectedStatus: 302,
      expectedLocation: "/admin/products",
      desc: "Friendly /products redirected to /admin/products",
    },
    {
      path: "/shop",
      expectedStatus: 302,
      expectedLocation: "/admin",
      desc: "Customer /shop intercepted and bounced to /admin",
    },
    {
      path: "/cart",
      expectedStatus: 302,
      expectedLocation: "/admin",
      desc: "Customer /cart intercepted and bounced to /admin",
    },
    {
      path: "/checkout",
      expectedStatus: 302,
      expectedLocation: "/admin",
      desc: "Customer /checkout intercepted and bounced to /admin",
    },
  ];

  for (const t of redirectTests) {
    try {
      const res = await fetch(`${baseUrl}${t.path}`, {
        method: "GET",
        headers: { "User-Agent": "ELENORM-Auditor/2.1" },
        redirect: "manual",
      });

      const location = res.headers.get("location") || "";
      const matchesLocation =
        location.endsWith(t.expectedLocation) || location === t.expectedLocation;

      if (res.status === t.expectedStatus && matchesLocation) {
        pass(`${t.desc} (HTTP ${res.status} -> ${location})`);
      } else {
        fail(
          `${t.desc} failed: expected HTTP ${t.expectedStatus} -> ${t.expectedLocation}, got HTTP ${res.status} -> ${location}`,
        );
        failures++;
      }
    } catch (err) {
      fail(`${t.desc} request threw error: ${err.message}`);
      failures++;
    }
  }

  // 4. PWA MANIFEST INTEGRITY AUDIT
  console.log(`\n${colors.bold}4. Dedicated Admin PWA Manifest Audit${colors.reset}`);
  try {
    const res = await fetch(`${baseUrl}/admin-manifest.webmanifest`, {
      headers: { "User-Agent": "ELENORM-Auditor/2.1" },
    });

    const contentType = res.headers.get("content-type") || "";
    if (res.ok && contentType.includes("manifest+json")) {
      pass(`Manifest returned HTTP 200 with Content-Type: ${contentType}`);
    } else {
      fail(`Manifest endpoint returned HTTP ${res.status} (Content-Type: ${contentType})`);
      failures++;
    }

    const manifest = await res.json();
    if (
      manifest.id === "/admin" &&
      manifest.short_name === "EN Admin" &&
      manifest.start_url === "/admin/login"
    ) {
      pass(
        `Manifest metadata valid (id: "${manifest.id}", short_name: "${manifest.short_name}", start_url: "${manifest.start_url}")`,
      );
    } else {
      fail(
        `Manifest JSON content missing expected admin fields: ${JSON.stringify(manifest).slice(0, 100)}...`,
      );
      failures++;
    }

    if (Array.isArray(manifest.icons) && manifest.icons.length >= 3) {
      pass(`Manifest includes ${manifest.icons.length} standalone monochrome application icons`);
    } else {
      warn(`Manifest icons array has fewer than 3 icons (${manifest.icons?.length ?? 0})`);
    }
  } catch (err) {
    fail(`PWA Manifest verification failed: ${err.message}`);
    failures++;
  }

  // 5. SSR & HTML PAGE RENDERING AUDIT
  console.log(`\n${colors.bold}5. SSR & Page Rendering Audit${colors.reset}`);
  const pagesToTest = [
    {
      url: `${baseUrl}/admin/login`,
      titleSubstring: "ELENORM Admin",
      checks: [
        [
          '<link rel="manifest" href="/admin-manifest.webmanifest"/>',
          "Admin PWA manifest link in head",
        ],
        ['name="robots" content="noindex, nofollow"', "Robots noindex meta tag"],
        ['name="apple-mobile-web-app-title" content="EN Admin"', "Apple web app title"],
      ],
    },
    {
      url: `${baseUrl}/admin`,
      titleSubstring: "ELENORM",
      checks: [
        [
          '<link rel="manifest" href="/admin-manifest.webmanifest"/>',
          "Admin PWA manifest link in head",
        ],
      ],
    },
    {
      url: `${baseUrl}/admin/orders`,
      titleSubstring: "ELENORM",
      checks: [
        [
          '<link rel="manifest" href="/admin-manifest.webmanifest"/>',
          "Admin PWA manifest link in head",
        ],
      ],
    },
  ];

  for (const page of pagesToTest) {
    try {
      const res = await fetch(page.url, {
        headers: { "User-Agent": "ELENORM-Auditor/2.1" },
      });

      if (!res.ok) {
        fail(`Page ${page.url} returned HTTP ${res.status}`);
        failures++;
        continue;
      }

      const html = await res.text();
      const hasTitle = html.includes(page.titleSubstring);
      if (hasTitle) {
        pass(
          `Page ${page.url.replace(baseUrl, "")} rendered valid title ("${page.titleSubstring}")`,
        );
      } else {
        warn(
          `Page ${page.url.replace(baseUrl, "")} title did not contain "${page.titleSubstring}"`,
        );
      }

      for (const [snippet, desc] of page.checks) {
        if (html.includes(snippet)) {
          pass(`Found ${desc}`);
        } else {
          fail(`Missing ${desc} in HTML output`);
          failures++;
        }
      }
    } catch (err) {
      fail(`Failed to fetch or parse ${page.url}: ${err.message}`);
      failures++;
    }
  }

  // 6. SUMMARY
  console.log(
    `\n${colors.bold}${colors.cyan}======================================================${colors.reset}`,
  );
  if (failures === 0) {
    console.log(
      `  ${colors.green}${colors.bold}✔ AUDIT COMPLETE: ALL SYSTEMS 100% HEALTHY${colors.reset}`,
    );
    console.log(`  admin.elenormbd.shop is fully operational, secured & isolated.`);
  } else {
    console.log(
      `  ${colors.red}${colors.bold}✖ AUDIT COMPLETE: ${failures} FAILURE(S) DETECTED${colors.reset}`,
    );
  }
  console.log(
    `${colors.bold}${colors.cyan}======================================================${colors.reset}\n`,
  );

  process.exit(failures === 0 ? 0 : 1);
}

runAudit();
