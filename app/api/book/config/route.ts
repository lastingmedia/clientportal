import { json } from "@/lib/guard";
import { MAX_HOURS, MIN_HOURS, consentFor, publicRooms } from "@/lib/studio/checkout";
import { overtimeSentence } from "@/lib/studio/policy";
import * as stripe from "@/lib/studio/stripe";
import { studioTz } from "@/lib/studio/time";

export const dynamic = "force-dynamic";

// What the public booking page needs: the studios open to customers, the policy wording, and the (public) Stripe key.
export async function GET() {
  const ready = stripe.isPublishableConfigured();
  const rooms = publicRooms().map((r) => ({ id: r.id, name: r.name, description: r.description, hourlyRateCents: r.hourly_rate_cents, halfDayRateCents: r.half_day_rate_cents, fullDayRateCents: r.full_day_rate_cents, depositPercent: r.deposit_percent, consent: consentFor(r) }));
  return json({ ready, rooms: ready ? rooms : [], publishableKey: ready ? stripe.publishableKey() : "", stripeJsUrl: stripe.stripeJsUrl(), overtime: overtimeSentence(), timezone: studioTz(), minHours: MIN_HOURS, maxHours: MAX_HOURS });
}
