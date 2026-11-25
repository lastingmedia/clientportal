"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { renderPdfThumb, postPdfThumb } from "@/lib/pdf-thumb";

type Pdf = { assetId: string; number: number; fileName: string };

// Owners only. Fills in thumbnails for assets uploaded before thumbnails existed: images on the server,
// PDFs in this browser (pdf.js needs one). Runs once per visit and refreshes when something changed.
export default function ThumbBackfill({ images, pdfs }: { images: number; pdfs: Pdf[] }) {
  const router = useRouter();
  const ran = useRef(false);
  const [left, setLeft] = useState(images + pdfs.length);

  useEffect(() => {
    if (ran.current || left === 0) return;
    ran.current = true;
    (async () => {
      let changed = false;
      let remaining = images;
      for (let i = 0; i < 50 && remaining > 0; i++) { // bounded: a handful of requests of 10 images
        const r = await fetch("/api/thumbs/backfill", { method: "POST" });
        if (!r.ok) break;
        const d = await r.json();
        if (d.made) changed = true;
        remaining = d.remaining;
        setLeft(remaining + pdfs.length);
        if (!d.made && !d.failed) break; // only transient errors left: try again on the next visit
      }
      for (let i = 0; i < pdfs.length; i++) {
        const p = pdfs[i];
        const blob = await renderPdfThumb(`/api/files/${p.fileName}`);
        await postPdfThumb(p.assetId, p.number, blob); // a failure is recorded too, so it isn't retried forever
        if (blob) changed = true;
        setLeft(remaining + pdfs.length - i - 1);
      }
      setLeft(0);
      if (changed) router.refresh();
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return left > 0 ? <p className="badge" role="status">Generating thumbnails… {left} left</p> : null;
}
