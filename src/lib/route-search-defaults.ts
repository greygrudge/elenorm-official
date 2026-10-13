/**
 * Default search-param objects for typed navigation (used with <Link search={...} />).
 *
 * Shared TypeScript module.
 */


export const DEFAULT_SEARCH_PAGE_SEARCH = {
  q: "" as string,
  type: "all" as "all" | "products" | "categories",
  page: 1 as number,
};
