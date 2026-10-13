/**
 * Deterministic pagination for printed documents.
 *
 * Browsers can break a long table across pages on their own, but they cannot
 * repeat the document identity block, keep the totals/footer intact, or emit
 * "Page 2 of 3" — all of which are required on a commercial invoice. So the
 * engine paginates line items itself: it measures the physical page, subtracts
 * the fixed blocks that appear on each page, and chunks the line items into
 * page-sized groups. Every group is then rendered as its own physical sheet.
 *
 * All maths is in millimetres (print is physical) and completely pure, so the
 * same result is produced during SSR, on screen and in a print/PDF job.
 *
 * Shared TypeScript module.
 */
import type { PaperSpec } from "./paper";
import type { DocumentLine } from "./types";

/** Fixed block heights, in mm, measured from the rendered templates. */
const BLOCK_MM = {
  /** Identity header (logo + document number). */
  header: 24,
  /** Buyer / ship-to / meta grid — first page only. */
  parties: 28,
  /** Items table head row. */
  tableHead: 7,
  /** "Continued from page N" strip on follow-up pages. */
  continued: 6,
  /** Page counter strip at the bottom of every page. */
  pageBar: 7,
  /** Totals + payment + codes + signature — last page only. */
  tail: 52,
  /** Footer text block — last page only. */
  footer: 18,
} as const;

export type PaginationInput = {
  lines: DocumentLine[];
  paper: PaperSpec;
  /** Line-item thumbnails make rows much taller. */
  itemImages?: boolean;
  /** Packing slips have no totals block, so their tail is smaller. */
  hasTail?: boolean;
  /** Footer text renders on the final page only. */
  hasFooter?: boolean;
  /** Compact (roll / label) layouts are single-flow and never paginated. */
  compact?: boolean;
  /**
   * Effective body font size in points. The theme can override the paper's
   * default, which changes both row heights and the fixed block heights.
   */
  basePt?: number;
};


export type DocumentPage = {
  /** 1-based page number. */
  page: number;
  lines: DocumentLine[];
  first: boolean;
  last: boolean;
};

export type PaginationResult = {
  pages: DocumentPage[];
  /** Total page count (>= 1). */
  total: number;
  /** True when the document needed more than one sheet. */
  paginated: boolean;
};

/** Height of one printed text line, in mm, at the effective base size. */
function textLineMm(basePt: number): number {
  // pt → mm is 25.4/72; the sheet renders at line-height 1.45.
  return basePt * 0.3528 * 1.45;
}

/**
 * Characters that fit on one line of the description column.
 *
 * The fixed columns (#, SKU, qty, unit, amount) take a known width, so the
 * description column is whatever is left. Average glyph advance for the print
 * stacks is ≈0.5em.
 */
function descCharsPerLine(paper: PaperSpec, basePt: number, itemImages: boolean): number {
  const fixed = 8 + 26 + 12 + 22 + 24 + (itemImages ? 16 : 0);
  const desc = Math.max(30, paper.width_mm - paper.margin_mm.left - paper.margin_mm.right - fixed);
  const emMm = basePt * 0.3528;
  return Math.max(12, Math.floor(desc / (emMm * 0.5)));
}

/**
 * Estimated printed height of one item row.
 *
 * The template clamps titles to two lines and the variant line to one, so the
 * worst case is three text lines plus vertical padding. Short titles are
 * measured against the description width; anything close to the limit is
 * budgeted at the clamp so a wrapped row can never spill past the sheet.
 */
function rowHeightMm(
  line: DocumentLine,
  basePt: number,
  itemImages: boolean,
  cpl: number,
): number {
  const text = textLineMm(basePt);
  // 0.75 of the nominal column width: table columns share space, so the real
  // description column is narrower than the arithmetic leftover.
  const safeCpl = Math.max(8, Math.floor(cpl * 0.6));
  const titleLines = Math.min(2, Math.max(1, Math.ceil((line.title || "").length / safeCpl)));
  const rows = titleLines + (line.variant ? 1 : 0);
  const height = rows * text + 3.6;
  return itemImages ? Math.max(height, 17) : Math.max(5.5, height);
}


/**
 * Split line items into printable pages.
 *
 * Continuous rolls, narrow/compact layouts and empty documents always return a
 * single page so existing single-sheet behaviour is untouched.
 */
export function paginateDocument(input: PaginationInput): PaginationResult {
  const { lines, paper } = input;
  const single = (): PaginationResult => ({
    pages: [{ page: 1, lines, first: true, last: true }],
    total: 1,
    paginated: false,
  });

  if (input.compact || paper.continuous || paper.narrow || lines.length === 0) return single();

  const basePt = input.basePt && input.basePt > 0 ? input.basePt : paper.base_pt;
  // Fixed blocks are typeset at the same base size, so they scale with it.
  const scale = basePt / paper.base_pt;
  const images = Boolean(input.itemImages);
  const cpl = descCharsPerLine(paper, basePt, images);
  const heights = lines.map((l) => rowHeightMm(l, basePt, images, cpl));

  // Safety margin: estimates are per-row averages, so leave slack rather than
  // risk one row spilling past the physical sheet.
  const SAFETY_MM = 24 * scale;
  const usable =
    paper.height_mm -
    paper.margin_mm.top -
    paper.margin_mm.bottom -
    BLOCK_MM.pageBar * scale -
    SAFETY_MM;
  const tail =
    ((input.hasTail === false ? 0 : BLOCK_MM.tail) + (input.hasFooter ? BLOCK_MM.footer : 0)) *
    scale;

  const firstOverhead = (BLOCK_MM.header + BLOCK_MM.parties + BLOCK_MM.tableHead) * scale;
  const contOverhead = (BLOCK_MM.header + BLOCK_MM.continued + BLOCK_MM.tableHead) * scale;



  const total = heights.reduce((a, b) => a + b, 0);
  if (total <= usable - firstOverhead - tail) return single();

  const pages: DocumentPage[] = [];
  let i = 0;
  while (i < lines.length) {
    const first = pages.length === 0;
    const overhead = first ? firstOverhead : contOverhead;
    // Does everything that is left fit on this page together with the tail?
    let rest = 0;
    for (let k = i; k < lines.length; k += 1) rest += heights[k];
    const closes = rest <= usable - overhead - tail;
    const budget = usable - overhead - (closes ? tail : 0);

    let used = 0;
    let take = 0;
    while (i + take < lines.length && used + heights[i + take] <= budget) {
      used += heights[i + take];
      take += 1;
    }
    // Always advance, even if a pathological row is taller than the budget.
    if (take === 0) take = 1;

    const isLast = i + take >= lines.length && closes;
    pages.push({
      page: pages.length + 1,
      lines: lines.slice(i, i + take),
      first,
      last: isLast,
    });
    i += take;
    // Defensive: never loop forever on pathological paper specs.
    if (pages.length > 200) break;
  }

  // The tail must always live on a real final page.
  if (!pages[pages.length - 1].last) {
    pages.push({ page: pages.length + 1, lines: [], first: false, last: true });
    pages[pages.length - 2].last = false;
  }

  return { pages, total: pages.length, paginated: pages.length > 1 };
}

