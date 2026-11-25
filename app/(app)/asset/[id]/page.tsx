import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import AssetActions from "@/components/asset-actions";
import TopBar from "@/components/topbar";
import { Icon } from "@/components/icons";
import { db } from "@/lib/db";
import { canAccessAsset, currentUser } from "@/lib/auth";
import { personName } from "@/lib/format";
import { assetContext } from "@/lib/projects";
import { approvalFor } from "@/lib/approvals";
import { viewerFlags } from "@/lib/access";
import { getSeen, markSeen } from "@/lib/seen";
import Viewer from "./viewer";

export const dynamic = "force-dynamic";

export default async function AssetPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await currentUser();
  // keep the query string through sign-in so emailed deep links (e.g. compare view) survive the login hop
  const qs = new URLSearchParams(Object.entries(sp).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : []))).toString();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/asset/${id}${qs ? `?${qs}` : ""}`)}`);
  if (!canAccessAsset(user, id)) notFound();
  const asset = db.prepare("SELECT id, name, status, created_by AS uploader, created_at AS createdAt, deleted_at AS deletedAt FROM assets WHERE id = ?").get(id) as
    { id: string; name: string; status: string; uploader: string | null; createdAt: string; deletedAt: number | null } | undefined;
  if (!asset) notFound();
  const versions = db
    .prepare(`SELECT v.id, v.number, v.file_name, v.mime, v.pages, v.size, v.duration, v.created_at AS createdAt,
              (SELECT COUNT(*) FROM comments c WHERE c.version_id = v.id AND c.parent_id IS NULL) AS comments
              FROM versions v WHERE v.asset_id = ? ORDER BY v.number`)
    .all(id) as { id: string; number: number; file_name: string; mime: string; pages: number | null; size: number | null; duration: number | null; createdAt: string; comments: number }[];
  const ctx = assetContext(user, id)!;
  const lastSeen = getSeen(user.email, id); // before this visit counts
  markSeen(user.email, id);

  // ?view=side|overlay&a=<version number>&b=<version number>&page=N opens straight into compare / a page; anything invalid is ignored
  const pick = (v: unknown) => (typeof v === "string" && /^\d{1,6}$/.test(v) ? versions.find((x) => x.number === Number(v)) : undefined);
  const a = pick(sp.a), b = pick(sp.b);
  const view: "side" | "overlay" | null = sp.view === "side" ? "side" : sp.view === "overlay" ? "overlay" : null;
  const pg = typeof sp.page === "string" && /^\d{1,4}$/.test(sp.page) ? Number(sp.page) : undefined;
  const compare = versions.length > 1 && view && a && b ? { mode: view, a: a.id, b: b.id } : {};
  // ?v=<version number>&c=<comment id> opens straight onto one comment (from a search result)
  const onVersion = typeof sp.v === "string" && /^\d{1,6}$/.test(sp.v) ? versions.find((x) => x.number === Number(sp.v)) : undefined;
  const comment = typeof sp.c === "string" && /^[0-9a-f-]{36}$/.test(sp.c) ? sp.c : undefined;
  const initial = { ...compare, ...(pg && pg >= 1 ? { page: pg } : {}), ...(onVersion ? { version: onVersion.id } : {}), ...(comment ? { comment } : {}) };

  const back = ctx.folderId ? `/project/${ctx.project.id}?folder=${ctx.folderId}` : `/project/${ctx.project.id}`;
  return (
    <>
      <TopBar right={<AssetActions assetId={asset.id} assetName={asset.name} position={ctx.position} owner={user.owner} />}>
        <Link href={back} className="icon-btn" aria-label="Back to the folder" style={{ marginLeft: -6 }}><Icon name="chevron-left" size={20} /></Link>
        <Link href={`/project/${ctx.project.id}`}>{ctx.project.name}</Link>
        {ctx.path.map((f) => <span key={f.id} style={{ display: "contents" }}><span className="sep">/</span><Link href={`/project/${ctx.project.id}?folder=${f.id}`}>{f.name}</Link></span>)}
        <span className="sep">/</span><span className="cur" title={asset.name}>{asset.name}</span>
        {asset.deletedAt && <span className="pill" style={{ marginLeft: 8 }}>Deleted</span>}
      </TopBar>
      <Viewer lastSeen={lastSeen} flags={viewerFlags(user, asset.id)} approval={approvalFor(asset.id, user.email)} asset={{ id: asset.id, name: asset.name, status: asset.status }} versions={versions} owner={user.owner} email={user.email} initial={initial}
        meta={{ uploader: personName(asset.uploader), createdAt: asset.createdAt, project: ctx.project.name, projectId: ctx.project.id, folder: ctx.path.map((f) => f.name).join(" / ") }} />
    </>
  );
}
