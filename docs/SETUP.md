# Setup guide

This guide takes you from nothing to a running SiteGrade, then through the optional extras.

- [1. Install Node.js](#1-install-nodejs)
- [2. Get SiteGrade and start it](#2-get-sitegrade-and-start-it)
- [3. Create your settings file](#3-create-your-settings-file)
- [4. Optional: Chrome rendering and PDF reports](#4-optional-chrome-rendering-and-pdf-reports)
- [5. Optional: local Lighthouse](#5-optional-local-lighthouse)
- [6. Optional: local AI with Ollama](#6-optional-local-ai-with-ollama)
- [Docker](#docker)
- [Keeping it running](#keeping-it-running)
- [Updating](#updating)
- [Backing up and moving your data](#backing-up-and-moving-your-data)
- [Uninstalling](#uninstalling)

## 1. Install Node.js

SiteGrade needs **Node.js 20 or newer**. Version 22 or 24 (the long-term support releases) is the best choice. Check what you have:

```bash
node --version
```

If that prints `v20` or higher, skip to step 2.

A note on names, because they are easy to mix up: **Node.js** runs the app, **npm** comes with Node.js and installs the app's dependencies, and **nvm** is an optional helper for installing Node.js itself. You type `npm` to work with SiteGrade. You only need `nvm` once, to get Node.js.

### Windows with WSL (Debian or Ubuntu)

Run these inside your WSL terminal, not in PowerShell.

1. Install nvm by running the one-line installer shown in the [nvm README](https://github.com/nvm-sh/nvm#installing-and-updating). Close and reopen the terminal afterwards.
2. Install Node.js:

   ```bash
   nvm install 22
   node --version
   ```

Keep the SiteGrade folder inside the Linux file system (for example `~/sitegrade`), not under `/mnt/c/`. It runs much faster there. When SiteGrade is running in WSL, open `http://localhost:3000` in your normal Windows browser.

### Windows without WSL

Install the LTS version from [nodejs.org](https://nodejs.org), or run this in PowerShell:

```powershell
winget install OpenJS.NodeJS.LTS
```

Open a new terminal afterwards so `node` and `npm` are found. You also need [Git for Windows](https://git-scm.com/download/win) to clone the repository, or download the ZIP from GitHub instead.

### macOS

```bash
brew install node@22
```

Or use the installer from [nodejs.org](https://nodejs.org).

### Linux

Use nvm as in the WSL steps above. The Node.js packaged by older Debian and Ubuntu releases is often too old, so check `node --version` if you install it with `apt`.

## 2. Get SiteGrade and start it

```bash
git clone https://github.com/Ed0xP/sitegrade.git
cd sitegrade
npm install
npm start
```

You should see:

```
SiteGrade running at http://localhost:3000
```

Open that address in your browser. Stop the app with `Ctrl+C`.

To check the install, run the tests. They use a small built-in test site and need no internet access:

```bash
npm test
```

## 3. Create your settings file

SiteGrade reads its settings from a file named `.env` in the project folder. Nothing in it is required for local use.

```bash
cp .env.example .env
```

Open `.env` in a text editor. Lines beginning with `#` are switched off. To turn a setting on, remove the `#` and add a value:

```ini
PORT=3000
PSI_API_KEY=AIza...your-key...
```

Restart SiteGrade after changing `.env`.

- What each setting does: [CONFIGURATION.md](CONFIGURATION.md)
- How to get each key: [API-KEYS.md](API-KEYS.md)

You can also set any setting on the command line for one run. This overrides `.env`:

```bash
PORT=4000 npm start
```

Two things to know:

- **`.env` holds secrets.** It is listed in `.gitignore` so it is not committed. Do not remove it from that list.
- **The `data/` folder holds your history, leads and any keys you paste into the Settings tab.** It is also ignored by git. See [Backing up and moving your data](#backing-up-and-moving-your-data).

## 4. Optional: Chrome rendering and PDF reports

Without this step SiteGrade reads the HTML a server sends, which is enough for most sites. Installing a headless Chrome adds:

- audits and crawls of sites built with JavaScript (React, Vue and similar)
- real PDF report files and PDF attachments on emailed client reports
- desktop and phone screenshots, lab speed metrics and tap-target checks
- an accessibility audit (axe-core, WCAG 2.1 A and AA)

```bash
npm run setup-render
npm start
```

This downloads Playwright and Chromium, about 300 MB. On Linux and WSL it asks for your `sudo` password to install the system libraries Chromium needs.

A "Render with Chrome" tick box then appears on the audit form.

The optional packages are deliberately not written to `package.json`, so your copy of the repository stays unchanged and `git pull` keeps working. The cost is that a later `npm install` or `npm ci` removes them. Run `npm run setup-render` again to put them back; the browser download is kept, so it is quick.

To use a Chrome or Chromium you already have, set `CHROME_PATH` in `.env` instead of downloading one. You still need the `playwright` package: `node scripts/optional.mjs render`.

## 5. Optional: local Lighthouse

This adds "Run locally" buttons to the Core Web Vitals panel. It is the same lab test Google's PageSpeed Insights runs, on your machine, with no quota.

```bash
npm run setup-lighthouse
```

It needs Chrome, so do step 4 first or set `CHROME_PATH`. Real-user speed data still comes only from Google's PageSpeed test.

## 6. Optional: local AI with Ollama

[Ollama](https://ollama.com) runs AI models on your own computer for free. With it running, SiteGrade can draft titles and meta descriptions (Fix generators → Meta tags) and use the local model as one of the AI visibility engines.

1. Install Ollama from [ollama.com](https://ollama.com).
2. Download a model:

   ```bash
   ollama pull llama3.2
   ```

3. Restart SiteGrade. It finds Ollama at `http://127.0.0.1:11434` automatically.

To use a different model or address, set `OLLAMA_MODEL` or `OLLAMA_URL` in `.env`. A local model answers from memory with no live web search, so treat its AI visibility results as a weak signal.

## Docker

You need Docker with the Compose plugin.

```bash
git clone https://github.com/Ed0xP/sitegrade.git
cd sitegrade
cp .env.example .env
```

Open `.env` and set `ADMIN_TOKEN` to a long random string. Compose refuses to start without one. Generate one with:

```bash
openssl rand -hex 32
```

Then start it:

```bash
docker compose up -d
docker compose logs -f      # watch the log; Ctrl+C stops watching, not the app
```

Open <http://localhost:3000>. The first time you open a private tab such as Rankings or Settings, enter the token.

Why a token is required in Docker: on your own computer SiteGrade recognises you by your local network address. Inside a container that address is not reliable, so the Docker images always ask for the token.

### Chrome rendering in Docker

The default image has no browser. For rendering, PDFs and Lighthouse, edit `docker-compose.yml`:

```yaml
    build:
      context: .
      dockerfile: Dockerfile.chrome
    shm_size: 1gb
```

Then rebuild:

```bash
docker compose up -d --build
```

This image is about 1.5 GB. Chrome's own sandbox is switched off inside it because Docker blocks the kernel features the sandbox needs; the container itself is the isolation. See [SECURITY.md](../SECURITY.md).

### Docker notes

- **Data** is kept in the `sitegrade-data` volume and survives rebuilds. `docker compose down -v` deletes it.
- **Search Console key:** copy it into the volume, make it readable by the app, and restart:

  ```bash
  docker compose cp gsc-key.json sitegrade:/app/data/gsc-key.json
  docker compose exec -u root sitegrade chown node:node /app/data/gsc-key.json
  docker compose restart
  ```
- **Ollama on the host:** set `OLLAMA_URL=http://host.docker.internal:11434` in `.env`. On Linux also add `extra_hosts: ["host.docker.internal:host-gateway"]` to the service.
- **Port:** the container is published on this computer only (`127.0.0.1:3000`). To use another port, set `SITEGRADE_PORT=8080` in `.env`. To reach it from other machines, read [DEPLOYMENT.md](DEPLOYMENT.md) first.
- **Auditing sites on your own machine** from inside a container needs `ALLOW_PRIVATE=1`, and `localhost` inside the container is the container itself. Use `host.docker.internal` as the address.

Without Compose:

```bash
docker build -t sitegrade .
docker run -d --name sitegrade -p 127.0.0.1:3000:3000 \
  -e ADMIN_TOKEN="$(openssl rand -hex 32)" \
  -v sitegrade-data:/app/data sitegrade
docker exec sitegrade printenv ADMIN_TOKEN    # shows the token it is using
```

## Keeping it running

Scheduled re-scans, uptime checks, rank tracking and emailed reports only happen while SiteGrade is running.

- **On your own computer:** leave the terminal open, or use Docker (`restart: unless-stopped` brings it back after a reboot once Docker starts).
- **On WSL:** WSL normally shuts down shortly after its last terminal closes, which stops SiteGrade. For always-on monitoring use a server.
- **On a Linux server:** run it as a systemd service. The unit file is in [DEPLOYMENT.md](DEPLOYMENT.md#3-run-it-as-a-service).

## Updating

```bash
git pull
npm install
npm start
```

If you installed Chrome rendering or Lighthouse, run `npm run setup-render` and `npm run setup-lighthouse` again afterwards. Your `.env` and `data/` folder are not touched by updates. Check [CHANGELOG.md](../CHANGELOG.md) for anything that needs action.

With Docker: `git pull && docker compose up -d --build`.

## Backing up and moving your data

Everything SiteGrade stores is in the `data/` folder (or wherever `DATA_DIR` points): scan history, crawls, monitors, rank history, clients, leads, your branding settings, and `keys.json` with any API keys you pasted into the Settings tab.

- **Back up:** copy the `data/` folder and your `.env` while SiteGrade is stopped.
- **Move to another machine:** install SiteGrade there, then copy `data/` and `.env` across.
- **Docker:** `docker compose cp sitegrade:/app/data ./data-backup`

The Common Crawl link graph, if you downloaded it, is about 13 GB inside `data/`. You can leave it out of backups and download it again.

`data/keys.json` and `data/gsc-key.json` are secrets, stored as plain text. Keep backups somewhere private.

## Uninstalling

Stop SiteGrade and delete the project folder. That removes the app, its dependencies and your data. With Docker, run `docker compose down -v` first to remove the container and the data volume.
