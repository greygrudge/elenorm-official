/**
 * Web App Manifest for the dedicated ELENORM Admin Portal —
 * served at /admin-manifest.webmanifest.
 *
 * Independent from the storefront manifest (/manifest.webmanifest): its own
 * name, icons, splash colours, scope (/admin) and start_url (/admin/login) so
 * administrators can install the admin console as a standalone app while the
 * storefront PWA keeps working on its own.
 */
import { createFileRoute } from "@tanstack/react-router";

const manifest = {
  id: "/admin",
  name: "ELENORM Admin",
  short_name: "EN Admin",
  description: "ELENORM administration console — orders, products, customers and platform tools.",
  lang: "en",
  dir: "ltr",
  start_url: "/admin/login",
  scope: "/admin",
  display: "standalone",
  display_override: ["standalone", "minimal-ui"],
  launch_handler: { client_mode: "navigate-existing" },

  orientation: "any",
  background_color: "#000000",
  theme_color: "#000000",
  categories: ["business", "productivity"],
  prefer_related_applications: false,
  icons: [
    { src: "/admin-icon.svg", type: "image/svg+xml", sizes: "any", purpose: "any" },
    { src: "/admin-icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
    { src: "/admin-icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    {
      src: "/admin-icon-maskable-192.png",
      sizes: "192x192",
      type: "image/png",
      purpose: "maskable",
    },
    {
      src: "/admin-icon-maskable-512.png",
      sizes: "512x512",
      type: "image/png",
      purpose: "maskable",
    },
    { src: "/admin-apple-touch.png", sizes: "180x180", type: "image/png" },
  ],
  shortcuts: [
    {
      name: "Orders",
      url: "/admin/orders",
      icons: [{ src: "/admin-icon-192.png", sizes: "192x192" }],
    },
    {
      name: "Products",
      url: "/admin/products",
      icons: [{ src: "/admin-icon-192.png", sizes: "192x192" }],
    },
    { name: "Dashboard", url: "/admin", icons: [{ src: "/admin-icon-192.png", sizes: "192x192" }] },
  ],
};

export const Route = createFileRoute("/admin-manifest.webmanifest")({
  server: {
    handlers: {
      GET: async () =>
        new Response(JSON.stringify(manifest, null, 2), {
          headers: {
            "content-type": "application/manifest+json; charset=utf-8",
            "cache-control": "public, max-age=300, must-revalidate",
          },
        }),
    },
  },
});
