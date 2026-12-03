#!/usr/bin/env node
/**
 * Micro-benchmark harness for ELENORM Rust/WASM vs TypeScript fallback parity.
 * Run directly (`node scripts/bench/bench-engine.mjs`) or via `hyperfine`.
 */
import { performance } from "node:perf_hooks";
import {
  initRustEngine,
  computeSha256,
  renderMjmlEmail,
  rankDocuments,
} from "../../src/lib/rust/engine.ts";

async function run() {
  const wasmActive = await initRustEngine();
  console.log(`Rust WASM Engine Active: ${wasmActive}`);

  const t0 = performance.now();
  const payload = new TextEncoder().encode("elenorm-benchmark-payload-".repeat(250));
  const hash = await computeSha256(payload);
  const t1 = performance.now();
  console.log(`SHA-256 (${payload.byteLength} bytes): ${(t1 - t0).toFixed(2)}ms -> ${hash.slice(0, 16)}...`);

  const mjml = `<mjml><mj-body><mj-section><mj-column><mj-text>Order #EL-1001 Confirmed</mj-text></mj-column></mj-section></mj-body></mjml>`;
  const t2 = performance.now();
  const emailRes = await renderMjmlEmail(mjml);
  const t3 = performance.now();
  console.log(`MJML Render (${emailRes.engine}): ${(t3 - t2).toFixed(2)}ms -> ok=${emailRes.ok}`);

  const docs = Array.from({ length: 200 }, (_, i) => ({
    id: String(i),
    title: i === 42 ? "Heavyweight Oversized Cotton Tee" : `Minimalist Essential Piece ${i}`,
    category: "T-Shirts",
    tags: "cotton black",
    body: "240 GSM combed cotton",
  }));
  const t4 = performance.now();
  const searchRes = await rankDocuments("oversizd tee", docs);
  const t5 = performance.now();
  console.log(
    `BM25/Fuzzy Search 200 docs (${searchRes.engine}): ${(t5 - t4).toFixed(2)}ms -> top=${searchRes.hits[0]?.id ?? "none"}`,
  );
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
