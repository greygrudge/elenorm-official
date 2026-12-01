/**
 * Automated End-to-End, Responsive Viewport, A11y & Theme Parity Verification Suite.
 *
 * Uses built-in Node 24 WebSocket + local Chromium CDP directly (zero external runtime deps).
 * Starts `npx vite preview --port <port> --strictPort` automatically unless E2E_BASE_URL is set.
 *
 * Usage:
 *   node scripts/verify-e2e.mjs
 *   E2E_BASE_URL=http://127.0.0.1:4173 node scripts/verify-e2e.mjs
 */

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

const DEFAULT_CHROME_PATHS = [
  process.env.CHROME_PATH,
  "C:\\Users\\User\\AppData\\Local\\ms-playwright\\chromium-1248\\chrome-win64\\chrome.exe",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].filter(Boolean);

function findChromeExecutable() {
  for (const candidate of DEFAULT_CHROME_PATHS) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error(
    `Could not locate Chromium/Chrome binary. Checked:\n${DEFAULT_CHROME_PATHS.join("\n")}\nSet CHROME_PATH to override.`,
  );
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

function killProcessTree(proc) {
  if (!proc || proc.killed || !proc.pid) return;
  try {
    if (process.platform === "win32") {
      spawnSync("taskkill", ["/PID", String(proc.pid), "/T", "/F"], { stdio: "ignore" });
    } else {
      try {
        process.kill(-proc.pid, "SIGKILL");
      } catch {
        proc.kill("SIGKILL");
      }
    }
  } catch {
    /* already exited */
  }
}

async function waitForHttpReady(url, timeoutMs = 45_000, getLogs = () => "") {
  const deadline = Date.now() + timeoutMs;
  let lastError = "Timed out";
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { redirect: "manual" });
      if (res.status >= 200 && res.status < 500) return;
      lastError = `HTTP ${res.status}`;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  const tail = getLogs().slice(-1200);
  throw new Error(
    `Server did not become ready at ${url}: ${lastError}${tail ? `\nServer output:\n${tail}` : ""}`,
  );
}

