"use client";
import { useEffect, useRef } from "react";
import type { PdfDoc } from "@/lib/pdf";

const MAX_PIXELS = 16_000_000; // cap canvas area so huge pages at high zoom can't exhaust memory

// Renders one PDF page, sharp at the current CSS width. Width is controlled entirely by CSS (100% of its
// container); the canvas keeps the page's aspect ratio so overlays positioned in % line up exactly.
export default function PdfCanvas({ doc, page }: { doc: PdfDoc; page: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const size = doc.sizes[page - 1];

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !size) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    let task: { cancel(): void; promise: Promise<unknown> } | null = null;

    const draw = async () => {
      const cssW = canvas.clientWidth;
      if (!cssW || cancelled) return;
      const p = await doc.proxy.getPage(page);
      if (cancelled) return;
      // pdf.js refuses to start a second render on the same canvas until the first has settled
      if (task) { task.cancel(); await task.promise.catch(() => {}); }
      if (cancelled) return;
      let scale = (cssW / size.w) * Math.min(window.devicePixelRatio || 1, 2);
      if (size.w * size.h * scale * scale > MAX_PIXELS) scale = Math.sqrt(MAX_PIXELS / (size.w * size.h));
      const viewport = p.getViewport({ scale });
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      task = p.render({ canvasContext: canvas.getContext("2d")!, viewport });
      try { await task.promise; } catch (e) { if ((e as Error).name !== "RenderingCancelledException") console.error("pdf render failed", e); }
    };

    draw();
    const ro = new ResizeObserver(() => { clearTimeout(timer); timer = setTimeout(draw, 150); });
    ro.observe(canvas);
    return () => { cancelled = true; clearTimeout(timer); ro.disconnect(); task?.cancel(); };
  }, [doc, page, size]);

  if (!size) return null;
  return <canvas ref={ref} data-page={page} style={{ display: "block", width: "100%", aspectRatio: `${size.w} / ${size.h}`, background: "#fff" }} />;
}
