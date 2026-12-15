import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  ALLOWED_ADMIN_UPLOAD_MIMES,
  REVIEW_MIME_TO_EXT,
  assertSafeExternalUrl,
  isAllowedWebPushEndpoint,
  isBlockedIp,
  isReviewMediaAssetUrl,
  isSafeAnalyticsId,
  safeStorageKey,
} from "../src/lib/ssrf-rules.ts";

test("isBlockedIp rejects loopback, RFC1918, metadata, CGNAT, ULA, and IPv4-mapped IPv6 addresses", () => {
  for (const blocked of [
    "127.0.0.1",
    "10.0.0.1",
    "172.16.0.1",
    "172.31.255.254",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "100.127.255.254",
    "0.0.0.0",
    "::",
    "::1",
    "fe80::1",
    "fc00::1",
    "fd12:3456::1",
    "::ffff:127.0.0.1",
    "::ffff:169.254.169.254",
    "::ffff:7f00:1",
    "::ffff:a9fe:a9fe",
  ]) {
    assert.equal(isBlockedIp(blocked), true, `Expected blocked IP: ${blocked}`);
  }

  for (const allowed of ["93.184.216.34", "1.1.1.1", "8.8.8.8", "2606:4700:4700::1111"]) {
    assert.equal(isBlockedIp(allowed), false, `Expected public IP: ${allowed}`);
  }
});

test("assertSafeExternalUrl allows only public https URLs without credentials or IPs", () => {
  assert.equal(assertSafeExternalUrl("https://example.com/product").hostname, "example.com");

  for (const bad of [
    "http://example.com/product",
    "file:///etc/passwd",
    "https://user:pass@example.com/hook",
    "https://169.254.169.254/latest/meta-data/",
    "https://127.0.0.1/admin",
    "https://[::1]/",
    "https://2130706433/",
    "https://localhost/admin",
    "https://api.internal/v1",
    "https://printer.local/",
    "https://metadata.google.internal/",
  ]) {
    assert.throws(() => assertSafeExternalUrl(bad), `Expected SSRF block for ${bad}`);
  }
});

