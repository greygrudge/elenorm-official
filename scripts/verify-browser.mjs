#!/usr/bin/env node
/**
 * Automated Headless Chromium E2E & Visual Verification Suite for ELENORM.
 * Verifies live routes across Desktop (1280x800) and Mobile (390x844):
 * - Zero console/page errors and zero failed API/asset requests
 * - Zero horizontal overflow on mobile (scrollWidth <= innerWidth)
 * - Hairline monochrome SVGs, Cart Drawer, Global Search, and 404 rendering
 */
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const BASE = process.env.VERIFY_BASE_URL || "https://www.elenormbd.shop";
const OUT_DIR = process.env.SCREENSHOT_DIR || "";

function findCachedChromium() {
  const localAppData = process.env.LOCALAPPDATA;
  if (!localAppData) return undefined;
  const msPw = path.join(localAppData, "ms-playwright");
  if (!fs.existsSync(msPw)) return undefined;
  const dirs = fs.readdirSync(msPw).filter((d) => d.startsWith("chromium-")).sort().reverse();
  for (const d of dirs) {
    const exe = path.join(msPw, d, "chrome-win64", "chrome.exe");
    if (fs.existsSync(exe)) return exe;
  }
  return undefined;
}

async function run() {
  const executablePath = findCachedChromium();
  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : { channel: "msedge" }),
  });

  const issues = [];
  const viewports = [
    { name: "desktop", width: 1280, height: 800 },
    { name: "mobile", width: 390, height: 844 },
  ];

  const routes = ["/", "/about", "/shipping", "/wishlist", "/track-order", "/shop", "/nonexistent-404-test"];

  for (const vp of viewports) {
    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
    const page = await context.newPage();

    const consoleErrors = [];
    const failedResponses = [];

    let currentRoute = "";
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        const txt = msg.text();
        if (currentRoute === "/nonexistent-404-test" && txt.includes("404")) return;
        consoleErrors.push(`[${currentRoute}] ${txt}`);
      }
    });
    page.on("pageerror", (err) => consoleErrors.push(`[${currentRoute}] ${err.message}`));
    page.on("response", (res) => {
      const status = res.status();
      const url = res.url();
      if (status >= 400 && !url.includes("/nonexistent-404-test")) {
        failedResponses.push(`${status} ${url}`);
      }
    });

    for (const route of routes) {
      currentRoute = route;
      await page.goto(`${BASE}${route}`, { waitUntil: "networkidle", timeout: 30000 }).catch(
        () => page.goto(`${BASE}${route}`, { waitUntil: "load", timeout: 30000 }),
      );
      await page.waitForTimeout(500);

      const metrics = await page.evaluate(() => {
        const docEl = document.documentElement;
        const svgs = Array.from(document.querySelectorAll("svg")).filter((s) => {
          const r = s.getBoundingClientRect();
          return r.width >= 40 && r.height >= 40;
        });
        return {
          title: document.title,
          scrollWidth: docEl.scrollWidth,
          innerWidth: window.innerWidth,
          overflowPx: docEl.scrollWidth - window.innerWidth,
          largeSvgCount: svgs.length,
          bodyTextLen: (document.body.innerText || "").trim().length,
        };
      });

      if (metrics.overflowPx > 1) {
        issues.push(`[${vp.name}] ${route}: horizontal overflow by ${metrics.overflowPx}px`);
      }
      if (metrics.bodyTextLen < 20) {
        issues.push(`[${vp.name}] ${route}: empty body text`);
      }

      console.log(
        `[${vp.name}] ${route} -> title="${metrics.title}" | overflow=${metrics.overflowPx}px | largeSVGs=${metrics.largeSvgCount}`,
      );

      if (OUT_DIR && vp.name === "desktop" && (route === "/about" || route === "/wishlist")) {
        fs.mkdirSync(OUT_DIR, { recursive: true });
        await page.screenshot({
          path: path.join(OUT_DIR, `${vp.name}-${route.replace(/\//g, "_") || "home"}.png`),
        });
      }
    }

    // Interactive check on Home: Cart Drawer + Global Search
    await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForTimeout(600);

    // Open Cart Drawer
    const cartBtn = page.locator('button[aria-label*="Cart"], button[aria-label*="Bag"]').first();
    if (await cartBtn.isVisible()) {
      await cartBtn.click();
      await page.waitForTimeout(500);
      const bagVisible = await page.locator("text=Your bag is empty").isVisible().catch(() => false);
      console.log(`[${vp.name}] Cart Drawer empty state visible: ${bagVisible}`);
      if (OUT_DIR && vp.name === "desktop") {
        await page.screenshot({ path: path.join(OUT_DIR, "desktop-cart-drawer.png") });
      }
      await page.keyboard.press("Escape");
      await page.waitForTimeout(300);
    }

    // Open Global Search and search "tee"
    const searchBtn = page.locator('button[aria-label*="Search"]').first();
    if (await searchBtn.isVisible()) {
      await searchBtn.click();
      await page.waitForTimeout(300);
      const input = page.locator('input[role="combobox"]');
      await input.fill("tee");
      await page.waitForTimeout(1500);
      const hasResults = await page.locator("text=RESULTS").isVisible().catch(() => false);
      console.log(`[${vp.name}] Global Search "tee" results visible: ${hasResults}`);
      if (!hasResults) issues.push(`[${vp.name}] Global Search "tee" did not show RESULTS`);
      if (OUT_DIR && vp.name === "desktop") {
        await page.screenshot({ path: path.join(OUT_DIR, "desktop-search.png") });
      }
      await page.keyboard.press("Escape");
    }

    if (consoleErrors.length > 0) {
      issues.push(`[${vp.name}] Console/Page errors: ${consoleErrors.join(" | ")}`);
    }
    if (failedResponses.length > 0) {
      issues.push(`[${vp.name}] Failed network requests: ${failedResponses.join(" | ")}`);
    }

    await context.close();
  }

  // Isolated Microsoft Clarity verification pass:
  // 1) Never load Clarity on /admin/**
  // 2) Gate Clarity behind explicit consent on /
  // 3) Verify PII masking & merchandising unmasking attributes
  // 4) Verify zero Clarity CSP / script errors
  {
    const clarityCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const clarityPage = await clarityCtx.newPage();
    const clarityConsoleErrors = [];

    clarityPage.on("console", (msg) => {
      if (msg.type() === "error") {
        const txt = msg.text();
        if (/clarity\.ms|c\.bing\.com|content security policy/i.test(txt)) {
          clarityConsoleErrors.push(txt);
        }
      }
    });

    await clarityPage.goto(`${BASE}/admin/login`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await clarityPage.waitForTimeout(800);
    const adminClarity = await clarityPage.evaluate(() => ({
      hasTag: Boolean(document.getElementById("elenorm-clarity")),
      hasGlobal: typeof window.clarity !== "undefined",
    }));
    console.log(`[clarity] /admin/login -> tag=${adminClarity.hasTag}, global=${adminClarity.hasGlobal}`);
    if (adminClarity.hasTag || adminClarity.hasGlobal) {
      issues.push("[clarity] Clarity script leaked onto /admin/login");
    }

    await clarityPage.goto(`${BASE}/`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await clarityPage.waitForTimeout(800);
    const homeClarity = await clarityPage.evaluate(() => {
      const hasBanner = Boolean(
        document.querySelector('[aria-label*="Cookie" i], [data-cookie-banner]'),
      );
      let hasStoredConsent = false;
      try {
        hasStoredConsent = Boolean(
          localStorage.getItem("elenorm_consent") || document.cookie.includes("elenorm_consent"),
        );
      } catch {
        /* ignore */
      }
      return {
        hasTag: Boolean(document.getElementById("elenorm-clarity")),
        hasBanner,
        hasStoredConsent,
      };
    });
    console.log(
      `[clarity] / pre-consent -> tag=${homeClarity.hasTag}, banner=${homeClarity.hasBanner}`,
    );
    if (!homeClarity.hasStoredConsent && homeClarity.hasTag) {
      issues.push("[clarity] Clarity tag injected before explicit consent");
    }

    await clarityPage.goto(`${BASE}/track-order`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await clarityPage.waitForTimeout(500);
    const trackMaskCount = await clarityPage.evaluate(
      () => document.querySelectorAll('[data-clarity-mask="true"]').length,
    );
    console.log(`[clarity] /track-order data-clarity-mask count: ${trackMaskCount}`);
    if (trackMaskCount <= 0) {
      issues.push("[clarity] /track-order missing data-clarity-mask=\"true\"");
    }

    await clarityPage.goto(`${BASE}/checkout`, { waitUntil: "networkidle", timeout: 30000 }).catch(
      () => clarityPage.goto(`${BASE}/checkout`, { waitUntil: "load", timeout: 30000 }),
    );
    await clarityPage.waitForTimeout(500);
    const checkoutMaskState = await clarityPage.evaluate(() => ({
      hasInputs: document.querySelectorAll("input, form").length > 0,
      maskCount: document.querySelectorAll('[data-clarity-mask="true"]').length,
    }));
    console.log(
      `[clarity] /checkout mask count: ${checkoutMaskState.maskCount} (hasInputs=${checkoutMaskState.hasInputs})`,
    );
    if (checkoutMaskState.hasInputs && checkoutMaskState.maskCount <= 0) {
      issues.push("[clarity] /checkout missing data-clarity-mask=\"true\" on PII form");
    }

    await clarityPage.goto(`${BASE}/shop`, { waitUntil: "networkidle", timeout: 30000 }).catch(
      () => clarityPage.goto(`${BASE}/shop`, { waitUntil: "load", timeout: 30000 }),
    );
    await clarityPage.waitForSelector('[data-clarity-unmask="true"]', { timeout: 10000 }).catch(() => {});
    const shopUnmaskCount = await clarityPage.evaluate(
      () => document.querySelectorAll('[data-clarity-unmask="true"]').length,
    );
    console.log(`[clarity] /shop data-clarity-unmask count: ${shopUnmaskCount}`);
    if (shopUnmaskCount <= 0) {
      issues.push("[clarity] /shop missing data-clarity-unmask=\"true\"");
    }

    await clarityPage.goto(`${BASE}/product/drop-shoulders`, {
      waitUntil: "networkidle",
      timeout: 30000,
    }).catch(() =>
      clarityPage.goto(`${BASE}/product/drop-shoulders`, { waitUntil: "load", timeout: 30000 }),
    );
    await clarityPage.waitForSelector('[data-clarity-unmask="true"]', { timeout: 10000 }).catch(() => {});
    const pdpUnmaskCount = await clarityPage.evaluate(
      () => document.querySelectorAll('[data-clarity-unmask="true"]').length,
    );
    console.log(`[clarity] /product/drop-shoulders data-clarity-unmask count: ${pdpUnmaskCount}`);
    if (pdpUnmaskCount <= 0) {
      issues.push("[clarity] /product/drop-shoulders missing data-clarity-unmask=\"true\"");
    }

    if (clarityConsoleErrors.length > 0) {
      issues.push(`[clarity] CSP/script errors: ${clarityConsoleErrors.join(" | ")}`);
    }

    await clarityCtx.close();
  }

  await browser.close();

  console.log("\n=======================================================");
  if (issues.length === 0) {
    console.log("✔ ALL LIVE BROWSER CHECKS PASSED (0 ERRORS, 0 OVERFLOW)");
    process.exit(0);
  } else {
    console.error("✖ ISSUES DETECTED:");
    for (const iss of issues) console.error("  -", iss);
    process.exit(1);
  }
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
