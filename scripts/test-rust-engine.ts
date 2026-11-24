/**
 * Parity and Resilience Test Suite for Rust WebAssembly Bridge & TypeScript Fallbacks.
 */
import {
  initRustEngine,
  getRustEngineStatus,
  computeSha256,
  createBackupArchive,
  verifyImageBuffer,
  analyzeSecurityEvents,
} from "../src/lib/rust/engine.js";

async function runTests() {
  console.log("==================================================");
  console.log("  ELENORM RUST WASM & TS DUAL-ENGINE TEST SUITE  ");
  console.log("==================================================\n");

  // 1. Initial engine status
  const initialized = await initRustEngine();
  const status = getRustEngineStatus();
  console.log(`[Status] Engine: ${status.engine} (WASM initialized: ${initialized})`);

  // 2. SHA-256 Parity & Validation Test
  console.log("\n[Test 1] Testing SHA-256 Checksum Calculation...");
  const sample1 = "hello elenorm";
  const hash1 = await computeSha256(sample1);
  const expected1 = "d8f622a7966d791041c7bdef50754ab687873c703cd08a8720811a38b83e708d";

  if (hash1 === expected1) {
    console.log(`  ✔ PASS: SHA-256("${sample1}") = ${hash1}`);
  } else {
    console.error(`  ✖ FAIL: Expected ${expected1}, got ${hash1}`);
    process.exit(1);
  }

  // 3. Image Verification Test
  console.log("\n[Test 2] Testing Asset Integrity & Image Header Verification...");
  // Construct a minimal valid PNG 100x100 header
  const pngHeader = new Uint8Array([
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a, // Signature
    0x00,
    0x00,
    0x00,
    0x0d,
    0x49,
    0x48,
    0x44,
    0x52, // IHDR
    0x00,
    0x00,
    0x00,
    0x64, // Width: 100
    0x00,
    0x00,
    0x00,
    0xc8, // Height: 200
    0x08,
    0x02,
    0x00,
    0x00,
    0x00,
  ]);
  const pngMeta = await verifyImageBuffer(pngHeader);
  console.log("  PNG header result:", pngMeta);
  if (
    pngMeta.valid &&
    pngMeta.mime_type === "image/png" &&
    pngMeta.width === 100 &&
    pngMeta.height === 200
  ) {
    console.log("  ✔ PASS: PNG header parsed correctly (100x200)");
  } else {
    console.error("  ✖ FAIL: Invalid PNG parsing result");
    process.exit(1);
  }

  // 4. Backup Compression Archive Test
  console.log("\n[Test 3] Testing High-Speed Backup Archive Creation...");
  const entries = [
    { name: "test.txt", content: "Hello ELENORM Backup" },
    { name: "data.json", content: JSON.stringify({ status: "ok", count: 42 }) },
  ];
  const zipBytes = await createBackupArchive(entries);
  console.log(
    `  Generated ZIP archive: ${zipBytes.length} bytes (PK header: ${zipBytes[0] === 0x50 && zipBytes[1] === 0x4b})`,
  );
  if (zipBytes.length > 0 && zipBytes[0] === 0x50 && zipBytes[1] === 0x4b) {
    console.log("  ✔ PASS: Valid ZIP archive generated with standard PK magic bytes");
  } else {
    console.error("  ✖ FAIL: Invalid ZIP archive output");
    process.exit(1);
  }

  // 5. Security Log Threat Analyzer Test
  console.log("\n[Test 4] Testing Security Log Threat Analyzer...");
  const events = [
    { ip_address: "192.168.1.100", action: "login.success", status: "200" },
    { ip_address: "203.0.113.42", action: "login.failed", status: "401" },
    { ip_address: "203.0.113.42", action: "login.failed", status: "401" },
    { ip_address: "203.0.113.42", action: "login.failed", status: "401" },
    { ip_address: "203.0.113.42", action: "login.failed", status: "401" },
    { ip_address: "203.0.113.42", action: "login.failed", status: "401" },
    { ip_address: "203.0.113.42", action: "login.failed", status: "401" },
    { ip_address: "203.0.113.42", action: "login.failed", status: "401" },
    { ip_address: "203.0.113.42", action: "login.failed", status: "401" },
    { ip_address: "203.0.113.42", action: "login.failed", status: "401" },
    { ip_address: "203.0.113.42", action: "login.failed", status: "401" },
  ];
  const report = await analyzeSecurityEvents(events);
  console.log("  Threat analysis summary:", {
    total: report.total_events_analyzed,
    distinct_ips: report.distinct_ips,
    high_risk: report.high_risk_ips,
    top_threat: report.threats[0],
  });

  if (
    report.distinct_ips === 2 &&
    report.threats[0]?.ip_address === "203.0.113.42" &&
    report.threats[0]?.risk_score >= 75
  ) {
    console.log(
      `  ✔ PASS: Attacker IP 203.0.113.42 correctly flagged as high risk (${report.threats[0].risk_score}/100, action: ${report.threats[0].recommended_action})`,
    );
  } else {
    console.error("  ✖ FAIL: Threat analysis scoring mismatch");
    process.exit(1);
  }

  // 6. Resilience & Graceful Fallback Test
  console.log("\n[Test 5] Testing Graceful TypeScript Fallback (WASM Disabled Simulation)...");
  // Temporarily stub WebAssembly out to simulate non-WASM environment
  const originalWasm = globalThis.WebAssembly;
  try {
    delete (globalThis as any).WebAssembly;
    const fallbackHash = await computeSha256("hello elenorm");
    if (fallbackHash === expected1) {
      console.log("  ✔ PASS: Fallback SHA-256 matches exact hash without WebAssembly");
    } else {
      console.error("  ✖ FAIL: Fallback SHA-256 mismatch");
      process.exit(1);
    }

    const fallbackMeta = await verifyImageBuffer(pngHeader);
    if (fallbackMeta.valid && fallbackMeta.width === 100 && fallbackMeta.height === 200) {
      console.log("  ✔ PASS: Fallback image metadata matches exact dimensions without WebAssembly");
    } else {
      console.error("  ✖ FAIL: Fallback image metadata mismatch");
      process.exit(1);
    }
  } finally {
    (globalThis as any).WebAssembly = originalWasm;
  }

  console.log("\n==================================================");
  console.log("  ✔ ALL TESTS PASSED: DUAL-ENGINE VERIFIED  ");
  console.log("==================================================");
}

runTests().catch((err) => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
