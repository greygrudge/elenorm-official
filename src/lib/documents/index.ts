/**
 * Document engine public surface.
 *
 * Import from `@/lib/documents` rather than the individual modules so the
 * engine internals can be reorganised without touching call sites.
 *
 * Shared TypeScript module.
 */
export * from "./types";
export * from "./paper";
export * from "./numbering";
export * from "./defaults";
export * from "./model";
export * from "./codes";
export * from "./pagination";
export * from "./pdf";

