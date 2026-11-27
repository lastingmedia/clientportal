import { db } from "../db";
import { setSetting } from "../settings";
import { pauseStudio } from "./live";
import { isHhmm, localToUtcMs, normLocal, nowLocal, studioTz } from "./time";

// Imports an export file made by tools/wordpress-export/lmb-export.php from the old WordPress plugin. Rules:
//  - Nothing is written unless every row checks out; one problem refuses the whole file (all or nothing, one transaction).
//  - Ids are kept (rooms, engineers, add-ons, bookings, charges), so Stripe objects that carry our booking/charge ids still match.
//  - Times: the plugin stored studio wall-clock strings, kept as they are; "when did this happen" fields become real moments, which
//    needs the time zone, so the file's zone must equal STUDIO_TIMEZONE.
//  - Secrets are never in the file. After a real import the studio is PAUSED until an admin goes live (see live.ts).
//  - Only into an empty studio. Replacing test data needs the typed confirmation below.
export const RESET_PHRASE = "ERASE STUDIO DATA";

type Row = Record<string, unknown>;
export type ImportReport = {
  ok: boolean; dryRun: boolean; errors: string[]; warnings: string[];
  counts: Record<string, number>;
  money: { chargedCents: number; refundedCents: number; unpaidCents: number };
  upcoming: number; liveHolds: number; unpaidCharges: number;
  timezone: { file: string; app: string };
  handBuilt: { key: string; value: string }[]; // settings the new app has no equivalent for; set these up by hand
};

const MAX_MESSAGES = 40;
const BOOKING_STATUS = new Set(["pending", "confirmed", "cancelled", "abandoned"]);
const BALANCE_STATUS = new Set(["not_applicable", "pending", "processing", "charged", "failed"]);
const CHARGE_STATUS = new Set(["pending", "processing", "succeeded", "failed", "cancelled"]);
const CHARGE_TYPE = new Set(["deposit", "full", "balance", "overage", "addon", "custom"]);
const ZERO = /^(0000-00-00|1970-01-01)/;

const str = (v: unknown, max = 5000): string => (v === null || v === undefined ? "" : String(v)).slice(0, max);
const int = (v: unknown): number | null => { if (v === null || v === undefined || v === "") return null; const n = Number(v); return Number.isFinite(n) && Number.isInteger(n) ? n : NaN; };
const flag = (v: unknown) => (v === true || v === 1 || v === "1" ? 1 : 0);
const some = <T,>(xs: (T | null)[]): T[] => xs.filter((x): x is T => x !== null);
const blank = (v: unknown) => v === null || v === undefined || v === "" || (typeof v === "string" && ZERO.test(v));

