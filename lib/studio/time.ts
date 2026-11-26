// Studio time. Every booking time is a naive wall-clock string in the STUDIO's time zone, "YYYY-MM-DD HH:mm:ss", exactly as
// the WordPress plugin stored it, so existing bookings import unchanged and plain string comparison orders them. Arithmetic
// is on wall-clock fields (the studio's opening hours are wall-clock too), and "now" is the current time in the studio's zone.
export const studioTz = () => process.env.STUDIO_TIMEZONE || "America/Chicago";

const pad = (n: number, w = 2) => String(n).padStart(w, "0");
const RE = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/;

export const toMs = (s: string) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10), +s.slice(11, 13) || 0, +s.slice(14, 16) || 0, +s.slice(17, 19) || 0);
export function fromMs(n: number): string {
  const d = new Date(n);
  return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

// A date and time typed by a person or sent by a form, checked and tidied to "YYYY-MM-DD HH:mm:ss", or null if it isn't one.
export function normLocal(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const m = RE.exec(v.trim());
  if (!m) return null;
  const s = `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}:${m[6] ?? "00"}`;
  return fromMs(toMs(s)) === s ? s : null; // rejects 2026-02-30 and 25:00
}
export function normDate(v: unknown): string | null {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  return normLocal(`${v} 00:00`)?.slice(0, 10) ?? null;
}
export const isHhmm = (v: unknown): v is string => typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

export const addMinutes = (s: string, n: number) => fromMs(toMs(s) + n * 60_000);
export const addDays = (date: string, n: number) => addMinutes(`${date} 00:00:00`, n * 1440).slice(0, 10);
export const minutesBetween = (a: string, b: string) => Math.round((toMs(b) - toMs(a)) / 60_000);
export const dowOf = (date: string) => new Date(toMs(`${date} 00:00:00`)).getUTCDay(); // 0 = Sunday, like the plugin
export const combine = (date: string, hhmm: string) => `${date} ${hhmm}:00`;

// The current wall-clock time at the studio.
export function nowLocal(): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: studioTz(), year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
}
export const todayLocal = () => nowLocal().slice(0, 10);
// Studio wall-clock time -> the real moment (epoch milliseconds), allowing for daylight saving. Used for calendar files, where a time zone must be exact.
export function localToUtcMs(s: string): number {
  const guess = toMs(s);
  const off = (t: number) => toMs(localFromMs(t)) - t; // how far the studio's wall clock is from UTC at that moment
  const t = guess - off(guess);
  return guess - off(t);
}
// A real moment (epoch milliseconds) as studio wall-clock time.
export function localFromMs(ms: number): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: studioTz(), year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
}
