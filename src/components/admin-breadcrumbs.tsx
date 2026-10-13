/**
 * Admin breadcrumb trail derived from the current pathname. Presentation-only.
 */
import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";

function humanize(seg: string) {
  return seg
    .replace(/-/g, " ")
    .replace(/\b\w/g, (m) => m.toUpperCase());
}

export function AdminBreadcrumbs({ pathname }: { pathname: string }) {
  const segs = pathname.split("/").filter(Boolean); // ["admin", ...]
  if (segs.length <= 1) return null;
  const crumbs: { label: string; href: string }[] = [];
  let acc = "";
  for (const s of segs) {
    acc += "/" + s;
    // skip UUIDs / numeric ids in breadcrumb labels
    const isId = /^[0-9a-f]{8}-|^\d+$/i.test(s);
    crumbs.push({ label: isId ? "Detail" : humanize(s), href: acc });
  }
  return (
    <nav
      aria-label="Breadcrumb"
      className="hidden items-center gap-1.5 text-[10px] uppercase tracking-[0.18em] text-muted-foreground md:flex"
    >
      {crumbs.map((c, i) => {
        const last = i === crumbs.length - 1;
        return (
          <span key={c.href} className="flex items-center gap-1.5">
            {i > 0 && <ChevronRight size={11} className="opacity-50" aria-hidden />}
            {last ? (
              <span className="text-foreground">{c.label}</span>
            ) : (
              <Link to={c.href as any} className="hover:text-foreground">
                {c.label}
              </Link>
            )}
          </span>
        );
      })}
    </nav>
  );
}
