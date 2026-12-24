import crypto from "node:crypto";

import { db } from "../db";
import { getSetting, setSetting } from "../settings";

// Stripe over plain HTTPS (no SDK, like the plugin). Keys are set in the app (Studio > Setup > Payments) and kept in the settings table,
// one set for TEST and one for LIVE. The admin picks which mode is active. Each booking is pinned to the mode it was first charged in,
// so follow-up calls (refunds, payment links, off-session charges) always go to the same mode that created those Stripe objects.
// Keys are never returned to the browser; only a masked hint is shown.
// Webhooks are the source of truth for whether money moved: an API response alone never marks a charge paid (see charges.ts).
export type Mode = "live" | "test";
const dev = () => process.env.NODE_ENV !== "production";
export const activeMode = (): Mode => (getSetting("stripe_mode") === "live" ? "live" : "test");
const keyOf = (mode: Mode, kind: "secret" | "publishable" | "webhook") => (getSetting(`stripe_${mode}_${kind}`) ?? "").trim();
const secretKey = (mode: Mode) => keyOf(mode, "secret");
const webhookSecret = (mode: Mode) => keyOf(mode, "webhook");
export const publishableKey = (mode: Mode = activeMode()) => keyOf(mode, "publishable");
export const isConfigured = (mode: Mode = activeMode()) => secretKey(mode) !== "";
export const isPublishableConfigured = (mode: Mode = activeMode()) => isConfigured(mode) && publishableKey(mode) !== "";
export const hasWebhookSecret = (mode: Mode = activeMode()) => webhookSecret(mode) !== "";
export const isTestMode = (mode: Mode = activeMode()) => mode === "test";
export const apiBase = () => ((dev() && process.env.STRIPE_API_BASE) || "https://api.stripe.com/v1").replace(/\/$/, "");
export const stripeJsUrl = () => (dev() && process.env.STRIPE_JS_URL) || "https://js.stripe.com/v3/";

// What the setup page shows: whether each key is set, and its last four characters so the admin can tell keys apart.
const hint = (v: string) => (v ? v.slice(-4) : "");
export function paymentStatus() {
  const one = (mode: Mode) => ({
    secretSet: isConfigured(mode), secretHint: hint(secretKey(mode)),
    publishableSet: publishableKey(mode) !== "", publishableHint: hint(publishableKey(mode)),
    webhookSet: hasWebhookSecret(mode), webhookHint: hint(webhookSecret(mode)),
  });
  return { mode: activeMode(), test: one("test"), live: one("live") };
}

// Saves keys for one mode. A blank field leaves the stored value alone. Values are trimmed and never logged.
export function saveKeys(mode: Mode, v: { secret?: string; publishable?: string; webhook?: string }) {
  const put = (kind: "secret" | "publishable" | "webhook", value: string | undefined) => {
    if (typeof value === "string" && value.trim()) setSetting(`stripe_${mode}_${kind}`, value.trim());
  };
  put("secret", v.secret); put("publishable", v.publishable); put("webhook", v.webhook);
}
export function setActiveMode(mode: Mode) { setSetting("stripe_mode", mode); }

// The mode a booking's Stripe objects live in. Set the first time the booking touches Stripe, then never changed.
export function pinnedMode(bookingId: number): Mode {
  const r = db.prepare("SELECT stripe_livemode AS m FROM studio_bookings WHERE id = ?").get(bookingId) as { m: number | null } | undefined;
  if (r?.m === 1 || r?.m === 0) return r.m === 1 ? "live" : "test";
  const mode = activeMode();
  db.prepare("UPDATE studio_bookings SET stripe_livemode = ? WHERE id = ? AND stripe_livemode IS NULL").run(mode === "live" ? 1 : 0, bookingId);
  return mode;
}

export type StripeError = { message: string; status: number; type: string; code: string; declineCode: string; paymentIntentId: string };
export type Result<T = Record<string, any>> = { ok: true; data: T } | { ok: false; error: StripeError }; // eslint-disable-line @typescript-eslint/no-explicit-any

