"use client";
import { useEffect, useRef, useState } from "react";
import type { Pt } from "./types";

export type Mark = { id: string; shape: "arrow" | "draw"; path: Pt[]; done?: boolean; sel?: boolean; color?: string; dashed?: boolean };

// Arrows and freehand lines, drawn over an image or a PDF page. The svg measures its own box so arrowheads
// keep their proportions; `inv` (1 / zoom) keeps strokes the same thickness on screen when the image is zoomed.
export default function Marks({ marks, draft, inv = 1 }: { marks: Mark[]; draft?: { shape: "arrow" | "draw"; path: Pt[] } | null; inv?: number }) {
  const ref = useRef<SVGSVGElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const measure = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure); ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const { w, h } = box;
  const draw = (m: { shape: "arrow" | "draw"; path: Pt[] }, key: string, color: string, dashed = false, thick = 3) => {
    const pts = m.path.map(([x, y]) => [x * w, y * h] as const);
    if (pts.length < 2) return null;
    const stroke = { stroke: color, strokeWidth: thick * inv, fill: "none", strokeLinecap: "round" as const, strokeLinejoin: "round" as const, strokeDasharray: dashed ? `${6 * inv} ${5 * inv}` : undefined };
    if (m.shape === "draw") return <polyline key={key} points={pts.map(([x, y]) => `${x},${y}`).join(" ")} {...stroke} />;
    const [[x0, y0], [x1, y1]] = [pts[0], pts[pts.length - 1]];
    const a = Math.atan2(y1 - y0, x1 - x0), L = 16 * inv, spread = 0.45;
    const head = `M ${x1 - L * Math.cos(a - spread)} ${y1 - L * Math.sin(a - spread)} L ${x1} ${y1} L ${x1 - L * Math.cos(a + spread)} ${y1 - L * Math.sin(a + spread)}`;
    return <g key={key} {...stroke}><line x1={x0} y1={y0} x2={x1} y2={y1} /><path d={head} /></g>;
  };
  return (
    <svg ref={ref} className="marks" aria-hidden>
      {w > 0 && marks.map((m) => draw(m, m.id, m.color ?? (m.done ? "#3dd68c" : "#ef4444"), !!m.dashed, m.sel ? 4.5 : 3))}
      {w > 0 && draft && draw(draft, "draft", "#ef4444", true)}
    </svg>
  );
}
