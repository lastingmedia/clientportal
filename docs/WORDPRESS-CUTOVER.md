# Moving the studio from the WordPress plugin to this app

Do this in order. Nothing here deletes anything on the WordPress site, and the new app stays **paused** (no charges, reminders, calendar writes or customer booking) until step 11, so you can rehearse as often as you like.

## Rehearsal (do this first, any time, no risk)

1. **Back up the new app.** `npm run backup` (or copy the `data/` folder).
2. **Install the exporter on the old site.** Upload `tools/wordpress-export/lmb-export.php` to `wp-content/plugins/lmb-export/` and activate it. It only reads.
3. **Download the export.** Tools > Export Studio Data > Download. The page also shows the site's time zone and row counts. Keep the file private; it holds customer details and private booking links.
4. **Match the time zone.** `STUDIO_TIMEZONE` in the new app's environment must equal the zone the exporter page shows (the importer refuses otherwise). Restart after changing it.
5. **Check the file.** In the new app: Studio > Setup > "Import its data" > choose the file > **Check the file**. It writes nothing. Read the counts against the old site's Bookings screen: studios, bookings, upcoming sessions, payments received, unpaid charges. Any problem is listed by booking or charge number; one problem refuses the whole file.
6. **Rehearse the import** with **Import now**. All or nothing, and it leaves the studio paused. Click around: bookings, a few customers' private links, a closed-out session, the Today screen. To redo it, take a backup, then type `ERASE STUDIO DATA` and import again.

## The real cutover (pick a quiet hour)

7. **Freeze the old studio.** Deactivate the booking plugin's customer-facing use: turn off the cron pinger that calls `/wp-json/lmb/v1/cron`, and put up a short notice on the old Book Now page. Nobody should book, cancel or be charged on the old site from here on. (If you keep the plugin active, a booking made after the export will be missing from the new app.)
8. **Export again** (step 3) so the file is current, **erase the rehearsal and import** (step 6). Compare counts and the payments total with the old site one more time.
9. **Point Stripe at the new app.** In the Stripe dashboard add the endpoint `https://<your-app>/api/stripe/webhook` (events: `payment_intent.succeeded`, `payment_intent.payment_failed`, `charge.refunded`) and put its signing secret in `STRIPE_WEBHOOK_SECRET`. Set `STRIPE_SECRET_KEY` and `STRIPE_PUBLISHABLE_KEY` to the **same Stripe account** the plugin used (customers and saved cards only exist there). **Both apps use the same Stripe account, so every event is delivered to every endpoint, the old plugin's included.** The old plugin's endpoint exists in **Live and Test** (`portal.lastingmedia.com/wp-json/lmb/v1/stripe/webhook`). Do this in the same sitting, Test mode first: add the new app's endpoint, send it a test event and see it succeed, then **disable the old plugin's endpoint straight away** (do not leave both on). Repeat in Live mode. While both are on, the old plugin receives the new app's payments and could react to them. Disabling is reversible in Stripe (re-enable it to roll back).
10. **Finish setup in Studio > Setup:**
    - Google Calendar: set `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`, add the redirect URI `https://<your-app>/api/google/oauth-callback`, press Connect. Each studio's calendar id was imported.
    - Check the overtime rate (it came from the plugin's settings) and the studio address.
    - The old plugin's alert/manager/escalation addresses and "from" name are **not** imported; the new app emails studio admins directly. Set the sender through the SMTP settings.
11. **Look at the unpaid list, then go live.** The import report lists charges that were unpaid or in flight; those will resume customer reminders once live. Decide first whether any should be settled or voided by hand. Then Studio > Import > **Go live** (admins only). Charges, reminders, the calendar sync and customer booking start immediately.
12. **Make old links keep working.** Customers' old emails link to the WordPress site. Copy `tools/wordpress-export/lmb-redirect.php` to `wp-content/mu-plugins/` (must-use, so it works with the booking plugin off). It sends `?lmb_token=...` links to the customer's private page here and `?lmb_ics=...` to the calendar file. Set `LMB_PORTAL_URL` if your app's address is not `https://review.lastingmedia.com`.
13. **Point the website's Book Now buttons** at `https://<your-app>/book`.

## Verify (first day)

- Make one real booking on a studio with a small test amount (or a Stripe **test** key on a staging copy first). Confirm: the confirmation email, the Google Calendar event, the card saved, the receipt.
- Open one imported upcoming booking from its old email link (through the redirect) and download its calendar file.
- The next morning check that no customer got a duplicate reminder (reminder timestamps are imported, so they should not) and that Today shows the right sessions.
- Watch Stripe's webhook delivery page for failures for 24 hours.

## Retire the plugin

When a week has gone by without surprises: deactivate the booking plugin (data and roles stay in place; nothing is deleted), keep the redirect file, remove the exporter plugin and **delete the export file** (it is customer data). Keep the old database for as long as you keep tax records.

## What is not carried over

- **Engineers.** This app has no engineers, so the old plugin's engineer roster and who was assigned to each session are not imported (the importer notes how many it skipped). Sessions no longer need one.
- Studio photos (path on the old site only), retainer self-service, the plugin's "studio looks" choice on the public form, the unpaid-balance manager-decision flow, per-setting reply-to. Look, shoot type and deliverables on past bookings **are** kept and shown read-only.
- Passwords and Stripe/Google secrets (never exported). Past customers do not get portal accounts automatically; an account is created on their next paid booking, and imported customers are never added to marketing (opt-in only).
- Notification email lists (see step 10).

## If something looks wrong after go-live

Nothing on the old site was changed. Studio > Import shows the state; the old plugin can be reactivated and its webhook re-enabled. Bookings made in the new app after go-live would have to be re-entered there by hand, so decide quickly, not after a week.
