import crypto from "node:crypto";
import { db } from "../db";
import { baseUrl } from "../notify";
import { log } from "../log";
import { studioTz, localToUtcMs, localFromMs, addMinutes } from "../studio/time";

// The kickoff calendar: one Google account (hello@lastingmedia.com) whose calendar shows when the team is free and gets the kickoff
// events. Signed in once by an owner, tokens kept in the database and never returned. Same Google OAuth client as the others, its own
// redirect address. Nothing here runs unless it has been connected.
const cid = () => (process.env.GOOGLE_CLIENT_ID ?? "").replace(/\s+/g, "");
const csecret = () => (process.env.GOOGLE_CLIENT_SECRET ?? "").replace(/\s+/g, "");
const SECRET = "scheduler_google";
const SCOPES = ["https://www.googleapis.com/auth/calendar.events", "https://www.googleapis.com/auth/calendar.freebusy"];
const STATE_TTL = 10 * 60_000;
export const schedulerRedirect = () => `${baseUrl() ?? ""}/api/scheduler/google/callback`;

type Tokens = { access_token: string; refresh_token: string; expires_at: number };
const getTokens = (): Tokens | null => {
  const r = db.prepare("SELECT value FROM secrets WHERE name = ?").get(SECRET) as { value: string } | undefined;
  try { const t = r ? (JSON.parse(r.value) as Tokens) : null; return t?.refresh_token ? t : null; } catch { return null; }
};
const putTokens = (t: Tokens) => db.prepare("INSERT INTO secrets (name, value) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value").run(SECRET, JSON.stringify(t));
export const schedulerConnected = () => getTokens() !== null;
export const disconnectScheduler = () => db.prepare("DELETE FROM secrets WHERE name = ?").run(SECRET);

export function startSchedulerAuth(userEmail: string): { url: string } | { error: string } {
  if (!cid() || !csecret()) return { error: "Google isn't set up on the server yet (GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET)." };
  if (!baseUrl()) return { error: "APP_URL must be set so Google can send you back here." };
  const state = crypto.randomBytes(24).toString("base64url");
  db.prepare("DELETE FROM studio_oauth_state WHERE created_at < ?").run(Date.now() - STATE_TTL);
  db.prepare("INSERT INTO studio_oauth_state (state, user_email, created_at) VALUES (?, ?, ?)").run(state, userEmail, Date.now());
  const q = new URLSearchParams({ client_id: cid(), redirect_uri: schedulerRedirect(), response_type: "code", scope: SCOPES.join(" "), access_type: "offline", prompt: "consent", state, login_hint: "hello@lastingmedia.com" });
  return { url: `https://accounts.google.com/o/oauth2/v2/auth?${q}` };
}

async function tokenCall(body: Record<string, string>): Promise<{ ok: true; data: Record<string, any> } | { ok: false; error: string; revoked: boolean }> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const res = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: cid(), client_secret: csecret(), ...body }), signal: AbortSignal.timeout(20_000) }).catch((e: Error) => ({ ok: false, status: 0, json: async () => ({ error_description: e.message }) }) as unknown as Response);
  const data = await res.json().catch(() => null);
  if (!res.ok) return { ok: false, error: String(data?.error_description ?? "Google returned an error."), revoked: data?.error === "invalid_grant" };
  return { ok: true, data: data ?? {} };
}

export async function finishSchedulerAuth(state: string, code: string, userEmail: string): Promise<{ ok: true } | { error: string }> {
  const row = state ? (db.prepare("SELECT user_email, created_at FROM studio_oauth_state WHERE state = ?").get(state) as { user_email: string; created_at: number } | undefined) : undefined;
  if (state) db.prepare("DELETE FROM studio_oauth_state WHERE state = ?").run(state);
  if (!row || Date.now() - row.created_at > STATE_TTL || row.user_email !== userEmail) return { error: "That sign-in expired or didn't come from you. Try again." };
  const t = await tokenCall({ code, grant_type: "authorization_code", redirect_uri: schedulerRedirect() });
  if (!t.ok) return { error: t.error };
  if (!t.data.refresh_token) return { error: "Google didn't return a refresh token. Remove this app from the account's third-party access and connect again." };
  putTokens({ access_token: String(t.data.access_token), refresh_token: String(t.data.refresh_token), expires_at: Date.now() + Number(t.data.expires_in ?? 3600) * 1000 });
  return { ok: true };
}

