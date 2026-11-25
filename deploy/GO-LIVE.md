# Putting review.lastingmedia.com online

This is the exact path for a small Linux server. It takes about an hour the first time, most of it waiting on DNS and the
first build. Everything runs in Docker, so nothing is installed on the server except Docker itself. The server builds the
app itself, which is why you upload the **source** file (`review-tool-source-….tar.gz`) and not a pre-built copy: the
database and image libraries are compiled for the machine they run on, so a build from a Mac wouldn't start on Linux.

## 0. What you need

| | |
|---|---|
| A small Linux server | 2 GB memory is comfortable (about $6/month at DigitalOcean, Hetzner, Linode or Vultr). Choose **Ubuntu 24.04**. Add your SSH key, or note the root password the provider gives you. |
| Access to your DNS | wherever lastingmedia.com's records are managed |
| An SFTP app | Cyberduck, FileZilla or Transmit, to upload one file |
| Your mail app password | the long password in `SMTP_URL` inside `.env.local` on your computer |

Cloudways and similar managed hosts are built for PHP sites (like your WordPress portal) and generally can't keep a Node
app running. Use a plain server for this.

## 1. Point the name at the server

In your DNS add an **A record**: name `review`, value = the server's IP address. (Add an `AAAA` record only if the
server has an IPv6 address.) Check it with `dig +short review.lastingmedia.com`; it should print the IP. The site's
HTTPS certificate is fetched automatically once this works, so do it first.

## 2. Prepare the server (once)

Open a terminal and connect: `ssh root@YOUR.SERVER.IP`. Then:

```bash
# Docker
curl -fsSL https://get.docker.com | sh

# a basic firewall: SSH, web
ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw --force enable

# where the app will live
mkdir -p /opt/review
```

## 3. Upload the app

With your SFTP app, connect to the same server (user `root`, same IP) and upload
`review-tool-source-….tar.gz` into `/opt/review/`. Then, back in the terminal:

```bash
cd /opt/review
tar xzf review-tool-source-*.tar.gz
```

## 4. Your settings

Upload `lastingmedia.env.production` into `/opt/review/deploy/` (it is already in the archive), then:

```bash
cd /opt/review
cp deploy/lastingmedia.env.production .env.production
nano .env.production        # replace PASTE-YOUR-APP-PASSWORD-HERE, then Ctrl+O, Enter, Ctrl+X
chmod 600 .env.production
echo "DOMAIN=review.lastingmedia.com" > .env
```

## 5. Start it

```bash
docker compose up -d --build
docker compose logs -f app
```

The first build takes a few minutes. You'll see `digest worker: this instance is now the leader` when it's ready
(press Ctrl+C to stop watching; the app keeps running). If it stops with a message, it names the setting that is wrong:
the app deliberately refuses to start half-configured.

## 6. First sign-in

1. Open https://review.lastingmedia.com/login
2. Choose **Forgot password, or first time here?** and enter `hello@lastingmedia.com`.
3. Open the email, click the link, choose a strong password.
4. **Settings → Site**: set the site name to "Lasting Media". **Settings → Email → Send a test email** to confirm mail works.
5. **Settings → Team & clients**: add yourself (john@lastingmedia.com) as a team member and any teammates.

Your local test data is not copied to the server; the live site starts empty.

## 7. Before the first client

- Add a client with a **second email address of your own** and go through the invitation as they would: email, password,
  a shared file, a comment, an approval. Check the invitation isn't in spam (see section 7 of `docs/DEPLOY.md` for the
  SPF/DKIM/DMARC records that keep your mail out of spam).
- Send clients to https://review.lastingmedia.com/help ("How reviewing works").

## 8. Backups (do this the same day)

A backup is made every day inside Docker, but a copy on the same server doesn't protect you if the server is lost.

```bash
# list the backups
docker compose exec backup ls -la /backups
# copy the newest ones to the server's own folder, ready to download over SFTP
mkdir -p /opt/review/backups-out && docker compose cp backup:/backups/. /opt/review/backups-out/
```

Download `/opt/review/backups-out/` to your computer with SFTP every week for now. (Uploaded files are in the Docker volume
too; for those, back up the volume or move uploads to S3; see `docs/STORAGE-PLAN.md`.) Ask me when you want this automated
to Google Drive or a storage bucket.

## 9. Updating later

Upload the new `review-tool-source-….tar.gz`, then:

```bash
cd /opt/review
tar xzf review-tool-source-NEW.tar.gz        # overwrites the code, keeps .env.production and your data
docker compose up -d --build
```

Your database and uploads live in Docker volumes and are untouched by updates.

## If something goes wrong

| Problem | Try |
|---|---|
| Site not loading | `docker compose ps` (all "Up / healthy"?) and `docker compose logs --tail 80 app caddy` |
| HTTPS error right after starting | DNS hasn't reached the server yet. Wait, check `dig +short review.lastingmedia.com`, then `docker compose restart caddy` |
| App exits at start | `docker compose logs app`: the first line names the bad setting in `.env.production` |
| Emails don't arrive | Settings → Email → send a test; check spam; confirm the app password and that `MAIL_FROM` is the same Google account |
| Forgot to put `DOMAIN` in `.env` | `echo "DOMAIN=review.lastingmedia.com" > .env` then `docker compose up -d` |
