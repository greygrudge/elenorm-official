/**
 * Server-only HTML sanitization for editor-controlled rich content (CMS blocks).
 *
 * Uses `sanitize-html` strictly inside `.server.ts` / server functions so
 * `sanitize-html`, `htmlparser2`, and `postcss` are never bundled into client
 * storefront assets.
 */
import sanitize from "sanitize-html";

const OPTIONS: sanitize.IOptions = {
  allowedTags: [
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
  ],
  allowedAttributes: {
    a: ["href", "title", "target", "rel"],
    img: ["src", "alt", "title", "width", "height", "loading"],
    video: ["src", "controls", "poster", "width", "height"],
    source: ["src", "type"],
    "*": ["class", "id", "aria-hidden", "role"],
  },
  allowedSchemes: ["https", "http", "mailto", "tel"],
  allowedSchemesByTag: { img: ["https", "http", "data"] },
  allowProtocolRelative: false,
  transformTags: {
    a: sanitize.simpleTransform("a", { rel: "noopener noreferrer" }),
  },
};

export function sanitizeRichHtml(html: string): string {
  return sanitize(html, OPTIONS);
}

const EMAIL_OPTIONS: sanitize.IOptions = {
  ...OPTIONS,
  allowedTags: [...(OPTIONS.allowedTags as string[]), "center"],
  allowedAttributes: {
    ...OPTIONS.allowedAttributes,
    "*": [
      "class",
      "id",
      "aria-hidden",
      "role",
      "style",
      "align",
      "valign",
      "bgcolor",
      "border",
      "cellpadding",
      "cellspacing",
      "width",
      "height",
    ],
  },
};

export function sanitizeEmailHtml(html: string): string {
  return sanitize(html, EMAIL_OPTIONS);
}
