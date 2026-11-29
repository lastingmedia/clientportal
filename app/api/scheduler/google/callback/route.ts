import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { baseUrl } from "@/lib/notify";
import { finishSchedulerAuth } from "@/lib/scheduler/google";

export const dynamic = "force-dynamic";

// Google sends the admin back here after signing in to the kickoff calendar. The admin's own session must come with it.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const back = (q: string) => NextResponse.redirect(new URL(`/settings/integrations?scheduler=${q}`, baseUrl() ?? url.origin));
  const user = await currentUser();
  if (!user?.admin) return NextResponse.redirect(new URL(`/login?next=${encodeURIComponent("/settings/integrations")}`, baseUrl() ?? url.origin));
  if (url.searchParams.get("error")) return back("denied");
  const r = await finishSchedulerAuth(url.searchParams.get("state") ?? "", url.searchParams.get("code") ?? "", user.email);
  return back("error" in r ? "error" : "connected");
}
