"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { timeAgo } from "@/lib/format";
import Avatar from "./avatar";
import { Icon } from "./icons";

type Item = { id: number; text: string; assetName: string; actorName: string; actorAvatar: string | null; href: string; at: number; read: boolean };

// The notification bell in the rail: a red dot while anything is unread, and a panel with the latest items.
export default function Bell({ expanded = false }: { expanded?: boolean }) {
  const router = useRouter();
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Item[]>([]);
  const [unread, setUnread] = useState(0);
  const [pos, setPos] = useState({ left: 70, top: 60 });

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/notifications", { cache: "no-store" });
      if (!r.ok) return;
      const d = await r.json();
      setItems(d.items); setUnread(d.unread);
    } catch { /* offline: keep what we have */ }
  }, []);

  // fresh on load, every 30 seconds, and whenever the tab comes back into view
  useEffect(() => {
    load();
    const t = setInterval(load, 30_000);
    const vis = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", vis);
    window.addEventListener("focus", load);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", vis); window.removeEventListener("focus", load); };
  }, [load]);

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!panel.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); btn.current?.focus(); } };
    document.addEventListener("mousedown", down); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, [open]);

  function toggle() {
    if (!open && btn.current) {
      const b = btn.current.getBoundingClientRect();
      setPos({ left: b.right + 12, top: Math.max(12, Math.min(b.top, window.innerHeight - 480)) });
      load();
    }
    setOpen(!open);
  }

  async function mark(body: object) {
    const r = await fetch("/api/notifications", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (r.ok) { const d = await r.json(); setItems(d.items); setUnread(d.unread); }
  }
  function go(it: Item) {
    setOpen(false);
    if (!it.read) { setItems((l) => l.map((x) => (x.id === it.id ? { ...x, read: true } : x))); setUnread((n) => Math.max(0, n - 1)); mark({ ids: [it.id] }); }
    router.push(it.href);
  }

  return (
    <>
      <button ref={btn} className={`rail-btn bell ${open ? "on" : ""}`} aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} title="Notifications" aria-expanded={open} aria-haspopup="dialog" onClick={toggle}>
        <Icon name="bell" size={22} /><span className="rail-label">Notifications</span>
        {unread > 0 && <span className="bell-dot" aria-hidden>{unread > 9 ? "9+" : unread}</span>}
      </button>
      {open && (
        <div ref={panel} className="bell-panel" role="dialog" aria-label="Notifications" style={{ left: pos.left, top: pos.top }}>
          <div className="bell-head"><strong>Notifications</strong><span style={{ flex: 1 }} />
            <button className="linkbtn" disabled={!unread} onClick={() => mark({ all: true })}>Mark all as read</button></div>
          <div className="bell-list">
            {items.length === 0 && <div className="bell-empty"><Icon name="bell" size={26} /><p>You're all caught up.</p></div>}
            {items.map((it) => (
              <button key={it.id} className={`bell-item ${it.read ? "" : "unread"}`} onClick={() => go(it)}>
                <Avatar url={it.actorAvatar} name={it.actorName} size={32} />
                <span className="bi-body">
                  <span className="bi-text"><b>{it.actorName}</b> {it.text}</span>
                  <span className="bi-meta">{it.assetName} · {timeAgo(it.at)}</span>
                </span>
                {!it.read && <span className="bi-dot" aria-label="Unread" />}
              </button>
            ))}
          </div>
          <div className="bell-foot"><Link href="/activity" onClick={() => setOpen(false)}>View all activity</Link></div>
        </div>
      )}
    </>
  );
}
