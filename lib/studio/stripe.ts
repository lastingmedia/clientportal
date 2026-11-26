import crypto from "node:crypto";

// Stripe over plain HTTPS (no SDK, like the plugin). The keys come from the environment and are never logged or returned:
//   STRIPE_SECRET_KEY, STRIPE_PUBLISHABLE_KEY, STRIPE_WEBHOOK_SECRET.
// Webhooks are the source of truth for whether money moved: an API response alone never marks a charge paid (see charges.ts).
// STRIPE_API_BASE and STRIPE_JS_URL exist so tests can point at a local fake Stripe; they are ignored in production.
const dev = () => process.env.NODE_ENV !== "production";
const secretKey = () => (process.env.STRIPE_SECRET_KEY ?? "").trim();
const webhookSecret = () => (process.env.STRIPE_WEBHOOK_SECRET ?? "").trim();
export const publishableKey = () => (process.env.STRIPE_PUBLISHABLE_KEY ?? "").trim();
export const isConfigured = () => secretKey() !== "";
export const isPublishableConfigured = () => isConfigured() && publishableKey() !== "";
export const hasWebhookSecret = () => webhookSecret() !== "";
export const isTestMode = () => /^(sk|rk)_test_/.test(secretKey());
export const apiBase = () => ((dev() && process.env.STRIPE_API_BASE) || "https://api.stripe.com/v1").replace(/\/$/, "");
export const stripeJsUrl = () => (dev() && process.env.STRIPE_JS_URL) || "https://js.stripe.com/v3/";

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
export async function request(method: "GET" | "POST", path: string, body: Record<string, unknown> = {}, idempotencyKey = ""): Promise<Result> {
  const key = secretKey();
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
export async function findOrCreateCustomer(email: string, name: string): Promise<Result> {
  const found = await request("GET", "/customers", { email, limit: 1 });
  if (found.ok && found.data.data?.[0]?.id) return { ok: true, data: found.data.data[0] };
  return request("POST", "/customers", { email, name });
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
export const createCheckoutPaymentIntent = (p: { amountCents: number; customerId: string; description: string; meta: Record<string, string>; chargeId: number }) =>
  request("POST", "/payment_intents", { amount: p.amountCents, currency: "usd", customer: p.customerId, payment_method_types: ["card"], setup_future_usage: "off_session", description: p.description, metadata: p.meta }, `studio-charge-${p.chargeId}-checkout`);

export const retrievePaymentIntent = (id: string) => request("GET", `/payment_intents/${encodeURIComponent(id)}`);
export const refundPayment = (paymentIntentId: string, amountCents: number, idempotencyKey: string) => request("POST", "/refunds", { payment_intent: paymentIntentId, amount: amountCents }, idempotencyKey);

// Charges the saved card with the customer absent. The idempotency key is per ledger row, so a retry after a timeout returns the
// original PaymentIntent instead of charging twice.
export async function chargeOffSession(p: { customerId: string; paymentMethodId: string | null; amountCents: number; meta: Record<string, string>; description: string; idempotencyKey: string }): Promise<Result> {
  let pm = p.paymentMethodId;
  if (!pm) {
    const methods = await request("GET", "/payment_methods", { customer: p.customerId, type: "card" });
    if (!methods.ok) return methods;
    pm = methods.data.data?.[0]?.id ?? null;
    if (!pm) return { ok: false, error: { message: "No saved card found for this customer.", status: 0, type: "card_error", code: "no_saved_card", declineCode: "", paymentIntentId: "" } };
  }
  return request("POST", "/payment_intents", { customer: p.customerId, payment_method: pm, amount: p.amountCents, currency: "usd", off_session: "true", confirm: "true", description: p.description, metadata: p.meta }, p.idempotencyKey);
}

// A hosted payment page for a charge that couldn't go through on the saved card. Limited to one completed payment and
// deactivated once paid, so it can never be paid twice.
export async function createPaymentLink(p: { chargeId: number; amountCents: number; productName: string; meta: Record<string, string>; description: string }): Promise<Result> {
  const price = await request("POST", "/prices", { currency: "usd", unit_amount: p.amountCents, product_data: { name: p.productName } }, `studio-charge-${p.chargeId}-price`);
  if (!price.ok) return price;
  const meta = { ...p.meta, studio_source: "payment_link" };
  return request("POST", "/payment_links", {
    line_items: [{ price: price.data.id, quantity: 1 }], metadata: meta, payment_intent_data: { metadata: meta, description: p.description },
    restrictions: { completed_sessions: { limit: 1 } }, customer_creation: "if_required",
  }, `studio-charge-${p.chargeId}-link`);
}
export const deactivatePaymentLink = (id: string) => request("POST", `/payment_links/${encodeURIComponent(id)}`, { active: "false" });

// ---- webhooks -----------------------------------------------------------------------------------------------------------
// Stripe signs "t=<unix>,v1=<hex>[,v1=<hex>]" over `${t}.${payload}`. Several v1 values appear during secret rotation.
export function verifyWebhook(payload: string, header: string, now = Date.now() / 1000): { ok: true } | { ok: false; reason: string } {
  const secret = webhookSecret();
  if (!secret) return { ok: false, reason: "The webhook signing secret is not set." };
  if (!header) return { ok: false, reason: "Missing Stripe signature header." };
  const t: string[] = [], v1: string[] = [];
  for (const seg of header.split(",")) { const i = seg.indexOf("="); if (i > 0) { const k = seg.slice(0, i).trim(), v = seg.slice(i + 1).trim(); if (k === "t") t.push(v); else if (k === "v1") v1.push(v); } }
  if (!t[0] || !v1.length) return { ok: false, reason: "Invalid Stripe signature header." };
  if (!/^\d+$/.test(t[0]) || Math.abs(now - Number(t[0])) > 300) return { ok: false, reason: "Stripe webhook timestamp is too old." }; // reject replays of old signed payloads
  const expected = crypto.createHmac("sha256", secret).update(`${t[0]}.${payload}`).digest();
  const match = v1.some((c) => /^[0-9a-f]{64}$/i.test(c) && crypto.timingSafeEqual(expected, Buffer.from(c, "hex")));
  return match ? { ok: true } : { ok: false, reason: "Stripe webhook signature check failed." };
}
