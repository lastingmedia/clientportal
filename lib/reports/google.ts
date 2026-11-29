import crypto from "node:crypto";
import { db } from "../db";
import { baseUrl } from "../notify";
import { log } from "../log";

// Per-client Google connections for the Reports section. Each client signs in with their own Google account, which gives read-only
// access to their Google Analytics 4 property and their YouTube channel. Tokens live in the database and are never returned by any endpoint.
// Uses the same Google OAuth client as the studio calendar (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET), with its own redirect address.

const cid = () => (process.env.GOOGLE_CLIENT_ID ?? "").replace(/\s+/g, "");
const csecret = () => (process.env.GOOGLE_CLIENT_SECRET ?? "").replace(/\s+/g, "");
export const SCOPES = [
  "https://www.googleapis.com/auth/analytics.readonly",
  "https://www.googleapis.com/auth/yt-analytics.readonly",
  "https://www.googleapis.com/auth/youtube.readonly",
];
export const reportsConfigured = () => cid() !== "" && csecret() !== "";
export const reportsRedirectUri = () => `${baseUrl() ?? ""}/api/reports/google/callback`;
const STATE_TTL_MS = 10 * 60_000, CACHE_TTL_MS = 6 * 3600_000, REFRESH_BUFFER_MS = 60_000;

export type Provider = "ga4" | "youtube";
export const PROVIDERS: Provider[] = ["ga4", "youtube"];
export type Tokens = { access_token: string; refresh_token: string; expires_at: number };
export type Period = Record<string, number>;
export type Figures = {
  ga4: { name: string; current: Period; previous: Period } | null;
  youtube: { name: string; current: Period; previous: Period } | null;
  fetchedAt: number;
  errors: string[];
  reconnect: boolean; // Google no longer accepts this connection: the client needs to connect again
};

// ---- the grant -------------------------------------------------------------------------------------------------------------
const grantRow = (clientId: string) => db.prepare("SELECT tokens FROM report_grants WHERE client_id = ?").get(clientId) as { tokens: string } | undefined;
export const isConnected = (clientId: string) => !!grantRow(clientId);
const saveTokens = (clientId: string, t: Tokens) => db.prepare("UPDATE report_grants SET tokens = ? WHERE client_id = ?").run(JSON.stringify(t), clientId);

export function startReportsAuth(clientId: string, userEmail: string): { url: string } | { error: string } {
  if (!reportsConfigured()) return { error: "Google isn't set up on the server yet, so Reports can't connect. Ask the team to add the Google sign-in settings." };
  if (!baseUrl()) return { error: "APP_URL must be set so Google can send you back here." };
  const state = crypto.randomBytes(24).toString("base64url");
  db.prepare("DELETE FROM report_oauth_state WHERE created_at < ?").run(Date.now() - STATE_TTL_MS);
  db.prepare("INSERT INTO report_oauth_state (state, client_id, user_email, created_at) VALUES (?, ?, ?, ?)").run(state, clientId, userEmail, Date.now());
  const q = new URLSearchParams({ client_id: cid(), redirect_uri: reportsRedirectUri(), response_type: "code", scope: SCOPES.join(" "), access_type: "offline", prompt: "consent", include_granted_scopes: "true", state });
  return { url: `https://accounts.google.com/o/oauth2/v2/auth?${q}` };
}

// Exchanges the code and keeps the tokens. The state is single use, expires, and must belong to the person who started it.
export async function finishReportsAuth(state: string, code: string, userEmail: string): Promise<{ ok: true; clientId: string } | { error: string }> {
  const row = state ? (db.prepare("SELECT client_id, user_email, created_at FROM report_oauth_state WHERE state = ?").get(state) as { client_id: string; user_email: string; created_at: number } | undefined) : undefined;
  if (state) db.prepare("DELETE FROM report_oauth_state WHERE state = ?").run(state);
  if (!row || Date.now() - row.created_at > STATE_TTL_MS || row.user_email !== userEmail) return { error: "That connection attempt expired or didn't come from you. Try again." };
  const t = await tokenRequest({ code, grant_type: "authorization_code", redirect_uri: reportsRedirectUri() });
  if (!t.ok) return { error: t.error };
  if (!t.data.refresh_token) return { error: "Google didn't return a refresh token. Remove this app from your Google Account's third-party access and connect again." };
  db.prepare("INSERT INTO report_grants (client_id, tokens, connected_at) VALUES (?, ?, ?) ON CONFLICT(client_id) DO UPDATE SET tokens = excluded.tokens, connected_at = excluded.connected_at")
    .run(row.client_id, JSON.stringify({ access_token: t.data.access_token, refresh_token: t.data.refresh_token, expires_at: Date.now() + Number(t.data.expires_in ?? 3600) * 1000 }), Date.now());
  return { ok: true, clientId: row.client_id };
}

