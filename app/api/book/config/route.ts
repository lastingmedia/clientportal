import { db } from "@/lib/db";
import { currentUser } from "@/lib/auth";
import { json } from "@/lib/guard";
import { listAddons } from "@/lib/studio/closeout";
import { MAX_HOURS, MIN_HOURS, consentFor, publicRooms } from "@/lib/studio/checkout";
import { publicLooks } from "@/lib/studio/looks";
import { overtimeSentence, workedExample } from "@/lib/studio/policy";
import { getStudioDetails, getStudioSettings } from "@/lib/studio/setup";
import * as stripe from "@/lib/studio/stripe";
import { studioTz } from "@/lib/studio/time";

export const dynamic = "force-dynamic";

// Name, email and phone for a signed-in customer, so the form is filled in for them (the phone from their profile, else their last booking).
async function me() {
  const u = await currentUser();
  if (!u) return null;
  const row = db.prepare("SELECT phone FROM users WHERE email = ?").get(u.email) as { phone: string | null } | undefined;
  const last = db.prepare("SELECT client_phone FROM studio_bookings WHERE client_email = ? AND client_phone != '' ORDER BY id DESC LIMIT 1").get(u.email) as { client_phone: string } | undefined;
  return { name: u.name ?? "", email: u.email, phone: row?.phone || last?.client_phone || "" };
}

// What the public booking page needs: the studios open to customers, the policy wording, and the (public) Stripe key.
export async function GET() {
  const ready = stripe.isPublishableConfigured();
  const rooms = publicRooms().map((r) => ({ id: r.id, name: r.name, description: r.description, hourlyRateCents: r.hourly_rate_cents, halfDayRateCents: r.half_day_rate_cents, fullDayRateCents: r.full_day_rate_cents, depositPercent: r.deposit_percent, consent: consentFor(r), workedExample: workedExample(r.hourly_rate_cents) }));
  return json({
    ready, rooms: ready ? rooms : [], publishableKey: ready ? stripe.publishableKey() : "", stripeJsUrl: stripe.stripeJsUrl(), overtime: overtimeSentence(), timezone: studioTz(), minHours: MIN_HOURS, maxHours: MAX_HOURS,
    looks: publicLooks(), addons: listAddons(true).map((a) => ({ name: a.name, description: a.description, priceCents: a.priceCents })), redirectUrl: getStudioDetails().redirectUrl, address: getStudioDetails().studioAddress, cutoffHours: getStudioSettings().cancellationCutoffHours, me: await me(),
  });
}
