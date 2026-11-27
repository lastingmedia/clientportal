import { db } from "../db";
import { getSetting, setSetting } from "../settings";
import { writeEvent } from "./bookings";

// The "go live" switch. After data is imported from the WordPress plugin the studio is PAUSED: the old plugin is still the one running the
// studio, so this app must not charge cards, send reminders, touch Google Calendar, take public bookings or change anyone's booking.
// An admin presses "Go live" once the plugin is retired. A fresh install (nothing imported) is never paused.
export const studioPaused = (): boolean => getSetting("studio_paused") === "1";
export const importedAt = (): number | null => Number(getSetting("studio_imported_at")) || null;

export const PAUSED_MESSAGE = "Studio booking is not open yet. Please check back soon.";

export function pauseStudio(actor: string | null) {
  setSetting("studio_paused", "1");
  writeEvent("studio_paused", null, {}, actor);
}

export function goLive(actor: string): { ok: true } | { ok: false; error: string } {
  if (!studioPaused()) return { ok: true };
  // never go live on an empty studio: that would be a mistake, not a decision
  const rooms = (db.prepare("SELECT COUNT(*) AS n FROM studio_rooms WHERE active = 1").get() as { n: number }).n;
  if (!rooms) return { ok: false, error: "There are no active studios, so there is nothing to go live with." };
  setSetting("studio_paused", null);
  writeEvent("studio_live", null, {}, actor);
  return { ok: true };
}
