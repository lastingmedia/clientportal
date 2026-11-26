import { NextResponse } from "next/server";
import { currentUser, type User } from "./auth";

export const json = (body: unknown, status = 200) => NextResponse.json(body, { status });

// Browsers always send Origin on cross-site and same-site POST/PATCH/DELETE; require it to match.
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return false;
  let host: string;
  try { host = new URL(origin).host; } catch { return false; }
  const allowed = new Set([req.headers.get("host") ?? ""]);
  if (process.env.APP_URL) try { allowed.add(new URL(process.env.APP_URL).host); } catch {}
  return allowed.has(host);
}

export function appBase(req: Request): string | null {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  if (process.env.NODE_ENV !== "production") return new URL(req.url).origin; // dev convenience only
  return null; // never trust the Host header for links sent by email in production
}

type Result = { user: User } | { error: NextResponse };

// Authenticate; `write` also enforces the same-origin check; `owner` restricts to the team; `admin` to admins only.
export async function guard(req: Request, opts: { write?: boolean; owner?: boolean; admin?: boolean } = {}): Promise<Result> {
  if (opts.write && !sameOrigin(req)) return { error: json({ error: "forbidden" }, 403) };
  const user = await currentUser();
  if (!user) return { error: json({ error: "unauthorized" }, 401) };
  if (opts.owner && !user.owner) return { error: json({ error: "forbidden" }, 403) };
  if (opts.admin && !user.admin) return { error: json({ error: "forbidden" }, 403) };
  return { user };
}

// The caller's IP, but only when it can be trusted. X-Forwarded-For is just a header: without a proxy in
// front that overwrites it, anyone can forge it. With TRUST_PROXY=1 we take the entry added by our own
// proxy (the one TRUST_PROXY_HOPS from the right; default 1), which a client cannot influence. Otherwise
// there is no usable IP and callers must not rate-limit by IP (everyone would share one bucket).
export function clientIp(req: Request): string | null {
  if (process.env.TRUST_PROXY !== "1") return null;
  const parts = (req.headers.get("x-forwarded-for") ?? "").split(",").map((p) => p.trim()).filter(Boolean);
  const hops = Math.max(1, Number(process.env.TRUST_PROXY_HOPS) || 1);
  return parts.length >= hops ? parts[parts.length - hops] : null;
}
