import { json } from "@/lib/guard";
import { handleChargeRefunded, handlePaymentIntentFailed, handlePaymentIntentSucceeded } from "@/lib/studio/charges";
import * as mail from "@/lib/studio/mail";
import { kickCalendarSync } from "@/lib/studio/sync";
import * as stripe from "@/lib/studio/stripe";

export const dynamic = "force-dynamic";

// Stripe calls this. It can't sign in as a person: the signature check below is the only authentication, and without the signing
// secret every call is refused (anyone could otherwise POST a fake "payment succeeded"). A 500 makes Stripe retry later.
export async function POST(req: Request) {
  const payload = await req.text();
  if (!stripe.hasWebhookSecret()) {
    mail.alert("webhook_no_secret", "Stripe webhook secret is not set", "A Stripe webhook arrived but no webhook signing secret is saved in Studio > Setup > Payments, so it was rejected. Payments will not confirm until it is.");
    return json({ error: "Webhook secret not configured." }, 400);
  }
  const v = stripe.verifyWebhook(payload, req.headers.get("stripe-signature") ?? "");
  if (!v.ok) {
    mail.alert("webhook_signature", "Stripe webhook signature check failed", `${v.reason}\nIf this repeats, the signing secret saved in Studio > Setup > Payments probably doesn't match the endpoint in Stripe.`);
    return json({ error: v.reason }, 400);
  }
  let event: { id?: string; type?: string; data?: { object?: Record<string, unknown> } };
  try { event = JSON.parse(payload); } catch { return json({ received: false }, 400); }
  if (!event?.type) return json({ received: false }, 400);
  const obj = (event.data?.object ?? {}) as never;
  try {
    if (event.type === "payment_intent.succeeded") await handlePaymentIntentSucceeded(obj);
    else if (event.type === "payment_intent.payment_failed") await handlePaymentIntentFailed(obj);
    else if (event.type === "charge.refunded") handleChargeRefunded(obj);
  } catch (e) {
    mail.alert(`webhook_exception_${event.id ?? ""}`, "Stripe webhook handler crashed", `Event ${event.id ?? "?"} (${event.type})\n${(e as Error).message}`);
    return json({ error: "handler_error" }, 500);
  }
  kickCalendarSync(); // a booking this payment just confirmed goes on the calendar
  return json({ received: true });
}
