# Deployment guide

This guide covers running SiteGrade on a server so it is always on and reachable from anywhere. For running it on your own computer, see [SETUP.md](SETUP.md).

- [Before you deploy](#before-you-deploy)
- [Option A: a Linux server](#option-a-a-linux-server)
- [Option B: Docker on a server](#option-b-docker-on-a-server)
- [Option C: a hosting platform](#option-c-a-hosting-platform)
- [Adding the lead form to your website](#adding-the-lead-form-to-your-website)
- [After deploying](#after-deploying)

## Before you deploy

SiteGrade's audit page is public by design, so that visitors can use your lead form and clients can open shared dashboards. Everything else sits behind the admin token. Go through this list first.

| Setting | Why |
|---|---|
| `ADMIN_TOKEN` set to 32+ random characters | Without it the private tabs are unusable behind a proxy, and open to your whole local network without one. |
| HTTPS in front of the app | The token travels in a request header. Over plain HTTP anyone on the path can read it. |
| `TRUST_PROXY=1` | So rate limits count each visitor separately instead of treating everyone as the proxy. |
| `ALLOW_PRIVATE` **not** set | With it on, a visitor could make your server fetch addresses inside your private network. |
| `DATA_DIR` on a disk that persists | Otherwise history, leads, settings and saved keys vanish on every restart. |
| `PUBLIC_URL` set to the site's address | So links in emailed client reports point to the right place. |
| `EMBED_ORIGINS` set to your website | So only your site can embed the lead form. |

What size server: 1 CPU and 1 GB of memory is enough for audits and crawls. Chrome rendering needs about 2 GB. The Common Crawl link graph needs 15 GB of disk.

## Option A: a Linux server

These steps suit Debian or Ubuntu on any VPS. They install SiteGrade as a service and put [Caddy](https://caddyserver.com) in front of it for automatic HTTPS. You need a domain name pointing at the server.

### 1. Install Node.js and SiteGrade

```bash
# Node.js 22 from NodeSource
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs git

# A dedicated user with no login
sudo useradd --system --create-home --home-dir /opt/sitegrade --shell /usr/sbin/nologin sitegrade

# The app
sudo -H -u sitegrade git clone https://github.com/Ed0xP/sitegrade.git /opt/sitegrade/app
cd /opt/sitegrade/app
sudo -H -u sitegrade npm ci --omit=dev
```

### 2. Create the settings file

```bash
sudo -H -u sitegrade cp .env.example .env
sudo chmod 600 .env
sudo -H -u sitegrade nano .env
```

Set at least:

```ini
PORT=3000
HOST=127.0.0.1
ADMIN_TOKEN=paste-a-long-random-string
TRUST_PROXY=1
PUBLIC_URL=https://seo.example.com
DATA_DIR=/opt/sitegrade/data
```

`HOST=127.0.0.1` means only Caddy, on the same machine, can reach the app directly.

Generate the token with `openssl rand -hex 32`.

### 3. Run it as a service

Create `/etc/systemd/system/sitegrade.service`:

```ini
[Unit]
Description=SiteGrade SEO toolkit
After=network-online.target
Wants=network-online.target

[Service]
User=sitegrade
WorkingDirectory=/opt/sitegrade/app
ExecStart=/usr/bin/node server.js
Restart=on-failure
RestartSec=5
Environment=NODE_ENV=production

# Hardening
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=read-only
ReadWritePaths=/opt/sitegrade/data

[Install]
WantedBy=multi-user.target
```

Start it:

```bash
sudo -H -u sitegrade mkdir -p /opt/sitegrade/data
sudo systemctl daemon-reload
sudo systemctl enable --now sitegrade
sudo systemctl status sitegrade
curl http://127.0.0.1:3000/health        # should print {"ok":true}
```

Read the log with `journalctl -u sitegrade -f`.

The hardening lines let the service write only to the data folder and a private `/tmp`.

To add Chrome rendering on the server, install the browser as the `sitegrade` user and its system libraries as root:

```bash
cd /opt/sitegrade/app
sudo -H -u sitegrade node scripts/optional.mjs render
sudo -H -u sitegrade npx playwright install chromium
sudo npx playwright install-deps chromium
sudo systemctl restart sitegrade
```

If Chrome then fails to start under systemd, remove the five lines under `# Hardening`, run `sudo systemctl daemon-reload`, restart, and try again.

### 4. Add HTTPS with Caddy

Install Caddy by following [its install page](https://caddyserver.com/docs/install#debian-ubuntu-raspbian), then put this in `/etc/caddy/Caddyfile`:

```
seo.example.com {
    reverse_proxy 127.0.0.1:3000
}
```

```bash
sudo systemctl reload caddy
```

Caddy fetches and renews the certificate on its own. Open `https://seo.example.com`.

Open only ports 80 and 443 in the server's firewall. Port 3000 does not need to be reachable from outside.

#### Nginx instead of Caddy

```nginx
server {
    listen 443 ssl;
    server_name seo.example.com;
    # ssl_certificate and ssl_certificate_key from certbot

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 180s;
    }
}
```

Keep the `Host` header line. SiteGrade compares it with the browser's `Origin` to reject cross-site requests, and saving anything fails without it.

#### Behind Cloudflare or another CDN

Set `TRUST_PROXY=2`, because there are now two proxies between the visitor and SiteGrade. Rendered audits and PDF reports can take over a minute, so check the CDN's request timeout.

### 5. Updating

```bash
cd /opt/sitegrade/app
sudo -H -u sitegrade git pull
sudo -H -u sitegrade npm ci --omit=dev
sudo -H -u sitegrade node scripts/optional.mjs render     # only if you use Chrome rendering
sudo systemctl restart sitegrade
```

`npm ci` removes the optional Chrome packages, which is why the third line puts them back. The downloaded browser itself is kept.

## Option B: Docker on a server

1. Install Docker and the Compose plugin on the server.
2. Clone the repository and create `.env` as in [SETUP.md](SETUP.md#docker), with these lines added:

   ```ini
   ADMIN_TOKEN=paste-a-long-random-string
   TRUST_PROXY=1
   PUBLIC_URL=https://seo.example.com
   ```

3. Start it: `docker compose up -d`
4. Install Caddy on the host as in Option A step 4. The Compose file publishes the app on `127.0.0.1:3000`, which is exactly what Caddy needs.

Do not change the port mapping to `3000:3000` on a server. That would expose the app without HTTPS.

Data lives in the `sitegrade-data` Docker volume. Back it up with:

```bash
docker run --rm -v sitegrade_sitegrade-data:/data -v "$PWD":/backup alpine \
  tar czf /backup/sitegrade-data.tgz -C /data .
```

Run `docker volume ls` to check the volume's exact name, which starts with the folder name.

## Option C: a hosting platform

SiteGrade runs on any platform that runs a Node.js web service or a Dockerfile. The settings are the same everywhere:

| Platform setting | Value |
|---|---|
| Build command | `npm ci --omit=dev` |
| Start command | `npm start` |
| Node.js version | 22 |
| Health check path | `/health` |
| Environment variables | `ADMIN_TOKEN`, `TRUST_PROXY=1`, `PUBLIC_URL`, `DATA_DIR`, plus any keys |
| Persistent disk or volume | Mounted where `DATA_DIR` points, for example `/var/data` |

The platform provides `PORT` and HTTPS for you.

Two things decide whether a plan is suitable:

1. **Does it sleep when idle?** Plans that sleep stop scheduled re-scans, uptime checks, rank tracking and emailed reports until the next visit wakes them.
2. **Is the disk persistent?** Without a persistent disk, everything in `data/` is lost on each restart or deploy: history, leads, clients, branding and keys saved in the Settings tab. Keys set as environment variables survive.

For example, Render's free web services spin down after 15 minutes without traffic and have a temporary file system, and its persistent disks are available on paid services only. That makes the free plan fine for trying SiteGrade or for a stateless public audit page, and unsuitable for monitoring or lead capture. Check your platform's current terms, because free plans change often.

Chrome rendering on a platform: deploy with `Dockerfile.chrome` and choose a plan with at least 2 GB of memory.

Search Console on a platform: you cannot easily upload a file, so mount the persistent disk, copy `gsc-key.json` into it with the platform's shell or file tools, and leave `GSC_KEY_FILE` unset if the file sits in `DATA_DIR`.

## Adding the lead form to your website

1. On your SiteGrade, open the **Leads** tab and copy the snippet. It looks like this:

   ```html
   <script src="https://seo.example.com/embed.js" async></script>
   ```

2. Paste it into your website where the form should appear.
3. Set `EMBED_ORIGINS=https://www.your-website.com` in `.env` and restart, so other sites cannot embed your form.
4. In **Settings**, set your business name, logo, colour and the consent wording shown under the form.

Visitors enter their site and email address and get the audit; you get the lead in the Leads tab, and at `LEAD_WEBHOOK` if you set one.

**You are responsible for the personal data the form collects.** Link your privacy policy next to the form, contact people only in the way the consent wording describes, and delete a lead when asked (each lead has a Delete button). Laws such as the GDPR may apply to you.

## After deploying

- Open the site, go to a private tab, and enter the token. Confirm the tab loads.
- Run a page audit and a small crawl.
- From a different network or a private browser window, confirm that private tabs ask for the token.
- Set up a backup of the data folder.
- If you use monitoring, add a page and press "Run now" to confirm alerts arrive.

Read [SECURITY.md](../SECURITY.md) for how SiteGrade protects itself and what remains your job.
