#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import path from "node:path";

const viteBin = path.resolve("node_modules/vite/bin/vite.js");
const result = spawnSync(process.execPath, [viteBin, "build"], {
  stdio: "inherit",
  shell: false,
  env: { ...process.env, ANALYZE: "true" },
});

if (result.error) {
  console.error("Failed to run Vite bundle analyzer:", result.error.message);
  process.exit(1);
}

process.exit(result.status ?? 1);
