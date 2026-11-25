"use client";
import { useEffect, useRef, useState } from "react";
import { Icon, type IconName } from "./icons";

export type MenuItem =
  | { label: string; icon?: IconName; onSelect: () => void; danger?: boolean; disabled?: boolean; checked?: boolean }
  | { divider: true };

// A small popover menu: opens under its trigger, closes on outside click / Escape / selection,
// and is fully keyboard-operable (arrow keys + Enter).
export default function Menu({ trigger, items, align = "left", label }: { trigger: React.ReactNode; items: MenuItem[]; align?: "left" | "right"; label: string }) {
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const actionable = items.map((it, i) => ("divider" in it || it.disabled ? -1 : i)).filter((i) => i >= 0);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setOpen(false); (root.current?.querySelector("button") as HTMLElement | null)?.focus(); }
      else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const at = actionable.indexOf(cursor);
        setCursor(actionable[(at + (e.key === "ArrowDown" ? 1 : -1) + actionable.length) % actionable.length]);
      }
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", key); };
  }, [open, cursor]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="menu" ref={root} onClick={(e) => e.stopPropagation()}>
      <button type="button" className="menu-trigger" aria-label={label} aria-haspopup="menu" aria-expanded={open}
        onClick={(e) => { e.preventDefault(); setCursor(actionable[0] ?? 0); setOpen((o) => !o); }}>
        {trigger}
      </button>
      {open && (
        <div className={`menu-pop ${align}`} role="menu">
          {items.map((it, i) =>
            "divider" in it ? <div key={i} className="menu-div" role="separator" /> : (
              <button key={i} type="button" role="menuitem" disabled={it.disabled} className={`menu-item ${it.danger ? "danger" : ""} ${cursor === i ? "cur" : ""}`}
                onMouseEnter={() => setCursor(i)} onClick={() => { setOpen(false); it.onSelect(); }}>
                {it.icon ? <Icon name={it.icon} size={16} /> : <span style={{ width: 16 }} />}
                <span style={{ flex: 1, textAlign: "left" }}>{it.label}</span>
                {it.checked && <Icon name="check" size={15} />}
              </button>
            )
          )}
        </div>
      )}
    </div>
  );
}
