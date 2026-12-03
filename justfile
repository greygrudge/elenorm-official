# ELENORM Unified Rust + TypeScript Task Runner (casey/just)

set shell := ["powershell.exe", "-NoLogo", "-Command"]

# Start local Vite dev server
dev:
    npm run dev

# Build production bundle (TanStack Start + Nitro)
build:
    npm run build

# Analyze client bundle treemap
analyze:
    npm run build:analyze

# Rebuild Rust/WASM core (requires wasm-pack)
wasm:
    wasm-pack build crates/elenorm-core --target web --out-dir ../../src/lib/wasm-pkg

# Run Rust unit tests for elenorm-core
test-rust:
    cargo test --manifest-path crates/elenorm-core/Cargo.toml

# Run TypeScript, security, and system audits
audit:
    npm run audit:types
    node scripts/verify-security.mjs
    npm run audit:system

# Run Rust engine parity tests (WASM + TS fallback)
test-engine:
    npx tsx scripts/test-rust-engine.ts

# Fast formatting with dprint (Rust-based Prettier alternative)
fmt:
    npx dprint fmt

# Check formatting without writing
fmt-check:
    npx dprint check

# Run drill HTTP load test (requires drill CLI)
load-test target="https://www.elenormbd.shop":
    drill --benchmark scripts/bench/load-test.yml --stats

# Run hyperfine WASM vs TS benchmark (requires hyperfine CLI)
bench:
    hyperfine --warmup 2 "node scripts/bench/bench-engine.mjs"
