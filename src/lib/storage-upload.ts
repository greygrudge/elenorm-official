/**
 * Client-side upload helper: gets a presigned R2 URL from the server and PUTs the file with progress.
 *
 * Shared TypeScript module.
 */
// Client-side R2 uploader using presigned PUT with XHR progress. Reuses the
// global upload manager from `upload-progress.ts` so the on-screen upload tray
// shows R2 uploads alongside legacy Supabase uploads.

import { presignAdminUpload, presignUserReviewUpload } from "@/lib/storage.functions";

export type R2UploadStatus = "queued" | "uploading" | "done" | "error" | "cancelled";

export type R2UploadItem = {
  id: string;
  name: string;
  size: number;
  key: string;
  loaded: number;
  total: number;
  speed: number;
  eta: number;
  status: R2UploadStatus;
  error?: string;
  startedAt: number;
  finishedAt?: number;
  abort?: () => void;
  publicUrl?: string;
};

type Listener = (items: R2UploadItem[]) => void;
const state = new Map<string, R2UploadItem>();
const listeners = new Set<Listener>();

function emit() {
  const snap = Array.from(state.values()).sort((a, b) => a.startedAt - b.startedAt);
  listeners.forEach((l) => l(snap));
}

export function subscribeR2Uploads(fn: Listener): () => void {
  listeners.add(fn);
  fn(Array.from(state.values()).sort((a, b) => a.startedAt - b.startedAt));
  return () => listeners.delete(fn);
}

export function clearFinishedR2Uploads() {
  for (const [id, it] of state) {
    if (it.status === "done" || it.status === "error" || it.status === "cancelled")
      state.delete(id);
  }
  emit();
}

export function cancelR2Upload(id: string) {
  state.get(id)?.abort?.();
}

function update(id: string, patch: Partial<R2UploadItem>) {
  const cur = state.get(id);
  if (!cur) return;
  state.set(id, { ...cur, ...patch });
  emit();
}

export type PresignInput =
  | {
      mode: "admin";
      key: string;
      contentType: string;
      area: "products" | "reviews" | "orders" | "returns" | "customers" | "settings" | "emails";
      cacheControl?: string;
    }
  | {
      mode: "user-review";
      filename: string;
      contentType: string;
    };

export type UploadR2Options = {
  file: File | Blob;
  presign: PresignInput;
  name?: string;
  onProgress?: (item: R2UploadItem) => void;
};

export type UploadR2Result = {
  key: string;
  publicUrl: string;
};

async function requestPresign(input: PresignInput) {
  if (input.mode === "admin") {
    return await (presignAdminUpload as any)({
      data: {
        key: input.key,
        contentType: input.contentType,
        area: input.area,
        cacheControl: input.cacheControl,
      },
    });
  }
  return await (presignUserReviewUpload as any)({
    data: { filename: input.filename, contentType: input.contentType },
  });
}

export async function uploadToR2WithProgress(opts: UploadR2Options): Promise<UploadR2Result> {
  const { file, presign, name, onProgress } = opts;
  const id = crypto.randomUUID();
  const total = (file as File).size ?? (file as Blob).size ?? 0;
  const displayName = name || (file as File).name || "upload";

  const item: R2UploadItem = {
    id,
    name: displayName,
    size: total,
    key: "",
    loaded: 0,
    total,
    speed: 0,
    eta: 0,
    status: "queued",
    startedAt: Date.now(),
  };
  state.set(id, item);
  emit();

  let signed: { url: string; headers: Record<string, string>; publicUrl: string; key: string };
  try {
    signed = await requestPresign(presign);
  } catch (e: any) {
    update(id, { status: "error", error: e?.message || "Presign failed", finishedAt: Date.now() });
    throw e;
  }
  update(id, { key: signed.key });

  return await new Promise<UploadR2Result>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", signed.url, true);
    for (const [k, v] of Object.entries(signed.headers)) xhr.setRequestHeader(k, v);

    let lastLoaded = 0;
    let lastTime = Date.now();
    let ema = 0;

    xhr.upload.onprogress = (ev) => {
      if (!ev.lengthComputable) return;
      const now = Date.now();
      const dt = Math.max(1, now - lastTime) / 1000;
      const instant = (ev.loaded - lastLoaded) / dt;
      ema = ema === 0 ? instant : ema * 0.7 + instant * 0.3;
      lastLoaded = ev.loaded;
      lastTime = now;
      update(id, {
        status: "uploading",
        loaded: ev.loaded,
        total: ev.total,
        speed: ema,
        eta: ema > 0 ? Math.max(0, ev.total - ev.loaded) / ema : 0,
      });
      const cur = state.get(id);
      if (cur) onProgress?.(cur);
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        update(id, {
          status: "done",
          loaded: total,
          total,
          eta: 0,
          finishedAt: Date.now(),
          publicUrl: signed.publicUrl,
        });
        setTimeout(() => {
          state.delete(id);
          emit();
        }, 4000);
        resolve({ key: signed.key, publicUrl: signed.publicUrl });
      } else {
        const msg = `Upload failed (${xhr.status})`;
        update(id, { status: "error", error: msg, finishedAt: Date.now() });
        reject(new Error(msg));
      }
    };
    xhr.onerror = () => {
      update(id, { status: "error", error: "Network error", finishedAt: Date.now() });
      reject(new Error("Network error"));
    };
    xhr.onabort = () => {
      update(id, { status: "cancelled", finishedAt: Date.now() });
      reject(new Error("Cancelled"));
    };

    update(id, { status: "uploading", abort: () => xhr.abort() });
    xhr.send(file as Blob);
  });
}
