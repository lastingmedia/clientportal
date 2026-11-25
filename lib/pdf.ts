"use client";
import { useEffect, useState } from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";

export type PdfDoc = { proxy: PDFDocumentProxy; pages: number; sizes: { w: number; h: number }[] }; // sizes in PDF points

const cache = new Map<string, Promise<PdfDoc>>();

// Safe, shared pdf.js settings: no eval of font programs, no XFA, fonts/cmaps served locally.
const COMMON = {
  isEvalSupported: false,
  enableXfa: false,
  cMapUrl: "/pdfjs/cmaps/",
  cMapPacked: true,
  standardFontDataUrl: "/pdfjs/standard_fonts/",
};

// pdf.js touches browser globals at import time, so it is only ever imported dynamically in the browser.
export async function getPdfjs() {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.mjs";
  return pdfjs;
}

export const remoteOptions = (url: string) => ({
  url,
  withCredentials: true, // the file route is behind the session cookie
  disableRange: true, // the file route serves whole files
  disableStream: true,
  ...COMMON,
});
export const localOptions = (data: Uint8Array) => ({ data, ...COMMON });

async function open(url: string): Promise<PdfDoc> {
  const pdfjs = await getPdfjs();
  const proxy = await pdfjs.getDocument(remoteOptions(url)).promise;
  const sizes = await Promise.all(
    Array.from({ length: proxy.numPages }, async (_, i) => {
      const page = await proxy.getPage(i + 1);
      const vp = page.getViewport({ scale: 1 }); // accounts for page rotation
      page.cleanup();
      return { w: vp.width, h: vp.height };
    })
  );
  return { proxy, pages: proxy.numPages, sizes };
}

export function loadPdf(url: string): Promise<PdfDoc> {
  let p = cache.get(url);
  if (!p) {
    p = open(url);
    cache.set(url, p);
    p.catch(() => cache.delete(url)); // don't cache failures
  }
  return p;
}

export function usePdfDoc(url: string | null) {
  const [state, setState] = useState<{ url: string | null; doc?: PdfDoc; error?: string }>({ url: null });
  useEffect(() => {
    if (!url) return;
    let live = true;
    loadPdf(url)
      .then((doc) => live && setState({ url, doc }))
      .catch((e) => live && setState({ url, error: e?.name === "PasswordException" ? "This PDF is password-protected." : "Could not render this PDF." }));
    return () => { live = false; };
  }, [url]);
  // ignore state that belongs to a previous url, so switching versions never shows a stale document
  return state.url === url ? { doc: state.doc, error: state.error, loading: !!url && !state.doc && !state.error } : { doc: undefined, error: undefined, loading: !!url };
}
