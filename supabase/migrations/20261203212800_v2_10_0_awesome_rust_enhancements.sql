-- Migration: v2.10.0 Rust Alternatives Integration (SWC, dprint, just, MRML, BM25 Search, Drill/Hyperfine)
-- Implements vetted Rust replacements from awesome-alternatives-in-rust while
-- preserving full TypeScript fallbacks and all locked architectural rules.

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
  'v2.10.0',
  'Rust Ecosystem Enhancements (SWC, dprint, just, MRML, BM25 Search, Drill)',
  '2026-12-03',
  'Admin Operations',
  'Mahathir Alif (Builder & Owner)',
  'Feature Update',
  'Upgraded ELENORM build tooling and runtime hybrid engine with vetted Rust alternatives: @vitejs/plugin-react-swc for faster React transforms, dprint formatting config, justfile unified runner, MRML (mrml) responsive email rendering in crates/elenorm-core, Tantivy-inspired BM25 + typo-tolerant search ranking, and drill/hyperfine benchmark suites.',
  '[
    {"type": "improved", "text": "Switched Vite React transform to Rust-based @vitejs/plugin-react-swc in vite.config.ts"},
    {"type": "added", "text": "Added dprint.json (format:fast / format:check) and root justfile for unified Rust + TypeScript workflows"},
    {"type": "added", "text": "Added MRML (mrml) email template compiler in crates/elenorm-core/src/email.rs with TS fallback and wired into renderTemplate()"},
    {"type": "added", "text": "Added BM25 + Levenshtein typo-tolerant search ranker in crates/elenorm-core/src/search.rs and wired into AdminCommandPalette"},
    {"type": "added", "text": "Added drill HTTP load-test config (scripts/bench/load-test.yml) and hyperfine engine benchmark (scripts/bench/bench-engine.mjs)"}
  ]'::jsonb,
  ARRAY['/admin/emails', '/admin'],
  21000
)
ON CONFLICT (version) DO NOTHING;
