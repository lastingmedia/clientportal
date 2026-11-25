# End-to-end test suites

These are black-box tests that drive the running app over HTTP (and, for some, real SMTP, S3 and
multiple processes). They were used to verify every phase of the project. They are **developer scripts, not a
polished CI suite**: they assume a scratch directory and a few local servers, set up as below.

Because they only use HTTP, they are exactly what you'd re-run to validate a future change such as the Postgres
migration in `docs/STORAGE-PLAN.md`.

## One-time setup

```bash
export APP_DIR=$PWD                       # the project root
export S=$(mktemp -d)                     # scratch dir the suites read and write
cp tests/e2e/* $S/ && cp tests/e2e/appenv.sh.example $S/appenv.sh   # edit appenv.sh: it sets the production env for the app under test
node $S/mkfixtures.mjs $S                # v1/v2/big/alpha/thumb/junk/huge image fixtures
node $S/mkpdf.mjs $S                      # v1.pdf, v2.pdf, notapdf.pdf, garbage.pdf
# a self-signed certificate for the TLS mail tests
mkdir -p $S/tls && openssl req -x509 -newkey rsa:2048 -nodes -keyout $S/tls/key.pem -out $S/tls/cert.pem -days 2 \
  -subj "/CN=localhost" -addext "subjectAltName=DNS:localhost,IP:127.0.0.1"
```

## Running

| Suite | What it covers | Needs |
|---|---|---|
| `node $S/mailtest.mjs $S` | mail diagnostic vs a real SMTP server: TLS, login, bad password, bad cert, rejection, refusal, timeout | nothing running |
| `run11.py` | thumbnails: generation, routes, access, backfill | dev/prod server on :3457, fresh DB |
| `run12.py` | listing API: search, status, reviewer filter, scoping, sort | after `run11` |
| `run20.py` | projects, folders, move/rename, soft delete/restore, reviewer visibility, search, activity | dev/prod server on :3457 |
| `run21.py` | project client/description, comment attachments (multipart, serving, access, inert uploads) | dev/prod server on :3457, fresh DB |
| `run22.py` | resolve/reopen notifications | dev/prod server, fresh DB |
| `run23.py` | password sign-in, invitations, team/clients, auto-synced folder/project shares | fresh DB, `OWNER_EMAILS=owner@example.test`; set `SRVLOG` to the server log |
| `run24.py` | site settings, admin-only access, test email, per-person overrides | fresh DB, `OWNER_EMAILS=owner@example.test` |
| `run25.py` | asset-level approval (status + notifications), archiving whole projects | fresh DB |
| `run26.py` | project members (add/remove/invite), @mentions and their notifications | fresh DB, `CRON_SECRET=0123456789abcdef0123456789abcdef` |
| `run27.py` | profile pictures (upload, crop, serve, replace, remove) and display names | fresh DB |
| `run28.py` | uploads do not un-archive other projects | fresh DB |
| `run29.py` | in-app notifications (bell): items, unread counts, mark read, access, email-off | fresh DB |
| `run30.py` | internal comments, approval record/requests, share controls, downloads, zip, feedback export | fresh DB |
| `run31.py` | arrow and freehand drawings (validation, storage, export) | fresh DB, needs `v1.pdf` fixture |
| `run32.py` | edit/delete comments, new-file notifications, visit marker, comment search, tag list, 404 pages | fresh DB |
| `run33.py` | two-factor sign-in (setup, codes, replay, backup codes, reset links, admin reset, team policy) | fresh DB |
| `run34.py` | Slack and webhooks (signing, events, retries, redirects, escaping) | fresh DB, `ALLOW_PRIVATE_WEBHOOKS=1`, local receiver on :8799 |
| `run35.py` | unsafe webhook addresses are refused | fresh DB, without `ALLOW_PRIVATE_WEBHOOKS` |
| `run36.py` | clients: projects live under clients, a client's people see all its projects automatically, internal client, move/remove/delete | fresh DB |
| `run37.py` | video: chunked upload, byte-range streaming, poster, timecoded comments, versions, download, zip | fresh DB |
| `run14.py` | production end-to-end over SMTP: sign-in, digests, logs, rate limits, outage | sink (`npm run smtp:sink -- 2525 --tls … --auth mailer:s3cret --out $S/mail.jsonl`) + prod app using `appenv.sh` |
| `run15.py` | two processes on one DB: leader, no duplicates, shared limits, failover | two prod apps on :3457 and :3458, `DIGEST_LEASE_SECONDS=10` |
| `run16.py` | S3 storage: migrate, serve, replace, backfill, outage | `s3server.cjs` (uses `s3rver`) + the sink |
| `run17.py` | backups under write load, restore drill, damaged backups | the sink |
| `run18.py` | the standalone bundle assembled in container layout | the sink; bundle in `$S/standalone-run` |

Run a suite with: `S=$S APP_DIR=$APP_DIR python3 -I $S/run11.py $S $S` (the two arguments are the scratch dir).
Each prints `PASS`/`FAIL` lines and a final `passed=N failed=M`.

Known quirks: they assume Python 3.9 (no nested same-quote f-strings), the app on port 3457, and that the in-memory
sign-in limiter is database-backed now, so reusing a database across many runs can hit the 5-per-15-minutes limit:
start from a fresh `DATA_DIR`.
