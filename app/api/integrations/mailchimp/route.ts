import { guard, json } from "@/lib/guard";
import { checkMailchimp, mailchimpConfig, mailchimpStatus, saveMailchimp } from "@/lib/mailchimp";

// The Mailchimp connection for newsletter sign-ups. Admins only. The key itself is never sent back.
export async function GET(req: Request) {
  const g = await guard(req, { admin: true });
  if ("error" in g) return g.error;
  return json(mailchimpStatus());
}

export async function PUT(req: Request) {
  const g = await guard(req, { write: true, admin: true });
  if ("error" in g) return g.error;
  const b = (await req.json().catch(() => ({}))) as { apiKey?: unknown; listId?: unknown; tag?: unknown };
  const current = mailchimpConfig();
  const apiKey = typeof b.apiKey === "string" && b.apiKey.trim() ? b.apiKey.trim() : current.apiKey;
  const listId = typeof b.listId === "string" && b.listId.trim() ? b.listId.trim() : current.listId;
  const tag = typeof b.tag === "string" && b.tag.trim() ? b.tag.trim().slice(0, 40) : current.tag;
  const check = await checkMailchimp({ apiKey, listId, tag });
  if ("error" in check) return json({ error: check.error }, 400);
  saveMailchimp({ apiKey, listId, tag });
  return json(mailchimpStatus());
}
