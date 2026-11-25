"use client";
import Link from "next/link";
import { gradientFor } from "@/lib/format";
import { Icon } from "./icons";
import Menu, { type MenuItem } from "./menu";

export type ClientCardData = { id: string; name: string; internal: boolean; archived: boolean; projects: number; people: number; logoUrl: string | null; updated: string };

// One client tile: its logo as the cover, its name, how much is inside, and a "…" menu.
export default function ClientCard({ c, items }: { c: ClientCardData; items: MenuItem[] }) {
  const sub = `${c.projects} ${c.projects === 1 ? "project" : "projects"}${c.internal ? " · Team only" : ` · ${c.people} ${c.people === 1 ? "person" : "people"}`}${c.archived ? " · Archived" : ""}`;
  return (
    <div className="pcard">
      <Link href={`/client/${c.id}`} aria-label={`Open ${c.name}`}>
        <div className={`pcover${c.logoUrl ? " logo" : ""}`} style={c.logoUrl ? undefined : { background: gradientFor(c.name) }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {c.logoUrl && <img src={c.logoUrl} alt="" loading="lazy" />}
          <div className="ptitle"><strong>{c.name}</strong><span>{sub}</span></div>
        </div>
      </Link>
      <div className="pcard-foot"><span>Updated {c.updated}</span><Menu align="right" label={`Actions for ${c.name}`} trigger={<span className="icon-btn" style={{ pointerEvents: "none" }}><Icon name="dots" size={18} /></span>} items={items} /></div>
    </div>
  );
}
