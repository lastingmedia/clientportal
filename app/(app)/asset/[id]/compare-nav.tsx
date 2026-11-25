"use client";
import { useEffect, useState } from "react";

// Page stepper shared by both sides of a PDF compare, so A and B always show the same page number.
export default function CompareNav({ page, total, onPage, note }: { page: number; total: number; onPage: (p: number) => void; note: string }) {
  const [input, setInput] = useState(String(page));
  useEffect(() => setInput(String(page)), [page]);
  const go = (p: number) => onPage(Math.min(Math.max(Math.round(p) || 1, 1), Math.max(total, 1)));
  return (
    <div className="pdfbar">
      <button aria-label="Previous page" disabled={page <= 1} onClick={() => go(page - 1)}>‹</button>
      <input aria-label="Page number" inputMode="numeric" value={input} onChange={(e) => setInput(e.target.value.replace(/\D/g, ""))}
        onKeyDown={(e) => { if (e.key === "Enter") go(Number(input)); }} onBlur={() => go(Number(input) || page)} />
      <span className="badge">/ {total}</span>
      <button aria-label="Next page" disabled={page >= total} onClick={() => go(page + 1)}>›</button>
      <span style={{ flex: 1 }} />
      <span className="badge">{note}</span>
    </div>
  );
}
