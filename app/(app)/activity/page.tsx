import Link from "next/link";
import { redirect } from "next/navigation";
import TopBar from "@/components/topbar";
import { Icon } from "@/components/icons";
import { currentUser } from "@/lib/auth";
import { personName, timeAgo } from "@/lib/format";
import { recentActivity } from "@/lib/projects";

export const dynamic = "force-dynamic";

export default async function Activity() {
  const user = await currentUser();
  if (!user) redirect("/login?next=%2Factivity");
  const feed = recentActivity(user, 60);
  return (
    <>
      <TopBar><span className="cur">Activity</span></TopBar>
      <div className="content"><div className="page" style={{ maxWidth: 760 }}>
        <h1 style={{ marginBottom: 14 }}>Activity</h1>
        {feed.length === 0 && <div className="empty"><Icon name="bell" size={30} /><h2>Nothing yet</h2><p>New comments and uploads will show up here.</p></div>}
        <div style={{ display: "grid", gap: 6 }}>
          {feed.map((a, i) => (
            <Link key={i} href={`/asset/${a.assetId}`} className="sl-row" style={{ padding: "11px 12px", alignItems: "flex-start" }}>
              <span className="sl-thumb" style={{ width: 34, height: 34, borderRadius: 17 }}><Icon name={a.kind === "comment" ? "comment" : "upload"} size={16} /></span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span><b>{personName(a.actor)}</b> {a.kind === "comment" ? "commented on" : a.text.replace("uploaded", "uploaded")} {a.kind === "comment" ? "" : "of"} <b>{a.assetName}</b></span>
                {a.kind === "comment" && <span className="muted" style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>“{a.text}”</span>}
                <span className="badge">{a.project} · {timeAgo(new Date(a.at.replace(" ", "T") + "Z").getTime())}</span>
              </span>
            </Link>
          ))}
        </div>
      </div></div>
    </>
  );
}
