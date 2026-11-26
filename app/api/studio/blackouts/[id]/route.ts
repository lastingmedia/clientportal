import { guard, json } from "@/lib/guard";
import { deleteBlackout, listBlackouts } from "@/lib/studio/setup";

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const r = deleteBlackout(id);
  return "error" in r ? json({ error: r.error }, r.status) : json(listBlackouts());
}
