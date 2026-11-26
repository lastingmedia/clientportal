import { guard, json } from "@/lib/guard";
import * as google from "@/lib/studio/google";

// Whether Google is set up and connected, and whether each calendar the studio depends on can be read. Never returns a token or secret.
export async function GET(req: Request) {
  const g = await guard(req, { admin: true });
  if ("error" in g) return g.error;
  await google.refreshBusy();
  return json({
    configured: google.isConfigured(), validClientId: google.isValidClientId(), connected: google.isConnected(), redirectUri: google.redirectUri(), lastError: google.lastError(),
    defaultCalendarId: google.defaultCalendarId(), engineerInvitesBusy: google.engineerInvitesBusy(),
    calendars: google.watchedCalendars().map((id) => ({ id, label: google.calendarLabel(id), status: google.calendarStatus(id), error: google.calendarError(id) })),
  });
}
