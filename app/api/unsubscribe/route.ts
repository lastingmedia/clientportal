import { json } from "@/lib/guard";
import { setFrequency, verifyUnsubscribeToken } from "@/lib/notify";

// Authorized by the signed token alone (mail clients POST here for one-click unsubscribe,
// so there is no session or Origin). It can only ever turn the token's own address off.
// GET is deliberately not supported: link prefetchers must not be able to unsubscribe anyone.
export async function POST(req: Request) {
  const fromQuery = new URL(req.url).searchParams.get("token");
  const body = fromQuery ? {} : await req.json().catch(() => ({}));
  const email = verifyUnsubscribeToken(fromQuery ?? body.token);
  if (!email) return json({ error: "Link invalid" }, 400);
  setFrequency(email, "off");
  return json({ ok: true });
}
