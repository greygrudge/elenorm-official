/**
 * Browser-side authenticity signal collection.
 *
 * Collects a stable set of non-invasive device characteristics, derives a
 * SHA-256 fingerprint from the stable subset, caches it in localStorage and
 * reports it to /api/public/security/device-signal.
 *
 * Privacy: no tracking pixels, no third-party calls, no precise location.
 * Everything collected here is already exposed to any script on the page and
 * is used solely for order-authenticity review by staff (flag-only — it never
 * blocks a customer).
 *
 * Shared TypeScript module — safe to import from client components. All calls
 * no-op during SSR.
 */

export type DeviceSignals = {
  fingerprint: string;
  screen: string | null;
  viewport: string | null;
  color_depth: number | null;
  pixel_ratio: number | null;
  platform: string | null;
  languages: string | null;
  hardware_concurrency: number | null;
  device_memory: number | null;
  touch_points: number | null;
  timezone: string | null;
  timezone_offset: number | null;
  cookies_enabled: boolean | null;
  do_not_track: boolean | null;
  webdriver: boolean | null;
  storage_available: boolean | null;
  gpu_vendor: string | null;
  gpu_renderer: string | null;
  canvas_hash: string | null;
  audio_hash: string | null;
  fonts_hash: string | null;
  session_id: string | null;
};

const FP_KEY = "elenorm:device-fp";
const SESSION_KEY = "elenorm:session-id";
const REPORT_KEY = "elenorm:device-reported";
/** Re-report at most once per hour per browser. */
const REPORT_TTL_MS = 3600_000;

function isBrowser(): boolean {
  return typeof window !== "undefined" && typeof document !== "undefined";
}

async function sha256(input: string): Promise<string> {
  try {
    const buf = new TextEncoder().encode(input);
    const digest = await crypto.subtle.digest("SHA-256", buf);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  } catch {
    // Non-secure context / very old browser: cheap non-crypto fallback so the
    // signal is still groupable (never used for auth decisions).
    let h = 2166136261;
    for (let i = 0; i < input.length; i++) {
      h ^= input.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return `fnv${(h >>> 0).toString(16)}`;
  }
}

function gpuInfo(): { vendor: string | null; renderer: string | null } {
  try {
    const canvas = document.createElement("canvas");
    const gl = (canvas.getContext("webgl") ??
      canvas.getContext("experimental-webgl")) as WebGLRenderingContext | null;
    if (!gl) return { vendor: null, renderer: null };
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    if (!ext) {
      return {
        vendor: String(gl.getParameter(gl.VENDOR) ?? "") || null,
        renderer: String(gl.getParameter(gl.RENDERER) ?? "") || null,
      };
    }
    return {
      vendor: String(gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) ?? "") || null,
      renderer: String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? "") || null,
    };
  } catch {
    return { vendor: null, renderer: null };
  }
}

async function canvasHash(): Promise<string | null> {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 200;
    canvas.height = 40;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.textBaseline = "top";
    ctx.font = "16px 'Poppins', Arial";
    ctx.fillStyle = "#111";
    ctx.fillRect(0, 0, 200, 40);
    ctx.fillStyle = "#eee";
    ctx.fillText("ELENORM authenticity 0123", 2, 4);
    return (await sha256(canvas.toDataURL())).slice(0, 32);
  } catch {
    return null;
  }
}

async function audioHash(): Promise<string | null> {
  try {
    const AC: typeof OfflineAudioContext | undefined =
      (window as any).OfflineAudioContext ?? (window as any).webkitOfflineAudioContext;
    if (!AC) return null;
    const ctx = new AC(1, 4096, 44100);
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.value = 10000;
    const comp = ctx.createDynamicsCompressor();
    osc.connect(comp);
    comp.connect(ctx.destination);
    osc.start(0);
    const buffer = await ctx.startRendering();
    const data = buffer.getChannelData(0);
    let sum = 0;
    for (let i = 0; i < data.length; i++) sum += Math.abs(data[i]);
    return (await sha256(sum.toFixed(8))).slice(0, 32);
  } catch {
    return null;
  }
}

const FONT_PROBE = [
  "Poppins",
  "Arial",
  "Helvetica",
  "Times New Roman",
  "Courier New",
  "Georgia",
  "Segoe UI",
  "Roboto",
  "SF Pro Text",
  "Noto Sans Bengali",
  "Kalpurush",
  "SolaimanLipi",
];

async function fontsHash(): Promise<string | null> {
  try {
    const available = FONT_PROBE.filter((f) => {
      try {
        return document.fonts?.check?.(`12px "${f}"`) ?? false;
      } catch {
        return false;
      }
    });
    if (!available.length) return null;
    return (await sha256(available.join("|"))).slice(0, 32);
  } catch {
    return null;
  }
}

