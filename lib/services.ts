import { db } from "./db";
import type { User } from "./auth";
import { featureOn } from "./features";

// The things Lasting Media can do for a client. A client sees only the modules switched on for it; the team sees
// everything. `built` is false for modules that are planned but not in the app yet: they can't be switched on.
export const SERVICES = [
  { key: "review", label: "Review", description: "Upload work, collect comments and approvals.", built: true },
  { key: "projects", label: "Project dashboard", description: "Project stages, dates and deliverables at a glance.", built: true },
  { key: "booking", label: "Studio booking", description: "Book rooms and sessions, pay online.", built: true },
  { key: "reports", label: "Reports", description: "Google Analytics and YouTube figures, read live from the client's own accounts.", built: true },
] as const;

export type ServiceKey = (typeof SERVICES)[number]["key"];
export const SERVICE_KEYS: string[] = SERVICES.map((s) => s.key);
export const BUILT_KEYS: string[] = SERVICES.filter((s) => s.built && featureOn(s.key)).map((s) => s.key);
// the modules shown in the app right now (lib/features.ts switches them on and off)
export const VISIBLE_SERVICES = SERVICES.filter((s) => featureOn(s.key));

export const clientServices = (clientId: string): ServiceKey[] =>
  (db.prepare("SELECT service FROM client_services WHERE client_id = ?").all(clientId) as { service: ServiceKey }[]).map((r) => r.service).filter((k) => SERVICE_KEYS.includes(k));

export const clientHasService = (clientId: string, key: ServiceKey): boolean =>
  !!db.prepare("SELECT 1 FROM client_services WHERE client_id = ? AND service = ?").get(clientId, key);

// Replace a client's enabled modules. Unknown or not-yet-built keys are ignored.
export function setClientServices(clientId: string, keys: unknown): ServiceKey[] {
  const want = [...new Set(Array.isArray(keys) ? keys.filter((k): k is ServiceKey => typeof k === "string" && BUILT_KEYS.includes(k)) : [])];
  db.transaction(() => {
    db.prepare("DELETE FROM client_services WHERE client_id = ?").run(clientId);
    const ins = db.prepare("INSERT INTO client_services (client_id, service, enabled_at) VALUES (?, ?, ?)");
    for (const k of want) ins.run(clientId, k, Date.now());
  })();
  return want;
}

// What a signed-in person has: the team has everything; a client's person has the union of their clients' modules.
export function userServices(user: User): ServiceKey[] {
  if (user.owner) return BUILT_KEYS as ServiceKey[];
  const rows = db.prepare(
    `SELECT DISTINCT s.service FROM client_services s JOIN client_members m ON m.client_id = s.client_id JOIN clients c ON c.id = s.client_id
     WHERE m.email = ? AND c.internal = 0 AND c.archived = 0`).all(user.email) as { service: ServiceKey }[];
  const keys = new Set<ServiceKey>(rows.map((r) => r.service).filter((k) => BUILT_KEYS.includes(k)));
  // anyone who has booked a studio session under their email is a booking customer, even if no client has been linked to them yet
  if (db.prepare("SELECT 1 FROM studio_bookings WHERE client_email = ? AND status IN ('confirmed', 'cancelled') LIMIT 1").get(user.email)) keys.add("booking");
  return [...keys];
}

export const hasService = (user: User, key: ServiceKey) => userServices(user).includes(key);
