# Hosting request: review.lastingmedia.com (a small Node.js app)

For the server administrator. This is a self-contained Node.js 24 web app (Next.js 15, standalone build). It does **not**
need PHP, MySQL or Docker. It runs as one long-lived process on a local port behind the web server's reverse proxy.

## What it is and what it uses
- One Node process, listening on `127.0.0.1:3000`. It serves the web pages and the API, and runs a small background worker
  (sends notification emails).
- State is a **SQLite database file** plus **uploaded files**, both in one writable data directory (`DATA_DIR`).
  There is no separate database server.
- Outgoing email goes through Google Workspace SMTP (`smtp.gmail.com`, port 465, TLS). Outbound access to that is required.
- Memory: about 250 MB while running. **Building it needs about 1.5 to 2 GB free** (a one-off, on each update).
- Disk: the app is ~300 MB with its dependencies; the data directory grows with the clients' uploads (25 MB max per file).

## What we need
1. **Node.js 24.x** available to the account that runs the app (for example via nvm), plus `npm`. The native modules
   (`better-sqlite3`, `sharp`) download prebuilt Linux binaries; if the server cannot, `python3`, `make` and `g++` are needed.
2. A **writable data directory outside the web root**, for example `/home/<user>/review-data`, that persists and is backed up.
3. A way to **keep the process running** and restart it after a reboot or crash: Supervisor, systemd or pm2, running as a
   normal (non-root) user.
4. A **reverse proxy** for `review.lastingmedia.com` to `http://127.0.0.1:3000` with HTTPS (a Let's Encrypt certificate for that
   one hostname), a **30 MB** request-body limit, and `X-Forwarded-For` set to the client's address (see below).
   DNS: `review` A record to the server's IP (we will add this, or you can).

## Install (as the app's user)
```bash
mkdir -p ~/review && cd ~/review
tar xzf review-tool-source-*.tar.gz          # the file we upload
npm ci
npm run build                                # a few minutes; needs ~2 GB RAM free

# assemble the runnable folder
rm -rf run && mkdir -p run/.next
cp -R .next/standalone/. run/
cp -R .next/static run/.next/static
cp -R public run/public
cp -R scripts run/scripts
rm -rf run/data                               # make sure no data folder came along

mkdir -p ~/review-data
cp deploy/lastingmedia.env.production ~/review.env && chmod 600 ~/review.env
# edit ~/review.env: set the mail password, and set  DATA_DIR=/home/<user>/review-data
```

## Run
The command to run (from `~/review/run`), as a long-lived process:
```bash
bash -lc 'cd ~/review/run && set -a && . ~/review.env && set +a && exec env NODE_ENV=production PORT=3000 HOSTNAME=127.0.0.1 node server.js'
```
It must be started with those variables set. For Supervisor, use that line as `command=` with `autostart=true`,
`autorestart=true`, `stopsignal=TERM`, `stopwaitsecs=20` (SIGTERM lets it finish cleanly).

The app **refuses to start with a clear message** if a setting is missing or unsafe; check its log first if it exits.
Healthy start: the log shows `Ready` and `digest worker: this instance is now the leader`.
Check: `curl -s http://127.0.0.1:3000/api/health` returns `{"ok":true,...}`.

## Reverse proxy (nginx)
```nginx
server {
  server_name review.lastingmedia.com;
  client_max_body_size 30m;
  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;      # overwrite, never append: the app trusts this (TRUST_PROXY=1)
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 60s;
  }
  # TLS: certificate for review.lastingmedia.com
}
```
If the front web server is **Apache** instead: `ProxyPass / http://127.0.0.1:3000/`, `ProxyPassReverse / http://127.0.0.1:3000/`,
`ProxyPreserveHost On`, `RequestHeader set X-Forwarded-Proto "https"`, `LimitRequestBody 31457280`, and make sure the client IP
is passed as `X-Forwarded-For` (set, not appended). If the proxy cannot overwrite `X-Forwarded-For`, tell us and we will
set `TRUST_PROXY=0`.

Do not expose port 3000 to the internet; it listens on 127.0.0.1 only.

## Backups
Daily, as the same user (cron):
```bash
cd ~/review/run && DATA_DIR=/home/<user>/review-data node scripts/backup.mjs --dir /home/<user>/review-backups --keep 14 --gzip
```
That is a verified snapshot of the database. The uploaded files are in `DATA_DIR/uploads`: please include `review-data` in the
server's regular backups, or copy that folder daily. Backups are only useful if a copy is kept off this server.

## Updating
Stop the process, extract the new source over `~/review`, then `npm ci && npm run build`, re-assemble `run/` as above (leave
`~/review-data` and `~/review.env` alone), and start it again.

## When done, please confirm
- `https://review.lastingmedia.com/login` loads over HTTPS.
- `https://review.lastingmedia.com/api/health` answers 200.
- The process is supervised (kill it once and see it return) and survives a reboot.
- Which user runs it, where the data directory is, and where the backups go.
