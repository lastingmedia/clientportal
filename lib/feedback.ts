import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import sharp from "sharp";
import { db } from "./db";
import { personName } from "./format";
import { storage } from "./storage";
import type { User } from "./auth";

export type FeedbackRow = { version: number; no: number | null; page: number | null; ts?: number | null; kind: string; author: string; at: string; state: string; text: string; reply: boolean; team: boolean; x: number | null; y: number | null; w: number | null; h: number | null; shape?: string | null; path?: [number, number][] | null };
export type FeedbackVersion = { number: number; file: string; mime: string; rows: FeedbackRow[] };

const name = (email: string) => (db.prepare("SELECT name FROM users WHERE email = ?").get(email) as { name: string | null } | undefined)?.name?.trim() || personName(email);

// Every comment on an asset in reading order, numbered like the pins in the viewer. Internal notes are for the team.
export function collectFeedback(user: User, assetId: string): { asset: string; versions: FeedbackVersion[] } {
  const asset = (db.prepare("SELECT name FROM assets WHERE id = ?").get(assetId) as { name: string }).name;
  const vers = db.prepare("SELECT id, number, file_name, mime FROM versions WHERE asset_id = ? ORDER BY number").all(assetId) as { id: string; number: number; file_name: string; mime: string }[];
  const versions = vers.map((v) => {
    const cs = db.prepare(`SELECT id, parent_id, author, text, page, ts, x, y, w, h, shape, path, completed, internal, created_at FROM comments WHERE version_id = ? ${user.owner ? "" : "AND internal = 0"} ORDER BY created_at, rowid`).all(v.id) as
      { id: string; parent_id: string | null; author: string; text: string; page: number | null; ts: number | null; x: number | null; y: number | null; w: number | null; h: number | null; shape: string | null; path: string | null; completed: number; internal: number; created_at: string }[];
    const rows: FeedbackRow[] = [];
    let n = 0;
    for (const c of cs.filter((c) => !c.parent_id)) {
      n++;
      const kind = c.x == null ? (c.page != null ? "page" : "general") : c.shape === "arrow" ? "arrow" : c.shape === "draw" ? "drawing" : c.w != null ? "box" : "pin";
      let path: [number, number][] | null = null; try { path = c.path ? JSON.parse(c.path) : null; } catch { path = null; }
      rows.push({ version: v.number, no: n, page: c.page, ts: c.ts, kind, author: name(c.author), at: c.created_at, state: c.completed ? "Resolved" : "Open", text: c.text, reply: false, team: !!c.internal, x: c.x, y: c.y, w: c.w, h: c.h, shape: c.shape, path });
      for (const r of cs.filter((r) => r.parent_id === c.id)) rows.push({ version: v.number, no: null, page: c.page, kind: "reply", author: name(r.author), at: r.created_at, state: "", text: r.text, reply: true, team: !!r.internal, x: null, y: null, w: null, h: null });
    }
    return { number: v.number, file: v.file_name, mime: v.mime, rows };
  });
  return { asset, versions };
}

const esc = (v: unknown) => { const s = String(v ?? ""); return /^[=+\-@\t\r]/.test(s) ? `"'${s.replace(/"/g, '""')}"` : /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }; // also blunts spreadsheet formulas
export const timecode = (t: number) => { const s = Math.floor(t), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return `${h ? `${h}:${String(m).padStart(2, "0")}` : m}:${String(s % 60).padStart(2, "0")}`; };
export function feedbackCsv(rows: (FeedbackRow & { asset?: string })[], withAsset = false): string {
  const timed = rows.some((r) => r.ts != null);
  const head = [...(withAsset ? ["Asset"] : []), "Version", "#", "Page", ...(timed ? ["Timecode"] : []), "Type", "Author", "Date (UTC)", "Status", "Visibility", "Comment"];
  const lines = rows.map((r) => [...(withAsset ? [r.asset] : []), r.version, r.reply ? "↳ reply" : r.no, r.page ?? "", ...(timed ? [r.ts != null ? timecode(r.ts) : ""] : []), r.kind, r.author, r.at, r.state, r.team ? "Team only" : "Public", r.text].map(esc).join(","));
  return "﻿" + [head.join(","), ...lines].join("\r\n") + "\r\n"; // BOM so Excel reads UTF-8
}

// ---- PDF ------------------------------------------------------------------------------------
const ascii = (s: string) => s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/…/g, "...").replace(/[^\x20-\x7e -ÿ\n]/g, "?");
function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  for (const para of ascii(text).split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/)) {
      const t = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(t, size) <= width) line = t;
      else { if (line) out.push(line); line = word; }
    }
    out.push(line);
  }
  return out;
}

