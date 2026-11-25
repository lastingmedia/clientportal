"use client";
import Link from "next/link";
import { gradientFor } from "@/lib/format";
import { Icon } from "./icons";
import Menu, { type MenuItem } from "./menu";

export type P = { id: string; name: string; client: string | null; clientId: string | null; description: string | null; archived: boolean; isDefault: boolean; assets: number; cover: string | null; reviewers: number | null; open: number; updated: string };

// One project card: its cover, name, open-comment count and a "…" menu.
export default function ProjectCard({ p, label, items }: { p: P; label: string; items: MenuItem[] }) {
  return (
    <div className="pcard">
      <Link href={`/project/${p.id}`} aria-label={`Open ${p.name}`}>
        <div className="pcover" style={p.cover ? undefined : { background: gradientFor(p.name) }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {p.cover && <img src={`/api/files/${p.cover}`} alt="" loading="lazy" />}
          {p.open > 0 && <span className="pbadge" title={`${p.open} open ${p.open === 1 ? "comment" : "comments"}`}><Icon name="comment" size={13} />{p.open}</span>}
          <div className="ptitle"><strong>{p.name}</strong><span>{label}{p.archived ? " · Archived" : ""}</span></div>
        </div>
      </Link>
      <div className="pcard-foot"><span>Updated {p.updated}</span><Menu align="right" label={`Actions for ${p.name}`} trigger={<span className="icon-btn" style={{ pointerEvents: "none" }}><Icon name="dots" size={18} /></span>} items={items} /></div>
    </div>
  );
}
