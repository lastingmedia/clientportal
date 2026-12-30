# Lasting Media Client Portal

The Lasting Media client portal brings creative review and approvals, project dashboards, studio booking,
reporting, and client/team messaging into one app. Clients see the services enabled for their accounts.

- **Review:** images, PDFs and video, annotated comments, version comparisons and approvals.
- **Messaging:** client conversations in the portal, with replies relayed to and from a per-client Slack channel (Socket Mode).
- **Studio booking:** rooms, sessions, Stripe payments, and Google Calendar sync.
- **Reports and kickoff calendar:** Google connections for reports, and a kickoff calendar that shows team availability. Plus Mailchimp audience sync.
- **Sign-in:** emailed links, passwords and optional two-factor authentication.

The interface uses a light theme: white surfaces, a soft grey canvas, charcoal controls and accessible status colors.

Use **Lasting Media Client Portal** as the full product name and **Client Portal** in compact interface labels.
The source folder/package name (`review-tool`), deployment paths, database filename and integration identifiers
retain their existing names for compatibility. The review module is still called **Review**.

- **Stack:** Next.js 15 (app router) · SQLite · optional S3 for uploads · pdf.js in the browser · sharp for thumbnails · Slack Bolt (Socket Mode)
- **Start here to deploy:** [`docs/DEPLOY.md`](docs/DEPLOY.md) (Docker Compose and systemd, configuration, Slack, Stripe, Google) · **Storage decision and Postgres plan:** [`docs/STORAGE-PLAN.md`](docs/STORAGE-PLAN.md)

## Develop

```bash
cp .env.example .env.local        # set OWNER_EMAILS; leave SMTP_URL empty to print emails to the console
npm install
npm run dev -- -p 3457
```

Keep development copies off the live Slack tokens. Two processes with the same Slack app token can receive each other's
messages (see [`docs/DEPLOY.md`](docs/DEPLOY.md) section 10).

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