// Page 1 of each image version: the picture with its pins and boxes numbered; then the comments, in order.
async function annotated(bytes: Buffer, rows: FeedbackRow[]): Promise<{ png: Buffer; w: number; h: number } | null> {
  try {
    const base = sharp(bytes, { limitInputPixels: 100_000_000 }).rotate().resize({ width: 1400, height: 1400, fit: "inside", withoutEnlargement: true });
    const { data, info } = await base.png().toBuffer({ resolveWithObject: true });
    const W = info.width, H = info.height, R = Math.max(12, Math.round(W / 70));
    const marks = rows.filter((r) => !r.reply && r.x != null).map((r) => {
      const cx = r.x! * W, cy = r.y! * H;
      const box = r.w != null ? `<rect x="${cx}" y="${cy}" width="${r.w! * W}" height="${r.h! * H}" fill="none" stroke="${r.state === "Resolved" ? "#3dd68c" : "#ef4444"}" stroke-width="${Math.max(2, R / 5)}"/>` : "";
      const col = r.state === "Resolved" ? "#3dd68c" : "#ef4444", sw = Math.max(3, R / 4);
      let line = "";
      if (r.path && r.path.length > 1) {
        const pts = r.path.map(([px, py]) => [px * W, py * H] as const);
        if (r.shape === "draw") line = `<polyline points="${pts.map(([a, b]) => `${a},${b}`).join(" ")}" fill="none" stroke="${col}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`;
        else {
          const [[x0, y0], [x1, y1]] = [pts[0], pts[pts.length - 1]], a = Math.atan2(y1 - y0, x1 - x0), L = R * 1.6;
          line = `<g stroke="${col}" stroke-width="${sw}" stroke-linecap="round" fill="none"><line x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}"/><path d="M ${x1 - L * Math.cos(a - 0.45)} ${y1 - L * Math.sin(a - 0.45)} L ${x1} ${y1} L ${x1 - L * Math.cos(a + 0.45)} ${y1 - L * Math.sin(a + 0.45)}"/></g>`;
        }
      }
      return `${line}${box}<circle cx="${cx}" cy="${cy}" r="${R}" fill="${r.state === "Resolved" ? "#3dd68c" : "#ef4444"}" stroke="#fff" stroke-width="2"/><text x="${cx}" y="${cy + R * 0.38}" font-size="${R * 1.1}" font-family="Helvetica,Arial,sans-serif" font-weight="700" text-anchor="middle" fill="#fff">${r.no}</text>`;
    }).join("");
    const png = await sharp(data).composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${marks}</svg>`) }]).png().toBuffer();
    return { png, w: W, h: H };
  } catch { return null; }
}

export async function feedbackPdf(user: User, assetId: string): Promise<Uint8Array> {
  const { asset, versions } = collectFeedback(user, assetId);
  const pdf = await PDFDocument.create();
  const reg = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const PW = 595, PH = 842, M = 48, CW = PW - 2 * M;
  let page = pdf.addPage([PW, PH]), y = PH - M;
  const need = (h: number) => { if (y - h < M) { page = pdf.addPage([PW, PH]); y = PH - M; } };
  const text = (t: string, o: { size?: number; font?: PDFFont; color?: [number, number, number]; x?: number } = {}) => {
    const size = o.size ?? 10, font = o.font ?? reg;
    page.drawText(ascii(t), { x: o.x ?? M, y: y - size, size, font, color: rgb(...(o.color ?? [0.1, 0.1, 0.12])) });
    y -= size * 1.45;
  };
  text(asset, { size: 18, font: bold }); y -= 2;
  text(`Feedback summary · ${new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })}`, { size: 10, color: [0.4, 0.4, 0.45] });
  y -= 10;
  for (const v of versions) {
    if (!v.rows.length && versions.length > 1) continue;
    need(60); text(`Version ${v.number}`, { size: 13, font: bold }); y -= 2;
    if (v.mime.startsWith("image/")) {
      const bytes = await storage.get(v.file).catch(() => null);
      const img = bytes ? await annotated(bytes, v.rows) : null;
      if (img) {
        const emb = await pdf.embedPng(img.png);
        const w = Math.min(CW, img.w), h = (w / img.w) * img.h, maxH = PH - 2 * M - 40, s = h > maxH ? maxH / h : 1;
        need(h * s + 10);
        page.drawImage(emb, { x: M, y: y - h * s, width: w * s, height: h * s });
        y -= h * s + 14;
      }
    }
    if (!v.rows.length) { text("No comments on this version.", { color: [0.4, 0.4, 0.45] }); y -= 6; continue; }
    for (const r of v.rows) {
      const head = r.reply ? `   Reply · ${r.author} · ${r.at} UTC` : `#${r.no}${r.page != null ? ` · page ${r.page}` : ""}${r.ts != null ? ` · ${timecode(r.ts)}` : ""} · ${r.author} · ${r.at} UTC · ${r.state}${r.team ? " · TEAM ONLY" : ""}`;
      const lines = wrap(r.text || "(attachment)", reg, 10, CW - (r.reply ? 24 : 0));
      need(14 + lines.length * 14 + 6);
      text(head, { size: 9, font: bold, color: r.state === "Resolved" ? [0.1, 0.5, 0.3] : [0.35, 0.35, 0.4], x: M });
      for (const l of lines) text(l, { x: M + (r.reply ? 24 : 0) });
      y -= 5;
    }
    y -= 8;
  }
  return pdf.save();
}
