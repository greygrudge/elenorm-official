/**
 * Build-only Vite plugin: rewrites barrel imports of `lucide-react` in our own
 * source files into per-icon deep imports.
 *
 * Why: with the barrel import, every icon module's only importer is
 * `lucide-react/dist/esm/lucide-react.js`, so Rollup cannot attribute icons to
 * the route chunks that actually use them. The result is one shared ~600 kB
 * icon chunk that the storefront downloads even though most of those icons are
 * admin-only. Deep imports restore per-file attribution, so Rollup places
 * admin icons in admin chunks and storefront icons in storefront chunks.
 *
 * Only exact icon names that resolve to a real file are rewritten; anything
 * else (types, helpers, `icons`, unknown names) stays on the barrel import, so
 * the plugin can never break a build by guessing wrong.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";

const ICON_DIR = "lucide-react/dist/esm/icons";

/** `ArrowUpAZ` -> `arrow-up-a-z`, `Loader2` -> `loader-2`. */
function toKebab(name: string): string {
  return name
    .replace(/([a-z])([A-Z])/g, "$1-$2")
    .replace(/([A-Za-z])(\d)/g, "$1-$2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1-$2")
    .replace(/([A-Z])(?=[A-Z])/g, "$1-")
    .toLowerCase();
}

/**
 * Parses `lucide-react`'s ESM barrel once so icon aliases (`LinkIcon`,
 * `ImageIcon`, `ChevronDownIcon`, `Fingerprint` -> `fingerprint-pattern.js`,
 * `Grid2X2` -> `grid-2x2.js`) resolve with zero heuristics.
 */
function loadSymbolIconMap(): Map<string, string> {
  const map = new Map<string, string>();
  const entryPath = path.join(
    process.cwd(),
    "node_modules",
    "lucide-react",
    "dist",
    "esm",
    "lucide-react.js",
  );
  if (!existsSync(entryPath)) return map;
  const content = readFileSync(entryPath, "utf8");
  const exportRe = /export\s*\{([^}]+)\}\s*from\s*['"]\.\/icons\/([^'"]+\.js)['"]\s*;?/g;
  for (const m of content.matchAll(exportRe)) {
    const iconFile = m[2];
    for (const part of m[1].split(",")) {
      const asMatch = /default\s+as\s+([A-Za-z_$][\w$]*)/.exec(part);
      if (asMatch) {
        map.set(asMatch[1], `${ICON_DIR}/${iconFile}`);
      }
    }
  }
  return map;
}

type Specifier = { imported: string; local: string; typeOnly: boolean };

function parseSpecifiers(body: string): Specifier[] | null {
  const specs: Specifier[] = [];
  for (const rawPart of body.split(",")) {
    const part = rawPart.trim();
    if (!part) continue;
    const typeOnly = /^type\s+/.test(part);
    const rest = part.replace(/^type\s+/, "");
    const m = /^([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/.exec(rest);
    if (!m) return null; // anything unexpected: leave the statement untouched
    specs.push({ imported: m[1], local: m[2] ?? m[1], typeOnly });
  }
  return specs;
}

export function lucideIconSplit(): Plugin {
  const iconRoot = path.join(process.cwd(), "node_modules", ICON_DIR);
  const symbolMap = loadSymbolIconMap();
  const resolvable = new Map<string, boolean>();

  const resolveDeepPath = (symbol: string): string | null => {
    const mapped = symbolMap.get(symbol);
    if (mapped) return mapped;
    const kebab = toKebab(symbol);
    let ok = resolvable.get(kebab);
    if (ok === undefined) {
      ok = existsSync(path.join(iconRoot, `${kebab}.js`));
      resolvable.set(kebab, ok);
    }
    return ok ? `${ICON_DIR}/${kebab}.js` : null;
  };

  return {
    name: "elenorm:lucide-icon-split",
    apply: "build",
    enforce: "pre",
    transform(code, id) {
      if (!/\.[jt]sx?$/.test(id) || id.includes("node_modules")) return null;
      if (!code.includes("lucide-react")) return null;

      let changed = false;
      const out = code.replace(
        /import\s+(type\s+)?\{([^}]*)\}\s+from\s+["']lucide-react["'];?/g,
        (full, typeKeyword: string | undefined, body: string) => {
          if (typeKeyword) return full; // `import type { ... }` is erased anyway
          const specs = parseSpecifiers(body);
          if (!specs) return full;

          const deep: string[] = [];
          const keep: Specifier[] = [];
          for (const spec of specs) {
            if (spec.typeOnly) {
              keep.push(spec);
              continue;
            }
            const deepPath = resolveDeepPath(spec.imported);
            if (!deepPath) {
              keep.push(spec);
              continue;
            }
            deep.push(`import ${spec.local} from "${deepPath}";`);
          }
          if (deep.length === 0) return full;

          changed = true;
          const lines = [...deep];
          if (keep.length > 0) {
            const allTypes = keep.every((s) => s.typeOnly);
            const list = keep
              .map((s) => {
                const alias = s.local !== s.imported ? `${s.imported} as ${s.local}` : s.imported;
                return !allTypes && s.typeOnly ? `type ${alias}` : alias;
              })
              .join(", ");
            lines.push(`import ${allTypes ? "type " : ""}{ ${list} } from "lucide-react";`);
          }
          return lines.join("\n");
        },
      );

      return changed ? { code: out, map: null } : null;
    },
  };
}
