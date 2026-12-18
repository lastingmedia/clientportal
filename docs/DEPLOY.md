# Deploying Lasting Media Client Portal

This guide takes you from a fresh server to a running, backed-up, monitored installation. It also says plainly
what has and hasn't been tested (section 14), so you know what to double-check.

## 1. What you are deploying

```
 browser ──https──▶ reverse proxy (Caddy / nginx) ──▶ Client Portal (Next.js, Node 24) ──▶ SQLite  (/data/review.db)
                    TLS, 30 MB body cap                │  ├─ digest worker (leader-elected)
                                                       │  └─ file storage: local /data/uploads  or  S3
                                                       └──▶ SMTP provider (sign-in links, invites, digests)
```

One Node process serves the web app, the API and a background worker. State lives in two places only: the
SQLite database file, and the uploaded files (on the same volume, or in S3).

## 2. The decision: SQLite + S3, not Postgres (yet)

| | SQLite on a volume (chosen) | Postgres |
|---|---|---|
| Fits | one host, a small team, thousands of assets | many hosts, high write concurrency |
| Ops | one file; backup is a verified snapshot | a database server to run, patch, back up |
| Code | what the app is written for, fully tested | a rewrite of the data layer (see `docs/STORAGE-PLAN.md`) |

Uploads go to S3 (or any S3-compatible store) when you want the volume to hold only the database, or want
files to survive losing the host. The full reasoning, the triggers for moving to Postgres, and a concrete migration plan are in
[`docs/STORAGE-PLAN.md`](STORAGE-PLAN.md).

**What this means for scaling:** several processes on **one host** sharing the volume are safe (section 10).
Several **hosts** sharing a network filesystem are **not**: SQLite's locking is unreliable over NFS. That is the
point at which you move to Postgres.

## 3. Before you start

1. **A domain** pointing at the server, ports 80 and 443 open.
2. **An SMTP provider** (Amazon SES, Postmark, Resend, Mailgun, your own). Every sign-in is an email, so
   mail is not optional. Create SMTP credentials and **verify your sending domain** (section 7).
3. **Docker + the compose plugin**, or Node 24 for the systemd route (section 5b).
4. *Optional:* an S3 bucket (or Cloudflare R2 / Backblaze B2 / MinIO).

## 4. Check your mail setup first (5 minutes, saves hours)

On any machine with the project checked out and `npm install` done:

```bash
SMTP_URL='smtps://user:pass@smtp.example.com:465' MAIL_FROM='Lasting Media Client Portal <no-reply@example.com>' \
  npm run mail:test -- you@example.com
```

It connects, negotiates TLS, logs in, **sends you a real test message**, and checks whether your domain publishes
SPF, DMARC and (with `MAIL_DKIM_SELECTOR`) DKIM. A failure comes with a plain-English hint
(wrong port, blocked port 25, app-password needed, certificate problem, rejected sender). It uses exactly the
connection settings the app uses. Passwords are never printed. **"Accepted" is not "delivered":** check the inbox
and the spam folder.

## 5a. Deploy with Docker Compose

```bash
git clone <your repo> review && cd review
cp .env.production.example .env.production        # fill in OWNER_EMAILS, APP_URL, SMTP_URL, MAIL_FROM
export DOMAIN=review.example.com                  # or put DOMAIN=… in a .env file next to compose.yaml
docker compose up -d --build
docker compose logs -f app                        # look for: "digest worker: this instance is now the leader"
```

The app **refuses to start** with a clear message if anything required is missing or unsafe (no `APP_URL`, an
`http://` URL, no `SMTP_URL` or `MAIL_FROM`, an invalid owner address, `STORAGE=s3` without a bucket…). That is
deliberate: a half-configured instance that can't send sign-in emails is worse than one that won't boot.

Then open `https://review.example.com/login`, choose **Forgot password, or first time here?**, enter an `OWNER_EMAILS` address and follow the emailed link to choose a password. You're in. Add team members and clients from the **Team & clients** page.

## 5b. Deploy without Docker (systemd)

```bash
npm ci && npm run build
sudo mkdir -p /opt/review /var/lib/review && sudo useradd --system --home /var/lib/review review
sudo cp -R .next/standalone/. /opt/review/ && sudo mkdir -p /opt/review/.next
sudo cp -R .next/static /opt/review/.next/static && sudo cp -R public /opt/review/public && sudo cp -R scripts /opt/review/scripts
sudo cp .env.production.example /etc/review.env && sudo chmod 600 /etc/review.env   # then edit it
sudo cp deploy/review.service /etc/systemd/system/ && sudo systemctl enable --now review
```

