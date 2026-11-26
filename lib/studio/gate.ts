import { clientIp } from "../guard";
import { limited } from "../ratelimit";

// Abuse limits for the customer self-service endpoints. The booking's token is a bearer credential, so guessing is throttled by address (when it
// can be trusted), and what can be done with a token is throttled per token: reading is generous, changing things is tight.
export function tooMany(req: Request, token: string, kind: "read" | "act"): boolean {
  const ip = clientIp(req);
  if (ip && limited(`manage-ip:${ip}`, 240, 60_000)) return true;
  if (limited(`manage-all:${kind}`, kind === "read" ? 6000 : 1200, 3600_000)) return true; // a backstop when no address is available
  return limited(`manage-${kind}:${token.slice(0, 64)}`, kind === "read" ? 400 : 20, 3600_000);
}
export const NO_STORE = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