// Nested objects and arrays are bracket-encoded the way Stripe's own examples are: metadata[booking_id]=1, line_items[0][price]=...
function encode(value: unknown, prefix: string, out: [string, string][]) {
  if (value === undefined || value === null) return;
  if (Array.isArray(value)) value.forEach((v, i) => encode(v, `${prefix}[${i}]`, out));
  else if (typeof value === "object") for (const [k, v] of Object.entries(value as object)) encode(v, prefix ? `${prefix}[${k}]` : k, out);
  else out.push([prefix, String(value)]);
}
export function form(body: Record<string, unknown>): string {
  const out: [string, string][] = [];
  encode(body, "", out);
  return out.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
}

// Returns Stripe's answer, or a structured error so callers can tell a card decline (the customer's problem) from a system
// error (ours). `idempotencyKey` makes a retry of the same logical charge return the original result instead of charging twice.
export async function request(method: "GET" | "POST", path: string, body: Record<string, unknown> = {}, idempotencyKey = "", mode: Mode = activeMode()): Promise<Result> {
  const key = secretKey(mode);
  if (!key) return { ok: false, error: { message: "Stripe is not configured.", status: 0, type: "config", code: "", declineCode: "", paymentIntentId: "" } };
  const headers: Record<string, string> = { Authorization: `Bearer ${key}` };
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
  let url = apiBase() + path;
  const init: RequestInit = { method, headers, signal: AbortSignal.timeout(30_000) };
  const qs = form(body);
  if (method === "GET") { if (qs) url += (url.includes("?") ? "&" : "?") + qs; }
  else if (qs) { headers["Content-Type"] = "application/x-www-form-urlencoded"; init.body = qs; }
  let res: Response;
  try { res = await fetch(url, init); }
  catch (e) { return { ok: false, error: { message: (e as Error).message || "Network error", status: 0, type: "network", code: "", declineCode: "", paymentIntentId: "" } }; }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = (data && typeof data === "object" && data.error) || {};
    return { ok: false, error: { message: String(err.message ?? "Stripe returned an unexpected error."), status: res.status, type: String(err.type ?? ""), code: String(err.code ?? ""), declineCode: String(err.decline_code ?? ""), paymentIntentId: String(err.payment_intent?.id ?? "") } };
  }
  return { ok: true, data: data && typeof data === "object" ? data : {} };
}

// Reuses the customer's Stripe Customer when the same email has booked before (one customer, not one per booking).
export async function findOrCreateCustomer(email: string, name: string, mode: Mode = activeMode()): Promise<Result> {
  const found = await request("GET", "/customers", { email, limit: 1 }, "", mode);
  if (found.ok && found.data.data?.[0]?.id) return { ok: true, data: found.data.data[0] };
  return request("POST", "/customers", { email, name }, "", mode);
}

export type MetaInput = { bookingId: number; chargeId: number; chargeType: string; bookingType: string; startAt: string; clientName: string; description: string };
// On every PaymentIntent, so each Stripe charge is readable in the dashboard and matches back to its ledger row.
export const metadata = (m: MetaInput) => ({
  booking_id: String(m.bookingId), charge_id: String(m.chargeId), charge_type: m.chargeType, booking_type: m.bookingType,
  session_date: m.startAt.slice(0, 10), customer_name: m.clientName.slice(0, 100), description: m.description.slice(0, 450),
});

// The checkout PaymentIntent (the deposit, or the whole amount when no balance follows). The card is ALWAYS saved for
// off-session use: even a fully paid booking may have overtime or add-ons charged to the card on file afterwards.
// Card only (not automatic payment methods): only cards can be charged off-session later, and redirect methods would break the page flow.
export const createCheckoutPaymentIntent = (p: { amountCents: number; customerId: string; description: string; meta: Record<string, string>; chargeId: number; mode: Mode }) =>
  request("POST", "/payment_intents", { amount: p.amountCents, currency: "usd", customer: p.customerId, payment_method_types: ["card"], setup_future_usage: "off_session", description: p.description, metadata: p.meta }, `studio-charge-${p.chargeId}-checkout`, p.mode);

export const retrievePaymentIntent = (id: string, mode: Mode) => request("GET", `/payment_intents/${encodeURIComponent(id)}`, {}, "", mode);
export const refundPayment = (paymentIntentId: string, amountCents: number, idempotencyKey: string, mode: Mode) => request("POST", "/refunds", { payment_intent: paymentIntentId, amount: amountCents }, idempotencyKey, mode);

