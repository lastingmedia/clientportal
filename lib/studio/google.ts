import crypto from "node:crypto";
import { db } from "../db";
import { getSetting, setSetting } from "../settings";
import { log } from "../log";
import { baseUrl } from "../notify";
import * as mail from "./mail";
import { localFromMs } from "./time";

// Google Calendar over plain HTTPS (no SDK), like the Stripe client. Two jobs: read free/busy so outside events block bookings, and push
// booking events to the studio calendars. Everything degrades to a no-op when Google isn't connected, so an outage or an unconfigured client
// never blocks a booking. The OAuth client comes from the environment (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET); the tokens Google hands back
// are stored in the database's `secrets` table and are never returned by any endpoint. The GOOGLE_*_URL / GOOGLE_API_BASE overrides exist so
// tests can point at a local fake Google; they are ignored in production.
const dev = () => process.env.NODE_ENV !== "production";
export const clean = (id: unknown) => String(id ?? "").replace(/[\s ​-‍⁠﻿]+/g, "").replace(/^mailto:/i, ""); // invisible characters ride along when an ID is copied from a web page
const clientId = () => clean(process.env.GOOGLE_CLIENT_ID);
const clientSecret = () => clean(process.env.GOOGLE_CLIENT_SECRET);
const authUrl = () => (dev() && process.env.GOOGLE_AUTH_URL) || "https://accounts.google.com/o/oauth2/v2/auth";
const tokenUrl = () => (dev() && process.env.GOOGLE_TOKEN_URL) || "https://oauth2.googleapis.com/token";
const apiBase = () => ((dev() && process.env.GOOGLE_API_BASE) || "https://www.googleapis.com/calendar/v3").replace(/\/$/, "");
// calendar.events writes the studio's events; calendar.freebusy reads the studios' free/busy without event details
const SCOPE = "https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.freebusy";
export const BUSY_HORIZON_DAYS = 60;
const busyTtlMs = () => ((dev() && Number(process.env.STUDIO_BUSY_TTL_SECONDS)) || 300) * 1000;
const STATE_TTL_MS = 10 * 60_000, REFRESH_BUFFER_MS = 5 * 60_000, GOOD_COPY_MS = 24 * 3600_000;

export const isConfigured = () => clientId() !== "" && clientSecret() !== "";
// Google client IDs look like 1234567890-abc123.apps.googleusercontent.com. Anything else (an email or a calendar ID pasted into the wrong place) gets "invalid_client".
export const isValidClientId = () => /^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/i.test(clientId());
export const redirectUri = () => `${baseUrl() ?? "https://your-site"}/api/google/oauth-callback`;

export type Err = { message: string; status: number; code: string };
export type Res<T = Record<string, any>> = { ok: true; data: T } | { ok: false; error: Err }; // eslint-disable-line @typescript-eslint/no-explicit-any

// ---- the connection (tokens) -------------------------------------------------------------------------------------------------
type Conn = { access_token: string; refresh_token: string; expires_at: number };
const SECRET = "google_connection";
function getConn(): Conn | null {
  const r = db.prepare("SELECT value FROM secrets WHERE name = ?").get(SECRET) as { value: string } | undefined;
  try { const c = r ? JSON.parse(r.value) : null; return c?.refresh_token ? c : null; } catch { return null; }
}
const putConn = (c: Conn) => db.prepare("INSERT INTO secrets (name, value) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value").run(SECRET, JSON.stringify(c));
export const disconnect = () => { db.prepare("DELETE FROM secrets WHERE name = ?").run(SECRET); db.prepare("DELETE FROM studio_busy_cache").run(); };
export const isConnected = () => getConn() !== null;
export const lastError = () => getSetting("studio_google_last_error");
const setLastError = (m: string | null) => setSetting("studio_google_last_error", m);
export const recordError = (m: string) => setLastError(m);

