"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "./icons";
import Avatar from "./avatar";
import Bell from "./bell";
import Menu from "./menu";

// The slim dark navigation rail down the left edge (as in Frame.io).
export default function Rail({ email, owner, role, initial, avatarUrl, services, studio }: { email: string; owner: boolean; role: string; initial: string; avatarUrl?: string | null; services: string[]; studio: "admin" | "engineer" | null }) {
  const path = usePathname();
  const review = services.includes("review"); // the team always has it
  const item = (href: string, icon: IconName, label: string, active: boolean) => (
    <Link href={href} className={`rail-btn ${active ? "on" : ""}`} aria-label={label} title={label} aria-current={active ? "page" : undefined}>
      <Icon name={icon} size={22} />
    </Link>
  );
  return (
    <nav className="rail" aria-label="Main">
      <div className="rail-top">
        {item("/", "home", review ? "All projects" : "Home", path === "/" || path.startsWith("/project/") || path.startsWith("/asset") || path.startsWith("/share"))}
        {services.includes("projects") && item("/projects", "grid", "Project dashboard", path.startsWith("/projects"))}
        {!owner && services.includes("booking") && item("/bookings", "list", "My bookings", path.startsWith("/bookings"))}
        {review && item("/search", "search", "Search", path.startsWith("/search"))}
        <Bell />
        {studio === "admin" && item("/studio", "list", "Studio bookings", path.startsWith("/studio"))}
        {studio === "engineer" && item("/studio/today", "list", "Today's sessions", path.startsWith("/studio"))}
        {owner && item("/settings/people", "users", "Team & clients", path.startsWith("/settings/people"))}
      </div>
      <div className="rail-bottom">
        {item("/help", "help", "How reviewing works", path.startsWith("/help"))}
        {item("/settings", "settings", "Settings", path.startsWith("/settings") && !path.startsWith("/settings/people"))}
        <Menu align="left" label="Account" trigger={avatarUrl ? <Avatar url={avatarUrl} name={email} size={40} /> : <span className="avatar" aria-hidden>{initial}</span>}
          items={[
            { label: email, icon: "user", onSelect: () => {}, disabled: true },
            { label: role, icon: "star", onSelect: () => {}, disabled: true },
            { divider: true },
            { label: "Settings", icon: "settings", onSelect: () => { window.location.href = "/settings"; } },
            { label: "Sign out", icon: "signout", onSelect: async () => { await fetch("/api/auth/logout", { method: "POST" }); window.location.href = "/login"; } },
          ]} />
      </div>
    </nav>
  );
}
