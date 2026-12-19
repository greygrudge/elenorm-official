import fs from "node:fs";
import path from "node:path";

const MIGRATIONS_DIR = path.resolve("supabase", "migrations");
const FILE_RE = /^(\d{14})_/;

function formatUtcTimestamp(date) {
  const pad = (n) => String(n).padStart(2, "0");
  return (
    String(date.getUTCFullYear()) +
    pad(date.getUTCMonth() + 1) +
    pad(date.getUTCDate()) +
    pad(date.getUTCHours()) +
    pad(date.getUTCMinutes()) +
    pad(date.getUTCSeconds())
  );
}

function normalizeSlug(raw) {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function main() {
  const rawArg = process.argv.slice(2).join("_");
  const slug = normalizeSlug(rawArg);

  if (!slug) {
    console.error('Usage: npm run migration:new -- <descriptive_slug>');
    process.exit(1);
  }

  if (!fs.existsSync(MIGRATIONS_DIR)) {
    console.error(`Migrations directory not found: ${MIGRATIONS_DIR}`);
    process.exit(1);
  }

  let maxExisting = "";
  for (const name of fs.readdirSync(MIGRATIONS_DIR)) {
    const match = FILE_RE.exec(name);
    if (match && match[1] > maxExisting) {
      maxExisting = match[1];
    }
  }

  const now = new Date();
  const utcTimestamp = formatUtcTimestamp(now);

  if (maxExisting && utcTimestamp <= maxExisting) {
    console.error(
      `ERROR: Current UTC timestamp (${utcTimestamp}) is not strictly newer than the latest migration (${maxExisting}).`,
    );
    console.error(
      "Wait a second if you just created a migration, or verify system UTC clock and existing filenames.",
    );
    process.exit(1);
  }

  const filename = `${utcTimestamp}_${slug}.sql`;
  const targetPath = path.join(MIGRATIONS_DIR, filename);
  const header = [
    `-- Migration: ${slug}`,
    `-- Created (UTC): ${now.toISOString()}`,
    `-- Do NOT also run via MCP apply_migration with a different timestamp; push to main so Supabase Preview applies this file.`,
    "",
    "",
  ].join("\n");

  fs.writeFileSync(targetPath, header, { encoding: "utf8", flag: "wx" });
  console.log(path.relative(process.cwd(), targetPath).replace(/\\/g, "/"));
}

main();
