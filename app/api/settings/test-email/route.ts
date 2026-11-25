import { guard, json } from "@/lib/guard";
import { limited } from "@/lib/ratelimit";
import { sendMail } from "@/lib/mail";
import { workspaceName } from "@/lib/settings";

// Sends a test message to the signed-in admin and reports exactly what the mail server said.
export async function POST(req: Request) {
  const g = await guard(req, { write: true });
  if ("error" in g) return g.error;
  if (!g.user.admin) return json({ error: "forbidden" }, 403);
  if (limited(`testmail:${g.user.email}`, 5, 10 * 60_000)) return json({ error: "Too many test emails. Try again in a few minutes." }, 429);
  try {
    await sendMail(g.user.email, `Test email from ${workspaceName()}`, "If you can read this, outgoing email is working.");
    return json({ ok: true, to: g.user.email, mode: process.env.SMTP_URL ? "smtp" : "console" });
  } catch (e) {
    return json({ error: (e as Error).message.slice(0, 300) }, 502);
  }
}
