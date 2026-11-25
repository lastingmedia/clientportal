import { db } from "./db";
import type { User } from "./auth";
import { clientServices, type ServiceKey } from "./services";
import { setMarketingConsent } from "./users";

// Onboarding is a checklist per client, generated from what the client has: a core set of steps for everyone, plus the
// steps of each service switched on for them (turn a service on and its steps appear; off and they hide, answers kept).
// "form" steps are filled in by the client's people; "team" steps are ticked off by the team (e.g. "kickoff call booked").
export type Field = { key: string; label: string; type: "text" | "textarea" | "consent"; required?: boolean; help?: string; max?: number };
export type StepDef = { key: string; service: ServiceKey | "core"; kind: "form" | "team"; title: string; description: string; fields?: Field[] };

export const STEPS: StepDef[] = [
  { key: "contact", service: "core", kind: "form", title: "About you", description: "So we know who we're working with and how to reach you.",
    fields: [
      { key: "company", label: "Company name", type: "text", required: true },
      { key: "phone", label: "Best phone number", type: "text", required: true },
      { key: "website", label: "Website", type: "text" },
      { key: "billing_email", label: "Billing email", type: "text", help: "Where invoices should go, if different from your sign-in email." },
      { key: "marketing", label: "Send me occasional news and offers from Lasting Media", type: "consent", help: "Optional. You can opt out at any time." },
    ] },
  { key: "brand", service: "core", kind: "form", title: "Your brand", description: "Links to your logos and guidelines so our work matches your brand.",
    fields: [
      { key: "assets", label: "Links to logos and brand guidelines", type: "textarea", required: true, help: "Paste links (Google Drive, Dropbox, your website). One per line." },
      { key: "style", label: "Colors, fonts and tone", type: "textarea", help: "Anything we should know. Hex codes, font names, words that sound like you." },
      { key: "social", label: "Social media handles", type: "textarea" },
    ] },
  { key: "kickoff", service: "core", kind: "team", title: "Kickoff call", description: "We'll schedule a short call to walk through your goals and timeline." },
  { key: "review_people", service: "review", kind: "form", title: "Review and approvals", description: "Who looks at our work, and who gives the final yes.",
    fields: [
      { key: "approver", label: "Who gives final approval?", type: "text", required: true, help: "Name and email." },
      { key: "reviewers", label: "Who else should review?", type: "textarea", help: "Names and emails, one per line. We'll invite them." },
      { key: "turnaround", label: "How quickly can you usually turn feedback around?", type: "text", help: "For example: within 2 business days." },
    ] },
];

export type StepState = StepDef & { status: "pending" | "done"; answers: Record<string, string | boolean>; completedAt: number | null; completedBy: string | null };
export type Onboarding = { steps: StepState[]; done: number; total: number };

type Row = { step_key: string; status: string; answers: string | null; completed_at: number | null; completed_by: string | null };

const isInternal = (clientId: string) => !!db.prepare("SELECT 1 FROM clients WHERE id = ? AND internal = 1").get(clientId);

export const applicableSteps = (clientId: string): StepDef[] => {
  if (isInternal(clientId)) return [];
  const on = new Set<string>(["core", ...clientServices(clientId)]);
  return STEPS.filter((s) => on.has(s.service));
};

const parse = (s: string | null): Record<string, string | boolean> => {
  try { const v = JSON.parse(s ?? "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; }
};

export function onboardingFor(clientId: string): Onboarding {
  const rows = new Map((db.prepare("SELECT step_key, status, answers, completed_at, completed_by FROM onboarding_steps WHERE client_id = ?").all(clientId) as Row[]).map((r) => [r.step_key, r]));
  const steps = applicableSteps(clientId).map((d): StepState => {
    const r = rows.get(d.key);
    return { ...d, status: r?.status === "done" ? "done" : "pending", answers: parse(r?.answers ?? null), completedAt: r?.completed_at ?? null, completedBy: r?.completed_by ?? null };
  });
  return { steps, done: steps.filter((s) => s.status === "done").length, total: steps.length };
}

// How many things the signed-in client still has to fill in (team steps are ours to do, so they don't count).
export function onboardingPending(user: User): number {
  if (user.owner) return 0;
  const ids = db.prepare("SELECT c.id FROM clients c JOIN client_members m ON m.client_id = c.id WHERE m.email = ? AND c.internal = 0 AND c.archived = 0").all(user.email) as { id: string }[];
  return ids.reduce((n, c) => n + onboardingFor(c.id).steps.filter((s) => s.kind === "form" && s.status !== "done").length, 0);
}

const txt = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim().slice(0, max) : "");

// The team can tick off team steps and reopen anything; a client's people fill in forms. Nobody else gets in.
export function saveStep(user: User, clientId: string, key: string, input: { answers?: unknown; done?: unknown }): { ok: true } | { error: string; status: number } {
  const def = applicableSteps(clientId).find((s) => s.key === key);
  if (!def) return { error: "not found", status: 404 };
  const row = db.prepare("SELECT status, answers, completed_at, completed_by FROM onboarding_steps WHERE client_id = ? AND step_key = ?").get(clientId, key) as Omit<Row, "step_key"> | undefined;
  const now = Date.now();
  let status = row?.status === "done" ? "done" : "pending";
  let answers = parse(row?.answers ?? null);
  let at = row?.completed_at ?? null, by = row?.completed_by ?? null;
  const done = typeof input.done === "boolean" ? input.done : undefined;

  if (user.owner) {
    if (input.answers !== undefined) return { error: "Only the client can fill in this step", status: 403 };
    if (done === undefined) return { error: "done must be true or false", status: 400 };
    if (def.kind === "form" && done) return { error: "Only the client can complete this step", status: 403 };
    status = done ? "done" : "pending"; at = done ? now : null; by = done ? user.email : null;
  } else {
    if (def.kind === "team") return { error: "Our team takes care of this step", status: 403 };
    if (done === false) return { error: "Ask the team to reopen this step", status: 403 };
    if (input.answers !== undefined) {
      const given = input.answers && typeof input.answers === "object" && !Array.isArray(input.answers) ? (input.answers as Record<string, unknown>) : {};
      const next: Record<string, string | boolean> = {};
      for (const f of def.fields ?? []) {
        if (f.type === "consent") {
          next[f.key] = given[f.key] === true;
          if (typeof given[f.key] === "boolean") setMarketingConsent(user.email, given[f.key] === true, "onboarding");
        } else next[f.key] = txt(given[f.key], f.max ?? (f.type === "text" ? 300 : 2000));
      }
      answers = next;
    }
    if (done === true || status === "done") {
      const missing = (def.fields ?? []).filter((f) => f.required && f.type !== "consent" && !String(answers[f.key] ?? "").trim());
      if (missing.length) return { error: `Please fill in: ${missing.map((f) => f.label).join(", ")}`, status: 400 };
    }
    if (done === true && status !== "done") { status = "done"; at = now; by = user.email; }
  }
  db.prepare(
    `INSERT INTO onboarding_steps (client_id, step_key, status, answers, completed_at, completed_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(client_id, step_key) DO UPDATE SET status = excluded.status, answers = excluded.answers, completed_at = excluded.completed_at, completed_by = excluded.completed_by, updated_at = excluded.updated_at`,
  ).run(clientId, key, status, JSON.stringify(answers), at, by, now);
  return { ok: true };
}