Put nginx (`deploy/nginx.conf.example`) or Caddy in front for TLS. Set `TRUST_PROXY=1` only if the proxy
**overwrites** `X-Forwarded-For`, as the examples do.

## 6. Configuration reference

All variables are listed with comments in `.env.production.example`. The ones that matter most:

| Variable | Required | What it does |
|---|---|---|
| `OWNER_EMAILS` | yes | The admins. They can never be locked out and manage the team. Everyone else is added on the Team & clients page, or from a client's page (the people you add to a client see all of that client's projects, including new ones). |
| `MAX_VIDEO_MB` | no | Largest video upload, in MB (default 2048). Videos are sent in small pieces, so a proxy's upload limit and timeouts don't apply; they need disk space (or S3), so size the volume for them. |
| `UPLOAD_CHUNK_MB` | no | Size of each piece (default 5). Lower it only if your proxy rejects request bodies larger than that. |
| `APP_URL` | yes (prod) | Public `https://` URL. Used in every emailed link and to mark cookies `Secure` + send HSTS. |
| `SMTP_URL`, `MAIL_FROM` | yes (prod) | Outgoing mail. `smtp://` requires STARTTLS in production; `smtps://` is implicit TLS. Certificates are always verified. |
| `TRUST_PROXY` | recommended | `1` behind a proxy that overwrites `X-Forwarded-For`. Enables per-IP sign-in limiting. |
| `DATA_DIR` | default `./data` | The persistent volume. |
| `STORAGE`, `S3_*` | no | `s3` moves uploads to a bucket (section 8). |
| `DIGEST_WORKER`, `CRON_SECRET` | no | Turn the in-process worker off and drive `POST /api/cron/digest` from a scheduler. |

## 7. Make email land in the inbox

Sign-in links are only useful if they arrive. For your sending domain, publish:

- **SPF**: a TXT record authorising your provider, e.g. `v=spf1 include:amazonses.com ~all`.
- **DKIM**: enable signing in your provider; it gives you DNS records to publish.
- **DMARC**: start with `_dmarc.example.com TXT "v=DMARC1; p=none; rua=mailto:you@example.com"`, watch the
  reports, then tighten to `quarantine`/`reject`.

`npm run mail:test` checks SPF/DMARC (and DKIM given `MAIL_DKIM_SELECTOR`) for you. Every notification email carries
`List-Unsubscribe` + `List-Unsubscribe-Post` (one-click, RFC 8058) and `Auto-Submitted: auto-generated`.

## 8. Storage

**Local (default):** uploads are written atomically under `$DATA_DIR/uploads`. Simple, and backed up with the volume.

**S3 / S3-compatible:** set `STORAGE=s3`, `S3_BUCKET` and credentials (prefer an IAM role over keys).

1. Create a **private** bucket. Block all public access. Enable **versioning** and default encryption
   (or set `S3_SSE`). Add a lifecycle rule to expire old versions after ~30 days.
2. Minimal IAM policy for the app (replace `BUCKET`):
   ```json
   { "Version": "2012-10-17", "Statement": [
     { "Effect": "Allow", "Action": ["s3:ListBucket"], "Resource": "arn:aws:s3:::BUCKET" },
     { "Effect": "Allow", "Action": ["s3:GetObject","s3:PutObject","s3:DeleteObject"], "Resource": "arn:aws:s3:::BUCKET/uploads/*" } ] }
   ```
3. **Migrate existing files first:**
   ```bash
   npm run storage:migrate -- --dry-run     # shows what would be copied
   npm run storage:migrate                  # copies and VERIFIES each file; re-runnable; never deletes anything
   ```
   Then set `STORAGE=s3` and restart. Keep the local files until you've checked the app, then delete them yourself.

Files are **never public**: every download goes through the app's access check (a reviewer only gets files of
assets they are invited to; disabling a share cuts access at once). If S3 is unreachable the app returns a clean
**503**, creates no half-written records, and `/api/health` goes red so your orchestrator can react.

## 9. Backups and restore

What needs backing up: **the database** (always), and **uploads** if you use local storage. With S3, versioning is
your upload backup.

```bash
npm run backup -- --dir /backups --keep 14 --gzip      # compose already runs this daily in the `backup` service
```