export function importLegacy(input: unknown, opts: { dryRun: boolean; confirmReset?: string; actor: string }): ImportReport {
  const errors: string[] = [], warnings: string[] = [];
  const err = (m: string) => { if (errors.length < MAX_MESSAGES) errors.push(m); else if (errors.length === MAX_MESSAGES) errors.push("…and more problems (fix these first)"); };
  const warn = (m: string) => { if (warnings.length < MAX_MESSAGES) warnings.push(m); };
  const rep: ImportReport = { ok: false, dryRun: opts.dryRun, errors, warnings, counts: {}, money: { chargedCents: 0, refundedCents: 0, unpaidCents: 0 }, upcoming: 0, liveHolds: 0, unpaidCharges: 0, timezone: { file: "", app: studioTz() }, handBuilt: [] };

  const d = input as Record<string, unknown> | null;
  if (!d || typeof d !== "object" || d.format !== "lmb-export-v1") { err("This is not an export from the Lasting Media Booking exporter plugin (expected format lmb-export-v1)."); return rep; }
  const list = (k: string): Row[] => {
    const v = d[k];
    if (v === undefined) return [];
    if (!Array.isArray(v) || v.some((r) => !r || typeof r !== "object" || Array.isArray(r))) { err(`"${k}" in the file is not a list of records.`); return []; }
    return v as Row[];
  };
  const rooms = list("rooms"), rules = list("availability"), blackouts = list("blackouts"), engineers = list("engineers"), addons = list("addons"), bookings = list("bookings"), charges = list("charges"), events = list("events");
  const settings = d.settings && typeof d.settings === "object" && !Array.isArray(d.settings) ? (d.settings as Row) : {};
  const userEmails = d.user_emails && typeof d.user_emails === "object" ? (d.user_emails as Record<string, string>) : {};
  rep.timezone.file = str(d.timezone, 64);

  if (!rep.timezone.file) err("The file does not say which time zone the old site used.");
  else if (rep.timezone.file !== studioTz()) err(`The old site's time zone is ${rep.timezone.file} but STUDIO_TIMEZONE here is ${studioTz()}. Booking times would shift. Set STUDIO_TIMEZONE to match (and restart), then try again.`);
  if (errors.length) return rep;

  // time helpers (only meaningful once the zone matches)
  const local = (v: unknown, what: string, required = false): string | null => {
    if (blank(v)) { if (required) err(`${what} is missing.`); return null; }
    const n = normLocal(v);
    if (!n) err(`${what} is not a valid date and time: ${str(v, 40)}`);
    return n;
  };
  const moment = (v: unknown, what: string): number | null => { const n = local(v, what); return n ? localToUtcMs(n) : null; };
  const who = (id: unknown): string | null => { const e = userEmails[String(id ?? "")]; return typeof e === "string" && e ? e.toLowerCase() : null; };
  const importTime = Date.now();

  // ---- validate and shape every row before anything is written ----
  const roomIds = new Set<number>(), slugs = new Set<string>();
  const R = some(rooms.map((r) => {
    const id = int(r.id);
    if (!id || id < 1 || Number.isNaN(id)) { err(`A studio has no valid id.`); return null; }
    if (roomIds.has(id)) err(`Studio id ${id} appears twice.`);
    roomIds.add(id);
    let slug = str(r.slug, 191).trim() || `studio-${id}`;
    if (slugs.has(slug)) { slug = `${slug}-${id}`; warn(`Studio ${id}: duplicate slug, renamed to ${slug}.`); }
    slugs.add(slug);
    if (!str(r.name).trim()) err(`Studio ${id} has no name.`);
    if (r.photo_path) warn(`Studio "${str(r.name, 60)}" has a photo on the old site that is not imported.`);
    const money = (k: string) => { const n = int(r[k]); if (n === null || Number.isNaN(n) || n < 0) { err(`Studio ${id}: ${k} is not a valid amount.`); return 0; } return n; };
    return { id, name: str(r.name, 191).trim(), slug, code: str(r.code, 20), description: str(r.description), hourly: money("hourly_rate_cents"), half: money("half_day_rate_cents"), full: money("full_day_rate_cents"), deposit: Math.min(100, Math.max(0, int(r.deposit_percent) ?? 100)), notice: Math.max(0, int(r.min_notice_hours) ?? 12), step: Math.max(1, int(r.session_increment_minutes) ?? 60), pub: flag(r.public_bookable), cal: str(r.google_calendar_id, 255), active: flag(r.active), sort: int(r.sort_order) ?? 0, created: moment(r.created_at, `Studio ${id} created_at`) ?? importTime };
  }));

  const RU = some(rules.map((r, i) => {
    const room = int(r.room_id), day = int(r.day_of_week);
    if (!room || !roomIds.has(room)) { err(`Opening-hours row ${i + 1} refers to an unknown studio (${str(r.room_id, 20)}).`); return null; }
    if (day === null || Number.isNaN(day) || day < 0 || day > 6) { err(`Opening-hours row ${i + 1} has an invalid weekday.`); return null; }
    if (!isHhmm(r.start_time) || !isHhmm(r.end_time)) { err(`Opening-hours row ${i + 1}: times must look like 09:00 (got ${str(r.start_time, 10)} to ${str(r.end_time, 10)}).`); return null; }
    return { room, day, start: r.start_time as string, end: r.end_time as string, active: flag(r.active) };
  }));

  const BL = some(blackouts.map((r, i) => {
    const room = int(r.room_id);
    if (room && !roomIds.has(room)) { err(`Blackout ${i + 1} refers to an unknown studio (${room}).`); return null; }
    const s = local(r.start_at, `Blackout ${i + 1} start`, true), e = local(r.end_at, `Blackout ${i + 1} end`, true);
    return s && e ? { room: room || null, s, e, reason: str(r.reason, 255) } : null;
  }));

  const engIds = new Set<number>();
  const EN = some(engineers.map((r) => {
    const id = int(r.id);
    if (!id || id < 1 || Number.isNaN(id) || engIds.has(id)) { err(`An engineer has a missing or repeated id.`); return null; }
    engIds.add(id);
    const email = str(r.email, 191).trim().toLowerCase();
    if (!email) warn(`Engineer "${str(r.name, 60)}" has no email, so they will not be able to see their own sessions until one is added.`);
    const ids = str(r.room_ids, 191).split(",").map((x) => Number(x.trim())).filter((n) => Number.isInteger(n) && n > 0);
    for (const n of ids) if (!roomIds.has(n)) warn(`Engineer "${str(r.name, 60)}" is cleared for studio ${n}, which does not exist.`);
    return { id, name: str(r.name, 191).trim() || email || `Engineer ${id}`, email, cal: str(r.calendar_id, 255), rooms: ids.join(","), priority: int(r.priority) ?? 100, active: flag(r.active), created: moment(r.created_at, `Engineer ${id} created_at`) ?? importTime };
  }));

  const AD = some(addons.map((r) => {
    const id = int(r.id), price = int(r.price_cents);
    if (!id || id < 1 || Number.isNaN(id)) { err("An add-on has no valid id."); return null; }
    if (price === null || Number.isNaN(price) || price < 0) { err(`Add-on ${id} has an invalid price.`); return null; }
    return { id, name: str(r.name, 191), description: str(r.description, 255), price, active: flag(r.active), sort: int(r.sort_order) ?? 0 };
  }));

  const bookIds = new Set<number>(), tokens = new Set<string>();
  const now = nowLocal();
  const BO = some(bookings.map((r) => {
    const id = int(r.id);
    if (!id || id < 1 || Number.isNaN(id)) { err("A booking has no valid id."); return null; }
    const tag = `Booking ${id}`;
    if (bookIds.has(id)) err(`${tag} appears twice.`);
    bookIds.add(id);
    const room = int(r.room_id);
    if (!room || !roomIds.has(room)) err(`${tag} is in an unknown studio (${str(r.room_id, 20)}).`);
    const status = str(r.status, 20);
    if (!BOOKING_STATUS.has(status)) err(`${tag} has a status this app does not know: "${status}".`);
    const token = str(r.manage_token, 64);
    if (!token) err(`${tag} has no private link token.`);
    else if (tokens.has(token)) err(`${tag} shares its private link token with another booking.`);
    tokens.add(token);
    const start = local(r.start_at, `${tag} start`, true), end = local(r.end_at, `${tag} end`, true);
    if (start && end && end <= start) err(`${tag} ends before it starts.`);
    const eng = int(r.engineer_id);
    if (eng && !engIds.has(eng)) { warn(`${tag} has engineer ${eng}, who is not in the export; left unassigned.`); }
    const balance = str(r.balance_charge_status, 20) || "not_applicable";
    if (!BALANCE_STATUS.has(balance)) err(`${tag} has a balance status this app does not know: "${balance}".`);
    const cents = (k: string) => { const n = int(r[k]); if (n === null) return 0; if (Number.isNaN(n) || n < 0) { err(`${tag}: ${k} is not a valid amount.`); return 0; } return n; };
    const email = str(r.client_email, 191).trim().toLowerCase();
    if (!email) err(`${tag} has no customer email.`);
    const type = str(r.booking_type, 20) === "public" ? "public" : "walkin";
    const legacy: Record<string, unknown> = {};
    const keep = (k: string, v: unknown) => { if (!blank(v)) legacy[k] = v; };
    keep("original_booking_type", type === "walkin" && str(r.booking_type) !== "walkin" ? r.booking_type : null);
    for (const k of ["organization_id", "requested_by", "series_id", "decision_note", "stripe_refund_id", "stripe_checkout_session_id", "hold_reminder_sent_at", "decided_at", "balance_morning_notice_at", "balance_charge_attempted_at", "balance_charged_at", "balance_failure_notified_at"]) keep(k, r[k]);
    if (!blank(r.decided_by)) legacy.decided_by = who(r.decided_by) ?? r.decided_by;
    const hold = local(r.hold_expires_at, `${tag} hold`);
    const gEvent = str(r.google_event_id, 191) || null;
    if (end && end > now && status === "confirmed") rep.upcoming++;
    if (status === "pending" && hold && hold > now) rep.liveHolds++;
    return {
      id, room: room as number, status, type, start: start as string, end: end as string, eng: eng && engIds.has(eng) ? eng : null,
      name: str(r.client_name, 191), email, phone: str(r.client_phone, 50), title: str(r.show_title, 191), descr: str(r.show_description), attendees: Math.max(1, int(r.attendee_count) ?? 1), notes: str(r.notes),
      due: cents("amount_due_cents"), deposit: cents("deposit_cents"), hold, token, balance, balanceDue: local(r.balance_due_at, `${tag} balance due`), flag: str(r.payment_flag, 30),
      cust: str(r.stripe_customer_id, 191) || null, pi: str(r.stripe_payment_intent_id, 191) || null, pm: str(r.stripe_payment_method_id, 191) || null,
      consentAt: moment(r.consent_at, `${tag} consent time`), consentIp: str(r.consent_ip, 64), consentVersion: str(r.consent_version, 40),
      gEvent, gCal: str(r.google_calendar_id, 255) || null, gDirty: !gEvent && status === "confirmed" && end && end > now ? 1 : 0, // confirmed, still ahead, never put on the calendar
      conflict: moment(r.engineer_conflict_at, `${tag} engineer conflict time`),
      r5: moment(r.reminder_5d_sent_at, `${tag} 5-day reminder time`), r1: moment(r.reminder_sent_at, `${tag} day-before reminder time`), rm: moment(r.reminder_morning_sent_at, `${tag} morning reminder time`),
      look: str(r.studio_look, 191), shoot: str(r.shoot_type, 191), deliverables: str(r.deliverables),
      legacy: Object.keys(legacy).length ? JSON.stringify(legacy) : null,
      created: moment(r.created_at, `${tag} created_at`) ?? importTime, updated: moment(r.updated_at, `${tag} updated_at`) ?? importTime,
    };
  }));

  const chargeIds = new Set<number>(), dedupe = new Set<string>();
  const orphans: { id: number; booking: string; status: string; type: string; amount: number; refunded: number; pi: string; paidAt: string; createdAt: string }[] = [];
  const CH = some(charges.map((r) => {
    const id = int(r.id);
    if (!id || id < 1 || Number.isNaN(id) || chargeIds.has(id)) { err("A charge has a missing or repeated id."); return null; }
    chargeIds.add(id);
    const tag = `Charge ${id}`;
    const booking = int(r.booking_id);
    if (!booking || !bookIds.has(booking)) {
      // a charge whose booking was deleted on the old site cannot be attached to anything here; keep it on record instead of refusing the file
      orphans.push({ id, booking: str(r.booking_id, 20), status: str(r.status, 20), type: str(r.charge_type, 20), amount: int(r.amount_cents) ?? 0, refunded: int(r.refunded_cents) ?? 0, pi: str(r.stripe_payment_intent_id, 191), paidAt: str(r.paid_at, 30), createdAt: str(r.created_at, 30) });
      return null;
    }
    const status = str(r.status, 20), type = str(r.charge_type, 20), key = str(r.dedupe_key, 191);
    if (!CHARGE_STATUS.has(status)) err(`${tag} has a status this app does not know: "${status}".`);
    if (!CHARGE_TYPE.has(type)) err(`${tag} has a type this app does not know: "${type}".`);
    if (!key) err(`${tag} has no dedupe key.`); else if (dedupe.has(key)) err(`${tag} repeats the dedupe key of another charge.`);
    dedupe.add(key);
    const amount = int(r.amount_cents), refunded = int(r.refunded_cents) ?? 0;
    if (amount === null || Number.isNaN(amount) || amount < 0 || Number.isNaN(refunded) || refunded < 0 || refunded > (amount ?? 0)) err(`${tag} has an invalid amount or refund.`);
    let items: string | null = null;
    if (!blank(r.line_items)) { try { JSON.parse(str(r.line_items, 100000)); items = str(r.line_items, 100000); } catch { err(`${tag} has line items that are not valid JSON.`); } }
    if (status === "succeeded") { rep.money.chargedCents += amount ?? 0; rep.money.refundedCents += refunded; }
    if (status === "pending" || status === "failed" || status === "processing") { rep.money.unpaidCents += amount ?? 0; rep.unpaidCharges++; }
    return {
      id, booking: booking as number, type, key, items, amount: amount ?? 0, status, pi: str(r.stripe_payment_intent_id, 191) || null, fcode: str(r.failure_code, 64), fmsg: str(r.failure_message, 255), attempts: int(r.attempts) ?? 0,
      linkId: str(r.payment_link_id, 191) || null, linkUrl: str(r.payment_link_url, 255) || null, failedAt: moment(r.failed_at, `${tag} failed_at`), reminders: int(r.reminders_sent) ?? 0, nextReminder: moment(r.next_reminder_at, `${tag} next reminder`),
      escalated: moment(r.escalated_at, `${tag} escalated_at`), paidAt: moment(r.paid_at, `${tag} paid_at`), via: str(r.paid_via, 20), refunded, by: who(r.created_by),
      created: moment(r.created_at, `${tag} created_at`) ?? importTime, updated: moment(r.updated_at, `${tag} updated_at`) ?? importTime,
    };
  }));

  const usdc = (n: number) => `$${(n / 100).toFixed(2)}`;
  for (const o of orphans) warn(`Charge ${o.id} (${usdc(o.amount)} ${o.type}, ${o.status}${o.pi ? `, Stripe ${o.pi}` : ""}) belongs to booking ${o.booking}, which is not in the export (deleted on the old site?). Not imported as a charge; kept in the event log. If real money moved, check it in Stripe.`);
  const EV = events.map((r) => {
    const booking = int(r.booking_id);
    let detail = blank(r.detail) ? null : str(r.detail, 20000);
    const cid = int(r.charge_id);
    if (cid) detail = JSON.stringify({ chargeId: cid, detail });
    return { booking: booking && bookIds.has(booking) ? booking : null, event: str(r.event, 64) || "event", detail, actor: who(r.user_id), created: moment(r.created_at, "An event time") ?? importTime };
  });

  // settings: numbers only where the new app accepts them, no secrets by construction (the exporter whitelists)
  const MAP: Record<string, string> = { buffer_minutes: "studio_buffer_minutes", public_hold_minutes: "studio_hold_minutes", overtime_rate_cents: "studio_overtime_rate_cents", overtime_threshold_minutes: "studio_overtime_threshold_minutes", closeout_sanity_cents: "studio_closeout_sanity_cents", daily_summary_hour: "studio_daily_summary_hour", reminder_count: "studio_reminder_count", reminder_interval_hours: "studio_reminder_interval_hours", balance_morning_hour: "studio_reminder_morning_hour", reminder_5day: "studio_reminder_5day", reminder_day_before: "studio_reminder_day_before", reminder_morning: "studio_reminder_morning" };
  const toSet: [string, string][] = [];
  for (const [k, target] of Object.entries(MAP)) {
    if (settings[k] === undefined || settings[k] === null || settings[k] === "") continue;
    const n = typeof settings[k] === "boolean" ? Number(settings[k]) : Number(settings[k]);
    if (!Number.isInteger(n) || n < 0) { warn(`Setting ${k} (${str(settings[k], 30)}) is not a whole number; left at the default.`); continue; }
    toSet.push([target, String(n)]);
  }
  if (settings.studio_address) toSet.push(["studio_address", str(settings.studio_address, 255).replace(/\s+/g, " ").trim()]);
  if (settings.google_calendar_id) toSet.push(["studio_google_calendar_id", str(settings.google_calendar_id, 255).trim()]);
  if (settings.engineer_invite_busy !== undefined) toSet.push(["studio_engineer_invite_busy", flag(settings.engineer_invite_busy) ? "1" : "0"]);
  for (const k of ["alert_emails", "manager_emails", "escalation_emails", "from_email", "from_name"]) if (!blank(settings[k])) rep.handBuilt.push({ key: k, value: str(settings[k], 300) });
  if (settings.overtime_rate_cents === undefined) warn("The file has no overtime rate; the app's default is used. Check Studio > Setup before going live.");
  if (!rooms.length) err("The file has no studios.");

  rep.counts = { studios: R.length, openingHours: RU.length, blackouts: BL.length, engineers: EN.length, addons: AD.length, bookings: BO.length, charges: CH.length, events: EV.length, settings: toSet.length };
  if (orphans.length) rep.counts.skippedOrphanCharges = orphans.length;
  const live = bookings.filter((b) => b.status === "confirmed").length;
  if (live !== rep.upcoming) rep.counts.pastConfirmed = live - rep.upcoming;
  if (errors.length) return rep;

  // ---- the target must be empty ----
  const existing = ["studio_rooms", "studio_bookings", "studio_engineers", "studio_addons", "studio_charges"].reduce((n, t) => n + (db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n, 0);
  const reset = opts.confirmReset === RESET_PHRASE;
  if (existing && !reset) { err(`This app already has studio data (${existing} records). The import only goes into an empty studio. To replace test data, take a backup, then type ${RESET_PHRASE} to confirm.`); return rep; }
  if (existing && reset) warn(`${existing} existing studio records will be erased first.`);
  if (errors.length) return rep;
  rep.ok = true;
  if (opts.dryRun) return rep;

  // ---- write, all or nothing ----
  db.transaction(() => {
    if (existing) for (const t of ["studio_closeout_previews", "studio_charges", "studio_event_log", "studio_bookings", "studio_blackouts", "studio_availability_rules", "studio_engineers", "studio_addons", "studio_rooms"]) db.exec(`DELETE FROM ${t}`);
    const iRoom = db.prepare("INSERT INTO studio_rooms (id, name, slug, code, description, hourly_rate_cents, half_day_rate_cents, full_day_rate_cents, deposit_percent, min_notice_hours, session_increment_minutes, public_bookable, google_calendar_id, active, sort_order, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
    for (const r of R) iRoom.run(r.id, r.name, r.slug, r.code, r.description, r.hourly, r.half, r.full, r.deposit, r.notice, r.step, r.pub, r.cal, r.active, r.sort, r.created);
    const iRule = db.prepare("INSERT INTO studio_availability_rules (room_id, day_of_week, start_time, end_time, active) VALUES (?,?,?,?,?)");
    for (const r of RU) iRule.run(r.room, r.day, r.start, r.end, r.active);
    const iBl = db.prepare("INSERT INTO studio_blackouts (room_id, start_at, end_at, reason) VALUES (?,?,?,?)");
    for (const r of BL) iBl.run(r.room, r.s, r.e, r.reason);
    const iEng = db.prepare("INSERT INTO studio_engineers (id, name, email, calendar_id, room_ids, priority, active, created_at) VALUES (?,?,?,?,?,?,?,?)");
    for (const r of EN) iEng.run(r.id, r.name, r.email, r.cal, r.rooms, r.priority, r.active, r.created);
    const iAdd = db.prepare("INSERT INTO studio_addons (id, name, description, price_cents, active, sort_order) VALUES (?,?,?,?,?,?)");
    for (const r of AD) iAdd.run(r.id, r.name, r.description, r.price, r.active, r.sort);
    const iBook = db.prepare(`INSERT INTO studio_bookings (id, room_id, status, booking_type, start_at, end_at, engineer_id, client_name, client_email, client_phone, show_title, show_description, attendee_count, notes, amount_due_cents, deposit_cents, hold_expires_at, manage_token, balance_charge_status, balance_due_at, payment_flag, stripe_customer_id, stripe_payment_intent_id, stripe_payment_method_id, consent_at, consent_ip, consent_version, google_event_id, google_calendar_id, google_dirty, engineer_conflict_at, reminder_5d_sent_at, reminder_sent_at, reminder_morning_sent_at, studio_look, shoot_type, deliverables, legacy, created_by, created_at, updated_at) VALUES (${"?,".repeat(40)}?)`);
    for (const r of BO) iBook.run(r.id, r.room, r.status, r.type, r.start, r.end, r.eng, r.name, r.email, r.phone, r.title, r.descr, r.attendees, r.notes, r.due, r.deposit, r.hold, r.token, r.balance, r.balanceDue, r.flag, r.cust, r.pi, r.pm, r.consentAt, r.consentIp, r.consentVersion, r.gEvent, r.gCal, r.gDirty, r.conflict, r.r5, r.r1, r.rm, r.look, r.shoot, r.deliverables, r.legacy, null, r.created, r.updated);
    const iCh = db.prepare("INSERT INTO studio_charges (id, booking_id, charge_type, dedupe_key, line_items, amount_cents, status, stripe_payment_intent_id, failure_code, failure_message, attempts, payment_link_id, payment_link_url, failed_at, reminders_sent, next_reminder_at, escalated_at, paid_at, paid_via, refunded_cents, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
    for (const r of CH) iCh.run(r.id, r.booking, r.type, r.key, r.items, r.amount, r.status, r.pi, r.fcode, r.fmsg, r.attempts, r.linkId, r.linkUrl, r.failedAt, r.reminders, r.nextReminder, r.escalated, r.paidAt, r.via, r.refunded, r.by, r.created, r.updated);
    const iEv = db.prepare("INSERT INTO studio_event_log (booking_id, event, detail, actor, created_at) VALUES (?,?,?,?,?)");
    for (const r of EV) iEv.run(r.booking, r.event, r.detail, r.actor, r.created);
    for (const o of orphans) iEv.run(null, "legacy_orphan_charge", JSON.stringify(o), null, Date.now());
    for (const [k, v] of toSet) setSetting(k, v);
    setSetting("studio_imported_at", String(Date.now()));
    pauseStudio(opts.actor);
    db.prepare("INSERT INTO studio_event_log (booking_id, event, detail, actor, created_at) VALUES (NULL, 'legacy_import', ?, ?, ?)").run(JSON.stringify({ counts: rep.counts, site: str(d.site, 200), exportedAt: str(d.exported_at, 40) }), opts.actor, Date.now());
  }).immediate();
  return rep;
}