async function tokenRequest(extra: Record<string, string>): Promise<{ ok: true; data: Record<string, any> } | { ok: false; error: string; revoked: boolean }> { // eslint-disable-line @typescript-eslint/no-explicit-any
  let res: Response;
  try {
    res = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: cid(), client_secret: csecret(), ...extra }), signal: AbortSignal.timeout(20_000) });
  } catch (e) { return { ok: false, error: `Couldn't reach Google: ${(e as Error).message}`, revoked: false }; }
  const data = await res.json().catch(() => null);
  if (!res.ok) return { ok: false, error: String(data?.error_description ?? "Google returned an error."), revoked: data?.error === "invalid_grant" };
  return { ok: true, data: data ?? {} };
}

// A usable access token, refreshed when it is about to expire. Null when the grant is gone or revoked.
async function accessToken(clientId: string): Promise<{ token: string } | { error: string; revoked: boolean }> {
  const row = grantRow(clientId);
  if (!row) return { error: "Not connected.", revoked: true };
  const t = JSON.parse(row.tokens) as Tokens;
  if (t.expires_at - REFRESH_BUFFER_MS > Date.now()) return { token: t.access_token };
  const r = await tokenRequest({ refresh_token: t.refresh_token, grant_type: "refresh_token" });
  if (!r.ok) return { error: r.error, revoked: r.revoked };
  const next = { ...t, access_token: String(r.data.access_token), expires_at: Date.now() + Number(r.data.expires_in ?? 3600) * 1000 };
  saveTokens(clientId, next);
  return { token: next.access_token };
}

async function google(clientId: string, url: string, init: { method?: string; body?: unknown } = {}): Promise<{ ok: true; data: any } | { ok: false; error: string; revoked: boolean }> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const a = await accessToken(clientId);
  if ("error" in a) return { ok: false, error: a.error, revoked: a.revoked };
  let res: Response;
  try {
    res = await fetch(url, { method: init.method ?? "GET", headers: { Authorization: `Bearer ${a.token}`, ...(init.body ? { "Content-Type": "application/json" } : {}) }, body: init.body ? JSON.stringify(init.body) : undefined, signal: AbortSignal.timeout(30_000) });
  } catch (e) { return { ok: false, error: `Couldn't reach Google: ${(e as Error).message}`, revoked: false }; }
  const data = await res.json().catch(() => null);
  if (!res.ok) return { ok: false, error: String(data?.error?.message ?? `Google returned ${res.status}.`), revoked: res.status === 401 };
  return { ok: true, data };
}

// ---- the choices: which GA4 property and which YouTube channel ----------------------------------------------------------
export type Option = { id: string; name: string };
export async function listOptions(clientId: string): Promise<{ ga4: Option[]; youtube: Option[]; error: string | null }> {
  const out: { ga4: Option[]; youtube: Option[]; error: string | null } = { ga4: [], youtube: [], error: null };
  const ga = await google(clientId, "https://analyticsadmin.googleapis.com/v1beta/accountSummaries?pageSize=200");
  if (ga.ok) for (const a of ga.data.accountSummaries ?? []) for (const p of a.propertySummaries ?? []) out.ga4.push({ id: String(p.property), name: `${p.displayName ?? p.property} (${a.displayName ?? "account"})` });
  else out.error = ga.error;
  const yt = await google(clientId, "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true&maxResults=50");
  if (yt.ok) for (const c of yt.data.items ?? []) out.youtube.push({ id: String(c.id), name: String(c.snippet?.title ?? c.id) });
  else out.error = out.error ?? yt.error;
  return out;
}

export function setTarget(clientId: string, provider: Provider, id: string, name: string) {
  db.prepare("INSERT INTO report_targets (client_id, provider, target_id, target_name) VALUES (?, ?, ?, ?) ON CONFLICT(client_id, provider) DO UPDATE SET target_id = excluded.target_id, target_name = excluded.target_name").run(clientId, provider, id, name);
  db.prepare("DELETE FROM report_cache WHERE client_id = ?").run(clientId);
}
export const targetsFor = (clientId: string): Record<Provider, Option | null> => {
  const rows = db.prepare("SELECT provider, target_id AS id, target_name AS name FROM report_targets WHERE client_id = ?").all(clientId) as { provider: Provider; id: string; name: string }[];
  const pick = (p: Provider) => rows.find((r) => r.provider === p) ?? null;
  return { ga4: pick("ga4") ? { id: pick("ga4")!.id, name: pick("ga4")!.name } : null, youtube: pick("youtube") ? { id: pick("youtube")!.id, name: pick("youtube")!.name } : null };
};

