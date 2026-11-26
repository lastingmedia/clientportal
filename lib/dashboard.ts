import { randomUUID } from "node:crypto";
import { db } from "./db";
import type { User } from "./auth";
import { displayName } from "./names";
import { getProject } from "./projects";
import { hasService } from "./services";
import { recordAlert } from "./alerts";
import { DELIVERABLE_STATUSES, STAGES, type DStatus, type Stage } from "./dashboard-meta";

// The project dashboard: where a project stands, in terms a client cares about. It is its own module: a client can have
// it without Review (and vice versa). The team sees every client project; a client sees only the projects of clients
// they belong to that have the "projects" service switched on.
const STAGE_KEYS: string[] = STAGES.map((s) => s.key);
const STATUS_KEYS: string[] = DELIVERABLE_STATUSES.map((s) => s.key);

type P = { id: string; name: string; client: string | null; client_id: string | null; archived: number; is_default: number; stage: Stage; start_date: string | null; due_date: string | null; updated_at: number };
const project = (id: string) => db.prepare("SELECT id, name, client, client_id, archived, is_default, stage, start_date, due_date, updated_at FROM projects WHERE id = ?").get(id) as P | undefined;

const isMember = (clientId: string, email: string) =>
  !!db.prepare("SELECT 1 FROM client_members m JOIN clients c ON c.id = m.client_id WHERE m.client_id = ? AND m.email = ? AND c.internal = 0 AND c.archived = 0").get(clientId, email);

// May this person see this project's dashboard? Unknown, hidden and "not yours" all look the same to the caller.
export function canView(user: User, p: P | undefined): p is P {
  if (!p || p.is_default || !p.client_id) return false;
  if (user.owner) return true;
  return !p.archived && isMember(p.client_id, user.email) && !!db.prepare("SELECT 1 FROM client_services WHERE client_id = ? AND service = 'projects'").get(p.client_id);
}
export const viewable = (user: User, id: string): P | null => { const p = project(id); return canView(user, p) ? p : null; };

export type Card = {
  id: string; name: string; client: string | null; stage: Stage; startDate: string | null; dueDate: string | null;
  total: number; approved: number; ready: number; next: { title: string; due: string } | null; updatedAt: number;
};