// ---- OAuth -------------------------------------------------------------------------------------------------------------------
// The state is single-use, expires in 10 minutes, and is bound to the admin who started it (the callback must carry that admin's session).
export function startAuth(userEmail: string): { url: string } | { error: string } {
  if (!isConfigured()) return { error: "Google isn't set up on the server yet: set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET." };
  if (!isValidClientId()) return { error: "GOOGLE_CLIENT_ID doesn't look like a Google OAuth client ID (it should end in .apps.googleusercontent.com)." };
  if (!baseUrl()) return { error: "APP_URL must be set so Google can send you back here." };
  const state = crypto.randomBytes(24).toString("base64url");
  db.prepare("DELETE FROM studio_oauth_state WHERE created_at < ?").run(Date.now() - STATE_TTL_MS);
  db.prepare("INSERT INTO studio_oauth_state (state, user_email, created_at) VALUES (?, ?, ?)").run(state, userEmail, Date.now());
  const q = new URLSearchParams({ client_id: clientId(), redirect_uri: redirectUri(), response_type: "code", scope: SCOPE, access_type: "offline", prompt: "consent", state }); // prompt=consent forces a refresh token every time, not just on the very first consent
  return { url: `${authUrl()}?${q}` };
}

async function tokenRequest(body: Record<string, string>): Promise<Res> {
  let res: Response;
  try { res = await fetch(tokenUrl(), { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(body), signal: AbortSignal.timeout(30_000) }); }
  catch (e) { return { ok: false, error: { message: (e as Error).message || "Network error", status: 0, code: "network" } }; }
  const data = await res.json().catch(() => null);
  if (!res.ok) return { ok: false, error: { message: String(data?.error_description ?? "Google OAuth returned an unexpected error."), status: res.status, code: String(data?.error ?? "oauth_error") } };
  return data && typeof data === "object" ? { ok: true, data } : { ok: false, error: { message: "Google OAuth returned an unexpected response.", status: res.status, code: "oauth_error" } };
}

export async function finishAuth(state: string, code: string, userEmail: string): Promise<{ ok: true } | { error: string; kind: "state" | "google" }> {
  const row = state ? (db.prepare("SELECT user_email, created_at FROM studio_oauth_state WHERE state = ?").get(state) as { user_email: string; created_at: number } | undefined) : undefined;
  if (state) db.prepare("DELETE FROM studio_oauth_state WHERE state = ?").run(state); // single use, whatever happens next
  if (!row || Date.now() - row.created_at > STATE_TTL_MS || row.user_email !== userEmail) return { error: "That connection attempt expired or didn't come from you. Try again.", kind: "state" };
  const r = await tokenRequest({ code, client_id: clientId(), client_secret: clientSecret(), redirect_uri: redirectUri(), grant_type: "authorization_code" });
  if (!r.ok) return { error: r.error.message, kind: "google" };
  if (!r.data.refresh_token) return { error: "Google did not return a refresh token. Remove this app in your Google Account's third-party access settings and connect again.", kind: "google" };
  putConn({ access_token: String(r.data.access_token), refresh_token: String(r.data.refresh_token), expires_at: Date.now() + Number(r.data.expires_in ?? 3600) * 1000 });
  setLastError(null);
  return { ok: true };
}

// Refreshes ~5 minutes before expiry rather than waiting for a 401. Google only returns a new refresh token on first consent, so an old one is never overwritten with nothing.
// invalid_grant means access was revoked: the stale connection is cleared (so the admin sees "not connected" and not a silent loop) and the team is told.
async function accessToken(): Promise<{ ok: true; token: string } | { ok: false; error: Err }> {
  const c = getConn();
  if (!c) return { ok: false, error: { message: "Google Calendar is not connected.", status: 0, code: "not_connected" } };
  if (c.expires_at > Date.now() + REFRESH_BUFFER_MS) return { ok: true, token: c.access_token };
  const r = await tokenRequest({ refresh_token: c.refresh_token, client_id: clientId(), client_secret: clientSecret(), grant_type: "refresh_token" });
  if (!r.ok) {
    if (r.error.code === "invalid_grant") {
      disconnect();
      setLastError("Google stopped accepting the studio's calendar access (invalid_grant).");
      mail.alert("google_invalid_grant", "Google Calendar was disconnected", "Google stopped accepting the portal's calendar access (invalid_grant), so it has been disconnected. Until it's reconnected, bookings won't sync to Google and the booking page stops checking the studio calendars, so double bookings are possible.\n\nUsual causes: the Google Cloud OAuth consent screen is still in \"Testing\" (Google cancels access after 7 days: set it to \"In production\"), access was removed in the Google account's security settings, or that account's password changed.\n\nTo fix: Studio setup > Google Calendar > Connect.");
    }
    return { ok: false, error: r.error };
  }
  putConn({ ...c, access_token: String(r.data.access_token), expires_at: Date.now() + Number(r.data.expires_in ?? 3600) * 1000 });
  return { ok: true, token: String(r.data.access_token) };
}

