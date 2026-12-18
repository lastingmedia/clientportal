"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Icon } from "./icons";

type Hit = { kind: "project" | "asset" | "comment"; id: string; title: string; sub: string; href: string };

// Global search: results appear as you type; Enter opens the full results page.
function SearchBox() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [open, setOpen] = useState(false);
  const [cur, setCur] = useState(-1);
  const box = useRef<HTMLDivElement>(null);
  const seq = useRef(0);

  useEffect(() => {
    const term = q.trim();
    if (!term) { setHits([]); return; }
    const mine = ++seq.current;
    const t = setTimeout(async () => {
      const r = await fetch(`/api/search?q=${encodeURIComponent(term)}`);
      if (!r.ok || mine !== seq.current) return; // ignore answers to an older query
      const d = await r.json();
      setHits([
        ...d.projects.slice(0, 4).map((p: { id: string; name: string; assets: number }) => ({ kind: "project" as const, id: p.id, title: p.name, sub: `Project · ${p.assets} ${p.assets === 1 ? "asset" : "assets"}`, href: `/project/${p.id}` })),
        ...(d.comments ?? []).slice(0, 4).map((c: { id: string; text: string; author: string; assetId: string; assetName: string; version: number }) => ({ kind: "comment" as const, id: c.id, title: `“${c.text}”`, sub: `${c.author} on ${c.assetName}`, href: `/asset/${c.assetId}?v=${c.version}&c=${c.id}` })),
        ...d.assets.slice(0, 6).map((a: { id: string; name: string; project: string }) => ({ kind: "asset" as const, id: a.id, title: a.name, sub: a.project, href: `/asset/${a.id}` })),
      ]);
      setCur(-1);
    }, 200);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, []);

  function onKey(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") { e.preventDefault(); setCur((c) => Math.min(hits.length - 1, c + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setCur((c) => Math.max(-1, c - 1)); }
    else if (e.key === "Escape") setOpen(false);
    else if (e.key === "Enter") {
      setOpen(false);
      if (cur >= 0 && hits[cur]) router.push(hits[cur].href);
      else if (q.trim()) router.push(`/search?q=${encodeURIComponent(q.trim())}`);
    }
  }

  return (
    <div className="searchbox" ref={box}>
      <label className="search-pill">
        <Icon name="search" size={17} />
        <input type="search" placeholder="Search" aria-label="Search projects and assets" value={q} maxLength={100}
          onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onKeyDown={onKey} />
      </label>
      {open && q.trim() && (
        <div className="search-pop" role="listbox">
          {hits.length === 0 ? <div className="search-empty">No matches yet</div> : hits.map((h, i) => (
            <Link key={h.kind + h.id} href={h.href} role="option" aria-selected={i === cur} className={`search-hit ${i === cur ? "cur" : ""}`} onClick={() => setOpen(false)}>
              <Icon name={h.kind === "project" ? "folder" : h.kind === "comment" ? "comment" : "image"} size={17} />
              <span className="hit-t">{h.title}</span><span className="hit-s">{h.sub}</span>
            </Link>
          ))}
          <Link href={`/search?q=${encodeURIComponent(q.trim())}`} className="search-all" onClick={() => setOpen(false)}>See all results for “{q.trim()}”</Link>
        </div>
      )}
    </div>
  );
}

const SOCIAL_LINKS = [
  { name: "Instagram", href: "https://instagram.com/lastingmediagroup", asset: "/brand/instagram.png" },
  { name: "TikTok", href: "https://www.tiktok.com/@lastingmediagroup", asset: "/brand/tiktok.png" },
  { name: "YouTube", href: "https://www.youtube.com/@lastingmedia", asset: "/brand/youtube.png" },
  { name: "LinkedIn", href: "https://www.linkedin.com/company/lasting-media-group", text: "in" },
] as const;

// The strip across the top of every page: breadcrumb/title on the left, search, then page actions.
export default function TopBar({ children, right, centerSearch = false, brand, noSearch = false }: { children?: React.ReactNode; right?: React.ReactNode; centerSearch?: boolean; brand?: string; noSearch?: boolean }) {
  return (
    <header className={`topbar ${centerSearch ? "center" : ""} ${brand && !centerSearch ? "has-brand" : ""}`}>
      {brand && (
        <div className="brand" role="img" aria-label={brand}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="brand-full" src="/brand/lasting-media-sm.png" alt="" height={20} />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="brand-mark-img" src="/brand/lasting-media-mark.png" alt="" height={22} />
        </div>
      )}
      {!centerSearch && <div className="crumbs">{children}</div>}
      {!noSearch && <div className="topbar-search"><SearchBox /></div>}
      <nav className="topbar-social" aria-label="Lasting Media social links">
        {SOCIAL_LINKS.map((s) => (
          <a key={s.name} href={s.href} target="_blank" rel="noreferrer" aria-label={s.name} title={s.name}>
            {"asset" in s
              ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={s.asset} alt="" />
              : <span aria-hidden>{s.text}</span>}
          </a>
        ))}
      </nav>
      {!centerSearch && right && <div className="topbar-right">{right}</div>}
    </header>
  );
}
