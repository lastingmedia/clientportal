import AssetStatus from "@/components/asset-status";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import TopBar from "@/components/topbar";
import { Icon } from "@/components/icons";
import { canAccessShare, currentUser } from "@/lib/auth";
import { personName, shortDate } from "@/lib/format";
import { shareView } from "@/lib/shares";
import { visible } from "@/lib/projects";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";
const STATUS: Record<string, string> = { needs_review: "Needs review", changes_requested: "Changes requested", approved: "Approved" };

export default async function SharePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/share/${id}`)}`);
  // same 404 for "doesn't exist" and "not yours" so shares can't be probed
  if (!canAccessShare(user, id)) notFound();
  const share = shareView(id)!;
  const v = visible(user);
  const ids = share.assets.map((a) => a.id);
  const assets = ids.length
    ? (db.prepare(`SELECT a.id, a.name, a.status, a.created_by AS uploader, a.created_at AS createdAt,
        (SELECT v.thumb FROM versions v WHERE v.asset_id = a.id ORDER BY v.number DESC LIMIT 1) AS thumb,
        (SELECT v.mime FROM versions v WHERE v.asset_id = a.id ORDER BY v.number DESC LIMIT 1) AS mime
        FROM assets a WHERE a.id IN (${ids.map(() => "?").join(",")}) AND ${v.sql} ORDER BY a.name COLLATE NOCASE`).all(...ids, ...v.args) as { id: string; name: string; status: string; uploader: string | null; createdAt: string; thumb: string | null; mime: string }[])
    : [];
  return (
    <>
      <TopBar><Link href="/">{user.owner ? "All Clients" : "All Projects"}</Link><span className="sep">/</span><span className="cur">{share.name}</span></TopBar>
      <div className="content"><div className="page">
        <div className="sec-head" style={{ marginTop: 0 }}><b>{share.name}</b><span>• {assets.length} {assets.length === 1 ? "asset" : "assets"} shared with you</span></div>
        <div className="agrid">
          {assets.map((a) => (
            <div key={a.id} className="acard">
              <Link href={`/asset/${a.id}`} className="athumb" aria-label={`Open ${a.name}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {a.thumb ? <img src={`/api/files/${a.thumb}`} alt="" loading="lazy" /> : <span className="ph">{a.mime === "application/pdf" ? "PDF" : a.mime.startsWith("video/") ? "VIDEO" : "IMAGE"}</span>}
              </Link>
              <div className="ameta"><Link href={`/asset/${a.id}`} className="an"><strong title={a.name}>{a.name}</strong><div className="au">{personName(a.uploader)} • {shortDate(a.createdAt)}</div></Link></div>
              <div className="astatus"><AssetStatus id={a.id} status={a.status} /></div>
            </div>
          ))}
        </div>
        {assets.length === 0 && <div className="empty"><Icon name="image" size={30} /><h2>Nothing to review right now</h2></div>}
      </div></div>
    </>
  );
}