export async function api(method: "GET" | "POST" | "PATCH" | "DELETE", path: string, body?: unknown, query: Record<string, string> = {}): Promise<Res> {
  const t = await accessToken();
  if (!t.ok) return t;
  const qs = new URLSearchParams(query).toString();
  let res: Response;
  try { res = await fetch(`${apiBase()}${path}${qs ? `?${qs}` : ""}`, { method, headers: { Authorization: `Bearer ${t.token}`, "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15_000) }); }
  catch (e) { return { ok: false, error: { message: (e as Error).message || "Network error", status: 0, code: "network" } }; }
  const data = await res.json().catch(() => null);
  if (!res.ok) return { ok: false, error: { message: String(data?.error?.message ?? "Google Calendar returned an unexpected error."), status: res.status, code: String(data?.error?.status ?? "") } };
  return { ok: true, data: data && typeof data === "object" ? data : {} };
}

// ---- which calendar is whose -------------------------------------------------------------------------------------------------
export const defaultCalendarId = () => clean(getSetting("studio_google_calendar_id")) || "primary";
// A studio's own calendar, falling back to the default one. Stored on the booking at creation, so its event can still be updated or deleted if the studio's calendar later changes.
export const calendarForRoom = (room: { google_calendar_id?: string | null } | undefined) => clean(room?.google_calendar_id) || defaultCalendarId();

// Every calendar availability depends on: each active studio's calendar.
export function watchedCalendars(): string[] {
  const ids: string[] = [];
  for (const r of db.prepare("SELECT google_calendar_id FROM studio_rooms WHERE active = 1").all() as { google_calendar_id: string }[]) ids.push(calendarForRoom(r));
  return [...new Set(ids.filter(Boolean))];
}
// A human name for a calendar ("Studio C calendar"): Google's IDs mean nothing to staff.
export function calendarLabel(id: string): string {
  const c = clean(id);
  if (!c || c === "primary" || c === defaultCalendarId()) return "the main Google calendar";
  const room = (db.prepare("SELECT name FROM studio_rooms WHERE google_calendar_id = ?").get(c) as { name: string } | undefined);
  if (room) return `${room.name} calendar`;
  return c;
}

// ---- free/busy: refreshed over the network, read synchronously ---------------------------------------------------------------
// The availability engine is synchronous (it runs inside write transactions), so it only ever READS the cache. Whatever is about to compute
// availability calls `await refreshBusy()` first. External events must block bookings, so this fails CLOSED once Google is connected: if a fresh
// lookup fails, the last good answer (up to 24 hours old) is used and the team is alerted; with no usable answer at all, the whole horizon counts
// as busy for that calendar, so no slot is offered that might collide with maintenance. With Google not connected there are no external events to respect.
type Raw = { start: string; end: string }[];
let inflight: Promise<void> | null = null;

export function refreshBusy(force = false): Promise<void> {
  if (!isConnected()) return Promise.resolve();
  if (inflight) return inflight;
  inflight = doRefresh(force).catch((e) => log.error("free/busy refresh failed", e)).finally(() => { inflight = null; });
  return inflight;
}

async function doRefresh(force: boolean) {
  const ids = watchedCalendars();
  const now = Date.now(), ttl = busyTtlMs();
  const rows = new Map((db.prepare("SELECT * FROM studio_busy_cache").all() as { calendar_id: string; busy: string | null; good_at: number | null; error: string | null; fetched_at: number }[]).map((r) => [r.calendar_id, r]));
  const stale = ids.filter((id) => { const r = rows.get(id); return force || !r || now - r.fetched_at > (r.error ? Math.min(ttl, 60_000) : ttl); }); // retry sooner than the normal window while something's wrong
  if (!stale.length) return;

  const timeMin = new Date(now - 24 * 3600_000).toISOString(), timeMax = new Date(now + (BUSY_HORIZON_DAYS + 2) * 24 * 3600_000).toISOString();
  const query = (chunk: string[]) => api("POST", "/freeBusy", { timeMin, timeMax, items: chunk.map((id) => ({ id })) });
  const results = new Map<string, Res>();
  // freeBusy takes up to 50 calendars a call. Google rejects the WHOLE call when one ID is invalid, so a rejected batch is retried one by one:
  // one bad calendar must never block every studio.
  for (let i = 0; i < stale.length; i += 50) {
    const chunk = stale.slice(i, i + 50), r = await query(chunk);
    if (!r.ok && chunk.length > 1 && r.error.status === 400) for (const id of chunk) results.set(id, await query([id]));
    else for (const id of chunk) results.set(id, r);
  }

  const problems: string[] = [];
  const save = db.prepare(`INSERT INTO studio_busy_cache (calendar_id, busy, good_at, error, fetched_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(calendar_id) DO UPDATE SET busy = excluded.busy, good_at = excluded.good_at, error = excluded.error, fetched_at = excluded.fetched_at`);
  for (const id of stale) {
    const r = results.get(id)!, old = rows.get(id);
    const cal = r.ok ? r.data.calendars?.[id] : undefined;
    let err = "";
    if (!r.ok) err = r.error.message + (r.error.status === 400 ? " (Google doesn't recognise this calendar ID. Check it in Studio setup: it must be a Google Calendar ID, or the Google account email of someone who shares their calendar with the connected account.)" : "");
    else if (cal?.errors?.length) err = `Google reported "${cal.errors[0].reason ?? "unknown"}" for this calendar (not shared with the connected account, or the wrong ID).`;
    else if (!cal) err = "The calendar was missing from Google's response.";
    if (!err) { save.run(id, JSON.stringify(cal.busy ?? []), now, null, now); continue; }
    save.run(id, old?.busy ?? null, old?.good_at ?? null, err, now); // keep the last good copy, remember why this one failed
    const haveGood = old?.busy && old.good_at && now - old.good_at < GOOD_COPY_MS;
    problems.push(`${calendarLabel(id)}${calendarLabel(id) === id ? "" : ` (${id})`}: ${err} ${haveGood ? "Using the last good copy (under 24h old)." : "NO recent data: all slots on this calendar are blocked until it's fixed."}`);
  }
  if (problems.length) mail.alert("google_freebusy", "Calendar availability lookup failed", problems.join("\n"));
}

export const invalidateBusy = () => { db.prepare("UPDATE studio_busy_cache SET fetched_at = 0").run(); };

export type Block = { start: string; end: string };
const wholeHorizon = (): Block => ({ start: localFromMs(Date.now() - 24 * 3600_000), end: localFromMs(Date.now() + (BUSY_HORIZON_DAYS + 2) * 24 * 3600_000) });
// Busy blocks for one calendar as studio wall-clock times. Synchronous: reads the cache only (see above).
export function busyBlocks(calendarId: string): Block[] {
  const id = clean(calendarId);
  if (!id || !isConnected()) return [];
  const r = db.prepare("SELECT busy, good_at, error FROM studio_busy_cache WHERE calendar_id = ?").get(id) as { busy: string | null; good_at: number | null; error: string | null } | undefined;
  if (!r || r.busy === null || (r.error && (!r.good_at || Date.now() - r.good_at > GOOD_COPY_MS))) return [wholeHorizon()]; // fail closed
  try { return (JSON.parse(r.busy) as Raw).filter((b) => b.start && b.end).map((b) => ({ start: localFromMs(Date.parse(b.start)), end: localFromMs(Date.parse(b.end)) })); }
  catch { return [wholeHorizon()]; }
}

// For the readiness check: ok, or unreadable (no usable free/busy data, so every time on that calendar is being blocked).
export function calendarStatus(id: string): "not_connected" | "ok" | "unreadable" | "pending" {
  if (!isConnected()) return "not_connected";
  const r = db.prepare("SELECT busy, good_at, error FROM studio_busy_cache WHERE calendar_id = ?").get(clean(id)) as { busy: string | null; good_at: number | null; error: string | null } | undefined;
  if (!r) return "pending";
  return r.busy !== null && (!r.error || (!!r.good_at && Date.now() - r.good_at < GOOD_COPY_MS)) ? "ok" : "unreadable";
}
export const calendarError = (id: string) => (db.prepare("SELECT error FROM studio_busy_cache WHERE calendar_id = ?").get(clean(id)) as { error: string | null } | undefined)?.error ?? null;

// Remove [start, end) from a list of busy blocks: stops a booking's own Google event from blocking its own reschedule.
export function subtractInterval(blocks: Block[], start: string, end: string): Block[] {
  const out: Block[] = [];
  for (const b of blocks) {
    if (!(b.start < end && start < b.end)) { out.push(b); continue; }
    if (b.start < start) out.push({ start: b.start, end: start });
    if (b.end > end) out.push({ start: end, end: b.end });
  }
  return out;
}

// ---- what is on the calendars: read for the home screens ---------------------------------------------------------------------
export type CalendarEvent = { eventId: string; calendarId: string; roomName: string; summary: string; start: string; end: string; allDay: boolean; link: string | null; attendees: string[] };
type GEvent = { id?: string; status?: string; htmlLink?: string; summary?: string; attendees?: { email?: string }[]; start?: { date?: string; dateTime?: string }; end?: { date?: string; dateTime?: string } };

// One Google event as a studio event: times in studio wall-clock time, all-day events as the whole date. Null when it has no usable time.
function toEvent(e: GEvent, calendarId: string): CalendarEvent | null {
  const allDay = !!e.start?.date && !e.start?.dateTime;
  const start = allDay ? `${e.start?.date} 00:00:00` : e.start?.dateTime ? localFromMs(Date.parse(e.start.dateTime)) : "";
  const end = allDay ? `${e.end?.date} 00:00:00` : e.end?.dateTime ? localFromMs(Date.parse(e.end.dateTime)) : "";
  if (!start || !end) return null;
  const room = db.prepare("SELECT name FROM studio_rooms WHERE google_calendar_id = ?").get(calendarId) as { name: string } | undefined;
  return { eventId: e.id ?? "", calendarId, roomName: room?.name ?? calendarLabel(calendarId), summary: (e.summary ?? "").trim(), start, end, allDay, link: e.htmlLink ?? null, attendees: (e.attendees ?? []).map((a) => (a.email ?? "").trim().toLowerCase()).filter(Boolean) };
}

// Events on every studio calendar that start on a studio date from `from` to `to`, inclusive, sorted by start. A calendar that can't be
// read is reported in `problems`; the others still come back.
export async function eventsBetween(from: string, to: string): Promise<{ events: CalendarEvent[]; problems: string[] }> {
  if (!isConnected()) return { events: [], problems: ["Google Calendar isn't connected, so upcoming sessions can't be shown. Connect it in Settings > Studio."] };
  // A wide UTC window, trimmed to studio dates below, so a time zone can't drop an event at either edge.
  const timeMin = new Date(Date.parse(`${from}T00:00:00Z`) - 86400_000).toISOString();
  const timeMax = new Date(Date.parse(`${to}T00:00:00Z`) + 2 * 86400_000).toISOString();
  const events: CalendarEvent[] = [], problems: string[] = [];
  for (const cal of watchedCalendars()) {
    const r = await api("GET", `/calendars/${encodeURIComponent(cal)}/events`, undefined, { timeMin, timeMax, singleEvents: "true", orderBy: "startTime", maxResults: "250" });
    if (!r.ok) { problems.push(`${calendarLabel(cal)}: ${r.error.message}`); continue; }
    for (const e of (r.data.items ?? []) as GEvent[]) {
      if (e.status === "cancelled") continue;
      const ev = toEvent(e, cal);
      if (!ev) continue;
      const date = ev.start.slice(0, 10);
      if (date < from || date > to) continue;
      events.push(ev);
    }
  }
  events.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  return { events, problems };
}

// One event by its ID, for a booking that was put on a calendar. Null when the event is gone or cancelled, or when Google can't be read.
export async function eventFor(calendarId: string, eventId: string): Promise<CalendarEvent | null> {
  if (!isConnected() || !calendarId || !eventId) return null;
  const r = await api("GET", `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`);
  if (!r.ok) return null;
  const e = r.data as GEvent;
  if (e.status === "cancelled") return null;
  return toEvent(e, calendarId);
}
