import { db } from "../db";
import type { User } from "../auth";

// Who may do what with the studio, ported from the plugin's split:
//   studio admin  manages bookings, studios, engineers, payments and refunds, and can close out any session (admins: OWNER_EMAILS or the admin role)
//   engineer      a team member whose email matches an active engineer; sees and closes out only the sessions assigned to them, never refunds
//   everyone else has no access to the studio's back office
export type EngineerRef = { id: number; name: string };
export const engineerFor = (email: string): EngineerRef | undefined =>
  db.prepare("SELECT id, name FROM studio_engineers WHERE active = 1 AND lower(email) = lower(?) AND email != ''").get(email) as EngineerRef | undefined;

export type StudioRole = "admin" | "engineer" | null;
export function studioRole(user: User): StudioRole {
  if (user.admin) return "admin";
  return user.owner && engineerFor(user.email) ? "engineer" : null;
}
export function canCloseOut(user: User, booking: { engineer_id: number | null }): boolean {
  if (user.admin) return true;
  const e = user.owner ? engineerFor(user.email) : undefined;
  return !!e && booking.engineer_id !== null && e.id === booking.engineer_id;
}
