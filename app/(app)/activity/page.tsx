import Link from "next/link";
import { redirect } from "next/navigation";
import TopBar from "@/components/topbar";
import { Icon } from "@/components/icons";
import { currentUser } from "@/lib/auth";
import { personName, timeAgo } from "@/lib/format";
import { recentActivity } from "@/lib/projects";
import { inbox } from "@/lib/notify";
import { recentMessages } from "@/lib/messages";

export const dynamic = "force-dynamic";

export default async function Activity() {
  const user = await currentUser();
  if (!user) redirect("/login?next=%2Factivity");
  const feed = recentActivity(user, 60);
  const portalUpdates = inbox(user, 100).items.filter((item) => !item.href.startsWith("/asset/"));
  const messages = recentMessages(user);
  return (
    <>
      <TopBar><span className="cur">Activity</span></TopBar>
      <div className="content"><div className="page" style={{ maxWidth: 760 }}>
        <h1 style={{ marginBottom: 14 }}>Activity</h1>
        {portalUpdates.length > 0 && (
          <section className="csec" style={{ marginBottom: 24 }}>
            <div className="csec-head"><h2 className="csec-name">Portal updates</h2><span className="badge">Projects, onboarding and approvals</span></div>
            <div style={{ display: "grid", gap: 6 }}>
              {portalUpdates.map((item) => (
                <Link key={`portal-${item.id}`} href={item.href} className="sl-row" style={{ padding: "11px 12px", alignItems: "flex-start" }}>
                  <span className="sl-thumb" style={{ width: 34, height: 34, borderRadius: 17 }}><Icon name="bell" size={16} /></span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span><b>{item.actorName}</b> {item.text}</span>
                    <span className="badge" style={{ display: "block" }}>{item.assetName || "Client Portal"} · {timeAgo(item.at)}</span>
                  </span>
                </Link>
              ))}
            </div>
          </section>
        )}
        {messages.length > 0 && (
          <section className="csec" style={{ marginBottom: 24 }}>
            <div className="csec-head"><h2 className="csec-name">Team messages</h2><span className="badge">Recent conversations</span></div>
            <div style={{ display: "grid", gap: 6 }}>
              {messages.map((m) => <Link key={`message-${m.id}`} href={user.owner ? `/client/${m.clientId}` : `/?client=${m.clientId}`} className="sl-row" style={{ padding: "11px 12px", alignItems: "flex-start" }}>
                <span className="sl-thumb" style={{ width: 34, height: 34, borderRadius: 17 }}><Icon name="comment" size={16} /></span>
                <span style={{ flex: 1, minWidth: 0 }}><span><b>{m.fromTeam ? "Lasting Media" : m.clientName}</b> {m.fromTeam ? "replied" : "sent a message"}</span><span className="muted" style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>“{m.body}”</span><span className="badge">{m.clientName} · {timeAgo(m.at)}</span></span>
              </Link>)}
            </div>
          </section>
        )}
        {feed.length === 0 && portalUpdates.length === 0 && messages.length === 0 && <div className="empty"><Icon name="bell" size={30} /><h2>Nothing yet</h2><p>New comments, uploads, projects, messages and onboarding updates will show up here.</p></div>}
        {feed.length > 0 && <h2 style={{ fontSize: 17, margin: "0 0 12px" }}>Review activity</h2>}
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