async function waitForCdpReady(port, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (res.ok) return;
    } catch {
      /* waiting for chrome */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Chromium CDP did not open on port ${port}`);
}

class CdpSession {
  constructor(ws, baseOrigin) {
    this.ws = ws;
    this.baseOrigin = baseOrigin;
    this.nextId = 1;
    this.pending = new Map();
    this.consoleErrors = [];
    this.pageExceptions = [];
    this.serverErrors = [];

    ws.addEventListener("message", (evt) => {
      const msg = JSON.parse(String(evt.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
        return;
      }

      if (msg.method === "Runtime.exceptionThrown") {
        const text =
          msg.params?.exceptionDetails?.exception?.description ||
          msg.params?.exceptionDetails?.text ||
          "Uncaught exception";
        this.pageExceptions.push(text);
      } else if (msg.method === "Runtime.consoleAPICalled" && msg.params?.type === "error") {
        const text = (msg.params.args || [])
          .map((a) => a.value ?? a.description ?? "")
          .filter(Boolean)
          .join(" ");
        if (text) this.consoleErrors.push(text);
      } else if (msg.method === "Network.responseReceived") {
        const url = msg.params?.response?.url || "";
        const status = msg.params?.response?.status || 0;
        if (url.startsWith(this.baseOrigin) && status >= 500) {
          this.serverErrors.push(`${status} ${url}`);
        }
      }
    });
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async init() {
    await this.send("Page.enable");
    await this.send("Runtime.enable");
    await this.send("Network.enable");
  }

  async setViewport(width, height, mobile = false) {
    await this.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: mobile ? 2 : 1,
      mobile,
    });
  }

  async eval(expression) {
    const res = await this.send("Runtime.evaluate", {
      expression: `(async () => { return (${expression}); })()`,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res?.exceptionDetails) {
      throw new Error(
        res.exceptionDetails.exception?.description ||
          res.exceptionDetails.text ||
          "Evaluation threw",
      );
    }
    return res?.result?.value;
  }

  async waitFor(fnExpr, { timeoutMs = 15_000, intervalMs = 150, label = "condition" } = {}) {
    const deadline = Date.now() + timeoutMs;
    let lastErr = null;
    while (Date.now() < deadline) {
      try {
        const val = await this.eval(fnExpr);
        if (val) return val;
      } catch (err) {
        lastErr = err;
      }
      await new Promise((r) => setTimeout(r, intervalMs));
    }
    throw new Error(`Timed out waiting for ${label}${lastErr ? ` (${lastErr.message})` : ""}`);
  }

  async navigate(routePath, { waitReady = true } = {}) {
    const targetUrl = routePath.startsWith("http") ? routePath : `${this.baseOrigin}${routePath}`;
    const targetPath = new URL(targetUrl).pathname;
    const loaded = new Promise((resolve) => {
      const timer = setTimeout(resolve, 20_000);
      const handler = (evt) => {
        const msg = JSON.parse(String(evt.data));
        if (msg.method === "Page.loadEventFired") {
          clearTimeout(timer);
          this.ws.removeEventListener("message", handler);
          resolve();
        }
      };
      this.ws.addEventListener("message", handler);
    });
    await this.send("Page.navigate", { url: targetUrl });
    await loaded;
    await this.waitFor(
      `location.pathname === ${JSON.stringify(targetPath)} && document.readyState === "complete" && !!document.querySelector("header, form, main") && !!document.body && document.body.innerText.trim().length > 0`,
      { label: `page load ${routePath}`, timeoutMs: 20_000 },
    );
    if (waitReady) {
      await this.eval(`document.fonts ? document.fonts.ready.then(() => true) : true`);
      await new Promise((r) => setTimeout(r, 800));
    }
  }

  async click(selector) {
    const ok = await this.eval(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return false;
      el.scrollIntoView({ block: "center", behavior: "instant" });
      el.click();
      return true;
    })()`);
    if (!ok) throw new Error(`Element not found for click: ${selector}`);
    await new Promise((r) => setTimeout(r, 200));
  }

  async fill(selector, value) {
    const ok = await this.eval(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return false;
      const proto = el.tagName === "TEXTAREA"
        ? window.HTMLTextAreaElement.prototype
        : window.HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
      if (setter) setter.call(el, ${JSON.stringify(String(value))});
      else el.value = ${JSON.stringify(String(value))};
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    })()`);
    if (!ok) throw new Error(`Input not found for fill: ${selector}`);
    await new Promise((r) => setTimeout(r, 120));
  }

  async pressKey(key) {
    const keyCodeMap = { Escape: 27, Tab: 9, Enter: 13 };
    const code = keyCodeMap[key] || key.charCodeAt(0);
    await this.send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key,
      code: key,
      windowsVirtualKeyCode: code,
      nativeVirtualKeyCode: code,
    });
    await this.send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key,
      code: key,
      windowsVirtualKeyCode: code,
      nativeVirtualKeyCode: code,
    });
    await new Promise((r) => setTimeout(r, 150));
  }

  drainDiagnostics() {
    const out = {
      consoleErrors: [...this.consoleErrors],
      pageExceptions: [...this.pageExceptions],
      serverErrors: [...this.serverErrors],
    };
    this.consoleErrors.length = 0;
    this.pageExceptions.length = 0;
    this.serverErrors.length = 0;
    return out;
  }

  close() {
    this.ws.close();
  }
}

async function openCdpSession(cdpPort, baseOrigin, initialUrl) {
  const res = await fetch(`http://127.0.0.1:${cdpPort}/json/new?${encodeURI(initialUrl)}`, {
    method: "PUT",
  });
  const target = await res.json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  const session = new CdpSession(ws, baseOrigin);
  await session.init();
  return session;
}

function assert(cond, message) {
  if (!cond) throw new Error(message);
}

