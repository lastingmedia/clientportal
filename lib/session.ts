import { NextResponse } from "next/server";
import { db } from "./db";
import { SESSION_COOKIE, newToken, sha } from "./auth";
import { sessionMs } from "./settings";

// Start a signed-in session for this address and set the cookie.
export function startSession(email: string, body: object = { ok: true }) {
  const now = Date.now();
  const session = newToken();
  db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(now);
  db.prepare("INSERT INTO sessions (token_hash, email, expires_at) VALUES (?, ?, ?)").run(sha(session), email, now + sessionMs());
  db.prepare("UPDATE users SET last_login = ? WHERE email = ?").run(now, email);
  const res = NextResponse.json(body);
  res.cookies.set(SESSION_COOKIE, session, { httpOnly: true, sameSite: "lax", secure: (process.env.APP_URL ?? "").startsWith("https"), path: "/", maxAge: sessionMs() / 1000 });
  return res;
}
