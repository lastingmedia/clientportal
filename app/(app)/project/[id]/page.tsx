import { workspaceName } from "@/lib/settings";
import { canDownloadAny } from "@/lib/access";
import { listClients } from "@/lib/clients";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import ProjectView from "@/components/project-view";
import ThumbBackfill from "@/components/thumb-backfill";
import TopBar from "@/components/topbar";
import { currentUser } from "@/lib/auth";
import { pendingImageThumbs, pendingPdfThumbs } from "@/lib/assets";
import { formatBytes, personName, shortDate, timeAgo } from "@/lib/format";
import { ASSET_SORTS, deletedAssets, folderContents, folderPath, folderTree, getProject, listProjects, projectShares, type AssetSort } from "@/lib/projects";

export const dynamic = "force-dynamic";
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

export default async function ProjectPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/project/${id}`)}`);

  const project = getProject(user, id);
  if (!project) notFound(); // unknown, and "exists but you may not see it", look the same

  const tree = folderTree(user, id);
  const folderParam = one(sp.folder);
  const folderId = folderParam && tree.some((f) => f.id === folderParam) ? folderParam : null; // anything else falls back to the root
  const deleted = user.owner && one(sp.view) === "deleted";
  const sort = (ASSET_SORTS.find((s) => s === one(sp.sort)) ?? "newest") as AssetSort;
  const q = (one(sp.q) ?? "").slice(0, 100);
  const size = ["s", "l"].includes(one(sp.size) ?? "") ? (one(sp.size) as "s" | "l") : "m";

  const now = Date.now();
  const contents = deleted ? { folders: [], assets: deletedAssets(id), size: 0 } : folderContents(user, id, folderId, { q, sort });
  const path = folderPath(folderId);
  const label = (a: (typeof contents.assets)[number]) => ({ ...a, awaiting: a.awaiting ? (a.awaiting.includes("@") ? personName(a.awaiting) : a.awaiting) : null, uploaderName: personName(a.uploader), date: shortDate(a.createdAt), ago: timeAgo(a.updatedAt, now) });

  return (
    <>
      <TopBar>
        <Link href="/">{user.owner ? "All Clients" : "All Projects"}</Link><span className="sep">/</span>
        {user.owner && project.client && project.clientId && <><Link href={`/client/${project.clientId}`}>{project.client}</Link><span className="sep">/</span></>}
        {path.length === 0 && !deleted ? <span className="cur">{project.name}</span> : <Link href={`/project/${id}`}>{project.name}</Link>}
        {path.map((f, i) => (
          <span key={f.id} style={{ display: "contents" }}><span className="sep">/</span>
            {i === path.length - 1 && !deleted ? <span className="cur">{f.name}</span> : <Link href={`/project/${id}?folder=${f.id}`}>{f.name}</Link>}</span>
        ))}
        {deleted && <><span className="sep">/</span><span className="cur">Recently Deleted</span></>}
      </TopBar>
      {user.owner && <div style={{ padding: "0 18px" }}><ThumbBackfill images={pendingImageThumbs()} pdfs={pendingPdfThumbs()} /></div>}
      <ProjectView
        project={{ id: project.id, name: project.name, clientId: project.clientId, client: project.client, description: project.description, cover: project.cover, assets: project.assets, reviewers: project.reviewers, isDefault: project.isDefault, archived: project.archived }}
        projects={listProjects(user, { filter: "all", sort: "name" }).map((p) => ({ id: p.id, name: p.name }))}
        tree={tree} folderId={folderId} deleted={deleted} sort={sort} q={q} size={size} owner={user.owner} workspace={workspaceName()} canDownload={canDownloadAny(user, id)} clients={user.owner ? listClients(user).map((c) => ({ id: c.id, name: c.name, internal: c.internal, people: c.people })) : []}
        folders={contents.folders} assets={contents.assets.map(label)} totalSize={formatBytes(contents.size)}
        shares={user.owner ? projectShares(id) : []}
      />
    </>
  );
}
