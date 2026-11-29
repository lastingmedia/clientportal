# Local test guide: every studio feature

Work through this top to bottom. Each step says what to do and what you should see. Tick things off as you go, and note anything that differs. Everything here runs on your Mac against Stripe's **sandbox**; no real money moves and (with email off) no real email is sent.

## 0. Get ready

1. **Start the app**: `npm run dev -- -p 3002` (keys are in `.env.development.local`). Open <http://localhost:3002>.
2. **Start the Stripe forwarder** in a second Terminal tab: `stripe listen --events payment_intent.succeeded,payment_intent.payment_failed,charge.refunded --forward-to localhost:3002/api/stripe/webhook`. Leave it running. Payments only confirm while it is running.
3. **Sign in** as the admin (`hello@lastingmedia.com`). In the banner, press **Review and go live** if it says the studio is paused (this local copy only).
4. **Emails**: this copy does not send real email. Every email it would send appears at <http://localhost:3002/dev/mail> (also linked at the top of Setup). Newest first, links clickable. Reload the page to see new ones. Wherever this guide says "check the email", look there.
5. **Test cards** (any future expiry, any CVC, any ZIP): `4242 4242 4242 4242` works. `4000 0000 0000 0002` is declined. `4000 0025 0000 3155` asks for 3-D Secure. `4000 0000 0000 0341` saves fine but **fails when charged later** (use it to test an unpaid balance).
6. **Move a booking in time** (to test reminders, the balance charge, close-out): `node scripts/dev-shift.mjs <bookingId> <minutes> --yes`. A negative number puts the session in the past, e.g. `-150` for a 2-hour session that ended 30 minutes ago. The booking's number is shown at the top of its **Details** panel ("Booking details #12"). The background job runs every minute, so wait a minute after shifting.

### Demo client accounts (local only)

These three clients exist in the local database for trying the client side. They are not real people and the password is only for this local copy.

| Email | Services | Password |
| --- | --- | --- |
| `test.podcast@example.test` | review, projects | `TourTest-2026` |
| `test.studio@example.test` | booking | not set: use **Forgot password** on the sign-in page, then read the link at `/dev/mail` |
| `test.retainer@example.test` | review, projects, booking | not set: same as above |
| `test.brightwater@example.test` | reports (Bright Water Pool Co.) | `BrightWater-Preview-2026` |

## 1. Studio setup (Studio > Set up studios)

- [ ] **Ready for customers?** card lists problems (red) and tips. Break something on purpose (for example make a studio not open to customers, or remove its weekly hours) and watch it name the problem; fix it and it says Ready.
- [ ] **Payments (Stripe)** shows "Test mode: no real money moves" and three **Set** items.
- [ ] **Google Calendar** says Not connected (see section 12 to connect).
- [ ] **Booking rules**: change the buffer, hold, cutoff, overtime rate; save; reload; values stick. Bad values (letters, negatives) are refused.
- [ ] **Email and links**: set a studio inbox, escalation address, reply-to, sender name, a redirect link (`https://...`), and the consent version. A non-https redirect, a bad email, or an over-long name is refused with a clear message.
- [ ] **Studio looks**: upload a photo and a name for up to three looks. A look shows **Offered to customers** only when it has both. A non-image is refused. Remove works.
- [ ] **Studios**: add/edit a studio (name, rates, deposit %, minimum notice, increment, open to customers, weekly hours with more than one window a day, Google calendar id).
- [ ] **Blackouts**: add one for all studios and one for a single studio; they grey days out on the booking page.
- [ ] **Add-ons** (price list used at close-out and shown on the booking form): add, edit, deactivate.

## 2. Public booking (open `/book` in a private window)

- [ ] The page opens with **studio** (if more than one), **look** (if any), **day** calendar, **hours**, **start time**.
- [ ] Greyed days are unavailable; white days are open. Months page forward only as far as the booking window.
- [ ] Choose a length that doesn't fit a day: it says so and suggests another.
- [ ] Details step: a worked overtime example, add-on prices, the card-authorization wording, and your **look** are shown. Signed in? Name, email and phone are pre-filled.
- [ ] Required fields are enforced (name, email, title, description, attendees, the consent tick).
- [ ] Pay with `4242...`. You should reach "You're booked, <name>!" with studio, date, address, paid today, remaining balance, **Add to Google Calendar**, **.ics**, **Reschedule or cancel**, "Good to know" and your account note. If you set a redirect link, you are sent there instead.
- [ ] Declined card `4000 0000 0000 0002`: an error shows, the slot stays held, you can retry with a good card.
- [ ] 3-D Secure card `4000 0025 0000 3155`: complete the test challenge; the booking confirms.
- [ ] Close the tab mid-payment; the hold expires after the hold time and the slot opens again.
- [ ] Emails: customer **confirmation** (with the `.ics` attached and a reply-to), studio inbox **new booking** notice (includes the look). Check both at `/dev/mail`.
- [ ] A new customer account is created and the confirmation includes a set-password link.

## 3. Conflicts and availability

- [ ] A booked session removes its slots **plus the buffer after it** in that studio.
- [ ] Two studios can be booked at the same time (there is no one to share between them).
- [ ] A held (unpaid) checkout blocks the slot for others until the hold expires.
- [ ] Two private windows: pick the same slot in both, pay in one, then try in the other: the second is refused ("no longer available").
- [ ] Blackouts and weekly hours are respected; minimum notice hides near-term times.
- [ ] A payment that arrives after the hold expired and the slot was taken is refunded automatically and both sides are emailed. This is hard to stage by hand, so it is covered by the automated tests instead.

## 4. Customer self-service (the booking's private link, from the confirmation or Details)