// Charges the saved card with the customer absent. The idempotency key is per ledger row, so a retry after a timeout returns the
// original PaymentIntent instead of charging twice.
export async function chargeOffSession(p: { customerId: string; paymentMethodId: string | null; amountCents: number; meta: Record<string, string>; description: string; idempotencyKey: string; mode: Mode }): Promise<Result> {
  let pm = p.paymentMethodId;
  if (!pm) {
    const methods = await request("GET", "/payment_methods", { customer: p.customerId, type: "card" }, "", p.mode);
    if (!methods.ok) return methods;
    pm = methods.data.data?.[0]?.id ?? null;
    if (!pm) return { ok: false, error: { message: "No saved card found for this customer.", status: 0, type: "card_error", code: "no_saved_card", declineCode: "", paymentIntentId: "" } };
  }
  return request("POST", "/payment_intents", { customer: p.customerId, payment_method: pm, amount: p.amountCents, currency: "usd", off_session: "true", confirm: "true", description: p.description, metadata: p.meta }, p.idempotencyKey, p.mode);
}

// A hosted payment page for a charge that couldn't go through on the saved card. Limited to one completed payment and
// deactivated once paid, so it can never be paid twice.
export async function createPaymentLink(p: { chargeId: number; amountCents: number; productName: string; meta: Record<string, string>; description: string; mode: Mode }): Promise<Result> {
  const price = await request("POST", "/prices", { currency: "usd", unit_amount: p.amountCents, product_data: { name: p.productName } }, `studio-charge-${p.chargeId}-price`, p.mode);
  if (!price.ok) return price;
  const meta = { ...p.meta, studio_source: "payment_link" };
  return request("POST", "/payment_links", {
    line_items: [{ price: price.data.id, quantity: 1 }], metadata: meta, payment_intent_data: { metadata: meta, description: p.description },
    restrictions: { completed_sessions: { limit: 1 } }, customer_creation: "if_required",
  }, `studio-charge-${p.chargeId}-link`, p.mode);
}
export const deactivatePaymentLink = (id: string, mode: Mode) => request("POST", `/payment_links/${encodeURIComponent(id)}`, { active: "false" }, "", mode);

// ---- webhooks -----------------------------------------------------------------------------------------------------------
// Stripe signs "t=<unix>,v1=<hex>[,v1=<hex>]" over `${t}.${payload}`. Several v1 values appear during secret rotation.
export function verifyWebhook(payload: string, header: string, now = Date.now() / 1000): { ok: true; mode: Mode } | { ok: false; reason: string } {
  // Stripe keeps a separate endpoint (and signing secret) per mode, so try each mode that has a secret.
  const secrets = (["test", "live"] as Mode[]).map((mode) => ({ mode, secret: webhookSecret(mode) })).filter((x) => x.secret);
  if (!secrets.length) return { ok: false, reason: "No webhook signing secret is set." };
  if (!header) return { ok: false, reason: "Missing Stripe signature header." };
  const t: string[] = [], v1: string[] = [];
  for (const seg of header.split(",")) { const i = seg.indexOf("="); if (i > 0) { const k = seg.slice(0, i).trim(), v = seg.slice(i + 1).trim(); if (k === "t") t.push(v); else if (k === "v1") v1.push(v); } }
  if (!t[0] || !v1.length) return { ok: false, reason: "Invalid Stripe signature header." };
  if (!/^\d+$/.test(t[0]) || Math.abs(now - Number(t[0])) > 300) return { ok: false, reason: "Stripe webhook timestamp is too old." }; // reject replays of old signed payloads
  for (const { mode, secret } of secrets) {
    const expected = crypto.createHmac("sha256", secret).update(`${t[0]}.${payload}`).digest();
    const match = v1.some((c) => /^[0-9a-f]{64}$/i.test(c) && crypto.timingSafeEqual(expected, Buffer.from(c, "hex")));
    if (match) return { ok: true, mode };
  }
  return { ok: false, reason: "Stripe webhook signature check failed." };
}
