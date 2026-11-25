"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { PdfDoc } from "@/lib/pdf";
import PdfCanvas from "./pdf-canvas";
import Marks from "./marks";
import type { Comment, Draft, Pt, Tool } from "./types";

const clamp = (n: number) => Math.min(1, Math.max(0, n));

type Props = {
  doc: PdfDoc;
  comments: Comment[]; // top-level comments of this version
  showResolved: boolean;
  sel: string | null;
  onSel: (id: string | null) => void;
  tool: Tool;
  draft: Draft | null;
  setDraft: React.Dispatch<React.SetStateAction<Draft | null>>;
  num: (id: string) => number;
  jump: { page: number; n: number } | null; // scroll to a page when n changes
  initialPage?: number;
  onPage: (p: number) => void;
};

function Slot({ doc, p, register, children, ...rest }: { doc: PdfDoc; p: number; register: (el: HTMLDivElement | null) => void; children: React.ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  const el = useRef<HTMLDivElement | null>(null);
  const [near, setNear] = useState(p <= 2);
  // Only keep a canvas mounted for pages near the viewport, so long PDFs don't hold hundreds of canvases.
  useEffect(() => {
    if (!el.current) return;
    // rootMargin only grows the root itself, so use the scrolling container as the root; otherwise the
    // margin is ignored (the container clips first) and pages would only render once on screen.
    const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { root: el.current.closest(".stage"), rootMargin: "1200px 0px" });
    io.observe(el.current);
    return () => io.disconnect();
  }, []);
  const size = doc.sizes[p - 1];
  return (
    <div ref={(n) => { el.current = n; register(n); }} className="pdf-page" data-page={p} style={{ aspectRatio: `${size.w} / ${size.h}` }} {...rest}>
      {near && <PdfCanvas doc={doc} page={p} />}
      {children}
    </div>
  );
}

