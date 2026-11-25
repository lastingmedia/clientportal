# Review

A small graphics-review tool: upload images and PDFs, comment on a pin, rectangle or whole page, compare versions
(side by side or overlay), and invite reviewers by email. Reviewers sign in with a one-time emailed link; no passwords.

- **Stack:** Next.js 15 (app router) · SQLite · optional S3 for uploads · pdf.js in the browser · sharp for thumbnails
- **Start here to deploy:** [`docs/DEPLOY.md`](docs/DEPLOY.md) · **Storage decision and Postgres plan:** [`docs/STORAGE-PLAN.md`](docs/STORAGE-PLAN.md)

## Develop

```bash
cp .env.example .env.local        # set OWNER_EMAILS; leave SMTP_URL empty to print emails to the console
npm install
npm run dev -- -p 3457
```

## Commands

| Command | What it does |
|---|---|
| `npm run build` / `npm start` | production build (standalone) / run it |
| `npm run mail:test -- you@example.com` | check your real SMTP provider: TLS, login, a real test message, SPF/DKIM/DMARC |
| `npm run backup` | verified online backup of the database (`--gzip`, `--keep N`, `--with-uploads`) |
| `npm run restore -- <file>` | verified restore; keeps the previous database |
| `npm run storage:migrate` | copy local uploads to S3 (dry-run with `--dry-run`; never deletes) |
| `npm run smtp:sink` | a local SMTP server that prints (or records) outgoing mail, for development |

## Operations at a glance

- Config is validated at start-up; a production misconfiguration stops the process with a clear message.
- `GET /api/health` for load balancers. Logs are JSON, one object per line.
- Digest worker is leader-elected through the database; sends are claimed so nothing is emailed twice.
- Test suites (black-box, over HTTP): [`tests/e2e/`](tests/e2e/README.md).
