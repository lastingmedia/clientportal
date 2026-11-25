import { canAccessAsset } from "@/lib/auth";
import { guard, json } from "@/lib/guard";
import { mentionCandidates } from "@/lib/mentions";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req);
  if ("error" in g) return g.error;
  if (!canAccessAsset(g.user, id)) return json({ error: "not found" }, 404);
  return json(mentionCandidates(g.user, id, new URL(req.url).searchParams.get("internal") === "1").map((c) => ({ id: c.id, label: c.label, avatarUrl: c.avatarUrl ?? null }))); // never the email
}