async function runSuite() {
  console.log("\n=======================================================");
  console.log("  ELENORM END-TO-END & RESPONSIVE VERIFICATION SUITE   ");
  console.log("=======================================================\n");

  const chromePath = findChromeExecutable();
  const cdpPort = await getFreePort();
  const tempProfile = fs.mkdtempSync(path.join(os.tmpdir(), "elenorm-e2e-"));

  let previewProc = null;
  let chromeProc = null;
  let session = null;
  let baseOrigin = process.env.E2E_BASE_URL?.replace(/\/+$/, "") || "";

  let passed = 0;
  let failed = 0;
  const failures = [];

  async function runTest(name, fn) {
    session.drainDiagnostics();
    try {
      await fn();
      const diag = session.drainDiagnostics();
      const hydrationIssues = diag.consoleErrors.filter((m) =>
        /hydration|did not match|minified react error #418|#423|#425/i.test(m),
      );
      if (diag.pageExceptions.length > 0) {
        throw new Error(`Uncaught page exception(s): ${diag.pageExceptions.join(" | ")}`);
      }
      if (hydrationIssues.length > 0) {
        throw new Error(`React hydration error(s): ${hydrationIssues.join(" | ")}`);
      }
      if (diag.serverErrors.length > 0) {
        throw new Error(`HTTP 5xx response(s): ${diag.serverErrors.join(" | ")}`);
      }
      if (diag.consoleErrors.length > 0) {
        throw new Error(`Console error(s): ${diag.consoleErrors.join(" | ")}`);
      }
      passed++;
      console.log(`  ✔ PASS ${name}`);
    } catch (err) {
      failed++;
      const msg = err instanceof Error ? err.message : String(err);
      failures.push({ name, msg });
      console.log(`  ✘ FAIL ${name}\n         ${msg}`);
    }
  }

  try {
    if (!baseOrigin) {
      const serverPort = await getFreePort();
      baseOrigin = `http://127.0.0.1:${serverPort}`;
      const viteBin = path.join(process.cwd(), "node_modules", "vite", "bin", "vite.js");
      const nitroMetaPath = path.join(process.cwd(), ".output", "nitro.json");
      const nodeServerEntry = path.join(process.cwd(), ".output", "server", "index.mjs");
      const distServerEntry = path.join(process.cwd(), "dist", "server", "server.js");

      let useNodeServer = false;
      if (fs.existsSync(nitroMetaPath) && fs.existsSync(nodeServerEntry)) {
        try {
          const meta = JSON.parse(fs.readFileSync(nitroMetaPath, "utf8"));
          useNodeServer = meta?.preset === "node-server";
        } catch {
          useNodeServer = false;
        }
      }

      let serverLogs = "";
      const appendLog = (chunk) => {
        serverLogs = (serverLogs + String(chunk)).slice(-4000);
      };

      if (useNodeServer) {
        const nodeArgs = [];
        if (fs.existsSync(path.join(process.cwd(), ".env"))) {
          nodeArgs.push("--env-file=.env");
        }
        nodeArgs.push(nodeServerEntry);
        previewProc = spawn(process.execPath, nodeArgs, {
          cwd: process.cwd(),
          env: { ...process.env, HOST: "127.0.0.1", PORT: String(serverPort) },
          stdio: ["ignore", "pipe", "pipe"],
        });
      } else if (fs.existsSync(distServerEntry)) {
        previewProc = spawn(
          process.execPath,
          [viteBin, "preview", "--host", "127.0.0.1", "--port", String(serverPort), "--strictPort"],
          { cwd: process.cwd(), stdio: ["ignore", "pipe", "pipe"] },
        );
      } else {
        previewProc = spawn(
          process.execPath,
          [viteBin, "dev", "--host", "127.0.0.1", "--port", String(serverPort), "--strictPort"],
          { cwd: process.cwd(), stdio: ["ignore", "pipe", "pipe"] },
        );
      }

      previewProc.stdout?.on("data", appendLog);
      previewProc.stderr?.on("data", appendLog);
      await waitForHttpReady(`${baseOrigin}/`, 45_000, () => serverLogs);
    }

    chromeProc = spawn(
      chromePath,
      [
        "--headless=new",
        "--no-sandbox",
        "--disable-gpu",
        `--remote-debugging-port=${cdpPort}`,
        `--user-data-dir=${tempProfile}`,
        "about:blank",
      ],
      { stdio: "ignore" },
    );
    await waitForCdpReady(cdpPort, 15_000);

    session = await openCdpSession(cdpPort, baseOrigin, "about:blank");

    let sampleProductSlug = null;

    await runTest(
      "1. Homepage Desktop (1280x800): opaque sticky header, desktop hamburger + drawer, zero blank reveals",
      async () => {
        await session.setViewport(1280, 800, false);
        await session.navigate("/");

        const heroState = await session.eval(`(() => {
        const hero = document.querySelector('[data-locked-home-hero="true"]') || document.querySelector("main h1");
        const header = document.querySelector("header");
        const hamburger = document.querySelector('button[aria-label="Open navigation menu"]');
        const firstCardLink = document.querySelector('a[href^="/product/"]');
        const firstCardReveal = firstCardLink?.closest("[data-reveal]");
        return {
          title: document.title,
          heroVisible: hero ? getComputedStyle(hero).opacity === "1" : false,
          headerFound: !!header,
          hamburgerVisible: hamburger ? hamburger.offsetWidth > 0 && hamburger.offsetHeight > 0 : false,
          firstCardFound: !!firstCardLink,
          firstCardVisible: firstCardReveal ? getComputedStyle(firstCardReveal).opacity === "1" : true,
          overflowX: document.documentElement.scrollWidth - window.innerWidth,
        };
      })()`);

        assert(heroState.headerFound, "Header missing on homepage");
        assert(heroState.heroVisible, "Hero section rendered with opacity !== 1");
        assert(
          heroState.firstCardVisible,
          "Above-the-fold product card still hidden after initial render",
        );
        assert(
          heroState.hamburgerVisible,
          "Hamburger menu button is not visible on desktop (1280x800)",
        );
        assert(
          heroState.overflowX <= 0,
          `Desktop horizontal overflow detected: +${heroState.overflowX}px`,
        );

        // Open and close site menu drawer
        await session.click('button[aria-label="Open navigation menu"]');
        await session.waitFor(
          `!!document.querySelector('[role="dialog"][aria-label="Site menu"]')`,
          {
            label: "site menu drawer open",
          },
        );
        await session.pressKey("Escape");
        await session.waitFor(
          `!document.querySelector('[role="dialog"][aria-label="Site menu"]')`,
          {
            label: "site menu drawer close",
          },
        );

        // Scroll past Featured Products and confirm header remains opaque
        await session.eval(`(window.scrollTo(0, 750), true)`);
        await new Promise((r) => setTimeout(r, 350));
        const { headerAlpha, activeTheme } = await session.eval(`(() => {
        const bg = getComputedStyle(document.querySelector("header")).backgroundColor;
        const m = bg.match(/rgba?\\(\\s*\\d+\\s*,\\s*\\d+\\s*,\\s*\\d+(?:\\s*,\\s*([\\d.]+))?\\)/);
        return {
          headerAlpha: m ? (m[1] === undefined ? 1 : Number(m[1])) : 0,
          activeTheme: document.documentElement.getAttribute("data-theme") || "classic",
        };
      })()`);
        const minAlpha = activeTheme === "uiverse" ? 0.72 : 0.9;
        assert(headerAlpha >= minAlpha, `Header became transparent under scroll (alpha=${headerAlpha}, theme=${activeTheme})`);
      },
    );

    await runTest("2. Homepage Mobile (390x844) & Classic Design System Parity", async () => {
      await session.setViewport(390, 844, true);
      await session.navigate("/");
      const metrics = await session.eval(`(() => {
        const html = document.documentElement;
        const activeTheme = html.getAttribute("data-theme");
        // Verify locked classic baseline tokens when <html data-theme="classic"> is active
        html.setAttribute("data-theme", "classic");
        const csRoot = getComputedStyle(html);
        const classicBg = csRoot.getPropertyValue("--background").trim().toLowerCase();
        const classicFg = csRoot.getPropertyValue("--foreground").trim().toLowerCase();
        const classicRadius = csRoot.getPropertyValue("--radius").trim();
        const headerEl = document.querySelector("header");
        const headerRadius = headerEl ? getComputedStyle(headerEl).borderRadius : "0px";
        html.setAttribute("data-theme", activeTheme || "classic");
        return {
          theme: activeTheme,
          classicBg,
          classicFg,
          classicRadius,
          headerRadius,
          overflowX: document.documentElement.scrollWidth - window.innerWidth,
        };
      })()`);
      assert(
        typeof metrics.theme === "string" && metrics.theme.length > 0,
        `Expected active data-theme attribute, got "${metrics.theme}"`,
      );
      assert(
        metrics.classicRadius === "0px" && metrics.headerRadius === "0px",
        `Locked 0px radius violated under classic theme: token=${metrics.classicRadius}, header=${metrics.headerRadius}`,
      );
      assert(
        ["#fff", "#ffffff", "rgb(255, 255, 255)"].includes(metrics.classicBg) &&
          ["#000", "#000000", "rgb(0, 0, 0)"].includes(metrics.classicFg),
        `Locked classic monochrome palette violated: bg=${metrics.classicBg}, fg=${metrics.classicFg}`,
      );
      assert(
        metrics.overflowX <= 0,
        `Mobile homepage horizontal overflow: +${metrics.overflowX}px`,
      );
    });

    await runTest(
      "3. Catalog /shop Desktop: products, density toggle, QuickView focus trap & pre-selected size",
      async () => {
        await session.setViewport(1280, 800, false);
        await session.navigate("/shop");

        sampleProductSlug = await session.waitFor(
          `(() => {
          const link = document.querySelector('a[href^="/product/"]');
          return link ? link.getAttribute("href") : null;
        })()`,
          { label: "shop product card link" },
        );
        assert(Boolean(sampleProductSlug), "No products rendered on /shop");

        // Density toggle
        await session.click('button[aria-label="Compact layout"]');
        await session.waitFor(
          `document.querySelector('button[aria-label="Compact layout"]')?.getAttribute("aria-pressed") === "true"`,
          { label: "compact density active" },
        );
        await session.click('button[aria-label="Comfortable layout"]');
        await session.waitFor(
          `document.querySelector('button[aria-label="Comfortable layout"]')?.getAttribute("aria-pressed") === "true"`,
          { label: "comfortable density active" },
        );

        // QuickView modal via quick-size button + focus trap check
        const picked = await session.eval(`(() => {
        const sizeBtn = document.querySelector('button[aria-label^="Select size "]');
        if (sizeBtn) {
          sizeBtn.click();
          return { mode: "size", label: sizeBtn.textContent?.trim() || "" };
        }
        const buyBtn = Array.from(document.querySelectorAll("button")).find((b) =>
          /buy now/i.test(b.textContent || ""),
        );
        if (buyBtn) {
          buyBtn.click();
          return { mode: "buy", label: "" };
        }
        return null;
      })()`);
        assert(Boolean(picked), "Neither quick-size nor Buy Now trigger found on product card");

        await session.waitFor(
          `(() => {
          const dlg = document.querySelector('[role="dialog"][aria-label^="Quick view:"]');
          return !!dlg && /add to cart|buy now|loading/i.test(dlg.textContent || "");
        })()`,
          { label: "QuickView dialog open", timeoutMs: 25_000 },
        );

        // Wait for product detail fetch inside QuickView
        await session.waitFor(
          `(() => {
          const dlg = document.querySelector('[role="dialog"][aria-label^="Quick view:"]');
          return !!dlg && /add to cart|out of stock/i.test(dlg.textContent || "");
        })()`,
          { label: "QuickView product loaded", timeoutMs: 25_000 },
        );

        const insideDialog = await session.eval(`(() => {
        const dlg = document.querySelector('[role="dialog"][aria-label^="Quick view:"]');
        return !!dlg && dlg.contains(document.activeElement);
      })()`);
        assert(insideDialog, "QuickView initial focus did not move inside [role=dialog]");

        // Tab through QuickView elements and verify focus remains trapped inside
        for (let i = 0; i < 6; i++) {
          await session.pressKey("Tab");
          const trapped = await session.eval(`(() => {
          const dlg = document.querySelector('[role="dialog"][aria-label^="Quick view:"]');
          return !!dlg && dlg.contains(document.activeElement);
        })()`);
          assert(trapped, `Focus escaped QuickView dialog after Tab #${i + 1}`);
        }

        await session.pressKey("Escape");
        await session.waitFor(
          `!document.querySelector('[role="dialog"][aria-label^="Quick view:"]')`,
          {
            label: "QuickView Escape close",
          },
        );
      },
    );

    await runTest("4. Catalog /shop Mobile (390x844) Zero Horizontal Overflow", async () => {
      await session.setViewport(390, 844, true);
      await session.navigate("/shop");
      const overflowX = await session.eval(
        `document.documentElement.scrollWidth - window.innerWidth`,
      );
      assert(overflowX <= 0, `Mobile /shop horizontal overflow: +${overflowX}px`);
    });

    await runTest(
      "5. PDP /product/<slug>: Size Guide Fit Finder (aria-live), Add to Cart & Mobile Bottom Bar",
      async () => {
        assert(Boolean(sampleProductSlug), "No sample product slug discovered from /shop");
        await session.setViewport(1280, 800, false);
        await session.navigate(sampleProductSlug);

        // Open Size Guide modal and test Fit Finder live recommendation update
        const sizeGuideBtnFound = await session.eval(`(() => {
        const b = Array.from(document.querySelectorAll("button")).find((el) =>
          /size guide/i.test(el.textContent || ""),
        );
        if (!b) return false;
        b.click();
        return true;
      })()`);
        if (sizeGuideBtnFound) {
          await session.waitFor(`!!document.querySelector('[role="dialog"][aria-label*="Size"]')`, {
            label: "SizeGuideModal open",
            timeoutMs: 25_000,
          });
          await session.fill('[role="dialog"] input[min="145"]', "175");
          await session.fill('[role="dialog"] input[min="40"]', "70");
          const fitOk = await session.eval(`(() => {
          const dlg = document.querySelector('[role="dialog"]');
          const regularBtn = Array.from(dlg.querySelectorAll("button")).find((b) =>
            /^regular$/i.test((b.textContent || "").trim()),
          );
          if (regularBtn) regularBtn.click();
          const live = dlg.querySelector('[aria-live="polite"]');
          return live ? /Size\\s+L/i.test(live.textContent || "") : false;
        })()`);
          assert(
            fitOk,
            "Size Guide Fit Finder did not output expected 'Size L' recommendation for 175cm/70kg regular",
          );
          await session.pressKey("Escape");
          await session.waitFor(`!document.querySelector('[role="dialog"][aria-label*="Size"]')`, {
            label: "SizeGuideModal close",
          });
        }

        // Select first enabled size and Add to Cart
        const added = await session.eval(`(() => {
        const sizeLabel = Array.from(document.querySelectorAll("p")).find((p) =>
          /^size$/i.test((p.textContent || "").trim()),
        );
        const sizeBtns = sizeLabel?.parentElement?.parentElement?.querySelectorAll("button:not([disabled])") || [];
        for (const btn of sizeBtns) {
          if (/^(S|M|L|XL|XXL)$/i.test((btn.textContent || "").trim())) {
            btn.click();
            break;
          }
        }
        const addBtn = Array.from(document.querySelectorAll("button")).find((b) =>
          /^added?$|^add to cart$/i.test((b.textContent || "").trim()),
        );
        if (!addBtn || addBtn.disabled) return false;
        addBtn.click();
        return true;
      })()`);
        assert(added, "Could not click Add to Cart on PDP");

        await session.waitFor(
          `(() => {
          const d = Array.from(document.querySelectorAll('[role="dialog"]')).find((el) =>
            /shopping bag/i.test(el.textContent || ""),
          );
          return !!d;
        })()`,
          { label: "CartDrawer opens after Add to Cart" },
        );

        // Mobile PDP sticky CTA parity + footer check (fixed bottom bar must leave 0 phantom gap)
        await session.setViewport(390, 844, true);
        await session.navigate(sampleProductSlug);
        await session.eval(`(window.scrollTo(0, document.body.scrollHeight), true)`);
        await new Promise((r) => setTimeout(r, 350));
        const mobilePdp = await session.eval(`(() => {
        const footer = document.querySelector("footer");
        const footerBottom = footer ? Math.round(footer.getBoundingClientRect().bottom + window.scrollY) : 0;
        return {
          overflowX: document.documentElement.scrollWidth - window.innerWidth,
          docHeight: document.body.scrollHeight,
          footerBottom,
          gapBelowFooter: Math.max(0, document.body.scrollHeight - footerBottom),
        };
      })()`);
        assert(
          mobilePdp.overflowX <= 0,
          `Mobile PDP horizontal overflow: +${mobilePdp.overflowX}px`,
        );
        assert(
          mobilePdp.gapBelowFooter <= 24,
          `Unexpected gap below PDP footer on mobile: ${mobilePdp.gapBelowFooter}px`,
        );
      },
    );

    await runTest(
      "6. Cart Drawer Wishlist + Promo Collapsible -> /checkout Validation & Mobile Parity",
      async () => {
        await session.setViewport(1280, 800, false);
        await session.click('button[aria-label^="Shopping Bag"]');
        await session.waitFor(
          `(() => {
          const d = Array.from(document.querySelectorAll('[role="dialog"]')).find((el) =>
            /shopping bag/i.test(el.textContent || ""),
          );
          return !!d;
        })()`,
          { label: "CartDrawer open from header" },
        );

        // Toggle save-to-wishlist inside cart drawer if enabled
        await session.eval(`(() => {
        const dlg = Array.from(document.querySelectorAll('[role="dialog"]')).find((el) =>
          /shopping bag/i.test(el.textContent || ""),
        );
        const wish = dlg?.querySelector('button[aria-label*="wishlist" i]');
        if (wish) wish.click();
        return true;
      })()`);

        // Expand promo code collapsible inside cart drawer if enabled
        const promoExpanded = await session.eval(`(() => {
        const dlg = Array.from(document.querySelectorAll('[role="dialog"]')).find((el) =>
          /shopping bag/i.test(el.textContent || ""),
        );
        const toggle = Array.from(dlg?.querySelectorAll("button") || []).find((b) =>
          /promo code/i.test(b.textContent || ""),
        );
        if (!toggle) return "disabled";
        toggle.click();
        return toggle.getAttribute("aria-expanded") || "clicked";
      })()`);
        if (promoExpanded !== "disabled") {
          await session.waitFor(
            `(() => {
            const dlg = Array.from(document.querySelectorAll('[role="dialog"]')).find((el) =>
              /shopping bag/i.test(el.textContent || ""),
            );
            return !!dlg?.querySelector('input[aria-label="Promo code"]');
          })()`,
            { label: "CartDrawer promo code input expanded" },
          );
        }

        // Close drawer cleanly then visit /checkout
        await session.pressKey("Escape");
        await session.navigate("/checkout");

        // Submit invalid checkout data to confirm field-level inline error handling
        const checkoutErr = await session.eval(`(() => {
        const terms = document.querySelector('#checkout-terms input[type="checkbox"]');
        if (terms && !terms.checked) terms.click();
        return true;
      })()`);
        assert(checkoutErr, "Checkout setup failed");
        await session.fill("#checkout-email", "invalid-email");
        await session.eval(`(() => {
        const form = document.querySelector("#checkout-form");
        if (form) form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
        return true;
      })()`);
        await session.waitFor(
          `!!document.querySelector('#checkout-form [role="alert"], #checkout-form [aria-invalid="true"]')`,
          { label: "checkout inline validation errors rendered" },
        );

        await session.setViewport(390, 844, true);
        await new Promise((r) => setTimeout(r, 250));
        const checkoutOverflow = await session.eval(
          `document.documentElement.scrollWidth - window.innerWidth`,
        );
        assert(
          checkoutOverflow <= 0,
          `Mobile /checkout horizontal overflow: +${checkoutOverflow}px`,
        );
      },
    );

    await runTest("7. Order Tracking /track-order Graceful Invalid Lookup", async () => {
      await session.setViewport(1280, 800, false);
      await session.navigate("/track-order");
      await session.fill('input[placeholder*="Order number" i]', "ORD-000000");
      await session.fill('input[placeholder*="Email or phone" i]', "e2e-none@example.com");
      await session.eval(`(() => {
        const btn = Array.from(document.querySelectorAll("button[type='submit']")).find((b) =>
          /track order/i.test(b.textContent || ""),
        );
        if (!btn) throw new Error("Track Order submit button missing");
        btn.click();
        return true;
      })()`);
      await session.waitFor(
        `/couldn't find that order|invalid|please enter|try again/i.test(document.body.innerText)`,
        { label: "track-order graceful not-found message" },
      );
    });

    await runTest(
      "8. Theme Parity: dynamic astryx tokens, classic token lock & zero-FOUC admin reload",
      async () => {
        await session.setViewport(1280, 800, false);
        await session.navigate("/");
        const baselineStorefrontTheme = await session.eval(
          `document.documentElement.getAttribute("data-theme")`,
        );
        const tokenParity = await session.eval(`(() => {
        const s = document.getElementById("elenorm-appearance-tokens")?.textContent || "";
        const html = document.documentElement;
        const orig = html.getAttribute("data-theme");
        html.setAttribute("data-theme", "astryx");
        const astryxRadius = getComputedStyle(html).getPropertyValue("--radius").trim();
        html.setAttribute("data-theme", "classic");
        const classicRadius = getComputedStyle(html).getPropertyValue("--radius").trim();
        html.setAttribute("data-theme", orig || "classic");
        return {
          hasAstryxCss: s.includes('[data-theme="astryx"]'),
          astryxRadius,
          classicRadius,
        };
      })()`);
        assert(
          tokenParity.hasAstryxCss,
          "Dynamic #elenorm-appearance-tokens missing [data-theme=astryx] block",
        );
        assert(
          tokenParity.astryxRadius === "8px" && tokenParity.classicRadius === "0px",
          `Theme radius parity mismatch: astryx=${tokenParity.astryxRadius}, classic=${tokenParity.classicRadius}`,
        );

        // Reload /admin/login with mismatched elenorm_admin_theme pre-paint seed (verifies suppressHydrationWarning)
        await session.eval(`(localStorage.setItem("elenorm_admin_theme", "astryx"), true)`);
        await session.navigate("/admin/login");
        const adminTheme = await session.eval(
          `document.documentElement.getAttribute("data-theme")`,
        );
        assert(
          adminTheme === "astryx" || adminTheme === "classic" || adminTheme === "uiverse" || adminTheme === "soft",
          `Unexpected admin theme after reload: '${adminTheme}'`,
        );

        // Verify storefront renders its authoritative DB theme cleanly on reload
        await session.navigate("/");
        const storefrontTheme = await session.eval(
          `document.documentElement.getAttribute("data-theme")`,
        );
        assert(
          storefrontTheme === baselineStorefrontTheme,
          `Expected storefront theme '${baselineStorefrontTheme}', got '${storefrontTheme}'`,
        );
      },
    );

    await runTest("9. Admin Login Gate (/admin/login) Desktop & Mobile Clean Render", async () => {
      await session.setViewport(1280, 800, false);
      await session.navigate("/admin/login");
      await session.waitFor(
        `!!document.querySelector("form input[type='password'], input[autocomplete='current-password'], input")`,
        { label: "admin login form rendered" },
      );
      const desktopOverflow = await session.eval(
        `document.documentElement.scrollWidth - window.innerWidth`,
      );
      assert(desktopOverflow <= 0, `Desktop /admin/login overflow: +${desktopOverflow}px`);

      await session.setViewport(390, 844, true);
      await new Promise((r) => setTimeout(r, 200));
      const mobileOverflow = await session.eval(
        `document.documentElement.scrollWidth - window.innerWidth`,
      );
      assert(mobileOverflow <= 0, `Mobile /admin/login overflow: +${mobileOverflow}px`);
    });
  } finally {
    if (session) session.close();
    killProcessTree(chromeProc);
    killProcessTree(previewProc);
    try {
      fs.rmSync(tempProfile, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }

  console.log("\n=======================================================");
  console.log(`  E2E SUMMARY: ${passed} / ${passed + failed} TESTS PASSED`);
  console.log("=======================================================\n");

  if (failed > 0) {
    console.error("Failed cases:");
    for (const f of failures) console.error(` - ${f.name}: ${f.msg}`);
    process.exit(1);
  }
}

runSuite().catch((err) => {
  console.error("E2E harness error:", err);
  process.exit(1);
});
