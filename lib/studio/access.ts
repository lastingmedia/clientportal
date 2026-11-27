import type { User } from "../auth";

// Who may do what with the studio:
//   studio admin  manages bookings, studios, payments and refunds, and closes out sessions (admins: OWNER_EMAILS or the admin role)
//   everyone else has no access to the studio's back office
// (The plugin also had engineers, who could close out their own sessions. This app has no engineers: a session needs only a free studio.)
export type StudioRole = "admin" | null;
export const studioRole = (user: User): StudioRole => (user.admin ? "admin" : null);
export const canCloseOut = (user: User, _booking?: unknown): boolean => !!user.admin;
