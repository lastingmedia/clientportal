import { db } from "../db";
import type { User } from "../auth";
import { clientsOfPerson } from "../clients";
import { clientHasService } from "../services";
import { featureOn } from "../features";

// Who may see or connect a client's reports: the team, and that client's own people, when the client has the Reports service.
export function canReports(user: User, clientId: string): boolean {
  const live = db.prepare("SELECT 1 FROM clients WHERE id = ? AND internal = 0 AND archived = 0").get(clientId);
  if (!featureOn("reports") || !live || !clientHasService(clientId, "reports")) return false;
  return user.owner || clientsOfPerson(user.email).some((c) => c.id === clientId);
}

export function reportClients(user: User): { id: string; name: string }[] {
  const all = user.owner
    ? (db.prepare("SELECT id, name FROM clients WHERE internal = 0 AND archived = 0 ORDER BY lower(name)").all() as { id: string; name: string }[])
    : clientsOfPerson(user.email);
  return all.filter((c) => canReports(user, c.id));
}
