import { db } from "./db";
import { syncMailchimp } from "./mailchimp";
import { updateClient } from "./clients";
import type { User } from "./auth";
import { featureOn } from "./features";
import { clientServices, type ServiceKey } from "./services";
import { setMarketingConsent } from "./users";
import { recordAlert } from "./alerts";
import { sendMail } from "./mail";
import { baseUrl } from "./notify";
import { log } from "./log";

// Onboarding is a checklist per client, generated from what the client has: a core set of steps for everyone, plus the
// steps of each service switched on for them (turn a service on and its steps appear; off and they hide, answers kept).
// "form" steps are filled in by the client's people; "team" steps are ticked off by the team (e.g. "kickoff call booked").
export type Field = { key: string; label: string; type: "text" | "textarea" | "consent" | "logo"; required?: boolean; help?: string; max?: number };
export type StepDef = { key: string; service: ServiceKey | "core"; kind: "form" | "team"; title: string; description: string; fields?: Field[] };

export const STEPS: StepDef[] = [
  { key: "contact", service: "core", kind: "form", title: "About you", description: "So we know who we're working with and how to reach you.",
    fields: [
      { key: "company", label: "Company name", type: "text", required: true },
      { key: "phone", label: "Best phone number", type: "text", required: true },
      { key: "website", label: "Website", type: "text" },
      { key: "billing_email", label: "Billing email", type: "text", help: "Where invoices should go, if different from your sign-in email." },
      { key: "marketing", label: "Send me occasional news and offers from Lasting Media", type: "consent", help: "Optional. You can opt out at any time." },
      { key: "lmp", label: "Also send me digital issues of [The Lasting Press](https://thelastingpress.com) on Monday's so I can stay up to date with the creator economy and tech news.", type: "consent", help: "Optional. Tagged LMP on our list." },
    ] },
  { key: "brand", service: "core", kind: "form", title: "Your brand", description: "Links to your logos and guidelines so our work matches your brand.",
    fields: [
      { key: "logo", label: "Your logo", type: "logo", help: "PNG, JPEG, WebP, GIF or SVG. Transparent backgrounds are kept." },
      { key: "assets", label: "Brand guidelines and other links", type: "textarea", help: "Links to guidelines or other files (Google Drive, Dropbox, your website). One per line." },
      { key: "style", label: "Colors, fonts and tone", type: "textarea", help: "Anything we should know. Hex codes, font names, words that sound like you." },
      { key: "social", label: "Social media handles", type: "textarea" },
    ] },
  { key: "kickoff", service: "core", kind: "team", title: "Kickoff call", description: "We'll schedule a short call to walk through your goals and timeline." },
  { key: "review_people", service: "review", kind: "form", title: "Review and approvals", description: "Who looks at our work, and who gives the final yes.",
    fields: [
      { key: "approver_name", label: "Who gives final approval? Full name", type: "text", required: true },
      { key: "approver_email", label: "Their email", type: "text", required: true, max: 200 },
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
  const services = clientServices(clientId);
  if (services.length > 0 && services.every((k) => k === "booking")) return []; // someone who only rents the studio isn't onboarded like a production client
  const on = new Set<string>(["core", ...services]);
  return STEPS.filter((s) => on.has(s.service));
};

const parse = (s: string | null): Record<string, string | boolean> => {
  try { const v = JSON.parse(s ?? "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; }
};

const clientName = (clientId: string): string | null => (db.prepare("SELECT name FROM clients WHERE id = ?").get(clientId) as { name: string } | undefined)?.name ?? null;

export function onboardingFor(clientId: string): Onboarding {
  const rows = new Map((db.prepare("SELECT step_key, status, answers, completed_at, completed_by FROM onboarding_steps WHERE client_id = ?").all(clientId) as Row[]).map((r) => [r.step_key, r]));
  const steps = applicableSteps(clientId).map((d): StepState => {
    const r = rows.get(d.key);
    const answers = parse(r?.answers ?? null);
    // the company name is the client's name: one value, shown here and on the client everywhere else
    if (d.key === "contact") answers.company = clientName(clientId) ?? answers.company ?? "";
    return { ...d, status: r?.status === "done" ? "done" : "pending", answers, completedAt: r?.completed_at ?? null, completedBy: r?.completed_by ?? null };
  });
  return { steps, done: steps.filter((s) => s.status === "done").length, total: steps.length };
}

// How many things the signed-in client still has to fill in (team steps are ours to do, so they don't count).
export function onboardingPending(user: User): number {
  if (user.owner || !featureOn("onboarding")) return 0;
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
  let justCompleted = false;

  // Answers are read the same way for the client and for the team. Only the client completes a form step, and only the team can mark
  // a team step done.
  const readAnswers = (given: unknown): Record<string, string | boolean> => {
    const g = given && typeof given === "object" && !Array.isArray(given) ? (given as Record<string, unknown>) : {};
    const next: Record<string, string | boolean> = {};
    for (const f of def.fields ?? []) {
      if (f.type === "consent") next[f.key] = g[f.key] === true;
      else if (f.type === "logo") next[f.key] = g[f.key] === true;   // set when the logo file is uploaded
      else next[f.key] = txt(g[f.key], f.max ?? (f.type === "text" ? 300 : 2000));
    }
    return next;
  };
  if (user.owner) {
    if (input.answers !== undefined && def.kind !== "form") return { error: "Our team takes care of this step", status: 403 };
    if (input.answers === undefined && done === undefined) return { error: "Send answers or done", status: 400 };
    if (input.answers !== undefined) answers = readAnswers(input.answers); // the team can correct a client's answers
    if (done === true) {
      const missing = (def.fields ?? []).filter((f) => f.required && f.type !== "consent" && f.type !== "logo" && !String(answers[f.key] ?? "").trim());
      if (missing.length) return { error: `Please fill in: ${missing.map((f) => f.label).join(", ")}`, status: 400 };
    }
    if (done !== undefined) { status = done ? "done" : "pending"; at = done ? now : null; by = done ? user.email : null; }
  } else {
    if (def.kind === "team") return { error: "Our team takes care of this step", status: 403 };
    if (done === false) return { error: "Ask the team to reopen this step", status: 403 };
    if (input.answers !== undefined) {
      answers = readAnswers(input.answers);
      if (def.key === "contact") syncMailchimp(user.email, { marketing: answers.marketing === true, lmp: answers.lmp === true, name: String(answers.company ?? "") }).catch((e) => log.error("Mailchimp sync crashed", e));
      if (typeof answers.marketing === "boolean") setMarketingConsent(user.email, answers.marketing, "onboarding");
    }
    if (done === true || status === "done") {
      const missing = (def.fields ?? []).filter((f) => f.required && f.type !== "consent" && f.type !== "logo" && !String(answers[f.key] ?? "").trim());
      if (missing.length) return { error: `Please fill in: ${missing.map((f) => f.label).join(", ")}`, status: 400 };
    }
    if (done === true && status !== "done") { status = "done"; at = now; by = user.email; justCompleted = true; }
  }
  // saving the company name renames the client, so it's the same name everywhere
  if (def.key === "contact" && typeof answers.company === "string" && answers.company.trim() && answers.company.trim() !== clientName(clientId)) {
    const r = updateClient(clientId, { name: answers.company });
    if ("error" in r) return { error: r.error, status: r.status };
    answers.company = answers.company.trim();
  }
  db.prepare(
    `INSERT INTO onboarding_steps (client_id, step_key, status, answers, completed_at, completed_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(client_id, step_key) DO UPDATE SET status = excluded.status, answers = excluded.answers, completed_at = excluded.completed_at, completed_by = excluded.completed_by, updated_at = excluded.updated_at`,
  ).run(clientId, key, status, JSON.stringify(answers), at, by, now);
  if (justCompleted && !user.owner && def.kind === "form") {
    // the client finished everything they had to fill in: confirm it to them
    const left = onboardingFor(clientId).steps.filter((s) => s.kind === "form" && s.status !== "done").length;
    if (left === 0) {
      const base = baseUrl() ?? "";
      const who = (db.prepare("SELECT name FROM clients WHERE id = ?").get(clientId) as { name: string } | undefined)?.name ?? "your company";
      void sendMail(user.email, "Congratulations, your onboarding is complete", `Congratulations! You've completed the onboarding for ${who}.\n\nYour details, brand and approvals are all saved, and our team has them. You can change any of them later from your portal.\n\nThank you. We look forward to working with you.`,
        { cta: { label: "Go to your portal", url: `${base}/` } }).catch((e) => log.error("congratulations email failed", e));
    }
  }
  if (justCompleted) {
    // tell the team: a step was finished, or it was the last one the client had to fill in
    const left = onboardingFor(clientId).steps.filter((s) => s.kind === "form" && s.status !== "done").length;
    recordAlert(left === 0 ? { type: "onboarding_complete", clientId, actor: user.email } : { type: "onboarding_step", clientId, actor: user.email, stepTitle: def.title });
  }
  return { ok: true };
}

// Clients who were added from now on and have left onboarding untouched for a few days: tell the team once a week
// until they finish. People added before this feature existed are not chased (they have no join date).
const STALL_MS = 5 * 24 * 3600_000, REPEAT_MS = 7 * 24 * 3600_000;
export function checkStalledOnboarding(now = Date.now()): number {
  const clients = db.prepare(
    `SELECT c.id, MAX(m.added_at) AS joined FROM clients c JOIN client_members m ON m.client_id = c.id
     WHERE c.internal = 0 AND c.archived = 0 AND m.added_at IS NOT NULL GROUP BY c.id`).all() as { id: string; joined: number }[];
  let told = 0;
  for (const c of clients) {
    const left = onboardingFor(c.id).steps.filter((s) => s.kind === "form" && s.status !== "done").length;
    if (!left) continue;
    const last = Math.max(c.joined, (db.prepare("SELECT MAX(updated_at) AS u FROM onboarding_steps WHERE client_id = ?").get(c.id) as { u: number | null }).u ?? 0);
    if (now - last < STALL_MS) continue;
    if (db.prepare("SELECT 1 FROM notifications WHERE type = 'onboarding_stalled' AND client_id = ? AND created_at > ?").get(c.id, now - REPEAT_MS)) continue;
    recordAlert({ type: "onboarding_stalled", clientId: c.id, left, days: Math.floor((now - last) / 86_400_000) });
    told++;
  }
  return told;
}
