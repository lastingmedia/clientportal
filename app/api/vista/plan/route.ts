import { json } from "@/lib/guard";
import { importPlan, importTokenOk } from "@/lib/reports/vista";

export const dynamic = "force-dynamic";

// The weekly job reads this: which clients have Vista profiles, and their profile ids. Needs the import token.
export async function GET(req: Request) {
  if (!importTokenOk(req)) return json({ error: "unauthorized" }, 401);
  return json({ clients: importPlan() });
}
