import { localToUtcMs, studioTz } from "./time";

// Calendar files and "add to calendar" links for a booking. Times are sent as real UTC moments (computed from the studio's wall-clock time with
// daylight saving applied), so they land right for a customer in any time zone. (The plugin sent "floating" local times, which are only right
// when the customer is in the studio's zone.)
const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, ""); // 20261207T160000Z

const escapeText = (t: string) => t.replace(/\\/g, "\\\\").replace(/[,;]/g, (c) => `\\${c}`).replace(/\r?\n/g, "\\n");

// RFC 5545: lines over 75 octets are folded with CRLF + a space. Folding is by bytes but never inside a multi-byte character.
export function fold(line: string): string {
  const out: string[] = [];
  let cur = "", bytes = 0, limit = 75;
  for (const ch of line) {
    const n = Buffer.byteLength(ch);
    if (bytes + n > limit) { out.push(cur); cur = ""; bytes = 0; limit = 74; } // continuation lines start with a space, which counts
    cur += ch; bytes += n;
  }
  out.push(cur);
  return out.join("\r\n ");
}

export type IcsInput = { uid: string; start: string; end: string; summary: string; description: string; location: string; organizerEmail: string; attendeeName: string; attendeeEmail: string };
export function buildIcs(b: IcsInput): string {
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Lasting Media//Booking//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "BEGIN:VEVENT", `UID:${b.uid}`, `DTSTAMP:${stamp(Date.now())}`,
    `DTSTART:${stamp(localToUtcMs(b.start))}`, `DTEND:${stamp(localToUtcMs(b.end))}`,
    `SUMMARY:${escapeText(b.summary)}`, `DESCRIPTION:${escapeText(b.description)}`, `LOCATION:${escapeText(b.location)}`, "STATUS:CONFIRMED",
    `ORGANIZER;CN=Lasting Media:mailto:${b.organizerEmail}`,
    `ATTENDEE;CN=${escapeText(b.attendeeName).replace(/[":]/g, "")}:mailto:${b.attendeeEmail}`,
    "END:VEVENT", "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
}

export function googleCalendarUrl(b: { start: string; end: string; title: string; details: string; location: string }): string {
  const q = new URLSearchParams({ action: "TEMPLATE", text: b.title, dates: `${stamp(localToUtcMs(b.start))}/${stamp(localToUtcMs(b.end))}`, ctz: studioTz(), details: b.details, location: b.location });
  return `https://calendar.google.com/calendar/render?${q}`;
}