async function accessToken(): Promise<string | null> {
  const t = getTokens();
  if (!t) return null;
  if (t.expires_at - 60_000 > Date.now()) return t.access_token;
  const r = await tokenCall({ refresh_token: t.refresh_token, grant_type: "refresh_token" });
  if (!r.ok) { log.error("kickoff calendar: token refresh failed", r.error); return null; }
  const next = { ...t, access_token: String(r.data.access_token), expires_at: Date.now() + Number(r.data.expires_in ?? 3600) * 1000 };
  putTokens(next);
  return next.access_token;
}

const CAL = "https://www.googleapis.com/calendar/v3";
// The studio-time window's busy periods on the kickoff calendar, as [startMs, endMs] pairs. Null when it can't be read (so nothing is offered).
export async function busyBetween(fromMs: number, toMs: number): Promise<[number, number][] | null> {
  const tok = await accessToken();
  if (!tok) return null;
  const res = await fetch(`${CAL}/freeBusy`, { method: "POST", headers: { Authorization: `Bearer ${tok}`, "Content-Type": "application/json" },
    body: JSON.stringify({ timeMin: new Date(fromMs).toISOString(), timeMax: new Date(toMs).toISOString(), items: [{ id: "primary" }] }), signal: AbortSignal.timeout(20_000) }).catch(() => null);
  const data = res && res.ok ? await res.json().catch(() => null) : null;
  if (!data) { log.error("kickoff calendar: free/busy failed"); return null; }
  return ((data.calendars?.primary?.busy ?? []) as { start: string; end: string }[]).map((b) => [Date.parse(b.start), Date.parse(b.end)]);
}

// Bookable one-hour starts for the next two weeks: weekdays, 9:00 to 3:00 (the hour starting 3:00 ends at 4:00), at least a day ahead.
export async function kickoffSlots(): Promise<{ connected: boolean; slots: { start: string; label: string }[] }> {
  if (!schedulerConnected()) return { connected: false, slots: [] };
  const now = Date.now();
  const tz = studioTz();
  const today = localFromMs(now).slice(0, 10);
  const candidates: string[] = [];
  for (let d = 0; d <= 16; d++) {
    const day = localFromMs(Date.parse(`${today}T12:00:00Z`) + d * 86400_000).slice(0, 10);
    const dow = new Date(Date.parse(`${day}T12:00:00Z`)).getUTCDay();
    if (dow === 0 || dow === 6) continue;
    for (let h = 9; h <= 15; h++) candidates.push(`${day} ${String(h).padStart(2, "0")}:00:00`);
  }
  const from = now + 86400_000, to = localToUtcMs(candidates[candidates.length - 1]) + 3600_000;
  const busy = await busyBetween(from, to);
  if (busy === null) return { connected: true, slots: [] };
  const free = candidates.filter((c) => {
    const s = localToUtcMs(c), e = s + 3600_000;
    return s >= from && !busy.some(([bs, be]) => s < be && e > bs);
  }).slice(0, 40);
  return { connected: true, slots: free.map((start) => ({ start, label: `${start.slice(0, 10)} ${start.slice(11, 16)} ${tz}` })) };
}

// Creates the kickoff event on the kickoff calendar, with the client's person invited. Returns the Google event id.
export async function bookKickoff(o: { start: string; summary: string; attendees: string[]; description: string }): Promise<{ ok: true; eventId: string } | { error: string }> {
  const tok = await accessToken();
  if (!tok) return { error: "The kickoff calendar isn't connected right now. Please contact us to set up the call." };
  const tz = studioTz();
  const startIso = new Date(localToUtcMs(o.start)).toISOString();
  const endIso = new Date(localToUtcMs(addMinutes(o.start, 60))).toISOString();
  const res = await fetch(`${CAL}/calendars/primary/events?sendUpdates=all`, { method: "POST", headers: { Authorization: `Bearer ${tok}`, "Content-Type": "application/json" },
    body: JSON.stringify({ summary: o.summary, description: o.description, start: { dateTime: startIso, timeZone: tz }, end: { dateTime: endIso, timeZone: tz }, attendees: o.attendees.map((email) => ({ email })) }), signal: AbortSignal.timeout(20_000) }).catch(() => null);
  const data = res && res.ok ? await res.json().catch(() => null) : null;
  if (!data?.id) { log.error("kickoff calendar: could not create the event"); return { error: "We couldn't book that time just now. Please pick another." }; }
  return { ok: true, eventId: String(data.id) };
}
