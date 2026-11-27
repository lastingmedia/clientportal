import { db } from "../db";
import { getSetting, setSetting } from "../settings";
import { clean as cleanCalendarId } from "./google";
import { isHhmm, normLocal } from "./time";

type Fail = { error: string; status: number };
const ok = { ok: true } as const;
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const int = (v: unknown, lo: number, hi: number): number | null => (typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi ? v : null);

// ---- studio-wide settings (defaults are the WordPress plugin's) ---------------------------------------------------------
export type StudioSettings = { bufferMinutes: number; holdMinutes: number; cancellationCutoffHours: number; reminderCount: number; reminderIntervalHours: number; overtimeRateCents: number; overtimeThresholdMinutes: number; closeoutSanityCents: number; dailySummaryHour: number; reminder5Day: number; reminderDayBefore: number; reminderMorning: number; reminderMorningHour: number };
const DEFAULTS: StudioSettings = { bufferMinutes: 30, holdMinutes: 30, cancellationCutoffHours: 24, reminderCount: 7, reminderIntervalHours: 24, overtimeRateCents: 15000, overtimeThresholdMinutes: 10, closeoutSanityCents: 100000, dailySummaryHour: 20, reminder5Day: 1, reminderDayBefore: 1, reminderMorning: 1, reminderMorningHour: 8 };
const KEYS: Record<keyof StudioSettings, string> = { bufferMinutes: "studio_buffer_minutes", holdMinutes: "studio_hold_minutes", cancellationCutoffHours: "studio_cancel_cutoff_hours", reminderCount: "studio_reminder_count", reminderIntervalHours: "studio_reminder_interval_hours", overtimeRateCents: "studio_overtime_rate_cents", overtimeThresholdMinutes: "studio_overtime_threshold_minutes", closeoutSanityCents: "studio_closeout_sanity_cents", dailySummaryHour: "studio_daily_summary_hour", reminder5Day: "studio_reminder_5day", reminderDayBefore: "studio_reminder_day_before", reminderMorning: "studio_reminder_morning", reminderMorningHour: "studio_reminder_morning_hour" };
const RANGE: Record<keyof StudioSettings, [number, number]> = { bufferMinutes: [0, 240], holdMinutes: [5, 240], cancellationCutoffHours: [0, 720], reminderCount: [0, 30], reminderIntervalHours: [1, 168], overtimeRateCents: [0, 10_000_000], overtimeThresholdMinutes: [0, 59], closeoutSanityCents: [0, 100_000_000], dailySummaryHour: [0, 23], reminder5Day: [0, 1], reminderDayBefore: [0, 1], reminderMorning: [0, 1], reminderMorningHour: [0, 23] };

