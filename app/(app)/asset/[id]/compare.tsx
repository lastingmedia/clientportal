"use client";
import { useEffect, useState } from "react";
import type { PdfDoc } from "@/lib/pdf";
import PdfCanvas from "./pdf-canvas";
import DrawMarks from "./marks";
import type { Pt } from "./types";

export type CComment = { id: string; parent_id: string | null; text: string; page: number | null; x: number | null; y: number | null; w: number | null; h: number | null; shape?: "arrow" | "draw" | null; path?: Pt[] | null; completed: number };
export type Media = { kind: "image"; src: string } | { kind: "pdf"; doc: PdfDoc; page: number };
export type Side = { label: "A" | "B"; number: number; media: Media; comments: CComment[] };
type Dims = { w: number; h: number };
type State = "loading" | "absent" | Dims;

function useNatural(src: string) {
  const [d, setD] = useState<Dims | null>(null);
  useEffect(() => {
    setD(null);
    if (!src) return;
    const i = new Image();
    i.onload = () => setD({ w: i.naturalWidth, h: i.naturalHeight });
    i.src = src;
  }, [src]);
  return d;
}

// Size of what a side is showing: pixels for an image, points for a PDF page. A PDF side can lack the page.
function useState_(side: Side): State {
  const natural = useNatural(side.media.kind === "image" ? side.media.src : "");
  if (side.media.kind === "image") return natural ?? "loading";
  return side.media.doc.sizes[side.media.page - 1] ?? "absent";
}

// Pins/boxes for one side. Coordinates are normalized to that version's own image or PDF page.
function Marks({ side, sel, onSel, showResolved, inv }: { side: Side; sel: string | null; onSel: (id: string) => void; showResolved: boolean; inv: number }) {
  const parents = side.comments.filter((c) => !c.parent_id);
  const onPage = (c: CComment) => side.media.kind === "image" || c.page === side.media.page;
  const shown = parents.filter((c) => c.x != null && onPage(c) && (showResolved || !c.completed));
  const ring = side.label === "A" ? "ring-a" : "ring-b";
  return (
    <>
      <DrawMarks inv={inv} marks={shown.filter((c) => c.shape && c.path).map((c) => ({ id: c.id, shape: c.shape!, path: c.path!, done: !!c.completed, sel: sel === c.id, color: c.completed ? undefined : side.label === "A" ? "#3b82f6" : undefined, dashed: side.label === "A" }))} />
      {shown.map((c) => c.w != null && (
        <div key={`b${c.id}`} className={`box ${c.completed ? "done" : ""} ${side.label === "A" ? "dash" : ""}`}
          style={{ left: `${c.x! * 100}%`, top: `${c.y! * 100}%`, width: `${c.w * 100}%`, height: `${c.h! * 100}%` }} />
      ))}
      {shown.map((c) => (
        <div key={c.id} className={`pin ${ring} ${c.completed ? "done" : ""} ${sel === c.id ? "sel" : ""}`}
          title={`${side.label} · v${side.number}: ${c.text}`} style={{ left: `${c.x! * 100}%`, top: `${c.y! * 100}%` }}
          onClick={() => onSel(c.id)}>{parents.indexOf(c) + 1}</div>
      ))}
    </>
  );
}

const Absent = ({ side }: { side: Side }) => (
  <p className="badge" style={{ padding: 16, border: "1px dashed var(--line)", borderRadius: 8 }}>
    v{side.number} has no page {side.media.kind === "pdf" ? side.media.page : ""}.
  </p>
);

type Props = {
  mode: "side" | "overlay";
  name: string;
  a: Side;
  b: Side;
  sel: string | null;
  onSel: (id: string) => void;
  showResolved: boolean;
  opacity: number; // 0..100, opacity of B over A
  difference: boolean;
  showA: boolean;
  showB: boolean;
  inv?: number; // 1 / zoom: keeps strokes the same thickness on screen
};

export default function Compare({ mode, name, a, b, sel, onSel, showResolved, opacity, difference, showA, showB, inv = 1 }: Props) {
  const sa = useState_(a);
  const sb = useState_(b);
  const sides: [Side, State][] = [[a, sa], [b, sb]];

  if (mode === "side") {
    return (
      <div className="cmp">
        {sides.map(([s, st]) => (
          <div key={s.label} className="cmp-col">
            <div className="badge">
              {s.label} · v{s.number}{s.media.kind === "pdf" ? ` · page ${s.media.page}` : ""} · {s.comments.filter((c) => !c.parent_id && !c.completed).length} open
            </div>
            {st === "absent" ? <Absent side={s} /> : (
              <div className="canvas" style={s.media.kind === "pdf" ? { display: "block", width: "100%" } : undefined}>
                {s.media.kind === "image"
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={s.media.src} alt={`${name} v${s.number}`} draggable={false} />
                  : <PdfCanvas doc={s.media.doc} page={s.media.page} />}
                <Marks side={s} sel={sel} onSel={onSel} showResolved={showResolved} inv={inv} />
              </div>
            )}
          </div>
        ))}
      </div>
    );
  }

  if (sa === "loading" || sb === "loading") return <p className="badge">Loading…</p>;
  const present = sides.filter((x): x is [Side, Dims] => typeof x[1] !== "string");
  if (!present.length) return <p className="badge">Neither version has this page.</p>;
  // Both sides share one scale (pixel-for-pixel / point-for-point) and are centered, so a size change
  // between versions is visible instead of being hidden by stretching each to the same box.
  const W = Math.max(...present.map(([, d]) => d.w)), H = Math.max(...present.map(([, d]) => d.h));
  const geo = (d: Dims): React.CSSProperties => ({ left: `${((1 - d.w / W) / 2) * 100}%`, top: `${((1 - d.h / H) / 2) * 100}%`, width: `${(d.w / W) * 100}%`, height: `${(d.h / H) * 100}%` });
  const visible = (s: Side) => (s.label === "A" ? showA : showB);
  return (
    <div>
      {present.length < 2 && <p className="badge">Only v{present[0][0].number} has this page.</p>}
      <div className="ovl" style={{ aspectRatio: `${W} / ${H}`, width: `min(100%, calc((100vh - 150px) * ${W / H}))` }}>
        {present.map(([s, d]) => {
          const style: React.CSSProperties = { ...geo(d), ...(s.label === "B" ? { opacity: difference ? 1 : opacity / 100, mixBlendMode: difference ? "difference" : "normal" } : {}) };
          return s.media.kind === "image"
            // eslint-disable-next-line @next/next/no-img-element
            ? <img key={s.label} className="layer" style={style} src={s.media.src} alt={`${name} v${s.number}`} draggable={false} />
            : <div key={s.label} className="layer" style={style}><PdfCanvas doc={s.media.doc} page={s.media.page} /></div>;
        })}
        {/* pins live on their own layers so opacity and blending never wash them out */}
        {present.filter(([s]) => visible(s)).map(([s, d]) => (
          <div key={`p${s.label}`} className="layer pins" style={geo(d)}><Marks side={s} sel={sel} onSel={onSel} showResolved={showResolved} inv={inv} /></div>
        ))}
      </div>
    </div>
  );
}
