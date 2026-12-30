import { guard, json } from "@/lib/guard";
import { getSetting } from "@/lib/settings";
import { checkSlackTokens, saveSlackTokens, slackConfigured } from "@/lib/slack-app";

// The Slack app's tokens are secrets: the browser only ever sees whether they are set, never the values.
export async function GET(req: Request) {
  const g = await guard(req, { owner: true });
  if ("error" in g) return g.error;
  return json({ connected: slackConfigured(), hasBot: !!getSetting("slack_bot_token"), hasApp: !!getSetting("slack_app_token") });
}

// { botToken, appToken } save and connect. An empty pair disconnects.
export async function POST(req: Request) {
  const g = await guard(req, { write: true, admin: true });
  if ("error" in g) return g.error;
  const b = await req.json().catch(() => ({}));
  const bot = typeof b.botToken === "string" ? b.botToken.trim() : "";
  const app = typeof b.appToken === "string" ? b.appToken.trim() : "";
  if (!bot && !app) { await saveSlackTokens(null, null); return json({ connected: false }); }
  if (!bot.startsWith("xoxb-")) return json({ error: "The bot token starts with xoxb-." }, 400);
  if (!app.startsWith("xapp-")) return json({ error: "The app-level token starts with xapp-." }, 400);
  const check = await checkSlackTokens(bot);
  if (!check.ok) return json({ error: check.error }, 400);
  await saveSlackTokens(bot, app);
  return json({ connected: true, team: check.team });
}
