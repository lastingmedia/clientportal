"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { TourStep } from "@/lib/tour";

// The first-visit tour. A dimmed page with a spotlight on the part of the app each card is about, and Back / Next / Exit.
// It opens by itself the first time (`autoStart`), and from the account menu through a "lmb-tour" window event.
// Leaving it, by Exit or by finishing, is recorded on the account so it doesn't come back.
export default function Tour({ steps, autoStart }: { steps: TourStep[]; autoStart: boolean }) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [vw, setVw] = useState(0);
  const card = useRef<HTMLDivElement>(null);
  const last = steps.length - 1;
  const step = steps[at];

  const exit = useCallback(() => {
    setOpen(false);
    fetch("/api/me/tour", { method: "POST" }).catch(() => {}); // remembered for this account; a failed save just means it may show once more
  }, []);

  useEffect(() => {
    if (autoStart) setOpen(true);
    const replay = () => { setAt(0); setOpen(true); };
    window.addEventListener("lmb-tour", replay);
    return () => window.removeEventListener("lmb-tour", replay);
  }, [autoStart]);

  // Find the part of the app this card points at. A missing target (or a phone-width screen) gets a centred card.
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const el = step?.target ? document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`) : null;
      const r = el?.getBoundingClientRect() ?? null;
      setRect(r && r.width > 0 ? r : null);
      setVw(window.innerWidth);
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open, at, step]);

  useEffect(() => {
    if (!open) return;
    card.current?.querySelector<HTMLButtonElement>("button.primary")?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") exit();
      else if (e.key === "ArrowRight" && at < last) setAt(at + 1);
      else if (e.key === "ArrowLeft" && at > 0) setAt(at - 1);
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [open, at, last, exit]);

  if (!open || !step) return null;

  const side = rect && vw >= 640;
  const width = Math.min(340, vw ? vw - 32 : 340);
  const style: React.CSSProperties = side
    ? { left: Math.min(rect.right + 18, vw - width - 16), top: Math.max(16, Math.min(rect.top + rect.height / 2 - 110, window.innerHeight - 260)), width }
    : { left: "50%", top: "50%", transform: "translate(-50%, -50%)", width };
  const spot = rect ? { left: rect.left - 6, top: rect.top - 6, width: rect.width + 12, height: rect.height + 12 } : null;

  return (
    <div className="tour" role="dialog" aria-modal="true" aria-labelledby="tour-title">
      {spot ? <div className="tour-spot" style={spot} /> : <div className="tour-shade" />}
      <div className="tour-card" ref={card} style={style}>
        <div className="tour-count">Step {at + 1} of {steps.length}</div>
        <h2 id="tour-title" className="tour-title">{step.title}</h2>
        <p className="tour-body">{step.body}</p>
        <div className="tour-dots" aria-hidden>{steps.map((_, i) => <i key={i} className={i === at ? "on" : ""} />)}</div>
        <div className="tour-nav">
          <button type="button" className="linkbtn" onClick={exit}>Exit</button>
          <span style={{ flex: 1 }} />
          <button type="button" disabled={at === 0} onClick={() => setAt(at - 1)}>Back</button>
          {at < last
            ? <button type="button" className="primary" onClick={() => setAt(at + 1)}>Next</button>
            : <button type="button" className="primary" onClick={exit}>Finish</button>}
        </div>
      </div>
    </div>
  );
}
