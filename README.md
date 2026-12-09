# SiteGrade

A free, self-hosted SEO toolkit. Audit pages, crawl whole sites, track rankings, research keywords, check backlinks, monitor scores and send white-label reports, all from your own computer or server.

[![CI](https://github.com/Ed0xP/sitegrade/actions/workflows/ci.yml/badge.svg)](https://github.com/Ed0xP/sitegrade/actions/workflows/ci.yml)
![Node 20+](https://img.shields.io/badge/node-20%2B-339933)
![License: MIT](https://img.shields.io/badge/license-MIT-blue)

![Page audit showing a score, category breakdown and prioritised fixes](docs/images/page-audit.png)

## Quick start

You need [Node.js](https://nodejs.org) 20 or newer.

```bash
git clone https://github.com/Ed0xP/sitegrade.git
cd sitegrade
npm install
npm start
```

Open <http://localhost:3000> and audit a page. No account, API key or database is needed for this.

Using Docker, Windows or WSL, or want it to start on boot? See the [setup guide](docs/SETUP.md).

## What it does

| Tab | What you get |
|---|---|
| **Page audit** | Up to 90 checks on one page, a score out of 100, a letter grade and a prioritised fix list |
| **Site crawl** | Site-wide problems across up to 500 pages: broken links, duplicates, orphans, redirect chains, thin content. Compares each crawl with the last one |
| **Bulk audit** | Scores for a pasted list of up to 200 pages |
| **Compare** | Your page against two competitors, check by check |
| **Keywords** | Keyword ideas from autocomplete, your own Search Console queries, and a difficulty check |
| **Rankings** | Keyword positions over time, for your sites and competitors |
| **Backlinks** | Authority scores, linking sites and a link gap against competitors |
| **Content gap** | Topics that competing pages cover and yours does not |
| **AI visibility** | How often AI assistants name or cite your business for your customers' questions |
| **Search insights** | Quick wins, weak click-through, competing pages and declining pages, from Search Console |
| **Index status** | Whether Google has indexed each page, plus instant submission to Bing through IndexNow |
| **Fix generators** | Ready-to-paste meta tags, schema markup, redirects, robots.txt and XML sitemaps |
| **Log files** | What Googlebot, Bingbot and AI crawlers fetch, read from your access log in the browser |
| **Monitoring** | Scheduled re-scans, uptime checks, score history and alerts |
| **Clients** | A private dashboard link per client and emailed reports with PDFs |
| **Leads** | An embeddable "free SEO audit" form for your own website |

The full list of checks is in the [feature reference](docs/FEATURES.md).

<p>
  <img src="docs/images/site-crawl.png" alt="Site crawl results" width="49%">
  <img src="docs/images/ai-visibility.png" alt="AI visibility tracking" width="49%">
</p>

## What is free, and what needs a key

Everything in this table is optional. A feature that needs a missing key tells you so in the app.

| Works with no setup | Free with a key or sign-up | Paid, off by default |
|---|---|---|
| Page audit, site crawl, bulk audit, compare | **Google Search Console**: rankings, clicks, index status for your own sites | **DataForSEO**: monthly search volumes and CPC |
| Fix generators, log analysis | **SerpApi** (250 searches a month free): live positions for any site, keyword difficulty | **Perplexity**: AI visibility on Perplexity |
| Keyword ideas from autocomplete | **Open PageRank** (30,000 domains a month free): authority scores | **Gemini with Google Search**: needs billing switched on in Google, with a free monthly allowance |
| Monitoring, uptime checks, lead form | **PageSpeed Insights**: Core Web Vitals without the shared quota | |
| IndexNow submission | **Bing Webmaster Tools**: Bing keyword demand | |
| Local AI through Ollama | **Common Crawl**: linking sites (a 13 GB download, no key) | |

Step-by-step instructions for each one are in the [API keys guide](docs/API-KEYS.md). Free allowances are set by each provider and can change.

## Documentation

| Guide | What it covers |
|---|---|
| [Setup](docs/SETUP.md) | Installing on Windows, WSL, macOS, Linux and Docker; optional Chrome rendering and Lighthouse; updating |
| [API keys](docs/API-KEYS.md) | Getting and adding every key, with what each one costs and unlocks |
| [Configuration](docs/CONFIGURATION.md) | Every setting in `.env`, with defaults |
| [Deployment](docs/DEPLOYMENT.md) | Putting it online safely: a VPS with HTTPS, Docker, and hosting platforms |
| [Features](docs/FEATURES.md) | Every tab, check and scoring rule |
| [HTTP API](docs/API.md) | Calling SiteGrade from scripts |
| [Troubleshooting](docs/TROUBLESHOOTING.md) | Common errors and fixes |

## Configuration in one minute

Settings live in a `.env` file. Copy the example and edit it:

```bash
cp .env.example .env
```

The settings most people touch:

```ini
PORT=3000
ADMIN_TOKEN=            # required before you put it online
PSI_API_KEY=            # Core Web Vitals
SERPAPI_KEY=            # live Google positions
OPR_API_KEY=            # authority scores
```

SerpApi, Open PageRank, Bing, Gemini, Perplexity and DataForSEO keys can also be pasted into **Settings → Free data sources** in the app.

## Docker

```bash
cp .env.example .env     # then set ADMIN_TOKEN in .env
docker compose up -d
```

Open <http://localhost:3000> and enter the token when a private tab asks for it. For Chrome rendering and PDF reports in Docker, see the [setup guide](docs/SETUP.md#docker).

## Command line

```bash
node scan-cli.js example.com --keyword "oak tables"
node scan-cli.js example.com --crawl 200
node scan-cli.js example.com --json > report.json
```

## What it cannot do

Paid tools such as Semrush and Ahrefs crawl the whole web and buy clickstream data. A self-hosted tool cannot match that, so expect these gaps:

- **Search volumes** come only from the paid DataForSEO option. Free alternatives are your own Search Console impressions and Bing demand.
- **Backlinks** are domain-level, from Common Crawl's open web graph, and each release is a few months old. There are no page-level links or anchor text.
- **Traffic estimates** for other people's sites are not available.
- **Live rankings** for sites you do not own are limited by SerpApi's free allowance.

For sites you own, Search Console gives you real clicks, impressions and positions at no cost.

## How well tested it is

- 27 automated tests run on every push (Node 20, 22 and 24): unit tests, a full audit and crawl of a local test site, and server tests covering admin access and the private-network block.
- The interface was checked in a real browser in dark and light mode and at phone width.
- **The connections to outside services (Search Console, SerpApi, Open PageRank, Bing, Gemini, Perplexity, DataForSEO, IndexNow, Common Crawl) were developed against stand-ins that imitate each service, not against the live services.** If one fails on first use, the app shows the provider's error message. Please [open an issue](https://github.com/Ed0xP/sitegrade/issues) with it.
- CI builds the standard Docker image on every push and checks that it starts and answers. The Chrome image (`Dockerfile.chrome`) is not built by CI and has not been run.

## Security

SiteGrade fetches web pages on request, so read [SECURITY.md](SECURITY.md) before exposing it to the internet. The short version: set `ADMIN_TOKEN`, serve it over HTTPS, and never set `ALLOW_PRIVATE=1` on a public server.

## Contributing

Bug reports and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Credits

Built with [cheerio](https://cheerio.js.org), [axe-core](https://github.com/dequelabs/axe-core), [Nodemailer](https://nodemailer.com), [Basecoat](https://basecoatui.com) (the shadcn/ui design system for plain HTML), [Tailwind CSS](https://tailwindcss.com), [Lucide](https://lucide.dev) icons and the Instrument Sans typeface. Optional features use [Playwright](https://playwright.dev) and [Lighthouse](https://github.com/GoogleChrome/lighthouse). Backlink data comes from [Common Crawl](https://commoncrawl.org).

Licences for bundled code are in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

SiteGrade is not affiliated with Google, Microsoft, Semrush, Ahrefs or any provider named here.

## License

[MIT](LICENSE)
