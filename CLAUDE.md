# Lasting Media Client Portal

The Lasting Media client portal brings creative review and approvals, project dashboards, studio booking,
reporting, and client/team messaging into one app. Clients see the services enabled for their accounts.

The review module supports images, PDFs and video, annotated comments, version comparisons and approvals.
Sign-in supports emailed links, passwords and optional two-factor authentication.

The interface uses a light theme: white surfaces, a soft grey canvas, charcoal controls and accessible status colors.

Use **Lasting Media Client Portal** as the full product name and **Client Portal** in compact interface labels.
The source folder/package name (`review-tool`), deployment paths, database filename and integration identifiers
retain their existing names for compatibility. The review module is still called **Review**.

**Stack:** Next.js 15 (app router, standalone output) · React 19 · TypeScript · SQLite (better-sqlite3, WAL) ·
optional S3 for uploads · pdf.js in the browser · sharp for thumbnails · nodemailer for mail.

## Run it

Requires Node 24 (the Docker image uses node:24).

```bash
cp .env.example .env.local     # set OWNER_EMAILS; leave SMTP_URL empty to print emails to the server console
npm install                    # postinstall copies the pdf.js worker into public/pdfjs
npm run dev -- -p 3457         # the e2e tests assume port 3457
```

Sign-in emails print to the dev server console when `SMTP_URL` is empty. Use `npm run smtp:sink` for a local SMTP
server that prints or records mail.

| Command | What it does |
|---|---|
| `npm run build` / `npm start` | production build (standalone) / run it |
| `npm run mail:test -- you@example.com` | check the real SMTP provider (TLS, login, test message, SPF/DKIM/DMARC) |
| `npm run backup` | verified online DB backup (`--gzip`, `--keep N`, `--with-uploads`) |
| `npm run restore -- <file>` | verified restore; keeps the previous database |
| `npm run storage:migrate` | copy local uploads to S3 (`--dry-run` first; never deletes) |
| `npm run reset:content` | reset app content (archives the old DB first; check the script before use) |
| `npm run smtp:sink` | local SMTP server for development |

There is no lint script and no unit-test runner. Tests are black-box e2e scripts (see below).

## Setup and environment variables

Copy `.env.example` to `.env.local` for development, or `.env.production.example` to `.env.production`
(compose) or `/etc/review.env` (systemd). Never commit or print values. `.env.local` and `.env.production`
are gitignored. In production the app refuses to start if a required value is missing or unsafe
(`assertConfig` in `lib/config.ts`).

- **Required:** `OWNER_EMAILS` (comma-separated owner addresses), `APP_URL` (public base URL, used in emailed links).
- **Mail:** `SMTP_URL` (contains credentials), `MAIL_FROM`, `MAIL_DKIM_SELECTOR` (only for `mail:test`).
- **Proxy:** `TRUST_PROXY`, `TRUST_PROXY_HOPS`.
- **Storage:** `DATA_DIR` (default `./data`), `STORAGE` (`local` or `s3`), `S3_BUCKET`, `S3_REGION`, `S3_PREFIX`,
  `S3_ENDPOINT`, `S3_FORCE_PATH_STYLE`, `S3_SSE`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION`.
- **Digest worker:** `DIGEST_WORKER`, `DIGEST_TICK_SECONDS`, `DIGEST_LEASE_SECONDS`, `CRON_SECRET`
  (used with `POST /api/cron/digest`).
- **Operations:** `BACKUP_DIR`, `BACKUP_KEEP`, `HEALTH_STORAGE_CACHE_SECONDS`, `PORT`.
- **Uploads:** `UPLOAD_CHUNK_MB`, `MAX_VIDEO_MB`.
- **UI:** `WORKSPACE_NAME`.
- **Escape hatches (leave unset in production):** `ALLOW_INSECURE_HTTP`, `SMTP_ALLOW_PLAINTEXT`,
  `ALLOW_PRIVATE_WEBHOOKS`.
- **Build/test:** `NEXT_DIST_DIR` (a second server needs its own build folder; this is why `.next-test/` exists).

## Layout

- `app/`: Next.js app router.
  - `(app)/`: signed-in UI (activity, asset, client, people, project, search, settings, share).
  - `login/`, `unsubscribe/`, `help/`: public pages.
  - `api/`: route handlers (assets, auth, comments, projects, clients, shares, uploads, files, thumbs, download, notifications, integrations, health, cron/digest, and others).
- `components/`: client React components (views, dialogs, cards, rail/topbar, icons).
- `lib/`: server logic, one module per concern. Key ones:
  - `db.ts` (schema and the synchronous SQLite handle)
  - `auth.ts`, `session.ts`, `totp.ts`, `password.ts`, `access.ts`, `guard.ts`, `ratelimit.ts` (sign-in and permissions)
  - `storage.ts` (the only file-storage interface: local or S3)
  - `uploads.ts`, `ingest.ts`, `thumbs.ts`, `pdf*.ts`, `video-upload.ts`
  - `mail.ts`, `notify.ts`, `worker.ts`, `lease.ts` (email and the leader-elected digest worker)
  - `config.ts` (startup validation)
- `middleware.ts`: per-request CSP (nonce) and security headers.
- `instrumentation*.ts`: startup validation, digest worker, graceful SIGTERM shutdown.
- `scripts/`: operational CLIs (backup, restore, storage migration, mail test, SMTP sink, reset, pdf.js asset copy).
- `tests/e2e/`: black-box Python and Node suites run over HTTP (see `tests/e2e/README.md`).
- `deploy/`: Caddyfile, nginx and systemd examples, Litestream example, GO-LIVE.md, packaged builds in `dist/`.
- `docs/`: `DEPLOY.md` (full deployment guide), `STORAGE-PLAN.md` (why SQLite + S3, when to move to Postgres).
- `data/` (gitignored): `review.db`, `uploads/`, `backups/`. `public/pdfjs/` is generated.

## Conventions and gotchas

- The database is called synchronously from about 22 files. Don't introduce an async DB layer casually
  (see `docs/STORAGE-PLAN.md`).
- All file reads and writes go through `lib/storage.ts`. Write the object before any row refers to it.
- SQLite does not work over NFS. Several processes on one host are fine; several hosts are not.
- Keep the CSP intact (nonce plus `strict-dynamic`); the app only connects to itself.
- Don't touch `data/`, `.env.local` or `deploy/lastingmedia.env.production`; they hold real data and credentials.
- Deploying: `docker compose up -d --build` (app + Caddy + daily backup). The Dockerfile has not been built
  on the development machine, so check it in CI first. `GET /api/health` is the health endpoint.
- e2e suites assume port 3457, Python 3.9 and a fresh `DATA_DIR` (the sign-in limiter is database-backed).