- [ ] Page shows the booking, address, **payments list** (Paid / Unpaid with **Pay now**), calendar links.
- [ ] **Reschedule**: offers times of the same length; moves it; emails both sides; the calendar event moves.
- [ ] **Cancel** well before the cutoff: refunded; inside the cutoff: not refunded and the page says so.
- [ ] A session that has started cannot be changed; a team-made booking tells the customer to contact the studio.
- [ ] An invalid link shows "not found", never someone else's booking.

## 5. Customer account

- [ ] Sign in as the customer: **My bookings** lists their sessions with payment status and a Manage link.
- [ ] **Settings > Profile**: add a phone number; the next booking form fills it in.
- [ ] A customer cannot open `/studio` or any team page (they are sent away).

## 6. Team: the Studio list

- [ ] **Upcoming / Past 12 months / Unpaid** views, a studio filter, and "Show cancelled and abandoned".
- [ ] **New booking** (walk-in): pick studio, time and customer; conflicts are refused with a reason.
- [ ] **Move** a booking; times that clash are refused.
- [ ] **Details** opens the panel: customer email/phone, show, description, attendees, look, price, card authorization (time, address, wording), private link, payments, **History** log.
- [ ] **Re-send confirmation email** (customer only, with `.ics`; the team is not notified again).
- [ ] **Check payment with Stripe** on a booking whose webhook was missed (stop `stripe listen`, pay, restart it, press the button).
- [ ] **Cancel booking...** offers three refund choices: by policy, refund anyway, no refund.
- [ ] **Refund...** on a paid charge: a partial amount works; more than what's left is refused.
- [ ] Google: **Put on calendar** appears when connected.

## 7. Session day and close-out (admins)

- [ ] **Today's sessions** (Studio > Today's sessions) lists the day's confirmed sessions for admins. Team members who aren't admins have no studio access.
- [ ] Shift a booking to just ended: `node scripts/dev-shift.mjs <id> -150 --yes`. Within a minute the **balance is charged** to the saved card and a receipt email is sent.
- [ ] Open the session from Today: **close-out** lets you set the actual end time, add **overtime** (billed in full hours past the threshold), **add-ons**, and a **custom** line. **Preview** shows exactly what will be charged; **Charge card** charges only that preview.
- [ ] A total above the sanity limit asks you to re-type it.
- [ ] A second close-out only bills the difference. Receipts go to the customer; the **daily summary** (at the set hour) goes to the studio inbox.

## 8. Failed payments

- [ ] Book with card `4000 0000 0000 0341`, shift the booking to ended. The balance fails: the customer gets a **payment link** email, the team gets an alert, the booking shows **Balance unpaid** and appears in the **Unpaid** view.
- [ ] Reminders go out every N hours (set the interval to 1 and wait, or shift time) up to the reminder count; then the **escalation** address is emailed once.
- [ ] **Email payment link** (Details) sends the link again. Paying it marks the charge paid and the booking settled.
- [ ] **Void** stops the chasing.

## 9. Reminders and emails

- [ ] Shift a booking to ~5 days out, then ~1 day, then this morning: the 5-day, day-before and morning reminders each send once, with the address and map link (skipped if the booking was made too close).
- [ ] Reply-to is set on customer emails; the sender name is your studio name; team mail goes to the studio inbox when set, otherwise every admin.
- [ ] Reschedule, cancel, conflict-refund and receipt emails arrive as described above.

## 10. Scheduled jobs and alerts

- [ ] **Setup** shows when jobs last ran. Stop the app for over 2 hours (or set `studio_last_tick` back in the settings table): an admin sees a red warning banner and the studio inbox gets one "Scheduled jobs have stopped" email.
- [ ] `POST /api/cron/digest` with `Authorization: Bearer <CRON_SECRET>` runs everything once (for hosts without a long-lived process).

## 11. Import and go-live

- [ ] **Studio > Import**: dry run then import (already rehearsed). While **paused**: nothing is charged, reminded or synced; customers cannot book or change bookings. **Go live** ends it.

## 12. Google Calendar (needs real Google credentials)

- [ ] Set `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`, add the redirect address shown in Setup, press **Connect**.
- [ ] A confirmed booking appears on the studio calendar; moving or cancelling updates it; an event you add by hand blocks that time on the booking page.

## 13. Install as an app

- [ ] Chrome: the install icon in the address bar. iPhone Safari: Share, Add to Home Screen. It opens full screen with the Lasting Media icon.
- [ ] Turn off Wi-Fi and open it: a short "You're offline" page. Nothing is cached, so signed-in pages are never stored on the device.

## 14. Security spot checks

- [ ] Signed out: `/studio`, `/studio/setup`, `/api/studio/rooms` all send you to sign in or return 401.
- [ ] A customer account gets 403 from `/api/studio/*`.
- [ ] A customer's private link never shows another booking, and an edited token shows "not found".
- [ ] Booking IDs never appear on any customer-facing page; the private link token does.

## Not in the new app (on purpose or not applicable)

- The marketing-site "Book Now" **popup**: point your website's buttons at `/book` instead.
- Deleting a cancelled booking, studio photos on the studio itself, and the plugin's retainer/organization/series fields (unused in the plugin).
- A **manager decision step** after an unpaid balance: the plugin's email mentioned it but no code existed.
- **Engineers** are gone entirely: no roster, no assignment, no invites, no engineer calendar checks. A session needs only a free studio. Only admins can close out sessions.
- Separate **alert / manager / escalation** lists: one studio inbox plus one escalation address.
- The **sending address**: set `MAIL_FROM` on the server (the sender *name* and reply-to are in Setup).
- Stripe and Google **secrets**: set as server environment variables, shown read-only in Setup.