export default function PdfPages({ doc, comments, showResolved, sel, onSel, tool, draft, setDraft, num, jump, initialPage, onPage }: Props) {
  const [zoom, setZoom] = useState(100);
  const [page, setPage] = useState(Math.min(Math.max(initialPage ?? 1, 1), doc.pages));
  const [pageInput, setPageInput] = useState(String(page));
  const els = useRef<(HTMLDivElement | null)[]>([]);
  const drag = useRef<{ page: number; x: number; y: number } | null>(null);

  const goTo = useCallback((p: number) => {
    const n = Math.min(Math.max(Math.round(p) || 1, 1), doc.pages);
    setPage(n);
    els.current[n - 1]?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [doc.pages]);

  useEffect(() => { setPageInput(String(page)); onPage(page); }, [page, onPage]);
  useEffect(() => { if (jump) goTo(jump.page); }, [jump?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (initialPage && initialPage > 1) els.current[Math.min(initialPage, doc.pages) - 1]?.scrollIntoView({ block: "start" }); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // the "current page" is whichever page shows the most
  useEffect(() => {
    const ratios = new Map<number, number>();
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) ratios.set(Number((e.target as HTMLElement).dataset.page), e.intersectionRatio);
      let best = 0, bestR = -1;
      ratios.forEach((r, p) => { if (r > bestR) { bestR = r; best = p; } });
      if (best && bestR > 0) setPage(best);
    }, { threshold: [0, 0.25, 0.5, 0.75, 1] });
    els.current.forEach((e) => e && io.observe(e));
    return () => io.disconnect();
  }, [doc]);

  const rel = (e: React.PointerEvent) => {
    const b = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return { x: clamp((e.clientX - b.left) / b.width), y: clamp((e.clientY - b.top) / b.height) };
  };
  const t: Tool = tool === "hand" ? "pin" : tool; // the hand only exists for images
  function down(e: React.PointerEvent, p: number) {
    if ((e.target as HTMLElement).closest(".pin")) return;
    const pt = rel(e);
    drag.current = { page: p, ...pt };
    setDraft(t === "draw" ? { ...pt, page: p, shape: "draw", path: [[pt.x, pt.y]] } : { ...pt, page: p });
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  function move(e: React.PointerEvent) {
    const d = drag.current;
    if (!d) return;
    const pt = rel(e);
    if (t === "rect") setDraft({ page: d.page, x: Math.min(d.x, pt.x), y: Math.min(d.y, pt.y), w: Math.abs(pt.x - d.x), h: Math.abs(pt.y - d.y) });
    else if (t === "arrow") setDraft({ page: d.page, x: d.x, y: d.y, shape: "arrow", path: [[d.x, d.y], [pt.x, pt.y]] });
    else if (t === "draw") setDraft((cur) => {
      if (!cur?.path) return cur;
      const last = cur.path[cur.path.length - 1];
      return Math.hypot(pt.x - last[0], pt.y - last[1]) < 0.004 ? cur : { ...cur, path: [...cur.path, [pt.x, pt.y]] };
    });
  }
  function up() {
    const d = drag.current;
    drag.current = null;
    // a rectangle, arrow or scribble that is just a click collapses to a pin
    if (t === "rect" && draft && (draft.w ?? 0) < 0.01 && (draft.h ?? 0) < 0.01 && d) setDraft({ x: draft.x, y: draft.y, page: d.page });
    else if (draft?.path && d) {
      const len = draft.path.slice(1).reduce((n, q, i) => n + Math.hypot(q[0] - draft.path![i][0], q[1] - draft.path![i][1]), 0);
      if (len < 0.012) setDraft({ x: draft.x, y: draft.y, page: d.page });
      else if (draft.path.length > 300) { const k = Math.ceil(draft.path.length / 300); setDraft({ ...draft, path: draft.path.filter((_, i) => i % k === 0 || i === draft.path!.length - 1).slice(0, 300) as Pt[] }); }
    }
    onSel(null);
  }

  const shown = comments.filter((c) => c.x != null && c.page != null && (showResolved || !c.completed));

  return (
    <div className="pdf-wrap">
      <div className="pdfbar">
        <button aria-label="Previous page" disabled={page <= 1} onClick={() => goTo(page - 1)}>‹</button>
        <input aria-label="Page number" inputMode="numeric" value={pageInput}
          onChange={(e) => setPageInput(e.target.value.replace(/\D/g, ""))}
          onKeyDown={(e) => { if (e.key === "Enter") goTo(Number(pageInput)); }}
          onBlur={() => goTo(Number(pageInput) || page)} />
        <span className="badge">/ {doc.pages}</span>
        <button aria-label="Next page" disabled={page >= doc.pages} onClick={() => goTo(page + 1)}>›</button>
        <span style={{ flex: 1 }} />
        <button aria-label="Zoom out" disabled={zoom <= 50} onClick={() => setZoom((z) => Math.max(50, z - 25))}>−</button>
        <span className="badge" style={{ width: 40, textAlign: "center" }}>{zoom}%</span>
        <button aria-label="Zoom in" disabled={zoom >= 300} onClick={() => setZoom((z) => Math.min(300, z + 25))}>+</button>
        <button aria-label="Fit width" onClick={() => setZoom(100)}>Fit</button>
      </div>

      <div className="pdf-pages" style={{ width: `${zoom}%` }}>
        {doc.sizes.map((_, i) => {
          const p = i + 1;
          return (
            <Slot key={p} doc={doc} p={p} register={(n) => { els.current[i] = n; }}
              onPointerDown={(e) => down(e, p)} onPointerMove={move} onPointerUp={up}>
              {shown.filter((c) => c.page === p && c.w != null).map((c) => (
                <div key={`b${c.id}`} className={`box ${c.completed ? "done" : ""}`} style={{ left: `${c.x! * 100}%`, top: `${c.y! * 100}%`, width: `${c.w! * 100}%`, height: `${c.h! * 100}%` }} />
              ))}
              {shown.filter((c) => c.page === p).map((c) => (
                <div key={c.id} className={`pin ${c.completed ? "done" : ""} ${sel === c.id ? "sel" : ""}`} title={c.text}
                  style={{ left: `${c.x! * 100}%`, top: `${c.y! * 100}%` }} onClick={() => onSel(c.id)}>{num(c.id)}</div>
              ))}
              {draft && draft.page === p && (draft.w != null
                ? <div className="box" style={{ left: `${draft.x * 100}%`, top: `${draft.y * 100}%`, width: `${draft.w * 100}%`, height: `${draft.h! * 100}%`, borderStyle: "dashed" }} />
                : <div className="pin" style={{ left: `${draft.x * 100}%`, top: `${draft.y * 100}%`, opacity: 0.6 }}>+</div>)}
              <Marks marks={shown.filter((c) => c.page === p && c.shape && c.path).map((c) => ({ id: c.id, shape: c.shape!, path: c.path!, done: !!c.completed, sel: sel === c.id }))}
                draft={draft?.page === p && draft.shape && draft.path ? { shape: draft.shape, path: draft.path } : null} />
              <span className="pgno">{p}</span>
            </Slot>
          );
        })}
      </div>
    </div>
  );
}