- Uses SQLite's online backup API: a **transactionally consistent snapshot while the app is serving traffic**
  (tested with ~900 writes happening during backups, zero errors, worst write latency 9 ms).
- Every backup is **opened and verified** (`integrity_check`, `foreign_key_check`) before it is trusted; a bad
  copy is deleted and the command fails loudly.
- **Copy backups off the host** (rclone, `aws s3 sync`, restic…). A backup on the same disk is not a backup.
  For a recovery point of seconds instead of a day, run Litestream (`deploy/litestream.yml.example`) as well.

**Restore drill: do it once, now, not during an incident:**

```bash
docker compose stop app
# the `backup` service mounts both the data volume and /backups, so restore runs through it:
docker compose run --rm --no-deps --entrypoint node backup scripts/restore.mjs /backups/review-YYYYMMDD-HHMMSSmmm.db.gz
docker compose start app
```

The restore verifies the backup first, **refuses a damaged one without touching anything**, refuses while an
instance appears to be running (unless `--force`), and moves the current database aside as
`review.db.pre-restore-…` instead of deleting it. Expect a recovery point equal to your backup interval
and a recovery time of minutes.

## 10. Running more than one instance

Safe, and tested, with **processes on one host sharing the same `DATA_DIR`** (rolling deploys where old and new
overlap, or several workers):

- **Digest worker**: every instance runs the timer, but only the holder of a database lease works. If the holder
  stops cleanly the lease is released (takeover in a few seconds, measured 3.5 s); if it is killed hard the lease
  expires (measured 10.1 s with a 10 s lease; default 120 s).
- **No duplicate emails**: each notification is atomically *claimed* before it is sent. 40 recipients × 16
  concurrent digest runs across two processes produced exactly 40 emails. A claim abandoned by a crash goes stale
  after 5 minutes and is retried, so delivery is **at-least-once** and never silently lost.
- **Rate limits** live in the database, so the limit is shared, not per-process.

**Not safe:** several hosts sharing the database over NFS/EFS/SMB. Don't. That's the Postgres trigger.

## 11. Upgrades and rollback

1. `npm run backup` (or let the daily one be recent), 2. deploy the new version, 3. check `/api/health`.

Schema changes are **additive** and applied automatically at start-up (new tables/columns only). Because the
previous version simply ignores new columns, **rolling back the code is safe**. If you need to undo data, restore
the pre-upgrade backup (section 9).

## 12. Security posture

In place and tested:

- **Auth**: email + password (scrypt hashes, 10-character minimum, rate-limited, one generic error for every failure). Invitations and password resets are emailed single-use links (invite 7 days, reset 1 hour); choosing a password signs out every other device. Turning off or removing a person ends their sessions at once. Formerly: email magic links; single-use, 15 min, tokens stored hashed; the link page needs a click, so mail
  scanners can't consume it; sessions are server-side, `HttpOnly`, `SameSite=Lax`, `Secure` over https.
- **Authorisation** is checked on every request from live data; disabling a share or removing a reviewer takes effect
  immediately. Unknown and forbidden assets both return 404.
- **CSRF**: every state-changing request must carry a same-origin `Origin` header.
- **Content-Security-Policy** with a per-request nonce and `strict-dynamic`: injected `<script>`, `onerror=`,
  `javascript:` links, `eval` and cross-origin `fetch` were all blocked in a real browser, while the app (including
  pdf.js) kept working. Also `X-Frame-Options: DENY`, `frame-ancestors 'none'`, `nosniff`, `Referrer-Policy: no-referrer`,
  HSTS (when `APP_URL` is https).
- **Uploads** are classified by their bytes, not the claimed type; PDFs are parsed; thumbnails are decoded and
  re-encoded; stored names are server-generated; PDFs download as attachments.
- **Rate limiting** on sign-in per address and (behind a trusted proxy) per IP; spoofed `X-Forwarded-For`
  entries can't dodge it.
- **Logs** are structured JSON, with secrets redacted by key name.

Trade-offs and gaps to know about:

- `strict-dynamic` trusts scripts created by already-running trusted code. It blocks injected markup (the real
  XSS vector) but not code that is already executing.
- Uploads (≤ 25 MB) are read into memory. The 30 MB proxy cap is what protects you from larger bodies.
- No virus scanning of uploads. No second factor beyond email. Session lifetime is 14 days.
- Per-address sign-in limiting means someone can request links for another person's address up to the limit
  (emails are capped, never unlimited).
