/**
 * Input sanitization & anti-XSS protection library.
 *
 * Strips script tags, HTML markup, executable protocols, and dangerous attributes
 * from user input before persistence.
 */

/** Strips all HTML tags and control sequences, returning clean plain text. */
export function sanitizePlainText(input: unknown): string {
  if (typeof input !== "string") return "";
  let clean = input.trim();
  // Strip control characters except newline and tab
  // eslint-disable-next-line no-control-regex
  clean = clean.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "");
  // Strip script and style tags completely including their inner text
  clean = clean.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "");
  clean = clean.replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, "");
  // Repeatedly strip HTML tags to defeat nested/obfuscated vectors (e.g. <scr<script>ipt>)
  let prev = "";
  while (prev !== clean) {
    prev = clean;
    clean = clean.replace(/<[^>]*>?/gm, "");
  }
  // Strip javascript:, data:text/html, vbscript: schemes
  clean = clean.replace(/\b(javascript|vbscript|data):/gi, "");
  // Escape unescaped angle brackets and quotes
  clean = clean
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;");
  return clean.trim();
}

/** Soft sanitization: strips executable script tags and handlers, keeping human punctuation intact. */
export function stripHtmlTags(input: unknown): string {
  if (typeof input !== "string") return "";
  let clean = input.trim();
  // Strip null bytes
  clean = clean.replace(/\0/g, "");
  // Strip script and style tags completely including their inner text
  clean = clean.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "");
  clean = clean.replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, "");
  // Strip complete tags
  let prev = "";
  while (prev !== clean) {
    prev = clean;
    clean = clean.replace(/<[^>]*>?/gm, "");
  }
  // Strip event handler patterns
  clean = clean.replace(/on\w+\s*=/gi, "");
  // Strip javascript: / data: URI tricks
  clean = clean.replace(/(?:javascript|vbscript|data\s*:\s*text\/html)\s*:/gi, "");
  return clean.trim();
}

const RICH_HTML_ALLOWED_TAGS = new Set([
  "a",
  "abbr",
  "b",
  "blockquote",
  "br",
  "caption",
  "cite",
  "code",
  "col",
  "colgroup",
  "dd",
  "del",
  "div",
  "dl",
  "dt",
  "em",
  "figcaption",
  "figure",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "i",
  "img",
  "ins",
  "kbd",
  "li",
  "mark",
  "ol",
  "p",
  "pre",
  "q",
  "s",
  "samp",
  "section",
  "small",
  "span",
  "strong",
  "sub",
  "sup",
  "table",
  "tbody",
  "td",
  "tfoot",
  "th",
  "thead",
  "tr",
  "u",
  "ul",
  "video",
  "source",
]);

const RICH_HTML_GLOBAL_ATTRS = new Set(["class", "id", "aria-hidden", "role"]);
const RICH_HTML_TAG_ATTRS: Record<string, Set<string>> = {
  a: new Set(["href", "title", "target", "rel"]),
  img: new Set(["src", "alt", "title", "width", "height", "loading"]),
  video: new Set(["src", "controls", "poster", "width", "height"]),
  source: new Set(["src", "type"]),
};

function isSafeRichUrl(value: string, allowRasterDataUrl = false): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("//")) return false;
  if (trimmed.startsWith("/") || trimmed.startsWith("#") || trimmed.startsWith("?")) return true;
  if (/^(https?|mailto|tel):/i.test(trimmed)) return true;
  if (allowRasterDataUrl && /^data:image\/(?:png|jpe?g|webp|gif|avif);base64,/i.test(trimmed)) {
    return true;
  }
  return false;
}

/**
 * Zero-dependency browser/SSR defense-in-depth sanitizer for CMS HTML already
 * scrubbed on the server by `sanitizeRichHtml` (`sanitize-html.server.ts`).
 */
export function sanitizeRichHtmlClient(html: string): string {
  if (typeof html !== "string" || !html) return "";
  if (typeof DOMParser !== "undefined") {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const scrub = (node: Node): void => {
      for (const child of Array.from(node.childNodes)) {
        if (child.nodeType === 8) {
          node.removeChild(child);
          continue;
        }
        if (child.nodeType !== 1) continue;
        const el = child as Element;
        const tag = el.tagName.toLowerCase();
        if (!RICH_HTML_ALLOWED_TAGS.has(tag)) {
          if (
            tag === "script" ||
            tag === "style" ||
            tag === "iframe" ||
            tag === "object" ||
            tag === "embed" ||
            tag === "svg" ||
            tag === "math"
          ) {
            node.removeChild(el);
            continue;
          }
          scrub(el);
          while (el.firstChild) {
            node.insertBefore(el.firstChild, el);
          }
          node.removeChild(el);
          continue;
        }
        const tagAllowed = RICH_HTML_TAG_ATTRS[tag];
        for (const attr of Array.from(el.attributes)) {
          const name = attr.name.toLowerCase();
          if (!RICH_HTML_GLOBAL_ATTRS.has(name) && !tagAllowed?.has(name)) {
            el.removeAttribute(attr.name);
            continue;
          }
          if (
            (name === "href" || name === "src" || name === "poster") &&
            !isSafeRichUrl(attr.value, tag === "img" && name === "src")
          ) {
            el.removeAttribute(attr.name);
          }
        }
        if (tag === "a" && el.hasAttribute("href")) {
          el.setAttribute("rel", "noopener noreferrer");
        }
        scrub(el);
      }
    };
    scrub(doc.body);
    return doc.body.innerHTML;
  }

  return html
    .replace(/\0/g, "")
    .replace(/<(script|style|iframe|object|embed|svg|math)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(?:javascript|vbscript|data\s*:\s*text\/html)\s*:/gi, "");
}