export function disconnect(clientId: string) {
  db.prepare("DELETE FROM report_grants WHERE client_id = ?").run(clientId);
  db.prepare("DELETE FROM report_targets WHERE client_id = ?").run(clientId);
  db.prepare("DELETE FROM report_cache WHERE client_id = ?").run(clientId);
}

// ---- the figures --------------------------------------------------------------------------------------------------------
const iso = (daysAgo: number) => new Date(Date.now() - daysAgo * 86400_000).toISOString().slice(0, 10);
const GA_METRICS = [["users", "activeUsers"], ["sessions", "sessions"], ["views", "screenPageViews"], ["engaged", "engagedSessions"]] as const;
const YT_METRICS = ["views", "estimatedMinutesWatched", "subscribersGained", "likes"] as const;

async function ga4Period(clientId: string, property: string, start: string, end: string): Promise<{ ok: true; data: Period } | { ok: false; error: string; revoked: boolean }> {
  const r = await google(clientId, `https://analyticsdata.googleapis.com/v1beta/${property}:runReport`, { method: "POST", body: { dateRanges: [{ startDate: start, endDate: end }], metrics: GA_METRICS.map(([, m]) => ({ name: m })) } });
  if (!r.ok) return r;
  const vals = r.data.rows?.[0]?.metricValues ?? [];
  return { ok: true, data: Object.fromEntries(GA_METRICS.map(([k], i) => [k, Number(vals[i]?.value ?? 0)])) };
}
async function ytPeriod(clientId: string, channel: string, start: string, end: string): Promise<{ ok: true; data: Period } | { ok: false; error: string; revoked: boolean }> {
  const q = new URLSearchParams({ ids: `channel==${channel}`, startDate: start, endDate: end, metrics: YT_METRICS.join(",") });
  const r = await google(clientId, `https://youtubeanalytics.googleapis.com/v2/reports?${q}`);
  if (!r.ok) return r;
  const names: string[] = (r.data.columnHeaders ?? []).map((h: { name: string }) => h.name);
  const row: unknown[] = r.data.rows?.[0] ?? [];
  return { ok: true, data: Object.fromEntries(YT_METRICS.map((m) => [m, Number(row[names.indexOf(m)] ?? 0)])) };
}

// The last 28 days against the 28 days before them. Cached for a few hours, so opening the page doesn't call Google every time.
export async function figures(clientId: string, opts: { fresh?: boolean } = {}): Promise<Figures> {
  const cached = db.prepare("SELECT payload, fetched_at FROM report_cache WHERE client_id = ?").get(clientId) as { payload: string; fetched_at: number } | undefined;
  if (cached && !opts.fresh && Date.now() - cached.fetched_at < CACHE_TTL_MS) return JSON.parse(cached.payload) as Figures;
  const t = targetsFor(clientId);
  const out: Figures = { ga4: null, youtube: null, fetchedAt: Date.now(), errors: [], reconnect: false };
  const cur = [iso(28), iso(1)], prev = [iso(56), iso(29)];
  if (t.ga4) {
    const [a, b] = await Promise.all([ga4Period(clientId, t.ga4.id, cur[0], cur[1]), ga4Period(clientId, t.ga4.id, prev[0], prev[1])]);
    if (a.ok && b.ok) out.ga4 = { name: t.ga4.name, current: a.data, previous: b.data };
    else { const bad = (a.ok ? b : a) as { ok: false; error: string; revoked: boolean }; out.errors.push(`Google Analytics: ${bad.error}`); out.reconnect ||= bad.revoked; }
  }
  if (t.youtube) {
    const [a, b] = await Promise.all([ytPeriod(clientId, t.youtube.id, cur[0], cur[1]), ytPeriod(clientId, t.youtube.id, prev[0], prev[1])]);
    if (a.ok && b.ok) out.youtube = { name: t.youtube.name, current: a.data, previous: b.data };
    else { const bad = (a.ok ? b : a) as { ok: false; error: string; revoked: boolean }; out.errors.push(`YouTube: ${bad.error}`); out.reconnect ||= bad.revoked; }
  }
  if (out.errors.length) log.error("report figures incomplete", { clientId, errors: out.errors });
  if (out.ga4 || out.youtube) db.prepare("INSERT INTO report_cache (client_id, payload, fetched_at) VALUES (?, ?, ?) ON CONFLICT(client_id) DO UPDATE SET payload = excluded.payload, fetched_at = excluded.fetched_at").run(clientId, JSON.stringify(out), out.fetchedAt);
  return out;
}
