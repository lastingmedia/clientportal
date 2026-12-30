"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "./icons";

export default function SettingsNav({ owner, admin }: { owner: boolean; admin: boolean }) {
  const path = usePathname();
  const items: { href: string; label: string; icon: IconName; show: boolean }[] = [
    { href: "/settings", label: "My account", icon: "user", show: true },
    { href: "/settings/people", label: "Team & clients", icon: "users", show: owner },
    { href: "/settings/site", label: "Site", icon: "settings", show: admin },
    { href: "/settings/studio", label: "Studio", icon: "rect", show: admin },
    { href: "/settings/announce", label: "Announcements", icon: "send", show: owner },
    { href: "/settings/email", label: "Email", icon: "send", show: admin },
    { href: "/settings/integrations", label: "Integrations", icon: "external", show: admin },
    { href: "/settings/system", label: "System", icon: "panel", show: admin },
  ];
  return (
    <nav className="set-nav" aria-label="Settings">
      {items.filter((i) => i.show).map((i) => {
        const on = i.href === "/settings" ? path === "/settings" : path.startsWith(i.href);
        return <Link key={i.href} href={i.href} className={on ? "on" : ""} aria-current={on ? "page" : undefined}><Icon name={i.icon} size={18} />{i.label}</Link>;
      })}
    </nav>
  );
}
