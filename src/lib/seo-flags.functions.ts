/**
 * SEO feature-flag reader for route loaders.
 *
 * `structured_data_jsonld` is an SEO kill-switch: when an admin turns it off,
 * every route stops emitting JSON-LD. The flag must be resolved server-side so
 * the SSR/prerendered HTML matches, hence a server function rather than the
 * client hook.
 */
import { createServerFn } from "@tanstack/react-start";

export type SeoFlags = { structuredData: boolean };

export const getSeoFlags = createServerFn({ method: "GET" }).handler(
  async (): Promise<SeoFlags> => {
    const { isFlagOn } = await import("./feature-flags.server");
    return { structuredData: await isFlagOn("structured_data_jsonld") };
  },
);
