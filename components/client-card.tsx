"use client";
import Link from "next/link";
import { gradientFor } from "@/lib/format";
import { Icon } from "./icons";
import Menu, { type MenuItem } from "./menu";

export type ClientCardData = { id: string; name: string; internal: boolean; archived: boolean; projects: number; people: number; logoUrl: string | null; clientType: string; services: string[]; updated: string };

// One client on the team's home page: logo on the left; name, client type and the services provided on the right; a "..." menu on hover.
export default function ClientCard({ c, items }: { c: ClientCardData; items: MenuItem[] }) {
  return (
    <div className="ccard">
      <Link href={`/client/${c.id}`} className="ccard-link" aria-label={`Open ${c.name}`}>
        <span className="ccard-logo" style={c.logoUrl ? undefined : { background: gradientFor(c.name) }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {c.logoUrl && <img src={c.logoUrl} alt="" loading="lazy" />}
        </span>
        <span className="ccard-text">
          <strong>{c.name}{c.archived && <span className="pill" style={{ marginLeft: 8 }}>Archived</span>}</strong>
          <span>{c.internal ? "Team only" : `Client Type: ${c.clientType || "\u2014"}`}</span>
          {!c.internal && <span style={{ fontSize: 12, fontStyle: "italic" }}>Services Provided: {c.services.join(", ")}</span>}
        </span>
      </Link>
      <span className="ccard-menu"><Menu align="right" label={`Actions for ${c.name}`} trigger={<span className="icon-btn" style={{ pointerEvents: "none" }}><Icon name="dots" size={18} /></span>} items={items} /></span>
    </div>
  );
}
