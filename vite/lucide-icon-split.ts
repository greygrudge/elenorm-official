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
import { existsSync } from "node:fs";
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
  const resolvable = new Map<string, boolean>();

  const hasIcon = (kebab: string) => {
    const cached = resolvable.get(kebab);
    if (cached !== undefined) return cached;
    const ok = existsSync(path.join(iconRoot, `${kebab}.js`));
    resolvable.set(kebab, ok);
    return ok;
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
          const keep: string[] = [];
          for (const spec of specs) {
            const kebab = toKebab(spec.imported);
            if (spec.typeOnly || !hasIcon(kebab)) {
              keep.push(spec.typeOnly ? `type ${spec.imported}` : spec.imported);
              continue;
            }
            deep.push(`import ${spec.local} from "${ICON_DIR}/${kebab}.js";`);
          }
          if (deep.length === 0) return full;

          changed = true;
          const lines = [...deep];
          if (keep.length > 0) lines.push(`import { ${keep.join(", ")} } from "lucide-react";`);
          return lines.join("\n");
        },
      );

      return changed ? { code: out, map: null } : null;
    },
  };
}
