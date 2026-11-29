"use client";
import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";

// Runs on every page change inside the app: a client with setup steps still to finish is sent to Getting started. The pages that stay
// open (Getting started, Settings, Help) are left alone. The check asks the server each time, so finishing a step opens the app at once.
const OPEN = ["/onboarding", "/settings", "/help"];
export default function SetupGate() {
  const path = usePathname();
  const router = useRouter();
  useEffect(() => {
    if (OPEN.some((p) => path === p || path.startsWith(`${p}/`))) return;
    let live = true;
    fetch("/api/me/setup", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (live && d && d.pending > 0) router.replace("/onboarding"); })
      .catch(() => {});
    return () => { live = false; };
  }, [path, router]);
  return null;
}