export function getStudioSettings(): StudioSettings {
  const out = { ...DEFAULTS };
  for (const k of Object.keys(KEYS) as (keyof StudioSettings)[]) {
    const n = Number(getSetting(KEYS[k]));
    if (getSetting(KEYS[k]) !== null && Number.isInteger(n) && n >= RANGE[k][0] && n <= RANGE[k][1]) out[k] = n;
  }
  return out;
}
export const getStudioDetails = () => ({
  studioAddress: (getSetting("studio_address") ?? "").trim(),
  notifyEmails: (getSetting("studio_notify_emails") ?? "").trim(),         // where the team's studio mail goes (empty = every admin)
  escalationEmails: (getSetting("studio_escalation_emails") ?? "").trim(), // who hears about charges still unpaid after every reminder (empty = same as above)
  fromName: (getSetting("studio_from_name") ?? "").trim(),                 // display name on customer mail (the address itself is MAIL_FROM)
  replyTo: (getSetting("studio_reply_to") ?? "").trim(),                   // where customer replies go
  redirectUrl: (getSetting("studio_redirect_url") ?? "").trim(),           // where the customer lands after paying (empty = stay on the page)
  consentVersion: (getSetting("studio_consent_version") ?? "").trim(),
});
const EMAIL = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;
// "a@x.com, b@y.com" -> clean list, or null when anything in it isn't an email address
export const parseEmailList = (v: string): string[] | null => { const parts = v.split(/[\s,;]+/).filter(Boolean); return parts.length <= 8 && parts.every((p) => p.length <= 191 && EMAIL.test(p)) ? [...new Set(parts.map((p) => p.toLowerCase()))] : null; };
export const emailsSetting = (key: string): string[] => parseEmailList(getSetting(key) ?? "") ?? [];
export const getGoogleSettings = () => ({ googleCalendarId: cleanCalendarId(getSetting("studio_google_calendar_id")), engineerInviteBusy: getSetting("studio_engineer_invite_busy") !== "0" });
export function saveStudioSettings(patch: Record<string, unknown>): StudioSettings | Fail {
  if (patch.studioAddress !== undefined) { if (typeof patch.studioAddress !== "string" || patch.studioAddress.length > 255) return { error: "The studio address is too long", status: 400 }; setSetting("studio_address", patch.studioAddress.replace(/\s+/g, " ").trim() || null); }
  for (const [field, key, what] of [["notifyEmails", "studio_notify_emails", "studio inbox"], ["escalationEmails", "studio_escalation_emails", "escalation address"]] as const) {
    if (patch[field] === undefined) continue;
    if (typeof patch[field] !== "string") return { error: `The ${what} must be text`, status: 400 };
    const list = parseEmailList(patch[field] as string);
    if (!list) return { error: `The ${what} must be up to 8 email addresses, separated by commas`, status: 400 };
    setSetting(key, list.join(", ") || null);
  }
  if (patch.replyTo !== undefined) { if (typeof patch.replyTo !== "string") return { error: "The reply-to address must be text", status: 400 }; const t = patch.replyTo.trim(); if (t && !EMAIL.test(t)) return { error: "The reply-to address must be one email address", status: 400 }; setSetting("studio_reply_to", t.toLowerCase() || null); }
  if (patch.fromName !== undefined) { if (typeof patch.fromName !== "string" || patch.fromName.length > 80) return { error: "The sender name is too long (80 characters at most)", status: 400 }; setSetting("studio_from_name", patch.fromName.replace(/["\\\r\n<>]/g, "").trim() || null); }
  if (patch.redirectUrl !== undefined) {
    if (typeof patch.redirectUrl !== "string" || patch.redirectUrl.length > 500) return { error: "The redirect address is too long", status: 400 };
    const t = patch.redirectUrl.trim();
    if (t) { try { if (new URL(t).protocol !== "https:") throw new Error(); } catch { return { error: "The redirect address must be a full https:// link", status: 400 }; } }
    setSetting("studio_redirect_url", t || null);
  }
  if (patch.consentVersion !== undefined) { if (typeof patch.consentVersion !== "string" || patch.consentVersion.length > 40) return { error: "The consent version is too long (40 characters at most)", status: 400 }; setSetting("studio_consent_version", patch.consentVersion.trim() || null); }
  if (patch.googleCalendarId !== undefined) { if (typeof patch.googleCalendarId !== "string" || patch.googleCalendarId.length > 255) return { error: "googleCalendarId is a Google Calendar ID", status: 400 }; setSetting("studio_google_calendar_id", cleanCalendarId(patch.googleCalendarId) || null); }
  if (patch.engineerInviteBusy !== undefined) { if (typeof patch.engineerInviteBusy !== "boolean") return { error: "engineerInviteBusy must be true or false", status: 400 }; setSetting("studio_engineer_invite_busy", patch.engineerInviteBusy ? "1" : "0"); }
  for (const k of Object.keys(KEYS) as (keyof StudioSettings)[]) {
    if (patch[k] === undefined) continue;
    const n = int(patch[k], RANGE[k][0], RANGE[k][1]);
    if (n === null) return { error: `${k} must be a whole number from ${RANGE[k][0]} to ${RANGE[k][1]}`, status: 400 };
    setSetting(KEYS[k], String(n));
  }
  return getStudioSettings();
}

// ---- rooms --------------------------------------------------------------------------------------------------------------
export type Rule = { day: number; start: string; end: string };
export type Room = {
  id: number; name: string; slug: string; code: string; description: string;
  hourlyRateCents: number; halfDayRateCents: number; fullDayRateCents: number; depositPercent: number;
  minNoticeHours: number; sessionIncrementMinutes: number; publicBookable: boolean; active: boolean; sortOrder: number; googleCalendarId: string; rules: Rule[];
};
type RoomRow = { id: number; name: string; slug: string; code: string; description: string; hourly_rate_cents: number; half_day_rate_cents: number; full_day_rate_cents: number; deposit_percent: number; min_notice_hours: number; session_increment_minutes: number; public_bookable: number; active: number; sort_order: number; google_calendar_id: string };

const roomOf = (r: RoomRow, rules: Rule[]): Room => ({
  id: r.id, name: r.name, slug: r.slug, code: r.code, description: r.description,
  hourlyRateCents: r.hourly_rate_cents, halfDayRateCents: r.half_day_rate_cents, fullDayRateCents: r.full_day_rate_cents, depositPercent: r.deposit_percent,
  minNoticeHours: r.min_notice_hours, sessionIncrementMinutes: r.session_increment_minutes, publicBookable: !!r.public_bookable, active: !!r.active, sortOrder: r.sort_order, googleCalendarId: r.google_calendar_id, rules,
});
const rulesOf = (roomId: number): Rule[] =>
  (db.prepare("SELECT day_of_week AS day, start_time AS start, end_time AS end FROM studio_availability_rules WHERE room_id = ? AND active = 1 ORDER BY day_of_week, start_time").all(roomId) as Rule[]);

export function listRooms(): Room[] {
  return (db.prepare("SELECT * FROM studio_rooms ORDER BY active DESC, sort_order, name COLLATE NOCASE").all() as RoomRow[]).map((r) => roomOf(r, rulesOf(r.id)));
}
export function getRoomView(id: number): Room | null {
  const r = db.prepare("SELECT * FROM studio_rooms WHERE id = ?").get(id) as RoomRow | undefined;
  return r ? roomOf(r, rulesOf(r.id)) : null;
}

const slugify = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "studio";
function uniqueSlug(name: string, exceptId = 0): string {
  const base = slugify(name);
  let slug = base, n = 2;
  while (db.prepare("SELECT 1 FROM studio_rooms WHERE slug = ? AND id != ?").get(slug, exceptId)) slug = `${base}-${n++}`;
  return slug;
}

function cleanRules(v: unknown): Rule[] | Fail {
  if (!Array.isArray(v)) return { error: "rules must be a list", status: 400 };
  if (v.length > 70) return { error: "Too many weekly hours entries", status: 400 };
  const out: Rule[] = [];
  for (const r of v) {
    const day = int(r?.day, 0, 6);
    if (day === null || !isHhmm(r?.start) || !isHhmm(r?.end) || r.start >= r.end) return { error: "Each weekly hours entry needs a day, and a start time before its end time (HH:MM)", status: 400 };
    out.push({ day, start: r.start, end: r.end });
  }
  return out;
}

type RoomInput = Partial<Record<keyof Omit<Room, "id" | "slug">, unknown>>;
function cleanRoom(b: RoomInput, partial: boolean): { fields: Record<string, string | number>; rules?: Rule[] } | Fail {
  const f: Record<string, string | number> = {};
  const need = (k: string) => !partial && b[k as keyof RoomInput] === undefined;
  if (b.name !== undefined || need("name")) { const n = text(b.name, 120); if (!n) return { error: "Give the studio a name", status: 400 }; f.name = n; }
  if (b.code !== undefined) f.code = text(b.code, 20);
  if (b.googleCalendarId !== undefined) { if (typeof b.googleCalendarId !== "string" || b.googleCalendarId.length > 255) return { error: "The Google calendar ID is too long", status: 400 }; f.google_calendar_id = cleanCalendarId(b.googleCalendarId); }
  if (b.description !== undefined) f.description = typeof b.description === "string" ? b.description.trim().slice(0, 4000) : "";
  for (const [k, col] of [["hourlyRateCents", "hourly_rate_cents"], ["halfDayRateCents", "half_day_rate_cents"], ["fullDayRateCents", "full_day_rate_cents"]] as const) {
    if (b[k] === undefined) continue;
    const n = int(b[k], 0, 10_000_000);
    if (n === null) return { error: "Rates are whole numbers of cents", status: 400 };
    f[col] = n;
  }
  const checks: [keyof RoomInput, string, number, number, string][] = [
    ["depositPercent", "deposit_percent", 0, 100, "Deposit is a percentage from 0 to 100"],
    ["minNoticeHours", "min_notice_hours", 0, 720, "Minimum notice is 0 to 720 hours"],
    ["sessionIncrementMinutes", "session_increment_minutes", 5, 480, "Start times step by 5 to 480 minutes"],
    ["sortOrder", "sort_order", -1000, 1000, "Sort order is a small whole number"],
  ];
  for (const [k, col, lo, hi, msg] of checks) { if (b[k] === undefined) continue; const n = int(b[k], lo, hi); if (n === null) return { error: msg, status: 400 }; f[col] = n; }
  for (const [k, col] of [["publicBookable", "public_bookable"], ["active", "active"]] as const) { if (b[k] !== undefined) { if (typeof b[k] !== "boolean") return { error: `${k} must be true or false`, status: 400 }; f[col] = b[k] ? 1 : 0; } }
  let rules: Rule[] | undefined;
  if (b.rules !== undefined) { const r = cleanRules(b.rules); if ("error" in r) return r; rules = r; }
  return { fields: f, rules };
}

const setRules = (roomId: number, rules: Rule[]) => {
  db.prepare("DELETE FROM studio_availability_rules WHERE room_id = ?").run(roomId);
  const ins = db.prepare("INSERT INTO studio_availability_rules (room_id, day_of_week, start_time, end_time) VALUES (?, ?, ?, ?)");
  for (const r of rules) ins.run(roomId, r.day, r.start, r.end);
};

export function createRoom(b: RoomInput): { id: number } | Fail {
  const c = cleanRoom(b, false);
  if ("error" in c) return c;
  const id = db.transaction(() => {
    const slug = uniqueSlug(c.fields.name as string);
    const r = db.prepare("INSERT INTO studio_rooms (name, slug, created_at) VALUES (?, ?, ?)").run(c.fields.name, slug, Date.now());
    const rid = Number(r.lastInsertRowid);
    applyRoom(rid, c);
    return rid;
  })();
  return { id };
}
function applyRoom(id: number, c: { fields: Record<string, string | number>; rules?: Rule[] }) {
  const cols = Object.keys(c.fields).filter((k) => k !== "name");
  if (c.fields.name !== undefined) db.prepare("UPDATE studio_rooms SET name = ? WHERE id = ?").run(c.fields.name, id);
  if (cols.length) db.prepare(`UPDATE studio_rooms SET ${cols.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`).run(...cols.map((k) => c.fields[k]), id);
  if (c.rules) setRules(id, c.rules);
}
export function updateRoom(id: number, b: RoomInput): typeof ok | Fail {
  if (!db.prepare("SELECT 1 FROM studio_rooms WHERE id = ?").get(id)) return { error: "not found", status: 404 };
  const c = cleanRoom(b, true);
  if ("error" in c) return c;
  db.transaction(() => applyRoom(id, c))();
  return ok;
}

// ---- blackouts ----------------------------------------------------------------------------------------------------------
export type Blackout = { id: number; roomId: number | null; startAt: string; endAt: string; reason: string };
export const listBlackouts = (): Blackout[] =>
  db.prepare("SELECT id, room_id AS roomId, start_at AS startAt, end_at AS endAt, reason FROM studio_blackouts WHERE end_at > ? ORDER BY start_at").all(new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10) + " 00:00:00") as Blackout[];

export function addBlackout(b: { roomId?: unknown; startAt?: unknown; endAt?: unknown; reason?: unknown }): { id: number } | Fail {
  const start = normLocal(b.startAt), end = normLocal(b.endAt);
  if (!start || !end || end <= start) return { error: "A blackout needs a start, and an end after it (YYYY-MM-DD HH:MM)", status: 400 };
  let roomId: number | null = null;
  if (b.roomId !== undefined && b.roomId !== null && b.roomId !== "") {
    roomId = int(b.roomId, 1, 1e9);
    if (roomId === null || !db.prepare("SELECT 1 FROM studio_rooms WHERE id = ?").get(roomId)) return { error: "Unknown studio", status: 404 };
  }
  const r = db.prepare("INSERT INTO studio_blackouts (room_id, start_at, end_at, reason) VALUES (?, ?, ?, ?)").run(roomId, start, end, text(b.reason, 255));
  return { id: Number(r.lastInsertRowid) };
}
export function deleteBlackout(id: number): typeof ok | Fail {
  return db.prepare("DELETE FROM studio_blackouts WHERE id = ?").run(id).changes ? ok : { error: "not found", status: 404 };
}

// ---- engineers ----------------------------------------------------------------------------------------------------------
export type Engineer = { id: number; name: string; email: string; calendarId: string; roomIds: number[]; priority: number; active: boolean };
type EngRow = { id: number; name: string; email: string; calendar_id: string; room_ids: string; priority: number; active: number };
export const parseRoomIds = (s: string): number[] => s.split(",").map((x) => Number(x.trim())).filter((n) => Number.isInteger(n) && n > 0);
const engOf = (r: EngRow): Engineer => ({ id: r.id, name: r.name, email: r.email, calendarId: r.calendar_id, roomIds: parseRoomIds(r.room_ids), priority: r.priority, active: !!r.active });
export const listEngineers = (): Engineer[] => (db.prepare("SELECT * FROM studio_engineers ORDER BY active DESC, priority, id").all() as EngRow[]).map(engOf);

type EngInput = { name?: unknown; email?: unknown; calendarId?: unknown; roomIds?: unknown; priority?: unknown; active?: unknown };
function cleanEngineer(b: EngInput, partial: boolean): { fields: Record<string, string | number> } | Fail {
  const f: Record<string, string | number> = {};
  if (b.name !== undefined || !partial) { const n = text(b.name, 120); if (!n) return { error: "Give the engineer a name", status: 400 }; f.name = n; }
  if (b.email !== undefined) { const e = text(b.email, 254).toLowerCase(); if (e && !/^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/.test(e)) return { error: "That email address doesn't look right", status: 400 }; f.email = e; }
  if (b.calendarId !== undefined) f.calendar_id = text(b.calendarId, 255);
  if (b.roomIds !== undefined) {
    if (!Array.isArray(b.roomIds) || b.roomIds.some((x) => !Number.isInteger(x))) return { error: "roomIds must be a list of studio ids", status: 400 };
    const known = new Set((db.prepare("SELECT id FROM studio_rooms").all() as { id: number }[]).map((r) => r.id));
    if (b.roomIds.some((x: number) => !known.has(x))) return { error: "Unknown studio in roomIds", status: 404 };
    f.room_ids = [...new Set(b.roomIds as number[])].join(",");
  }
  if (b.priority !== undefined) { const n = int(b.priority, 0, 100000); if (n === null) return { error: "Priority is a whole number (lower is assigned first)", status: 400 }; f.priority = n; }
  if (b.active !== undefined) { if (typeof b.active !== "boolean") return { error: "active must be true or false", status: 400 }; f.active = b.active ? 1 : 0; }
  return { fields: f };
}
export function createEngineer(b: EngInput): { id: number } | Fail {
  const c = cleanEngineer(b, false);
  if ("error" in c) return c;
  const f = c.fields;
  const r = db.prepare("INSERT INTO studio_engineers (name, email, calendar_id, room_ids, priority, active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(f.name, f.email ?? "", f.calendar_id ?? "", f.room_ids ?? "", f.priority ?? 100, f.active ?? 1, Date.now());
  return { id: Number(r.lastInsertRowid) };
}
// Deletes an engineer who has never been on a booking (a test entry, or one added by mistake). One who has is only ever deactivated, because
// every past session names its engineer and deleting would erase that.
export function deleteEngineer(id: number): typeof ok | Fail {
  if (!db.prepare("SELECT 1 FROM studio_engineers WHERE id = ?").get(id)) return { error: "not found", status: 404 };
  const n = (db.prepare("SELECT COUNT(*) AS n FROM studio_bookings WHERE engineer_id = ?").get(id) as { n: number }).n;
  if (n > 0) return { error: `This engineer is on ${n} booking${n === 1 ? "" : "s"}, so deleting would erase who worked ${n === 1 ? "it" : "them"}. Switch them to inactive instead.`, status: 409 };
  db.prepare("DELETE FROM studio_engineers WHERE id = ?").run(id);
  return ok;
}
export function updateEngineer(id: number, b: EngInput): typeof ok | Fail {
  if (!db.prepare("SELECT 1 FROM studio_engineers WHERE id = ?").get(id)) return { error: "not found", status: 404 };
  const c = cleanEngineer(b, true);
  if ("error" in c) return c;
  const f = c.fields;
  const cols = Object.keys(f);
  if (cols.length) db.prepare(`UPDATE studio_engineers SET ${cols.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`).run(...cols.map((k) => f[k]), id);
  return ok;
}