test("isAllowedWebPushEndpoint restricts push endpoints to known browser push providers", () => {
  assert.equal(isAllowedWebPushEndpoint("https://fcm.googleapis.com/fcm/send/abc"), true);
  assert.equal(isAllowedWebPushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/abc"), true);
  assert.equal(isAllowedWebPushEndpoint("https://wns2-bn2p.notify.windows.com/abc"), true);
  assert.equal(isAllowedWebPushEndpoint("https://evil.example/push"), false);
  assert.equal(isAllowedWebPushEndpoint("http://fcm.googleapis.com/fcm/send/abc"), false);
});

test("upload MIME allowlists, extension mapping, review URL check, and safeStorageKey enforce strict boundaries", () => {
  assert.equal(ALLOWED_ADMIN_UPLOAD_MIMES.has("image/png"), true);
  assert.equal(ALLOWED_ADMIN_UPLOAD_MIMES.has("image/webp"), true);
  assert.equal(ALLOWED_ADMIN_UPLOAD_MIMES.has("application/pdf"), true);
  assert.equal(ALLOWED_ADMIN_UPLOAD_MIMES.has("image/svg+xml"), false);
  assert.equal(ALLOWED_ADMIN_UPLOAD_MIMES.has("text/html"), false);
  assert.equal(ALLOWED_ADMIN_UPLOAD_MIMES.has("application/javascript"), false);

  assert.equal(REVIEW_MIME_TO_EXT["image/png"], "png");
  assert.equal(REVIEW_MIME_TO_EXT["image/jpeg"], "jpg");
  assert.equal(REVIEW_MIME_TO_EXT["image/svg+xml"], undefined);

  assert.throws(() => safeStorageKey("../secrets"));
  assert.throws(() => safeStorageKey("custom-designs/../../etc/passwd", "custom-designs/"));
  assert.equal(safeStorageKey("order-1/art.png", "custom-designs/"), "custom-designs/order-1/art.png");

  assert.equal(isReviewMediaAssetUrl("https://assets.elenormbd.shop/reviews/u1/pic.webp"), true);
  assert.equal(isReviewMediaAssetUrl("https://evil.example/reviews/u1/pic.webp"), false);
  assert.equal(isReviewMediaAssetUrl("https://assets.elenormbd.shop/products/pic.webp"), false);
});

test("analytics ID allowlists reject script injection payloads", () => {
  assert.equal(isSafeAnalyticsId("gtm_id", "GTM-ABCD123"), true);
  assert.equal(isSafeAnalyticsId("ga4_measurement_id", "G-ABCD123456"), true);
  assert.equal(isSafeAnalyticsId("meta_pixel_id", "1234567890123"), true);
  assert.equal(isSafeAnalyticsId("tiktok_pixel_id", "C12345ABCDEF"), true);
  assert.equal(isSafeAnalyticsId("gtm_id", "');alert(1);//"), false);
  assert.equal(isSafeAnalyticsId("ga4_measurement_id", "G-123');alert(1);//"), false);
  assert.equal(isSafeAnalyticsId("meta_pixel_id", "123<script>"), false);
  assert.equal(isSafeAnalyticsId("tiktok_pixel_id", "abc'def"), false);
});

test("Phase 5 static invariants across webhooks, cron auth, uploads, and XSS mitigations", () => {
  const steadfast = fs.readFileSync(
    path.resolve("src/routes/api/public/webhooks/steadfast.ts"),
    "utf8",
  );
  assert.ok(!steadfast.includes("STEADFAST_SECRET_KEY"), "steadfast must not fall back to API secret");
  assert.ok(steadfast.includes('from("webhook_events")'));
  assert.ok(steadfast.includes("markOrderDeliveredFromCourier"));

  const pathao = fs.readFileSync(
    path.resolve("src/routes/api/public/webhooks/pathao.ts"),
    "utf8",
  );
  assert.ok(pathao.includes('from("webhook_events")'));
  assert.ok(pathao.includes("65_536"));

  for (const cronFile of [
    "src/routes/api/public/cms/reconcile-scheduled.ts",
    "src/routes/api/public/hooks/send-review-requests.ts",
    "src/routes/api/public/hooks/storage-cleanup.ts",
  ]) {
    const src = fs.readFileSync(path.resolve(cronFile), "utf8");
    assert.ok(src.includes("isAuthorizedCronRequest"), `${cronFile} must use isAuthorizedCronRequest`);
  }

  for (const iframeFile of [
    "src/routes/_authenticated/admin/emails.tsx",
    "src/components/admin/broadcasts/campaigns-panel.tsx",
  ]) {
    const src = fs.readFileSync(path.resolve(iframeFile), "utf8");
    const srcDocMatches = src.match(/srcDoc=/g)?.length ?? 0;
    const sandboxMatches = src.match(/sandbox=""/g)?.length ?? 0;
    assert.ok(srcDocMatches > 0);
    assert.equal(sandboxMatches, srcDocMatches, `Every srcDoc iframe in ${iframeFile} must have sandbox=""`);
  }

  const customDesigns = fs.readFileSync(path.resolve("src/lib/custom-designs.functions.ts"), "utf8");
  assert.ok(customDesigns.includes("await (await getStorage()).put("));

  const storageFn = fs.readFileSync(path.resolve("src/lib/storage.functions.ts"), "utf8");
  assert.ok(storageFn.includes("await (await getStorage()).delete("));

  const picker = fs.readFileSync(path.resolve("src/components/enterprise-image-picker.tsx"), "utf8");
  assert.ok(!picker.includes("image/svg+xml"));
  assert.ok(picker.includes("if (!meta.valid)"));
});
