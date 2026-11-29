import Link from "next/link";
import { redirect } from "next/navigation";
import TopBar from "@/components/topbar";
import { Icon } from "@/components/icons";
import { currentUser } from "@/lib/auth";
import { gradientFor, personName, shortDate } from "@/lib/format";
import { assetsWhere, search } from "@/lib/projects";

export const dynamic = "force-dynamic";
const STATUS: Record<string, string> = { needs_review: "Needs review", changes_requested: "Changes requested", approved: "Approved" };

export default async function SearchPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const raw = (await searchParams).q;
  const q = (typeof raw === "string" ? raw : "").trim().slice(0, 100);
  // quick filters: one tap to the files that need this person, or that moved lately
  const f = (await searchParams).filter;
  const filter = f === "approval" || f === "recent" ? f : "";
  const fresh = Date.now() - 14 * 86400000;
  const res = filter === "approval" ? { projects: [], comments: [], assets: assetsWhere(user, "a.approval_from = ? AND a.status != 'approved'", [user.email]) }
    : filter === "recent" ? { projects: [], comments: [], assets: assetsWhere(user, "a.updated_at > ?", [fresh]) }
    : q ? search(user, q, 48) : { projects: [], assets: [], comments: [] };
  const chip = (on: boolean) => ({ display: "inline-flex", alignItems: "center", gap: 8, padding: "6px 12px", borderRadius: 999, border: "1px solid var(--line-2)", background: on ? "var(--accent)" : "transparent", color: on ? "var(--on-accent)" : "var(--text)", textDecoration: "none", fontSize: 13, fontWeight: on ? 600 : 500 }) as const;
  return (
    <>
      <TopBar brand="Lasting Media"><span className="cur">Search{q ? `: ${q}` : ""}</span></TopBar>
      <div className="content"><div className="page">
        <nav aria-label="Quick filters" style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 20 }}>
          <Link href="/search?filter=approval" style={chip(filter === "approval")}>Awaiting my approval</Link>
          <Link href="/search?filter=recent" style={chip(filter === "recent")}>Updated in the last 2 weeks</Link>
        </nav>
        {filter && res.assets.length === 0 && <div className="empty"><h2>{filter === "approval" ? "Nothing is waiting for your approval" : "Nothing has changed in the last two weeks"}</h2></div>}
        {!q && !filter && <div className="empty"><Icon name="search" size={30} /><h2>Search everything you can access</h2><p>Type in the search box above to find projects, assets and comments.</p></div>}
        {q && res.projects.length === 0 && res.assets.length === 0 && res.comments.length === 0 && <div className="empty"><h2>No results for “{q}”</h2></div>}
        {res.projects.length > 0 && (<>
          <div className="sec-head" style={{ marginTop: 0 }}><b>{res.projects.length} {res.projects.length === 1 ? "Project" : "Projects"}</b></div>
          <div className="pgrid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))" }}>
            {res.projects.map((p) => (
              <Link key={p.id} href={`/project/${p.id}`} className="pcard"><div className="pcover" style={{ aspectRatio: "16 / 9", ...(p.cover ? {} : { background: gradientFor(p.name) }) }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {p.cover && <img src={`/api/files/${p.cover}`} alt="" loading="lazy" />}<div className="ptitle"><strong>{p.name}</strong><span>{p.assets} {p.assets === 1 ? "asset" : "assets"}</span></div></div></Link>
            ))}
          </div></>)}
        {res.comments.length > 0 && (<>
          <div className="sec-head"><b>{res.comments.length} {res.comments.length === 1 ? "Comment" : "Comments"}</b></div>
          <div style={{ display: "grid", gap: 6, maxWidth: 760 }}>
            {res.comments.map((c) => (
              <Link key={c.id} href={`/asset/${c.assetId}?v=${c.version}&c=${c.id}`} className="sl-row" style={{ padding: "11px 12px", alignItems: "flex-start" }}>
                <span className="sl-thumb" style={{ width: 34, height: 34, borderRadius: 17 }}><Icon name="comment" size={16} /></span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: "block" }}>“{c.text}”</span>
                  <span className="badge">{c.author} on <b>{c.assetName}</b> · {c.project}</span>
                </span>
              </Link>
            ))}
          </div></>)}
        {res.assets.length > 0 && (<>
          <div className="sec-head"><b>{res.assets.length} {res.assets.length === 1 ? "Asset" : "Assets"}</b></div>
          <div className="agrid">
            {res.assets.map((a) => (
              <div key={a.id} className="acard">
                <Link href={`/asset/${a.id}`} className="athumb" aria-label={`Open ${a.name}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {a.thumb ? <img src={`/api/files/${a.thumb}`} alt="" loading="lazy" /> : <span className="ph">{a.mime === "application/pdf" ? "PDF" : (a.mime ?? "").startsWith("video/") ? "VIDEO" : "IMAGE"}</span>}</Link>
                <div className="ameta"><Link href={`/asset/${a.id}`} className="an"><strong title={a.name}>{a.name}</strong><div className="au">{a.project} • {personName(a.uploader)} • {shortDate(a.createdAt)}</div></Link></div>
                <div className="astatus"><span className={`pill ${a.status}`}>{STATUS[a.status]}</span></div>
              </div>
            ))}
          </div></>)}
      </div></div>
    </>
  );
}
