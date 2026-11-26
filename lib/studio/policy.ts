import { dollars } from "./pricing";
import { getStudioSettings } from "./setup";

// Customer-facing policy wording, generated from the live settings so the booking page, the consent checkbox and the emails can
// never drift from what is actually charged. The consent version is stored with each booking's consent; change it whenever this
// wording or the rates change (setting "studio_consent_version").
export const overtimeSentence = () => {
  const s = getStudioSettings();
  return `Overtime is measured from your booked end time and billed in full hours at ${dollars(s.overtimeRateCents)}/hour; each extra hour is charged once your session runs ${s.overtimeThresholdMinutes} minutes or more into it. A late start doesn't extend your booking.`;
};

const tail = () => { const s = getStudioSettings(); return `any overtime or add-on services at the posted rates (overtime ${dollars(s.overtimeRateCents)}/hour in full hours, charged once a session runs ${s.overtimeThresholdMinutes} minutes or more into an hour past the booked end time).`; };

// For a booking with a deposit: the remaining balance is charged when the session ends.
export const consentText = () => `I authorize Lasting Media to charge this card for the remaining balance when my session ends, and for ${tail()}`;
// For a booking paid in full at checkout.
export const consentTextFull = () => `I authorize Lasting Media to charge this card for ${tail()}`;
