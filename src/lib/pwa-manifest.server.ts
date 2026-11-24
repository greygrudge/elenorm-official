/**
 * Shared manifest builder used by both /manifest.webmanifest and the
 * legacy /api/public/manifest/webmanifest preview route. Single source
 * of truth for the runtime manifest served to browsers.
 */

const FALLBACK_ICONS = [
  { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
  { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
  { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
  { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
];

function hashString(input: string): string {
  let h = 5381;
  for (let i = 0; i < input.length; i++) h = ((h << 5) + h + input.charCodeAt(i)) | 0;
  return (h >>> 0).toString(16);
}

function withVersion(url: string, v: string): string {
  if (!url) return url;
  if (url.startsWith("data:")) return url;
  const sep = url.includes("?") ? "&" : "?";
  return `${url}${sep}v=${v}`;
}

export async function buildManifestResponse(request: Request): Promise<Response> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const [{ data: settings }, { data: shortcuts }, { data: screenshots }] = await Promise.all([
    supabaseAdmin
      .from("pwa_settings" as any)
      .select("*")
      .eq("id", "singleton")
      .maybeSingle(),
    supabaseAdmin
      .from("pwa_shortcuts" as any)
      .select("*")
      .eq("enabled", true)
      .order("sort_order", { ascending: true }),
    supabaseAdmin
      .from("pwa_screenshots" as any)
      .select("*")
      .eq("enabled", true)
      .order("sort_order", { ascending: true }),
  ]);

  const s = (settings ?? {}) as any;
  const publishedAt = s.last_published_at ?? s.updated_at ?? new Date().toISOString();
  const v = hashString(publishedAt);

  const icons: any[] = [];
  if (s.icon_192_url)
    icons.push({
      src: withVersion(s.icon_192_url, v),
      sizes: "192x192",
      type: "image/png",
      purpose: "any",
    });
  if (s.icon_512_url)
    icons.push({
      src: withVersion(s.icon_512_url, v),
      sizes: "512x512",
      type: "image/png",
      purpose: "any",
    });
  if (s.icon_maskable_url)
    icons.push({
      src: withVersion(s.icon_maskable_url, v),
      sizes: "512x512",
      type: "image/png",
      purpose: "maskable",
    });
  if (s.apple_touch_url)
    icons.push({ src: withVersion(s.apple_touch_url, v), sizes: "180x180", type: "image/png" });
  if (icons.length === 0) icons.push(...FALLBACK_ICONS);

  const manifest: Record<string, any> = {
    name: s.app_name ?? "ELENORM",
    short_name: s.short_name ?? "ELENORM",
    description: s.description ?? "",
    lang: s.lang ?? "en",
    start_url: s.start_url ?? "/",
    scope: s.scope ?? "/",
    display: s.display ?? "standalone",
    orientation: s.orientation ?? "portrait",
    background_color: s.background_color ?? "#ffffff",
    theme_color: s.theme_color ?? "#000000",
    categories: s.category ? [s.category] : undefined,
    icons,
  };

  const shortcutList = (shortcuts ?? []) as any[];
  if (shortcutList.length > 0) {
    manifest.shortcuts = shortcutList.map((sc) => ({
      name: sc.label,
      short_name: sc.short_label || sc.label,
      description: sc.description || undefined,
      url: sc.url,
      icons: sc.icon_url
        ? [{ src: withVersion(sc.icon_url, v), sizes: "192x192", type: "image/png" }]
        : undefined,
    }));
  }

  const screenshotList = (screenshots ?? []) as any[];
  if (screenshotList.length > 0) {
    manifest.screenshots = screenshotList.map((sh) => ({
      src: withVersion(sh.url, v),
      sizes: sh.width && sh.height ? `${sh.width}x${sh.height}` : undefined,
      form_factor: sh.form_factor === "desktop" || sh.form_factor === "wide" ? "wide" : "narrow",
      label: sh.label || undefined,
    }));
  }

  if (s.file_handlers) manifest.file_handlers = s.file_handlers;
  if (s.share_target) manifest.share_target = s.share_target;
  if (s.protocol_handlers) manifest.protocol_handlers = s.protocol_handlers;

  const body = JSON.stringify(manifest, null, 2);
  const etag = `"${hashString(body)}"`;
  const lastModified = new Date(publishedAt).toUTCString();

  const inm = request.headers.get("if-none-match");
  if (inm && inm === etag) {
    return new Response(null, {
      status: 304,
      headers: {
        etag,
        "last-modified": lastModified,
        "cache-control": "public, max-age=60, must-revalidate",
      },
    });
  }

  return new Response(body, {
    status: 200,
    headers: {
      "content-type": "application/manifest+json; charset=utf-8",
      "cache-control": "public, max-age=60, must-revalidate",
      etag,
      "last-modified": lastModified,
    },
  });
}
