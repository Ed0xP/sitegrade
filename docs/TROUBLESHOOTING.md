# Troubleshooting

Find the message you are seeing, or the thing that is not working.

- [Installing and starting](#installing-and-starting)
- [Auditing and crawling](#auditing-and-crawling)
- [Private tabs and the admin token](#private-tabs-and-the-admin-token)
- [Chrome rendering, PDFs and Lighthouse](#chrome-rendering-pdfs-and-lighthouse)
- [Keys and data sources](#keys-and-data-sources)
- [Email and alerts](#email-and-alerts)
- [Docker](#docker)
- [Getting more help](#getting-more-help)

## Installing and starting

**`npm: command not found` or `node: command not found`**
Node.js is not installed, or the terminal was opened before it was installed. Follow [step 1 of the setup guide](SETUP.md#1-install-nodejs) and open a new terminal.

**`nvm: command not found`**
nvm is an optional helper for installing Node.js. You do not need it if `node --version` already prints `v20` or higher. If you do want it, install it from the [nvm README](https://github.com/nvm-sh/nvm#installing-and-updating) and open a new terminal.

**Errors mentioning `SyntaxError`, `Unexpected token` or `ERR_REQUIRE_ESM` on start, or `EBADENGINE` warnings during install**
Your Node.js is too old. Check with `node --version`; SiteGrade needs 20 or newer.

**`Port 3000 is already in use`**
Another program, or another copy of SiteGrade, is using the port. Either stop it or start on a different port:

```bash
PORT=3001 npm start
```

To find what is using it on Linux or WSL: `ss -ltnp | grep 3000`.

**`Cannot find package 'cheerio'`**
Dependencies are not installed. Run `npm install` in the project folder.

**The page does not open in my Windows browser when running in WSL**
Use `http://localhost:3000`, not the WSL IP address. If it still fails, run `wsl --shutdown` in PowerShell, reopen WSL, and start SiteGrade again.

**Changes to `.env` have no effect**
Restart SiteGrade; `.env` is read once at start. Check the file is named exactly `.env` (not `.env.txt`) and sits in the project folder next to `package.json`. A variable already set in your shell overrides the file.

## Auditing and crawling

**"Internal addresses cannot be scanned."**
You tried to audit `localhost`, a private IP address, or a name that resolves to one. This block stops a public SiteGrade being used to probe private networks. To audit a local or staging site on your own computer, set `ALLOW_PRIVATE=1` in `.env` and restart. Never do this on a public server.

**"Port 3001 is not allowed."**
Only ports 80, 443, 8080 and 8443 can be audited unless `ALLOW_PRIVATE=1` is set.

**"The site blocked the scanner (HTTP 403)" or "The site refused access"**
The site uses bot protection, or needs a login. Options: audit it from your home connection instead of a data-centre server; ask the site owner to allow your server's address; or, for your own site, allow SiteGrade's user-agent in your firewall. Its user-agent ends with `SiteGrade/6.1` and can be changed with `SCANNER_UA`.

**"Could not resolve example.com"**
The domain is misspelled, or the machine running SiteGrade has no working DNS. Test with `ping example.com`.

**The audit says the page has no content, but I can see content in my browser**
The page is built by JavaScript. Install [Chrome rendering](SETUP.md#4-optional-chrome-rendering-and-pdf-reports) and tick "Render with Chrome".

**"Too many requests from your address"**
You passed the rate limit. Wait ten minutes, or raise `RATE_LIMIT`. If everyone behind a proxy shares one limit, set `TRUST_PROXY=1`.

**The crawl stops at 50 pages**
Anonymous visitors are limited to `PUBLIC_CRAWL_PAGES`. Enter the admin token (open any private tab), or raise the limit.

**The crawl misses pages**
It follows links in the HTML and URLs in the XML sitemap, and obeys robots.txt. Pages reachable only through JavaScript need "Render every page with Chrome". Pages disallowed in robots.txt are listed as blocked.

**"Two crawls are already running"**
Wait for one to finish, or cancel it.

**"Google's free PageSpeed quota is used up"**
Add a free [PageSpeed Insights key](API-KEYS.md#pagespeed-insights), or use local Lighthouse.

**Scores differ from another SEO tool**
Every tool chooses its own checks and weights. SiteGrade's are listed in [FEATURES.md](FEATURES.md#scoring) and can be changed in `lib/scanner.js`.

## Private tabs and the admin token

**"This page is only available from the computer running the scanner."**
No `ADMIN_TOKEN` is set, and your request did not come from the local machine. This also happens if you open SiteGrade through a hostname other than `localhost` (for example a name in your hosts file), or through a proxy. Set `ADMIN_TOKEN` in `.env` and restart.

**"Set ADMIN_TOKEN to use this page."**
You are running in Docker, or with `LOCAL_ADMIN=0`, without a token. Set `ADMIN_TOKEN`.

**"Enter the admin token to continue." keeps coming back**
The token you typed does not match `ADMIN_TOKEN`. Check for stray spaces or quotes in `.env`. The browser remembers the token only until the tab is closed, so a new tab asks again.

**"Cross-site requests are not allowed." when saving**
The browser's `Origin` does not match the `Host` the app sees. Behind Nginx, add `proxy_set_header Host $host;`. See [DEPLOYMENT.md](DEPLOYMENT.md#nginx-instead-of-caddy).

**I lost the token**
It is in `.env` on the machine running SiteGrade. In Docker: `docker compose exec sitegrade printenv ADMIN_TOKEN`. To change it, edit `.env` and restart.

## Chrome rendering, PDFs and Lighthouse

**There is no "Render with Chrome" tick box**
Chrome rendering is not installed, or was removed by a later `npm install`. Run `npm run setup-render` and restart.

**`setup-render` fails on Linux or WSL**
It needs `sudo` to install system libraries. Run the two halves separately to see which fails:

```bash
node scripts/optional.mjs render
npx playwright install chromium
sudo npx playwright install-deps chromium
```

**Rendering fails with a message about the sandbox or "No usable sandbox"**
Common in containers and some virtual machines. Set `CHROME_NO_SANDBOX=1`. Read the note in [SECURITY.md](../SECURITY.md) first.

**Chrome crashes on large pages in Docker**
Give the container more shared memory: add `shm_size: 1gb` to the service in `docker-compose.yml`.

**"PDF export needs Chrome rendering"**
Install Chrome rendering, or use the browser's Print → Save as PDF.

**There are no "Run locally" buttons**
Run `npm run setup-lighthouse` and restart. Lighthouse also needs Chrome.

## Keys and data sources

**A key I pasted in Settings is ignored**
A value for the same key in `.env` takes priority. Remove it from `.env` or update it there.

**Search Console: "User does not have sufficient permission" or no data**
The service account has not been added to that property, or was added to a different one. In Search Console open the exact property (Domain or URL-prefix) → Settings → Users and permissions, and add the address shown on SiteGrade's Settings tab. New properties take a few days to collect data.

**Search Console: errors mentioning `invalid_grant` or the JWT signature**
The key file is damaged, was deleted in Google Cloud, or the computer's clock is wrong. Download a new JSON key and check the system time.

**Search Console: "API has not been used in project" or "is disabled"**
Enable the **Google Search Console API** in the same Google Cloud project that owns the service account.

**SerpApi: the monthly limit is reached**
SiteGrade stops at `SERPAPI_MONTHLY_LIMIT` to protect your allowance. It resets on the first of the month. Raise the limit in Settings if your plan allows more.

**Open PageRank returns an authorisation error**
Free keys are tied to one IP address. If your address changed, update the key's allowed address in your Open PageRank account.

**Bing demand returns an error**
This connection could not be confirmed against Bing's live service. Check the key, then see the note in [API-KEYS.md](API-KEYS.md#bing-webmaster-tools) about `BING_API_BASE`.

**Gemini: errors about billing, quota or status 429**
Grounding with Google Search needs billing switched on for the key's project. See [API-KEYS.md](API-KEYS.md#gemini).

**Gemini: "model not found"**
The default model has been retired. Set `GEMINI_MODEL` to a current name from Google's model list.

**"Suggest with local AI" does not appear**
Ollama is not running or has no model. Run `ollama list`; if it is empty, `ollama pull llama3.2`. In Docker, set `OLLAMA_URL=http://host.docker.internal:11434`.

**The link-graph download stops**
Press the button again; it resumes where it stopped. Check free disk space (about 15 GB is needed).

**IndexNow: "The key file was not found"**
The key file must open in a browser at the exact address shown, at the root of the site, and contain only the key. Some hosts add HTML around text files or redirect them; check by opening the address yourself.

## Email and alerts

**Emails are not sent**
Check `SMTP_URL` is set and quoted, and that special characters in the username and password are URL-encoded (`@` becomes `%40`). Alert emails also need `ALERT_EMAIL`. Errors from the mail server are printed in the terminal.

**Gmail: "Username and Password not accepted"**
Use an app password, not your normal password. See [API-KEYS.md](API-KEYS.md#gmail).

**Connection times out when sending**
Many hosting providers block outgoing mail ports. Try port 587 (`smtp://…:587`) instead of 465, or use an email service that offers port 2525.

**Slack or Discord gets nothing**
Test the webhook itself:

```bash
curl -X POST -H "Content-Type: application/json" -d '{"text":"test","content":"test"}' "YOUR-WEBHOOK-URL"
```

**Scheduled scans and reports do not run**
They run only while SiteGrade is running. Hosting plans that sleep when idle pause them.

## Docker

**`required variable ADMIN_TOKEN is missing a value`**
Set `ADMIN_TOKEN` in `.env` next to `docker-compose.yml`.

**`env file .env not found`**
Run `cp .env.example .env` first.

**The app cannot audit a site running on my computer**
Inside a container, `localhost` is the container. Use `host.docker.internal` as the address, and set `ALLOW_PRIVATE=1`.

**My data disappeared after `docker compose down -v`**
The `-v` flag deletes volumes. Use `docker compose down` without it.

**Permission errors writing to `/app/data` with a bind mount**
The container runs as user ID 1000. Give that user ownership of the host folder: `sudo chown -R 1000:1000 ./data`.

## Getting more help

1. Look at the terminal where SiteGrade is running. Unexpected errors are printed there.
2. Run `npm test`. A failure points to a broken install.
3. Search the [issues](https://github.com/Ed0xP/sitegrade/issues), then open a new one with the details the template asks for. Never include keys, your token, or the contents of `.env` or `data/`.
