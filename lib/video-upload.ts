"use client";
import { postPdfThumb } from "./pdf-thumb";

export const isVideoFile = (f: File) => f.type.startsWith("video/") || /\.(mp4|mov|m4v|webm)$/i.test(f.name);
export const timecode = (t: number) => { const s = Math.floor(t), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return `${h ? `${h}:${String(m).padStart(2, "0")}` : m}:${String(s % 60).padStart(2, "0")}`; };

// Length and a poster frame, read by the browser from the file the user just picked (nothing is uploaded for this).
export async function readVideo(file: File): Promise<{ duration: number | null; poster: Blob | null }> {
  const url = URL.createObjectURL(file);
  const v = document.createElement("video");
  v.muted = true; v.preload = "auto"; v.playsInline = true; v.src = url;
  const once = (ev: string) => new Promise<boolean>((res) => { const t = setTimeout(() => res(false), 15000); v.addEventListener(ev, () => { clearTimeout(t); res(true); }, { once: true }); v.addEventListener("error", () => { clearTimeout(t); res(false); }, { once: true }); });
  try {
    if (!(await once("loadedmetadata"))) return { duration: null, poster: null };
    const duration = Number.isFinite(v.duration) ? v.duration : null;
    v.currentTime = Math.min(1, (duration ?? 2) * 0.1);
    if (!(await once("seeked")) || !v.videoWidth) return { duration, poster: null };
    const c = document.createElement("canvas"), k = 480 / Math.max(v.videoWidth, v.videoHeight);
    c.width = Math.max(1, Math.round(v.videoWidth * Math.min(1, k))); c.height = Math.max(1, Math.round(v.videoHeight * Math.min(1, k)));
    c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
    return { duration, poster: await new Promise<Blob | null>((res) => c.toBlob(res, "image/jpeg", 0.85)) };
  } catch { return { duration: null, poster: null }; }
  finally { URL.revokeObjectURL(url); v.removeAttribute("src"); v.load(); }
}

async function json(r: Response) { return r.json().catch(() => ({})); }

// Send a video in pieces (so no proxy size limit or timeout can stop it), then finish and attach its poster.
export async function uploadVideo(file: File, to: { projectId?: string; folderId?: string | null; assetId?: string }, onProgress: (pct: number, phase: "up" | "thumb") => void): Promise<{ id?: string; version?: number; error?: string }> {
  const init = await fetch("/api/uploads", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: file.name, size: file.size, ...to }) });
  const d = await json(init);
  if (!init.ok) return { error: d.error ?? `Upload failed (${init.status})` };
  const { id, chunk } = d as { id: string; chunk: number };
  const meta = readVideo(file); // runs while the upload does
  let offset = 0, retries = 0;
  while (offset < file.size) {
    const end = Math.min(file.size, offset + chunk);
    let r: Response | null = null;
    try { r = await fetch(`/api/uploads/${id}?offset=${offset}`, { method: "PUT", body: file.slice(offset, end) }); } catch { /* network blip: retry below */ }
    if (r?.ok) { offset = end; retries = 0; onProgress(Math.round((offset / file.size) * 100), "up"); continue; }
    if (r?.status === 409) { const s = await json(r); if (typeof s.received === "number") { offset = s.received; continue; } }
    if (r && r.status >= 400 && r.status < 500 && r.status !== 429) { fetch(`/api/uploads/${id}`, { method: "DELETE" }).catch(() => {}); return { error: (await json(r)).error ?? `Upload failed (${r.status})` }; }
    if (++retries > 5) return { error: "The connection kept dropping. Try again." };
    await new Promise((res) => setTimeout(res, 1000 * retries));
  }
  const { duration, poster } = await meta;
  onProgress(100, "thumb");
  const fin = await fetch(`/api/uploads/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ duration }) });
  const f = await json(fin);
  if (!fin.ok) return { error: f.error ?? `Upload failed (${fin.status})` };
  await postPdfThumb(f.id, f.version, poster).catch(() => {});
  return { id: f.id, version: f.version };
}
