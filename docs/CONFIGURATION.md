# Configuration reference

SiteGrade is configured with environment variables. The easy way to set them is a `.env` file in the project folder:

```bash
cp .env.example .env
```

Rules:

- One `NAME=value` per line. Lines starting with `#` are ignored.
- Put values containing spaces or `#` in quotes: `SMTP_FROM="My Agency <me@example.com>"`.
- A variable set in the real environment wins over `.env`, so `PORT=4000 npm start` works for a one-off.
- Restart SiteGrade after any change.
- To load a different file, set `ENV_FILE=/path/to/file` in the real environment.

Nothing is required for local use. Before putting SiteGrade online, set `ADMIN_TOKEN` and read [DEPLOYMENT.md](DEPLOYMENT.md).

## Server

| Variable | Default | What it does |
|---|---|---|
| `PORT` | `3000` | Port to listen on. |
| `HOST` | `0.0.0.0` | Network interface to listen on. `0.0.0.0` accepts connections from other machines on your network; `127.0.0.1` accepts them from this computer only. |
| `ADMIN_TOKEN` | not set | Password for the private tabs and their API routes. Use at least 32 random characters. See [Access control](#access-control). |
| `LOCAL_ADMIN` | `1` | Set to `0` to stop SiteGrade granting access to the private tabs by network address, so only `ADMIN_TOKEN` works. The Docker images set this to `0`. |
| `TRUST_PROXY` | off | The number of reverse proxies in front of SiteGrade: `1` for a single Nginx, Caddy or hosting platform, `2` if a CDN such as Cloudflare sits in front of that. Rate limits then use the visitor address from the `X-Forwarded-For` header. Leave it unset when visitors connect directly, otherwise they can fake their address. |
| `PUBLIC_URL` | not set | The public address of this SiteGrade, such as `https://seo.example.com`. Used for dashboard links in emailed client reports. |
| `DATA_DIR` | `./data` | Folder for history, crawls, leads, settings and saved keys. Created on first use. |
| `ALLOW_PRIVATE` | off | Set to `1` to audit `localhost` and private-network addresses, and to allow any port. **Never on a public server.** |

### Access control

Some tabs are public and some are private.

- **Public:** Page audit, Site crawl (limited to `PUBLIC_CRAWL_PAGES`), Bulk audit (20 pages for anonymous visitors, 200 signed in), Compare, Content, Fix generators, Logs, the lead form and client share links.
- **Private:** Keywords, Rankings, Backlinks, AI visibility, Search insights, Index status, Monitoring, Clients, Leads, Settings, saved history and local Lighthouse.

Who gets into the private tabs:

| Situation | Who is let in |
|---|---|
| `ADMIN_TOKEN` is set | Anyone who enters the token. The browser keeps it until the tab is closed. |
| No token, running directly on your computer | Requests from this computer or your local network, addressed by `localhost` or an IP address. |
| No token, behind a proxy (`TRUST_PROXY=1` or a forwarded header is present) | Nobody. |
| No token, `LOCAL_ADMIN=0` (the Docker default) | Nobody. |

Because the no-token mode trusts your local network, set `ADMIN_TOKEN` or `HOST=127.0.0.1` on a network you share with people you do not trust.

Generate a token:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

## Limits

| Variable | Default | What it does |
|---|---|---|
| `RATE_LIMIT` | `30` | Page audits (including PageSpeed tests and PDFs) per visitor per 10 minutes. |
| `MAX_CONCURRENT` | `4` | Audits running at once. Extra requests wait their turn. |
| `CACHE_MINUTES` | `5` | Reuse a recent result for the same address and options. `0` switches caching off. |
| `MAX_CRAWL_PAGES` | `500` | Largest crawl for a signed-in user. The crawler's hard ceiling is 2,000. |
| `PUBLIC_CRAWL_PAGES` | `50` | Largest crawl for an anonymous visitor. Anonymous visitors can start 4 crawls or bulk audits per 10 minutes. |
| `UPTIME_MINUTES` | `5` | How often monitored pages are checked for downtime. |

## Data sources

How to get each key is in [API-KEYS.md](API-KEYS.md). Keys marked "or Settings" can be pasted into **Settings → Free data sources** instead; a value in `.env` takes priority.

| Variable | Default | What it does |
|---|---|---|
| `PSI_API_KEY` | not set | Google PageSpeed Insights key for Core Web Vitals tests. |
| `GSC_KEY_FILE` | `<DATA_DIR>/gsc-key.json` | Path to the Google Search Console service-account key file. |
| `SERPAPI_KEY` | not set | SerpApi key (or Settings). |
| `SERPAPI_MONTHLY_LIMIT` | `250` | SiteGrade stops calling SerpApi after this many searches in a calendar month (or Settings). |
| `OPR_API_KEY` | not set | Open PageRank key (or Settings). |
| `BING_WEBMASTER_KEY` | not set | Bing Webmaster Tools key (or Settings). |
| `DATAFORSEO_LOGIN`, `DATAFORSEO_PASSWORD` | not set | DataForSEO API login and API password (or Settings). Paid. |

## AI

| Variable | Default | What it does |
|---|---|---|
| `GEMINI_API_KEY` | not set | Gemini key for AI visibility (or Settings). |
| `GEMINI_MODEL` | `gemini-3.6-flash` | Gemini model name. |
| `PERPLEXITY_API_KEY` | not set | Perplexity key for AI visibility (or Settings). Paid. |
| `PERPLEXITY_MODEL` | `sonar` | Perplexity model name. |
| `OLLAMA_URL` | `http://127.0.0.1:11434` | Address of a local Ollama server. |
| `OLLAMA_MODEL` | `llama3.2` | Ollama model used for suggestions and local AI visibility. |

## Email and notifications

| Variable | Default | What it does |
|---|---|---|
| `SMTP_URL` | not set | SMTP server address, for example `smtps://user:pass@smtp.example.com:465`. Needed for client reports and alert emails. |
| `SMTP_FROM` | `ALERT_EMAIL` | Sender shown on emails. |
| `ALERT_EMAIL` | not set | Where monitoring alerts are emailed. Needs `SMTP_URL` too. |
| `ALERT_WEBHOOK` | not set | Slack, Discord or other webhook address that receives monitoring alerts. |
| `LEAD_WEBHOOK` | not set | Webhook address called with each new lead. |

## Lead form and cross-site access

| Variable | Default | What it does |
|---|---|---|
| `EMBED_ORIGINS` | `*` | Sites allowed to embed the lead form in a frame, separated by spaces, for example `https://www.example.com https://example.com`. `*` allows any site. |
| `CORS_ORIGIN` | not set | One other origin allowed to call the API from a browser, for example `https://www.example.com`. |

## Chrome rendering

These apply after `npm run setup-render`.

| Variable | Default | What it does |
|---|---|---|
| `CHROME_PATH` | Playwright's Chromium | Path to a Chrome or Chromium to use instead. |
| `CHROME_NO_SANDBOX` | off | Set to `1` to start Chrome with its sandbox off. Needed in most containers. The sandbox is also switched off automatically when SiteGrade runs as root. Only use this where the container or virtual machine provides the isolation. |

## Advanced

You should not normally need these.

| Variable | Default | What it does |
|---|---|---|
| `SCANNER_UA` | A Chrome-style string ending `SiteGrade/6.1` | The user-agent sent when fetching pages. |
| `ENV_FILE` | `.env` in the project folder | Settings file to load. Set it in the real environment, not inside `.env`. |
| `DEBUG_AXE` | off | Set to `1` to print accessibility-audit errors to the terminal. |
| `HTTPS_PROXY` | not set | Standard proxy variable. When it is set, SiteGrade skips the SSL certificate and email-record (SPF, DMARC) checks, which need a direct connection. |

### Service address overrides

Each outside service's address can be replaced. Use these if a provider moves its API, or to point SiteGrade at a test double.

| Variable | Default |
|---|---|
| `SERPAPI_BASE` | `https://serpapi.com` |
| `OPR_BASE` | `https://openpagerank.keywordseverywhere.com` |
| `SUGGEST_BASE` | `https://suggestqueries.google.com/complete/search` (setting this also switches off the Bing and DuckDuckGo fallbacks) |
| `BING_API_BASE` | `https://ssl.bing.com/webmaster/api.svc/json` |
| `DATAFORSEO_BASE` | `https://api.dataforseo.com` |
| `GEMINI_BASE` | `https://generativelanguage.googleapis.com/v1beta` |
| `PERPLEXITY_BASE` | `https://api.perplexity.ai` |
| `GSC_TOKEN_URL` | `https://oauth2.googleapis.com/token` |
| `GSC_API_BASE` | `https://www.googleapis.com/webmasters/v3` |
| `GSC_INSPECT_URL` | `https://searchconsole.googleapis.com/v1/urlInspection/index:inspect` |
| `INDEXNOW_URL` | `https://api.indexnow.org/indexnow` |
| `CC_BASE` | `https://data.commoncrawl.org/projects/hyperlinkgraph` |

## Files in the data folder

| File | Contents |
|---|---|
| `settings.json` | Your branding: business name, logo, colour, lead-form wording |
| `keys.json` | API keys saved from the Settings tab, and the IndexNow key. **Secret.** |
| `gsc-key.json` | Search Console service-account key, if you put it here. **Secret.** |
| `usage.json` | SerpApi searches used this month |
| `history.jsonl` | Every audit's score and summary |
| `crawl-<site>.json`, `crawl-schedules.json` | Last crawl per site, its history, and scheduled crawls |
| `monitors.json`, `alerts.jsonl` | Monitored pages and the alerts raised |
| `rank-projects.json`, `ranks.jsonl` | Rank-tracking projects and position history |
| `ai-projects.json`, `aivis.jsonl` | AI visibility projects and results |
| `clients.json` | Clients, their pages and share-link tokens |
| `leads.jsonl` | Leads collected by the form. **Personal data.** |
| `index-<site>.json` | Last index-status check per site |
| `commoncrawl.json`, `commoncrawl/` | The Common Crawl link graph, if downloaded (about 13 GB) |

These are plain JSON files. Stop SiteGrade before editing one by hand.
