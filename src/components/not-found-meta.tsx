/**
 * Marks the current document as a 404 for crawlers and browser UI.
 *
 * TanStack's notFoundComponent renders inside an already-resolved route, so it
 * cannot contribute a `head()`. This applies the two things that actually
 * matter on a missing page — a "not found" document title and a `noindex`
 * robots directive — and restores the previous values on unmount so a
 * client-side navigation away from the 404 screen leaves no residue.
 */
import { useEffect } from "react";

const ROBOTS_ID = "elenorm-notfound-robots";

export function NotFoundMeta({ title = "Page not found — ELENORM" }: { title?: string }) {
  useEffect(() => {
    if (typeof document === "undefined") return;

    const previousTitle = document.title;
    document.title = title;

    let meta = document.getElementById(ROBOTS_ID) as HTMLMetaElement | null;
    let created = false;
    if (!meta) {
      meta = document.createElement("meta");
      meta.id = ROBOTS_ID;
      meta.name = "robots";
      meta.content = "noindex, follow";
      document.head.appendChild(meta);
      created = true;
    }

    return () => {
      document.title = previousTitle;
      if (created && meta?.parentNode) meta.parentNode.removeChild(meta);
    };
  }, [title]);

  return null;
}
