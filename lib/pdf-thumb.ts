"use client";
import { getPdfjs, localOptions, remoteOptions } from "./pdf";

const SIZE = 480;

// Render page 1 of a PDF (a File the owner just picked, or an already-uploaded file's URL) to a JPEG.
export async function renderPdfThumb(source: File | string): Promise<Blob | null> {
  let task: { promise: Promise<import("pdfjs-dist").PDFDocumentProxy>; destroy(): Promise<void> } | null = null;
  try {
    const pdfjs = await getPdfjs();
    task = pdfjs.getDocument(typeof source === "string" ? remoteOptions(source) : localOptions(new Uint8Array(await source.arrayBuffer())));
    const doc = await task.promise;
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: SIZE / Math.max(base.width, base.height) });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await page.render({ canvasContext: canvas.getContext("2d")!, viewport }).promise;
    return await new Promise((res) => canvas.toBlob(res, "image/jpeg", 0.85));
  } catch {
    return null;
  } finally {
    task?.destroy().catch(() => {});
  }
}

// `blob` null records that rendering failed, so the same broken PDF isn't retried on every visit.
export async function postPdfThumb(assetId: string, version: number, blob: Blob | null): Promise<boolean> {
  const fd = new FormData();
  fd.set("version", String(version));
  if (blob) fd.set("file", blob, "thumb.jpg");
  else fd.set("failed", "1");
  return (await fetch(`/api/assets/${assetId}/thumbnail`, { method: "POST", body: fd })).ok;
}