function storageAvailable(): boolean {
  try {
    const k = "__elenorm_probe__";
    localStorage.setItem(k, "1");
    localStorage.removeItem(k);
    return true;
  } catch {
    return false;
  }
}

/** Stable per-tab-session id, reused by the audit page-view beacon. */
export function getSessionId(): string | null {
  if (!isBrowser()) return null;
  try {
    const existing = sessionStorage.getItem(SESSION_KEY);
    if (existing) return existing;
    const id: string =
      (crypto as any)?.randomUUID?.() ??
      `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
    sessionStorage.setItem(SESSION_KEY, id);
    return id;

  } catch {
    return null;
  }
}

let cached: Promise<DeviceSignals | null> | null = null;

/** Collect the full signal set. Cached for the lifetime of the page. */
export function collectDeviceSignals(): Promise<DeviceSignals | null> {
  if (!isBrowser()) return Promise.resolve(null);
  if (cached) return cached;
  cached = (async (): Promise<DeviceSignals | null> => {
    try {
      const nav = navigator as any;
      const gpu = gpuInfo();
      const [canvas_hash, audio_hash, fonts_hash] = await Promise.all([
        canvasHash(),
        audioHash(),
        fontsHash(),
      ]);
      const screenStr = `${screen.width}x${screen.height}`;
      const languages = Array.isArray(nav.languages)
        ? nav.languages.slice(0, 6).join(",")
        : (nav.language ?? null);
      const timezone = (() => {
        try {
          return Intl.DateTimeFormat().resolvedOptions().timeZone ?? null;
        } catch {
          return null;
        }
      })();

      // Stable subset only — viewport/DPR change with zoom & rotation.
      const stable = [
        screenStr,
        screen.colorDepth,
        nav.platform ?? "",
        languages ?? "",
        nav.hardwareConcurrency ?? "",
        nav.deviceMemory ?? "",
        nav.maxTouchPoints ?? "",
        timezone ?? "",
        gpu.vendor ?? "",
        gpu.renderer ?? "",
        canvas_hash ?? "",
        audio_hash ?? "",
        fonts_hash ?? "",
      ].join("~");

      let fingerprint = await sha256(stable);
      try {
        const stored = localStorage.getItem(FP_KEY);
        if (stored && stored.length >= 16) fingerprint = stored;
        else localStorage.setItem(FP_KEY, fingerprint);
      } catch {
        /* storage disabled — derived fingerprint still works */
      }

      return {
        fingerprint,
        screen: screenStr,
        viewport: `${window.innerWidth}x${window.innerHeight}`,
        color_depth: Number(screen.colorDepth ?? 0) || null,
        pixel_ratio: Number(window.devicePixelRatio ?? 0) || null,
        platform: nav.platform ?? null,
        languages: languages ?? null,
        hardware_concurrency: Number(nav.hardwareConcurrency ?? 0) || null,
        device_memory: Number(nav.deviceMemory ?? 0) || null,
        touch_points: Number(nav.maxTouchPoints ?? 0) || 0,
        timezone,
        timezone_offset: new Date().getTimezoneOffset(),
        cookies_enabled: Boolean(nav.cookieEnabled),
        do_not_track: nav.doNotTrack === "1" || nav.doNotTrack === "yes",
        webdriver: Boolean(nav.webdriver),
        storage_available: storageAvailable(),
        gpu_vendor: gpu.vendor,
        gpu_renderer: gpu.renderer,
        canvas_hash,
        audio_hash,
        fonts_hash,
        session_id: getSessionId(),
      };
    } catch {
      return null;
    }
  })();
  return cached;
}

/** Fingerprint only (used to stamp an order). */
export async function getDeviceFingerprint(): Promise<string | null> {
  const s = await collectDeviceSignals();
  return s?.fingerprint ?? null;
}

/**
 * Report signals to the server. Throttled to once per hour per browser and
 * fully fire-and-forget: any failure is swallowed.
 */
export async function reportDeviceSignals(force = false): Promise<void> {
  if (!isBrowser()) return;
  try {
    if (!force) {
      const last = Number(localStorage.getItem(REPORT_KEY) ?? "0");
      if (Date.now() - last < REPORT_TTL_MS) return;
    }
  } catch {
    /* continue */
  }
  const signals = await collectDeviceSignals();
  if (!signals) return;
  try {
    localStorage.setItem(REPORT_KEY, String(Date.now()));
  } catch {
    /* ignore */
  }
  try {
    await fetch("/api/public/security/device-signal", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(signals),
      keepalive: true,
    });
  } catch {
    /* telemetry must never surface to the customer */
  }
}
