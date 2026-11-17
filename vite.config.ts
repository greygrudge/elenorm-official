import path from "node:path";
import { defineConfig } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsConfigPaths from "vite-tsconfig-paths";
import { nitro } from "nitro/vite";
import { lucideIconSplit } from "./vite/lucide-icon-split";
import { visualizer } from "rollup-plugin-visualizer";

// NITRO_PRESET override — lets Docker/VPS builds emit a Node-runtime server
// entry (`NITRO_PRESET=node-server bun run build`) without disturbing the
// default Cloudflare Workers build used by Vercel/Netlify/CF deploys.
const nitroPreset = process.env.NITRO_PRESET;

export default defineConfig(({ command }) => ({
  plugins: [
    lucideIconSplit(),
    tanstackStart({
      server: { entry: "server" },
    }),
    nitroPreset || command === "build"
      ? nitro({ preset: nitroPreset || "cloudflare-module" })
      : undefined,
    viteReact(),
    tailwindcss(),
    tsConfigPaths({ projects: ["./tsconfig.json"] }),
    process.env.ANALYZE === "true"
      ? visualizer({
          filename: "dist/bundle-analysis.html",
          open: false,
          gzipSize: true,
          brotliSize: true,
        })
      : undefined,
  ].filter(Boolean),
}));
