import crypto from "node:crypto";
import { db } from "../db";
import { getSetting, setSetting } from "../settings";

// Vista Social figures, one snapshot per client per week. The weekly import (run from outside the portal, with the MCP) pushes the figures
// in; the portal checks that each Vista profile belongs to the client it is filed under, then keeps them. Nothing here calls Vista.

export const VISTA_METRICS = ["followers", "reach", "impressions", "engagement", "views", "profile_views", "comments"] as const;
export type VistaMetric = (typeof VISTA_METRICS)[number];
export type VistaProfile = { profileId: number; name: string; network: string; username?: string } & Record<VistaMetric, number>;
export type Snapshot = { id: number; weekStart: string; weekEnd: string; takenAt: number; profiles: VistaProfile[] };

// ---- the import token: a shared secret the weekly job sends. Nothing is accepted while it isn't configured. ------------------
export function importTokenOk(req: Request): boolean {
  const want = (process.env.VISTA_IMPORT_TOKEN ?? "").trim();
  if (want.length < 32) return false;
  const got = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const a = Buffer.from(got), b = Buffer.from(want);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ---- which Vista profiles belong to which client ----------------------------------------------------------------------------
export function mappedProfiles(clientId: string): number[] {
  return (db.prepare("SELECT profile_id AS id FROM vista_profiles WHERE client_id = ? ORDER BY profile_id").all(clientId) as { id: number }[]).map((r) => r.id);
}
export function setMappedProfiles(clientId: string, ids: number[]) {
  db.transaction(() => {
    db.prepare("DELETE FROM vista_profiles WHERE client_id = ?").run(clientId);
    const ins = db.prepare("INSERT INTO vista_profiles (profile_id, client_id) VALUES (?, ?) ON CONFLICT(profile_id) DO UPDATE SET client_id = excluded.client_id");
    for (const id of ids) ins.run(id, clientId);
  })();
}
// The plan the weekly job reads: every client that has profiles, with those profile ids.
export function importPlan(): { clientId: string; clientName: string; profileIds: number[] }[] {
  const rows = db.prepare("SELECT c.id AS clientId, c.name AS clientName, v.profile_id AS profileId FROM vista_profiles v JOIN clients c ON c.id = v.client_id WHERE c.archived = 0 ORDER BY lower(c.name), v.profile_id").all() as { clientId: string; clientName: string; profileId: number }[];
  const out = new Map<string, { clientId: string; clientName: string; profileIds: number[] }>();
  for (const r of rows) {
    const e = out.get(r.clientId) ?? { clientId: r.clientId, clientName: r.clientName, profileIds: [] };
    e.profileIds.push(r.profileId);
    out.set(r.clientId, e);
  }
  return [...out.values()];
}

// ---- the import --------------------------------------------------------------------------------------------------------------
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1e12 ? Math.round(v) : null);

export type ImportInput = { weekStart?: unknown; weekEnd?: unknown; clients?: unknown };
export function importWeek(input: ImportInput): { ok: true; saved: { clientId: string; profiles: number }[]; skipped: string[] } | { error: string } {
  const weekStart = typeof input.weekStart === "string" ? input.weekStart : "", weekEnd = typeof input.weekEnd === "string" ? input.weekEnd : "";
  if (!DATE.test(weekStart) || !DATE.test(weekEnd) || weekEnd < weekStart) return { error: "weekStart and weekEnd must be dates (YYYY-MM-DD), with weekEnd on or after weekStart." };
  if (!Array.isArray(input.clients) || input.clients.length === 0 || input.clients.length > 200) return { error: "clients must be a list of clients." };
  const saved: { clientId: string; profiles: number }[] = [], skipped: string[] = [];
  const takenAt = Date.now();
  db.transaction(() => {
    for (const c of input.clients as { clientId?: unknown; profiles?: unknown }[]) {
      const clientId = typeof c?.clientId === "string" ? c.clientId : "";
      const exists = db.prepare("SELECT 1 FROM clients WHERE id = ?").get(clientId);
      if (!exists || !Array.isArray(c.profiles)) { skipped.push(`client ${clientId || "(missing id)"}: not found or no profiles`); continue; }
      const mine = new Set(mappedProfiles(clientId));
      const rows: VistaProfile[] = [];
      for (const p of c.profiles as Record<string, unknown>[]) {
        const profileId = Number(p?.profileId);
        if (!mine.has(profileId)) { skipped.push(`profile ${String(p?.profileId)}: not mapped to this client`); continue; }
        const vals = Object.fromEntries(VISTA_METRICS.map((m) => [m, num(p[m])])) as Record<VistaMetric, number | null>;
        if (Object.values(vals).some((v) => v === null)) { skipped.push(`profile ${profileId}: a figure is missing or not a number`); continue; }
        const username = typeof p.username === "string" ? p.username.replace(/^@/, "").slice(0, 80) : "";
        rows.push({ profileId, name: String(p.name ?? "").slice(0, 120), network: String(p.network ?? "").slice(0, 40), ...(username ? { username } : {}), ...(vals as Record<VistaMetric, number>) });
      }
      if (rows.length === 0) continue;
      db.prepare("INSERT INTO vista_snapshots (client_id, week_start, week_end, taken_at, profiles) VALUES (?, ?, ?, ?, ?) ON CONFLICT(client_id, week_end) DO UPDATE SET week_start = excluded.week_start, taken_at = excluded.taken_at, profiles = excluded.profiles")
        .run(clientId, weekStart, weekEnd, takenAt, JSON.stringify(rows));
      saved.push({ clientId, profiles: rows.length });
    }
  })();
  return { ok: true, saved, skipped };
}

