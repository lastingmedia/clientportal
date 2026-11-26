import { NextResponse } from "next/server";
import { tooMany } from "@/lib/studio/gate";
import { icsFor } from "@/lib/studio/manage";

export const dynamic = "force-dynamic";

// The booking as a calendar file (Apple Calendar, Outlook, anything that reads .ics). Only for a confirmed booking.
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (tooMany(req, token, "read")) return new NextResponse("Too many requests.", { status: 429 });
  const f = icsFor(token);
  if (!f) return new NextResponse("Booking not found.", { status: 404 });
  return new NextResponse(f.body, { headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": `attachment; filename="${f.filename}"`, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}
