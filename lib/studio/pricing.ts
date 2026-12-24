// Studio pricing. No database here, so the booking form in the browser uses the very same calculation the server does.
export type Rates = { hourly_rate_cents: number; half_day_rate_cents: number; full_day_rate_cents: number };

// Tiered: 1-3 hours books at the base hourly rate; 4-7 hours ("half day") and 8+ ("full day") each price the WHOLE stay at
// their own flat hourly rate, not a blend of brackets. Same as the WordPress plugin.
export function rateForDuration(room: Rates, hours: number): number {
  if (hours <= 3) return room.hourly_rate_cents;
  if (hours <= 7) return room.half_day_rate_cents;
  return room.full_day_rate_cents;
}

export const amountFor = (room: Rates, minutes: number): number => Math.round(rateForDuration(room, minutes / 60) * (minutes / 60));

// Retainer clients book from the studio hours already in their retainer, so their time is never charged.
// Everyone else pays the hourly rate for the studio they book.
export const isRetainer = (clientType: string | null | undefined): boolean => (clientType ?? "").trim().toLowerCase() === "retainer";
export const bookingAmount = (room: Rates, minutes: number, clientType: string | null | undefined): number => (isRetainer(clientType) ? 0 : amountFor(room, minutes));

export const dollars = (cents: number) => { const d = cents / 100; return "$" + (Number.isInteger(d) ? d.toLocaleString("en-US") : d.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })); };