export function listDashboards(user: User): Card[] {
  const rows = (user.owner
    ? db.prepare(`SELECT p.* FROM projects p JOIN clients c ON c.id = p.client_id WHERE p.archived = 0 AND p.is_default = 0 AND c.internal = 0 AND c.archived = 0`).all()
    : db.prepare(`SELECT p.* FROM projects p JOIN clients c ON c.id = p.client_id JOIN client_members m ON m.client_id = c.id
                  JOIN client_services s ON s.client_id = c.id AND s.service = 'projects'
                  WHERE m.email = ? AND p.archived = 0 AND p.is_default = 0 AND c.internal = 0 AND c.archived = 0`).all(user.email)) as P[];
  const cards = rows.map((p): Card => {
    const d = db.prepare("SELECT COUNT(*) AS total, SUM(status = 'approved') AS approved, SUM(status = 'ready') AS ready, MAX(updated_at) AS u FROM deliverables WHERE project_id = ?").get(p.id) as { total: number; approved: number | null; ready: number | null; u: number | null };
    const next = db.prepare("SELECT title, due_date AS due FROM deliverables WHERE project_id = ? AND status != 'approved' AND due_date IS NOT NULL ORDER BY due_date LIMIT 1").get(p.id) as { title: string; due: string } | undefined;
    return { id: p.id, name: p.name, client: p.client, stage: p.stage, startDate: p.start_date, dueDate: p.due_date, total: d.total, approved: d.approved ?? 0, ready: d.ready ?? 0, next: next ?? null, updatedAt: Math.max(p.updated_at, d.u ?? 0) };
  });
  // unfinished first, soonest due date first; finished projects sink to the bottom
  const rank = (c: Card) => (c.stage === "delivered" ? 1 : 0);
  return cards.sort((a, b) => rank(a) - rank(b) || (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") || a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}

export type Deliverable = { id: string; title: string; dueDate: string | null; status: DStatus };
export type Update = { id: string; body: string; by: string; createdAt: number };
export type Detail = Omit<Card, "next" | "updatedAt" | "ready"> & { clientId: string | null; deliverables: Deliverable[]; updates: Update[]; reviewHref: string | null };

export function dashboardFor(user: User, id: string): Detail | null {
  const p = viewable(user, id);
  if (!p) return null;
  const deliverables = (db.prepare("SELECT id, title, due_date AS dueDate, status FROM deliverables WHERE project_id = ? ORDER BY position, created_at").all(id)) as Deliverable[];
  const updates = (db.prepare("SELECT id, body, created_by, created_at FROM project_updates WHERE project_id = ? ORDER BY created_at DESC LIMIT 30").all(id) as { id: string; body: string; created_by: string; created_at: number }[])
    .map((u) => ({ id: u.id, body: u.body, by: displayName(u.created_by), createdAt: u.created_at }));
  // a link into the files only if the person can open them (the team always can; a client needs Review and something shared)
  const reviewHref = user.owner || (hasService(user, "review") && getProject(user, id)) ? `/project/${id}` : null;
  return {
    id: p.id, name: p.name, client: p.client, clientId: user.owner ? p.client_id : null, stage: p.stage, startDate: p.start_date, dueDate: p.due_date,
    total: deliverables.length, approved: deliverables.filter((d) => d.status === "approved").length, deliverables, updates, reviewHref,
  };
}

// ---- changes ------------------------------------------------------------------------------------
type Fail = { error: string; status: number };
const ok = { ok: true } as const;
const touch = (projectId: string) => db.prepare("UPDATE projects SET updated_at = ? WHERE id = ?").run(Date.now(), projectId);

export function cleanDate(v: unknown): string | null | undefined {
  if (v === null || v === "") return null;
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return undefined;
  const d = new Date(`${v}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v ? undefined : v;
}
const title = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");

export function updateDashboard(id: string, patch: { stage?: unknown; startDate?: unknown; dueDate?: unknown }): typeof ok | Fail {
  if (!project(id)) return { error: "not found", status: 404 };
  if (patch.stage !== undefined) {
    if (typeof patch.stage !== "string" || !STAGE_KEYS.includes(patch.stage)) return { error: "Unknown stage", status: 400 };
    db.prepare("UPDATE projects SET stage = ? WHERE id = ?").run(patch.stage, id);
  }
  for (const [k, col] of [["startDate", "start_date"], ["dueDate", "due_date"]] as const) {
    if (patch[k] === undefined) continue;
    const d = cleanDate(patch[k]);
    if (d === undefined) return { error: "Dates look like 2026-12-31", status: 400 };
    db.prepare(`UPDATE projects SET ${col} = ? WHERE id = ?`).run(d, id);
  }
  touch(id);
  return ok;
}

export const MAX_DELIVERABLES = 100;
export function addDeliverable(projectId: string, d: { title?: unknown; dueDate?: unknown }): { id: string } | Fail {
  if (!project(projectId)) return { error: "not found", status: 404 };
  const t = title(d.title);
  if (t.length < 1 || t.length > 160) return { error: "Give the deliverable a name (up to 160 characters)", status: 400 };
  const due = d.dueDate === undefined ? null : cleanDate(d.dueDate);
  if (due === undefined) return { error: "Dates look like 2026-12-31", status: 400 };
  const n = db.prepare("SELECT COUNT(*) AS n, COALESCE(MAX(position), 0) AS pos FROM deliverables WHERE project_id = ?").get(projectId) as { n: number; pos: number };
  if (n.n >= MAX_DELIVERABLES) return { error: `A project can have up to ${MAX_DELIVERABLES} deliverables`, status: 400 };
  const id = randomUUID(), now = Date.now();
  db.prepare("INSERT INTO deliverables (id, project_id, title, due_date, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(id, projectId, t, due, n.pos + 1, now, now);
  touch(projectId);
  return { id };
}

// The team can change anything. A client's person can do exactly one thing: approve a deliverable that is ready for review.
export function updateDeliverable(user: User, projectId: string, id: string, patch: { title?: unknown; dueDate?: unknown; status?: unknown }): typeof ok | Fail {
  const row = db.prepare("SELECT status FROM deliverables WHERE id = ? AND project_id = ?").get(id, projectId) as { status: DStatus } | undefined;
  if (!row) return { error: "not found", status: 404 };
  if (!user.owner) {
    const only = Object.keys(patch).every((k) => k === "status") && patch.status === "approved";
    if (!only) return { error: "You can approve deliverables that are ready for review", status: 403 };
    if (row.status !== "ready") return { error: "This deliverable isn't ready for review yet", status: 409 };
  }
  if (patch.title !== undefined) {
    const t = title(patch.title);
    if (t.length < 1 || t.length > 160) return { error: "Give the deliverable a name (up to 160 characters)", status: 400 };
    db.prepare("UPDATE deliverables SET title = ? WHERE id = ?").run(t, id);
  }
  if (patch.dueDate !== undefined) {
    const d = cleanDate(patch.dueDate);
    if (d === undefined) return { error: "Dates look like 2026-12-31", status: 400 };
    db.prepare("UPDATE deliverables SET due_date = ? WHERE id = ?").run(d, id);
  }
  if (patch.status !== undefined) {
    if (typeof patch.status !== "string" || !STATUS_KEYS.includes(patch.status)) return { error: "Unknown status", status: 400 };
    db.prepare("UPDATE deliverables SET status = ? WHERE id = ?").run(patch.status, id);
  }
  db.prepare("UPDATE deliverables SET updated_at = ? WHERE id = ?").run(Date.now(), id);
  touch(projectId);
  // a client approved something: tell the team. The team marked something ready: tell the client.
  if (typeof patch.status === "string" && patch.status !== row.status) {
    const dt = (db.prepare("SELECT title FROM deliverables WHERE id = ?").get(id) as { title: string }).title;
    if (!user.owner && patch.status === "approved") recordAlert({ type: "deliverable_approved", projectId, actor: user.email, title: dt });
    else if (user.owner && patch.status === "ready") recordAlert({ type: "deliverable_ready", projectId, actor: user.email, title: dt });
  }
  return ok;
}

export function deleteDeliverable(projectId: string, id: string): typeof ok | Fail {
  const r = db.prepare("DELETE FROM deliverables WHERE id = ? AND project_id = ?").run(id, projectId);
  if (!r.changes) return { error: "not found", status: 404 };
  touch(projectId);
  return ok;
}

export function addUpdate(projectId: string, body: unknown, by: string): { id: string } | Fail {
  if (!project(projectId)) return { error: "not found", status: 404 };
  const t = typeof body === "string" ? body.replace(/\r\n/g, "\n").trim() : "";
  if (t.length < 1 || t.length > 1000) return { error: "Write a short note (up to 1000 characters)", status: 400 };
  const id = randomUUID();
  db.prepare("INSERT INTO project_updates (id, project_id, body, created_by, created_at) VALUES (?, ?, ?, ?, ?)").run(id, projectId, t, by, Date.now());
  touch(projectId);
  return { id };
}

export function deleteUpdate(projectId: string, id: string): typeof ok | Fail {
  const r = db.prepare("DELETE FROM project_updates WHERE id = ? AND project_id = ?").run(id, projectId);
  return r.changes ? ok : { error: "not found", status: 404 };
}
