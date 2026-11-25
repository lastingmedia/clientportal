import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { guard, json } from "@/lib/guard";
import { storage } from "@/lib/storage";

// Anyone signed in can see a profile picture (they already see the person's name or email next to it).
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req);
  if ("error" in g) return g.error;
  const u = db.prepare("SELECT avatar FROM users WHERE id = ? AND active = 1").get(id) as { avatar: string | null } | undefined;
  if (!u?.avatar) return json({ error: "not found" }, 404);
  const bytes = await storage.get(u.avatar).catch(() => null);
  if (!bytes) return json({ error: "not found" }, 404);
  return new NextResponse(new Uint8Array(bytes), { headers: { "Content-Type": "image/webp", "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" } });
}
