// Labels and small helpers for the project dashboard. No database here, so browser code can import this file.
export const STAGES = [
  { key: "planning", label: "Planning", cls: "s-on_hold" },
  { key: "in_production", label: "In production", cls: "s-active" },
  { key: "in_review", label: "In review", cls: "s-in_review" },
  { key: "delivered", label: "Delivered", cls: "s-approved" },
] as const;
export const DELIVERABLE_STATUSES = [
  { key: "todo", label: "To do", cls: "s-on_hold" },
  { key: "in_progress", label: "In progress", cls: "s-active" },
  { key: "ready", label: "Ready for review", cls: "s-in_review" },
  { key: "approved", label: "Approved", cls: "s-approved" },
] as const;

export type Stage = (typeof STAGES)[number]["key"];
export type DStatus = (typeof DELIVERABLE_STATUSES)[number]["key"];

export const stageOf = (k: string) => STAGES.find((s) => s.key === k) ?? STAGES[0];
export const statusOf = (k: string) => DELIVERABLE_STATUSES.find((s) => s.key === k) ?? DELIVERABLE_STATUSES[0];

// "2026-12-31" -> "Dec 31, 2026", without letting the time zone move the day
export function fmtDate(iso: string | null): string {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}
export const todayIso = () => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`; };
export const isOverdue = (due: string | null, status: string) => !!due && status !== "approved" && due < todayIso();