- Email delivery is at-least-once (see section 10).

## 13. Monitoring

- **Liveness/readiness:** `GET /api/health` → `{"ok":true}` (200) or `{"ok":false}` (503). It checks the database
  and storage (re-probed at most every `HEALTH_STORAGE_CACHE_SECONDS`) and reveals nothing else. A mail outage does
  **not** turn it red on purpose: pulling an otherwise-working instance wouldn't help.
- **Logs:** one JSON object per line: `t`, `level`, `msg`, plus fields. Alert on `level:"error"`, especially
  `digest mail failed`, `storage write failed`, `storage read failed`.
- **Worker:** `digest worker: this instance is now the leader` tells you which instance holds the lease.
- **Backup job:** alert if no new file appears in `/backups` for 25 hours.

## 14. Troubleshooting

| Symptom | Likely cause |
|---|---|
| Container exits immediately | Read the first log lines: each configuration error is listed. |
| "Sign-in link never arrives" | `npm run mail:test -- you@…`; check spam; check SPF/DKIM; check provider logs. |
| Links in emails point to the wrong host | `APP_URL` is wrong (links never use the request's Host header, on purpose). |
| `429` on sign-in for everyone | `TRUST_PROXY=1` set but the proxy isn't overwriting `X-Forwarded-For`, so all clients share one bucket. |
| No per-IP limiting | `TRUST_PROXY` not set (a warning is logged at start-up). |
| Uploads return 503 | Storage unreachable; check `/api/health` and the `storage write failed` log. |
| `npm install` fails with EACCES on `~/.npm` | Root-owned files from an old npm bug: `sudo chown -R $(id -u):$(id -g) ~/.npm`. |

## 15. What has and hasn't been tested

Tested, with the commands and results recorded during development:
the whole app in production mode against a **local SMTP server that speaks real SMTP** (STARTTLS, login, implicit TLS,
rejected recipients, refused connections, hung server, self-signed certificate refusal, outage and recovery);
two processes sharing one database (leader election, failover by SIGTERM and SIGKILL, no duplicate sends);
the S3 driver against an **S3-protocol server** (`s3rver`) with the real AWS SDK: migration, serving, replacement, backfill, outage;
online backups under write load and a full restore drill, including damaged-backup refusal;
configuration validation on real production processes; the CSP in a real browser; the Next.js **standalone bundle**
(including SQLite, sharp and pdf.js assets) assembled in the container layout and exercised end to end.

**Not tested, and why: please verify these yourself:**

- **A real SMTP provider.** No credentials here. `npm run mail:test` exists to close this gap in minutes.
- **A real S3/R2 bucket** (credentials, IAM policy, SSE). The code path is exercised against an emulator, not AWS.
- **The Docker image and `compose.yaml`.** Docker isn't installed on the development machine. The Dockerfile packages a
  bundle that *was* run and tested directly; build it once in CI.
- **Caddy, nginx, systemd and Litestream configs.** Written from their documentation, not run.
- **Behaviour at scale** (very large libraries, many concurrent users) and **password-protected PDFs**.

## Starting clean before you go live

`npm run reset:content` removes every project, file, comment, share link and notification and keeps your people
(admins, team members, clients), passwords and site settings. It first writes a full archive (database snapshot plus the
uploaded files) to `data/reset-archive-<time>/`, and prints how to undo. Run it without `--yes` to see what it would delete,
stop the app first, and add `--clients` to remove client accounts as well.

The help page at `/help` ("How reviewing works") is public and linked from the sign-in page and the left menu. Its contact
address is taken from `MAIL_FROM`. Outgoing email is sent as HTML (logo, button) with a plain-text version; the logo needs
`APP_URL` to be a public `https://` address.

## Integrations, two-factor and webhooks (settings pages)

- **Settings → Integrations** sends short Slack messages and signed JSON webhooks. The server refuses addresses that point to
  private networks, cloud-metadata addresses or anything not https, and never follows redirects. `ALLOW_PRIVATE_WEBHOOKS=1`
  lifts that for tests and private networks only; **leave it unset in production**.
- **Two-factor sign-in** (authenticator app) is per person in Settings → My account. Secrets are encrypted at rest; there are
  eight single-use backup codes, and an admin can reset someone from Team & clients. Settings → Site can ask the team to use it.
- The new database columns and tables are added automatically at start-up; take a backup (`npm run backup`) before updating.
