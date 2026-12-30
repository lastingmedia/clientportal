"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Icon, type IconName } from "./icons";
import Avatar from "./avatar";
import Bell from "./bell";
import Menu from "./menu";

// The slim light navigation rail down the left edge (as in Frame.io).
// Top: Home, Projects, Studio Bookings, Search. Bottom: Notifications, Help, and the user menu (account settings, sign out).
export default function Rail({ email, owner, role, initial, avatarUrl, services, studio, pending = 0, chatWaiting = 0, chat = false }: { email: string; owner: boolean; role: string; initial: string; avatarUrl?: string | null; services: string[]; studio: "admin" | null; pending?: number; chatWaiting?: number; chat?: boolean }) {
  const [expanded, setExpanded] = useState(false);
  useEffect(() => { setExpanded(window.localStorage.getItem("portal-rail") === "expanded"); }, []);
  useEffect(() => { document.documentElement.dataset.rail = expanded ? "expanded" : "collapsed"; window.localStorage.setItem("portal-rail", expanded ? "expanded" : "collapsed"); }, [expanded]);
  const path = usePathname();
  const listView = useSearchParams().get("view") === "list";
  // The Messages count is live: it refreshes every 30 seconds and whenever the page changes
  const [waiting, setWaiting] = useState(chatWaiting);
  useEffect(() => { setWaiting(chatWaiting); }, [chatWaiting]);
  useEffect(() => {
    if (!chat) return;
    let alive = true;
    const pull = () => fetch("/api/messages/unseen", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (alive && d && typeof d.count === "number") setWaiting(d.count); }).catch(() => {});
    void pull();
    const t = setInterval(pull, 30000);
    return () => { alive = false; clearInterval(t); };
  }, [chat, path]);
  const review = services.includes("review"); // the team always has it
  // data-tour names the part of the rail the first-visit tour points at ("Studio bookings" is "studio")
  const item = (href: string, icon: IconName, label: string, active: boolean) => (
    <Link href={href} className={`rail-btn ${active ? "on" : ""}`} aria-label={label} title={label} aria-current={active ? "page" : undefined} data-tour={label.toLowerCase().split(" ")[0]}>
      <Icon name={icon} size={22} /><span className="rail-label">{label === "Studio bookings" ? "Studio" : label}</span>
    </Link>
  );
  // Projects: the file-based review list. Clients without review but with the project dashboard get that instead.
  const projectsHref = review ? "/?view=list" : "/projects";
  const projectsOn = review ? ((path === "/" && listView) || path.startsWith("/project/") || path.startsWith("/asset") || path.startsWith("/share")) : path.startsWith("/projects");
  return (
    <nav className={`rail ${expanded ? "expanded" : "collapsed"}`} aria-label="Main">
      <div className="rail-top">
        {item("/", "home", "Home", path === "/" && !listView)}
        {(review || services.includes("projects")) && item(projectsHref, "folder", "Projects", projectsOn)}
        {studio === "admin" && item("/studio", "mic", "Studio bookings", path.startsWith("/studio"))}
        {!owner && item("/bookings", "mic", "Studio bookings", path.startsWith("/bookings"))}
        {chat && (
          <Link href="/messages" className={`rail-btn ${path.startsWith("/messages") ? "on" : ""}`} aria-label={waiting ? `Messages, ${waiting} new` : "Messages"} title="Messages" aria-current={path.startsWith("/messages") ? "page" : undefined}>
            <span style={{ position: "relative", display: "inline-flex" }}>
              <Icon name="comment" size={22} />
              {waiting > 0 && <span aria-hidden style={{ position: "absolute", top: -6, right: -8, minWidth: 18, height: 18, borderRadius: 9, background: "#fff", color: "#000", fontSize: 11, fontWeight: 700, lineHeight: "18px", textAlign: "center", padding: "0 5px" }}>{waiting}</span>}
            </span>
            <span className="rail-label">Messages</span>
          </Link>
        )}
        {services.includes("reports") && item("/reports", "grid", "Reports", path.startsWith("/reports"))}
        {review && item("/search", "search", "Search", path.startsWith("/search"))}
      </div>
      <div className="rail-bottom">
        <div data-tour="notifications"><Bell expanded={expanded} /></div>
        {item("/help", "help", "Help", path.startsWith("/help"))}
        <div data-tour="account">
          <Menu align="left" label="Account" trigger={<span className="rail-account">{avatarUrl ? <Avatar url={avatarUrl} name={email} size={40} /> : <span className="avatar" aria-hidden>{initial}</span>}<span className="rail-label">My Account</span></span>}
            items={[
              { label: email, icon: "user", onSelect: () => {}, disabled: true },
              { label: role, icon: "star", onSelect: () => {}, disabled: true },
              { divider: true },
              { label: "Account settings", icon: "settings", onSelect: () => { window.location.href = "/settings"; } },
              ...(owner ? [{ label: "Team & clients", icon: "users" as const, onSelect: () => { window.location.href = "/settings/people"; } }] : []),
              ...(pending > 0 ? [{ label: "Getting started", icon: "list" as const, onSelect: () => { window.location.href = "/onboarding"; } }] : []),
              { label: "Take the tour", icon: "help", onSelect: () => { window.dispatchEvent(new Event("lmb-tour")); } },
              { divider: true },
              { label: "Sign out", icon: "signout", onSelect: async () => { await fetch("/api/auth/logout", { method: "POST" }); window.location.href = "/login"; } },
            ]} />
        </div>
        <button className="rail-toggle" type="button" onClick={() => setExpanded((v) => !v)} aria-label={expanded ? "Collapse navigation" : "Expand navigation"} title={expanded ? "Collapse navigation" : "Expand navigation"}>
          <Icon name={expanded ? "chevron-left" : "chevron-right"} size={18} /><span className="rail-label">{expanded ? "Collapse" : "Expand"}</span>
        </button>
      </div>
    </nav>
  );
}
