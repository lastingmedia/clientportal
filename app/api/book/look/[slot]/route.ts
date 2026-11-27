import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { storage } from "@/lib/storage";
import { publicLooks, readLooks } from "@/lib/studio/looks";

export const dynamic = "force-dynamic";

// A studio look's photo, for the public booking page. Only a look that is actually offered to customers can be fetched (admins can see any, to preview it in Setup).
export async function GET(_req: Request, { params }: { params: Promise<{ slot: string }> }) {
  const slot = Number((await params).slot);
  if (!Number.isInteger(slot) || slot < 0 || slot >= readLooks().length) return new NextResponse("Not found", { status: 404 });
  if (!publicLooks().some((l) => l.slot === slot) && !(await currentUser())?.admin) return new NextResponse("Not found", { status: 404 });
  const image = readLooks()[slot].image;
  const bytes = image ? await storage.get(image).catch(() => null) : null;
  if (!bytes) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(new Uint8Array(bytes), { headers: { "Content-Type": "image/webp", "Cache-Control": "public, max-age=3600", "X-Content-Type-Options": "nosniff" } });
}
