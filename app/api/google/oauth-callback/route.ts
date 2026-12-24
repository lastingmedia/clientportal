import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { baseUrl } from "@/lib/notify";
import * as google from "@/lib/studio/google";
import { kickCalendarSync } from "@/lib/studio/sync";

export const dynamic = "force-dynamic";

// Google sends the browser back here. Two checks stand in for a login form: the admin's own session must come with it, and the one-time state
// must be the one this admin started (see google.startAuth).
export async function GET(req: Request) {
  const url = new URL(req.url);
  const back = (code: string) => NextResponse.redirect(new URL(`/settings/studio?google=${code}`, baseUrl() ?? url.origin));
  const user = await currentUser();
  if (!user?.admin) return NextResponse.redirect(new URL(`/login?next=${encodeURIComponent("/settings/studio")}`, baseUrl() ?? url.origin));
  const error = url.searchParams.get("error");
  if (error) { google.recordError(`${error}${url.searchParams.get("error_description") ? `: ${url.searchParams.get("error_description")}` : ""}`.slice(0, 300)); return back("error"); }
  const r = await google.finishAuth(url.searchParams.get("state") ?? "", url.searchParams.get("code") ?? "", user.email);
  if ("error" in r) { google.recordError(r.error); return back(r.kind === "state" ? "state" : "error"); }
  kickCalendarSync(); // everything confirmed before now goes on the calendar
  return back("connected");
}
