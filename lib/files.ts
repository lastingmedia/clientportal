import { PDFDocument } from "pdf-lib";

export const MAX_PDF_PAGES = 500;

export type Kind = "image" | "pdf" | "video";
export const kindOfMime = (mime: string): Kind => (mime === "application/pdf" ? "pdf" : mime.startsWith("video/") ? "video" : "image");
export const MAX_VIDEO_BYTES = Math.max(50, Number(process.env.MAX_VIDEO_MB) || 2048) * 1024 * 1024;
export type Inspected = { ok: true; kind: Kind; ext: string; mime: string; pages: number | null } | { ok: false; status: number; error: string };

const starts = (b: Buffer, sig: number[], at = 0) => sig.every((v, i) => b[at + i] === v);

// Decide what an upload really is from its bytes, never from the client-supplied type.
export async function inspectUpload(buf: Buffer): Promise<Inspected> {
  if (starts(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { ok: true, kind: "image", ext: ".png", mime: "image/png", pages: null };
  if (starts(buf, [0xff, 0xd8, 0xff])) return { ok: true, kind: "image", ext: ".jpg", mime: "image/jpeg", pages: null };
  if (starts(buf, [0x47, 0x49, 0x46, 0x38])) return { ok: true, kind: "image", ext: ".gif", mime: "image/gif", pages: null };
  if (starts(buf, [0x52, 0x49, 0x46, 0x46]) && starts(buf, [0x57, 0x45, 0x42, 0x50], 8)) return { ok: true, kind: "image", ext: ".webp", mime: "image/webp", pages: null };

  if (buf.subarray(0, 1024).includes("%PDF-")) {
    try {
      const doc = await PDFDocument.load(buf, { updateMetadata: false }); // throws on encrypted or malformed files
      const pages = doc.getPageCount();
      if (pages < 1) return { ok: false, status: 400, error: "PDF has no pages" };
      if (pages > MAX_PDF_PAGES) return { ok: false, status: 413, error: `PDF has too many pages (${MAX_PDF_PAGES} max)` };
      return { ok: true, kind: "pdf", ext: ".pdf", mime: "application/pdf", pages };
    } catch (e) {
      const encrypted = (e as Error).name === "EncryptedPDFError" || /encrypt/i.test((e as Error).message);
      return { ok: false, status: 400, error: encrypted ? "Password-protected PDFs aren't supported" : "Could not read this PDF (it may be corrupted)" };
    }
  }
  return { ok: false, status: 415, error: "Unsupported file type. Upload a PNG, JPEG, WebP, GIF or PDF." };
}

// Video is judged from the first bytes of the file: an MP4/MOV "ftyp" box or a WebM/Matroska header.
// (Whether a particular browser can play the codec inside is a separate matter; the viewer says so if not.)
const NOT_VIDEO_BRANDS = ["heic", "heix", "hevc", "hevx", "mif1", "msf1", "avif", "avis", "crx ", "M4A ", "M4B "];
export function inspectVideoHead(head: Buffer): { ok: true; ext: string; mime: string } | { ok: false; error: string } {
  if (head.length >= 12 && head.subarray(4, 8).toString("latin1") === "ftyp") {
    const brand = head.subarray(8, 12).toString("latin1");
    if (NOT_VIDEO_BRANDS.includes(brand)) return { ok: false, error: "That file isn't a video" };
    return brand === "qt  " ? { ok: true, ext: ".mov", mime: "video/quicktime" } : { ok: true, ext: ".mp4", mime: "video/mp4" };
  }
  if (starts(head, [0x1a, 0x45, 0xdf, 0xa3])) return { ok: true, ext: ".webm", mime: "video/webm" };
  return { ok: false, error: "Unsupported video. Upload an MP4, MOV or WebM file." };
}
