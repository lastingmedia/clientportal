import { db } from "./db";
import { ownerEmails } from "./auth";
import { log } from "./log";

// Alerts about onboarding and the project dashboard. They are rows in the same `notifications` table as review
// activity, so people's email settings (as it happens, digest, off), one-click unsubscribe, retries and the
// "never send twice" claims all apply unchanged. See lib/notify.ts for delivery.
//
//   to the team:    a client finished an onboarding step, finished onboarding, approved a deliverable,
//                   or has been stuck on onboarding for days
//   to the client:  a deliverable is ready for their review
export const ALERT_TYPES = new Set(["onboarding_step", "onboarding_complete", "onboarding_stalled", "deliverable_ready", "deliverable_approved"]);
export const isAlert = (type: string) => ALERT_TYPES.has(type);

export type Alert =
  | { type: "onboarding_step"; clientId: string; actor: string; stepTitle: string }
  | { type: "onboarding_complete"; clientId: string; actor: string }
  | { type: "onboarding_stalled"; clientId: string; left: number; days: number }
  | { type: "deliverable_ready"; projectId: string; actor: string; title: string }
  | { type: "deliverable_approved"; projectId: string; actor: string; title: string };

const unique = (list: string[], without: string) => [...new Set(list.map((e) => e.toLowerCase()))].filter((e) => e !== without.toLowerCase());

// Who is told. Never the person who did it.
function recipients(a: Alert): string[] {
  if (a.type === "deliverable_ready") {
    const p = db.prepare("SELECT client_id, archived FROM projects WHERE id = ?").get(a.projectId) as { client_id: string | null; archived: number } | undefined;
    if (!p?.client_id || p.archived) return [];
    if (!db.prepare("SELECT 1 FROM client_services WHERE client_id = ? AND service = 'projects'").get(p.client_id)) return [];
    return unique((db.prepare("SELECT email FROM client_members WHERE client_id = ?").all(p.client_id) as { email: string }[]).map((r) => r.email), a.actor);
  }
  return unique(ownerEmails(), "actor" in a ? a.actor : "");
}

// A notification problem must never fail the action that caused it, so this swallows and logs its own errors.
export function recordAlert(a: Alert) {
  try {
    const to = recipients(a);
    if (!to.length) return;
    const now = Date.now();
    const ins = db.prepare("INSERT INTO notifications (recipient, project_id, client_id, type, actor, snippet, detail, created_at) VALUES (?,?,?,?,?,?,?,?)");
    const projectId = "projectId" in a ? a.projectId : null;
    const clientId = "clientId" in a ? a.clientId : null;
    const actor = "actor" in a ? a.actor : "system";
    const snippet = a.type === "deliverable_ready" || a.type === "deliverable_approved" ? a.title.slice(0, 200) : a.type === "onboarding_step" ? a.stepTitle.slice(0, 200) : null;
    const detail = a.type === "onboarding_stalled" ? JSON.stringify({ left: a.left, days: a.days }) : null;
    for (const r of to) ins.run(r, projectId, clientId, a.type, actor, snippet, detail, now);
  } catch (e) {
    log.error("alert failed", e);
  }
}

// Does this person still have a reason to hear about it? Checked again at send time, because access can change between
// the event and the email (a client removed, a service switched off, a project archived).
export function alertStillRelevant(email: string, owner: boolean, row: { type: string; project_id: string | null }): boolean {
  if (row.type !== "deliverable_ready") return owner;
  if (!row.project_id) return false;
  return !!db.prepare(
    `SELECT 1 FROM projects p JOIN clients c ON c.id = p.client_id JOIN client_members m ON m.client_id = c.id
     JOIN client_services s ON s.client_id = c.id AND s.service = 'projects'
     WHERE p.id = ? AND p.archived = 0 AND c.internal = 0 AND c.archived = 0 AND m.email = ?`).get(row.project_id, email);
}