// ---- reading ----------------------------------------------------------------------------------------------------------------
// ---- sample figures, for showing the portal to people ------------------------------------------------------------------
// A client can be switched to sample figures. They are generated here, never written to the database, and only the team can switch them.
const SAMPLE_KEY = "reports_sample_clients";
export const sampleClientIds = (): string[] => {
  try { const v = JSON.parse(getSetting(SAMPLE_KEY) ?? "[]"); return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []; } catch { return []; }
};
export const isSampleClient = (clientId: string) => sampleClientIds().includes(clientId);
export function setSampleClient(clientId: string, on: boolean) {
  const set = new Set(sampleClientIds());
  if (on) set.add(clientId); else set.delete(clientId);
  setSetting(SAMPLE_KEY, JSON.stringify([...set]));
}
// The last two full weeks (Monday to Sunday), newest first, with made-up figures for four networks.
// The earlier week is set a fixed amount above or below each figure, so the sample shows both rises and falls.
function sampleSnapshots(): Snapshot[] {
  const now = new Date();
  const dow = (now.getUTCDay() + 6) % 7; // Monday = 0
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const weekOf = (back: number) => {
    const mon = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - dow - 7 * back));
    return { mon, sun: new Date(mon.getTime() + 6 * 86400_000) };
  };
  const nets = ["Instagram", "Facebook", "TikTok", "LinkedIn"];
  const base = nets.map((network, i) => {
    const k = i + 1;
    return { profileId: -k, name: `Sample ${network} account`, network, username: `sample_${network.toLowerCase()}`,
      followers: 4200 * k, reach: 6400 * k, impressions: 9100 * k, engagement: 780 * k, views: 3100 * k, profile_views: 540 * k, comments: 96 * k } as VistaProfile;
  });
  // Between -20% and +25%, varying by profile and metric; the same for every run.
  const shift = (k: number, m: number) => [-18, 9, -6, 22, -12, 15, -20, 4, 25, -9, 12, -3, 18, -15][(k * 3 + m * 5) % 14] / 100;
  const previous = base.map((p, i) => {
    const q = { ...p } as Record<string, unknown>;
    VISTA_METRICS.forEach((m, j) => { q[m] = Math.round((p[m] as number) / (1 + shift(i + 1, j))); });
    return q as unknown as VistaProfile;
  });
  const w1 = weekOf(0), w2 = weekOf(1);
  return [
    { id: -1, weekStart: iso(w1.mon), weekEnd: iso(w1.sun), takenAt: Date.now(), profiles: base },
    { id: -2, weekStart: iso(w2.mon), weekEnd: iso(w2.sun), takenAt: Date.now() - 7 * 86400_000, profiles: previous },
  ];
}

export function snapshotsFor(clientId: string, n = 2): Snapshot[] {
  if (isSampleClient(clientId)) return sampleSnapshots().slice(0, n);
  return (db.prepare("SELECT id, week_start AS weekStart, week_end AS weekEnd, taken_at AS takenAt, profiles FROM vista_snapshots WHERE client_id = ? ORDER BY week_end DESC LIMIT ?").all(clientId, n) as
    { id: number; weekStart: string; weekEnd: string; takenAt: number; profiles: string }[]).map((r) => ({ ...r, profiles: JSON.parse(r.profiles) as VistaProfile[] }));
}
export function totalsOf(profiles: VistaProfile[]): Record<VistaMetric, number> {
  return Object.fromEntries(VISTA_METRICS.map((m) => [m, profiles.reduce((s, p) => s + (p[m] ?? 0), 0)])) as Record<VistaMetric, number>;
}
