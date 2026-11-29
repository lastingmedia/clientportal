import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { baseUrl } from "@/lib/notify";
import { canReports } from "@/lib/reports/access";
import { finishReportsAuth } from "@/lib/reports/google";

export const dynamic = "force-dynamic";

// Google sends the browser back here. The person's own session must come with it, and the one-time state must be theirs.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const back = (path: string) => NextResponse.redirect(new URL(path, baseUrl() ?? url.origin));
  const user = await currentUser();
  if (!user) return back(`/login?next=${encodeURIComponent("/reports")}`);
  if (url.searchParams.get("error")) return back("/reports?reports=denied");
  const r = await finishReportsAuth(url.searchParams.get("state") ?? "", url.searchParams.get("code") ?? "", user.email);
  if ("error" in r) return back(`/reports?reports=error&msg=${encodeURIComponent(r.error.slice(0, 200))}`);
  if (!canReports(user, r.clientId)) return back("/reports?reports=forbidden");
  return back(`/reports?client=${encodeURIComponent(r.clientId)}&reports=connected`);
}
