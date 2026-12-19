import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const MIGRATIONS_DIR = path.resolve("supabase", "migrations");
const FILE_RE = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})_([a-z0-9][a-z0-9_-]*)\.sql$/;
const CONFLICT_RE = /^(?:<<<<<<<|=======|>>>>>>>)(?:\s|$)/m;
const FUTURE_SKEW_MS = 5 * 60 * 1000;
const ALLOW_BACKFILL = process.argv.includes("--allow-backfill");

function fail(errors) {
  console.error("FAIL: Supabase migration integrity check failed:");
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

function runGit(args) {
  try {
    return execFileSync("git", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null;
  }
}

function detectNewlyAddedBasenames() {
  const statusOut = runGit(["status", "--porcelain", "--", "supabase/migrations"]);
  if (statusOut === null) {
    return { source: "unavailable", names: new Set() };
  }

  const workingTreeAdded = new Set();
  const hasWorkingTreeChanges = statusOut.length > 0;

  if (hasWorkingTreeChanges) {
    for (const rawLine of statusOut.split(/\r?\n/)) {
      if (!rawLine) continue;
      const code = rawLine.slice(0, 2);
      const rest = rawLine.slice(3).trim();
      if (code === "??" || code[0] === "A") {
        const cleanPath = rest.replace(/^"|"$/g, "");
        workingTreeAdded.add(path.posix.basename(cleanPath.replace(/\\/g, "/")));
      }
    }
    if (workingTreeAdded.size > 0) {
      return { source: "working-tree", names: workingTreeAdded };
    }
  }

  const hasParent = runGit(["rev-parse", "--verify", "HEAD~1"]);
  if (hasParent === null) {
    return { source: "no-parent", names: new Set() };
  }

  const diffOut = runGit([
    "diff",
    "--name-status",
    "-M",
    "HEAD~1",
    "HEAD",
    "--",
    "supabase/migrations",
  ]);
  const commitAdded = new Set();
  if (diffOut) {
    for (const rawLine of diffOut.split(/\r?\n/)) {
      if (!rawLine) continue;
      const parts = rawLine.split("\t");
      if (parts[0] === "A" && parts[1]) {
        commitAdded.add(path.posix.basename(parts[1].replace(/\\/g, "/")));
      }
    }
  }
  return { source: "head-diff", names: commitAdded };
}

function main() {
  if (!fs.existsSync(MIGRATIONS_DIR)) {
    fail([`Migrations directory not found: ${MIGRATIONS_DIR}`]);
  }

  const errors = [];
  const entries = fs
    .readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name));

  const seenVersions = new Map();
  const validFiles = [];
  const maxAllowedUtcMs = Date.now() + FUTURE_SKEW_MS;

  for (const entry of entries) {
    if (!entry.isFile()) {
      errors.push(`Unexpected non-file entry in supabase/migrations/: ${entry.name}`);
      continue;
    }

    const match = FILE_RE.exec(entry.name);
    if (!match) {
      errors.push(
        `Invalid migration filename "${entry.name}". Expected <YYYYMMDDHHmmss>_<lowercase_slug>.sql`,
      );
      continue;
    }

    const [, yStr, moStr, dStr, hStr, miStr, sStr] = match;
    const version = `${yStr}${moStr}${dStr}${hStr}${miStr}${sStr}`;
    const y = Number(yStr);
    const mo = Number(moStr);
    const d = Number(dStr);
    const h = Number(hStr);
    const mi = Number(miStr);
    const s = Number(sStr);

    const dt = new Date(Date.UTC(y, mo - 1, d, h, mi, s));
    const isRealUtcDate =
      dt.getUTCFullYear() === y &&
      dt.getUTCMonth() + 1 === mo &&
      dt.getUTCDate() === d &&
      dt.getUTCHours() === h &&
      dt.getUTCMinutes() === mi &&
      dt.getUTCSeconds() === s;

    if (!isRealUtcDate) {
      errors.push(`Invalid UTC calendar timestamp in "${entry.name}" (${version}).`);
      continue;
    }

    if (seenVersions.has(version)) {
      errors.push(
        `Duplicate migration timestamp ${version}: "${seenVersions.get(version)}" and "${entry.name}".`,
      );
      continue;
    }
    seenVersions.set(version, entry.name);

    if (dt.getTime() > maxAllowedUtcMs) {
      const nowUtc = new Date().toISOString();
      errors.push(
        `Future UTC timestamp in "${entry.name}" (${dt.toISOString()} > now ${nowUtc} + 5m). Always generate timestamps in UTC via "npm run migration:new -- <slug>".`,
      );
    }

    const fullPath = path.join(MIGRATIONS_DIR, entry.name);
    const rawBytes = fs.readFileSync(fullPath);

    if (
      rawBytes.length >= 3 &&
      rawBytes[0] === 0xef &&
      rawBytes[1] === 0xbb &&
      rawBytes[2] === 0xbf
    ) {
      errors.push(`UTF-8 BOM detected in "${entry.name}". Save migration files as UTF-8 without BOM.`);
    }

    const content = rawBytes.toString("utf8");
    if (content.trim().length === 0) {
      errors.push(`Empty or whitespace-only migration file: "${entry.name}".`);
    }

    if (CONFLICT_RE.test(content)) {
      errors.push(`Git merge-conflict markers detected in "${entry.name}".`);
    }

    validFiles.push({ name: entry.name, version });
  }

  let appendOnlyNote = "skipped (--allow-backfill)";
  if (!ALLOW_BACKFILL) {
    const added = detectNewlyAddedBasenames();
    if (added.source === "unavailable") {
      appendOnlyNote = "skipped (git unavailable)";
    } else if (added.names.size === 0) {
      appendOnlyNote = `0 new files (${added.source})`;
    } else {
      let maxRetainedVersion = "";
      for (const file of validFiles) {
        if (!added.names.has(file.name) && file.version > maxRetainedVersion) {
          maxRetainedVersion = file.version;
        }
      }

      for (const file of validFiles) {
        if (added.names.has(file.name) && maxRetainedVersion && file.version <= maxRetainedVersion) {
          errors.push(
            `Out-of-order new migration "${file.name}" (${file.version} <= latest existing ${maxRetainedVersion}). New migrations must be strictly newer than existing ones.`,
          );
        }
      }
      appendOnlyNote = `${added.names.size} new file(s) strictly > ${maxRetainedVersion || "none"} (${added.source})`;
    }
  }

  if (errors.length > 0) {
    fail(errors);
  }

  const latest = validFiles.length > 0 ? validFiles[validFiles.length - 1].version : "none";
  console.log(
    `PASS: ${validFiles.length} Supabase migrations verified (latest=${latest}, append-only=${appendOnlyNote})`,
  );
}

main();
