# Feature reference

What every tab does, what each audit checks, and how scores are worked out.

- [Tabs](#tabs)
- [Page audit](#page-audit)
- [Site crawl](#site-crawl)
- [Keywords and rankings](#keywords-and-rankings)
- [Backlinks](#backlinks)
- [AI visibility](#ai-visibility)
- [Search insights and index status](#search-insights-and-index-status)
- [Monitoring](#monitoring)
- [Clients and reports](#clients-and-reports)
- [Lead form](#lead-form)
- [Command line](#command-line)
- [The interface](#the-interface)
- [Project layout](#project-layout)

## Tabs

| Tab | What it does | Needs |
|---|---|---|
| **Page audit** | Up to 90 checks on one page, a score out of 100, a letter grade and a prioritised fix list. Optional target keyword, local-business checks and Chrome rendering. | Nothing |
| **Site crawl** | Follows internal links and the XML sitemap and reports site-wide problems. Exports to CSV. | Nothing |
| **Bulk audit** | Audits a pasted list of pages (up to 200) and ranks them by score. | Nothing |
| **Compare** | Scans two or three pages side by side and lists the checks competitors pass that you fail. | Nothing |
| **Keywords** | Keyword ideas from autocomplete (questions, comparisons, buying terms, A–Z), mixed with your own Search Console queries. A difficulty check shows who ranks on page one and how strong they are. | Nothing for ideas; SerpApi for difficulty |
| **Rankings** | Tracks keyword positions over time. | Search Console (your sites) or SerpApi (any site) |
| **Backlinks** | Authority scores and linking-site counts for any domain; lists of linking sites and a link gap against competitors. | Open PageRank; Common Crawl download |
| **Content gap** | Compares your page with competing pages and lists the topics and subtopics they cover that you do not. | Nothing; SerpApi finds competitors for you |
| **AI visibility** | Asks AI assistants your customers' questions and tracks how often they name or cite your business, against competitors. | Gemini, Perplexity or Ollama |
| **Search insights** | Quick wins in positions 8–20, pages competing for the same search, weak click-through, and pages losing traffic. | Search Console |
| **Index status** | Asks Google whether each page is in its index, then submits pages to Bing and others through IndexNow. | Search Console; nothing for IndexNow |
| **Fix generators** | Ready-to-paste meta tags, schema markup, redirect rules, robots.txt and an XML sitemap built from your crawl. Runs in the browser. | Nothing; Ollama for AI drafts |
| **Log files** | Reads a server access log in your browser and shows what Googlebot, Bing and AI crawlers fetch and where they hit errors. The file is not uploaded. | Nothing |
| **Monitoring** | Daily, weekly or monthly re-scans, score history charts, uptime checks and alerts. | Nothing; SMTP or a webhook for notifications |
| **Clients** | Groups a client's pages, gives them a private live dashboard link, and emails them a report weekly or monthly. | SMTP for email; Chrome rendering for PDF attachments |
| **Leads** | An embeddable "free SEO audit" form for your own website. | Hosting it online |
| **Settings** | Your business name, logo and colour on the app, PDF reports and lead form; data-source keys. | Nothing |

How to get each key: [API-KEYS.md](API-KEYS.md).

## Page audit

### Categories and checks

| Category (weight) | Checks |
|---|---|
| On-page SEO (30) | Title, meta description, H1, heading order, word count, readability, alt text, canonical, indexability, language, keyword consistency, URL, internal links, anchor text, broken links, broken images |
| Target keyword (15, when you enter one) | Keyword in title, H1, description, URL, opening text, subheadings, alt text; usage and density |
| Technical SEO (20) | Status, HTTPS, HTTP→HTTPS, www consolidation, redirect chains, robots.txt, sitemap, soft 404s, structured data and its completeness, charset, doctype, hreflang, analytics, technology detection |
| Performance (20) | Response time, HTML size, compression, resource count, render-blocking scripts, image formats and file sizes, lazy loading, dimensions, browser caching, third-party services, HTTP/2 |
| Mobile and usability (8) | Viewport, zoom, favicon, touch icon, form labels, button names |
| Social (7) | Open Graph, share image loads, X card, social profiles |
| Security (10) | SSL certificate expiry and trust, TLS version, HSTS, mixed content, CSP and other headers, SPF and DMARC email records |
| Accessibility (8, with Chrome rendering) | axe-core rules for WCAG 2.1 A and AA |
| AI search readiness (5) | Whether ChatGPT, Perplexity and Claude crawlers are allowed, content readable without JavaScript, snippet restrictions; training crawlers, llms.txt and Q&A structure shown for information |
| Local SEO (10, when ticked or detected) | LocalBusiness schema, name/address/phone, click-to-call, visible address, map, opening hours, coordinates |

With Chrome rendering on, the audit adds lab LCP, layout shift, real page weight, console errors, phone-fit, tap-target and text-size checks, plus desktop and phone screenshots.

Automated accessibility checks find only some problems. Keyboard and screen-reader testing still needs a person.

### Scoring

Each check has a weight. A pass earns full points, a warning half, a fail none. Informational checks do not count. Each category's score is the points earned out of the points available, and the overall score combines the categories by the weights in the table. Categories that do not apply (no target keyword, not a local business, no rendering) are left out.

Grades run from A+ (95 and above) to F (below 40).

To change weights, thresholds or wording, edit `lib/scanner.js` and `lib/extra.js`.

### Core Web Vitals

The "Test mobile" and "Test desktop" buttons call Google PageSpeed Insights and show lab results plus real-user data when Google has it for the page. With local Lighthouse installed, "Run locally" runs the same lab test on your machine with no quota.

### PDF reports

With Chrome rendering installed, "Download PDF" produces a branded PDF file. Without it, the button opens your browser's print dialog; choose "Save as PDF" to get the same layout.

## Site crawl

The crawler follows internal links and the XML sitemap, obeys robots.txt, and fetches about four pages a second. The default limit is 500 pages.

Issues it reports: broken internal and external links, links that redirect, redirect chains, duplicate titles, descriptions and content, missing titles, descriptions and H1s, multiple H1s, titles and descriptions of the wrong length, thin content, orphan pages, pages missing from the sitemap, sitemap entries that cannot be indexed, broken canonicals, noindex and robots-blocked pages, deep pages, slow pages, images without alt text, mixed content, missing viewport or language, oversized HTML and weakly linked pages.

Each crawl also gives you:

- **Since the last crawl:** every crawl is saved and compared with the one before, listing new and fixed issues.
- **Internal links to add:** pages that mention another page's topic without linking to it.
- **Link strength:** an internal PageRank score per page, showing which pages your own links favour.
- **Scheduled crawls:** press "Re-crawl weekly" on a result. New errors raise an alert.
- **Rendered crawling:** with Chrome rendering installed, tick "Render every page with Chrome" for sites whose content is built by JavaScript. It is several times slower.

## Keywords and rankings

**Keyword ideas** come from the public autocomplete suggestions of Google, Bing and DuckDuckGo. These endpoints are unofficial and could change. Ideas are grouped (questions, comparisons, buying terms, A–Z) and labelled with a search intent. If Search Console is connected, your own queries from the last 28 days are mixed in with their real impressions.

**Volumes.** Autocomplete shows what people search but not how often. Two optional columns fill that gap: "Add Bing demand" (free, Bing impressions) and "Add Google volumes" (paid, DataForSEO).

**Difficulty** fetches Google's first page for the keyword through SerpApi and scores it by how strong the ranking domains are (Open PageRank).

**Rank tracking** has two sources. Search Console gives average positions for your own sites, with no limit and no cost. SerpApi gives live positions for any site, including competitors, at one search per keyword per check. See [the budgeting notes](API-KEYS.md#serpapi).

## Backlinks

- **Authority and linking-site counts** come from Open PageRank and return in seconds.
- **Linking sites and link gap** come from Common Crawl's domain web graph, downloaded once to your disk. Links are domain-to-domain; there are no page-level links or anchor text, and each release is a few months old.

## AI visibility

You list the questions your customers ask, your brand and domain, and your competitors. SiteGrade sends each question to each configured assistant and records whether the answer names your brand, cites your site, and which competitors appear. Results are tracked over time.

Things to know:

- It uses each assistant's developer API. Answers can differ from the consumer apps and change from run to run, so read the percentages as a trend.
- Each run costs (questions × assistants) requests. The run button shows the number.
- Ollama answers from the model's memory with no live search, so it is a weak signal.

## Search insights and index status

Both need Search Console.

**Search insights** compares your last four weeks of search data with the four weeks before and lists: keywords in positions 8–20 that a small push could move onto page one; pages with many impressions and a low click-through rate; searches where two of your pages compete; and pages gaining or losing clicks.

**Index status** uses Google's URL Inspection service to report, page by page, whether Google has indexed it, when it was last crawled, and which canonical Google chose. Google allows 2,000 checks a day per property.

**IndexNow** on the same tab submits new or changed pages to Bing, Yandex and other participating engines. Google does not use it.

## Monitoring

- Scheduled re-scans (daily, weekly or monthly) with a score history chart per page.
- Alerts when a score drops, when a critical check starts failing, and when the title, description, H1 or canonical changes or the page text shrinks sharply.
- Uptime checks every five minutes. Two failures in a row raise a "down" alert; recovery raises another.
- Alerts appear in the app and can be sent by email (`SMTP_URL` and `ALERT_EMAIL`) or to a webhook (`ALERT_WEBHOOK`).

Monitoring runs only while SiteGrade is running.

## Clients and reports

Create a client on the Clients tab and add their pages. Each client gets a private link (`/share/…`) to a read-only dashboard of their scores, trends and site-wide issues, with your branding. Anyone with the link can open it, so share it with care. For the link to work outside your network, SiteGrade must be hosted online with `PUBLIC_URL` set.

With `SMTP_URL` set, "Email the report now" re-scans the client's pages and sends a summary, with up to three PDF reports attached when Chrome rendering is installed. Choose weekly or monthly to send it automatically.

## Lead form

A small form that visitors fill in with their website and email address to receive an audit. You embed it on your own site with one line of HTML. Leads are listed on the Leads tab, can be exported as CSV, and can be posted to a webhook. Setup is in [DEPLOYMENT.md](DEPLOYMENT.md#adding-the-lead-form-to-your-website).

## Command line

```bash
node scan-cli.js example.com                          # audit one page
node scan-cli.js example.com --keyword "oak tables"   # with a target keyword
node scan-cli.js example.com --local                  # include local-business checks
node scan-cli.js example.com --render                 # render with Chrome first
node scan-cli.js example.com --crawl 200              # crawl up to 200 pages
node scan-cli.js example.com --json > report.json     # machine-readable output
```

The command line reads the same `.env` file as the server.

## The interface

Dark-first with a light mode; the button at the bottom of the sidebar switches. Press `/` on any tab to jump to its search box.

It is built on Basecoat (the shadcn/ui design system for plain HTML) with Lucide icons and the Instrument Sans typeface. The compiled stylesheet is committed as `public/ui.css`, so running the app needs no build step. To change the design:

```bash
# edit ui/ui.src.css, then
npm run build-ui
```

The typeface is loaded from Google Fonts, so each visitor's browser makes a request to Google. To avoid that, remove the two font `<link>` lines from `public/index.html` and `public/share.html`; the interface falls back to the system font.

## Project layout

```
server.js           web server, API, rate limits, admin access
scan-cli.js         command-line audit and crawl
lib/env.js          .env loader
lib/scanner.js      core page checks and scoring
lib/extra.js        keyword, AI, local, readability, images, SSL, email, technology checks
lib/extract.js      HTML parsing
lib/net.js          safe fetching and private-network blocking
lib/crawler.js      site crawl and site-wide issue analysis
lib/crawlstore.js   saved crawls, crawl comparison and scheduled crawls
lib/render.js       optional headless Chrome (screenshots, lab metrics, PDF, axe-core)
lib/lighthouse.js   optional local Lighthouse
lib/monitor.js      scheduled scans, uptime checks, alerts and email
lib/gsc.js          Google Search Console
lib/indexing.js     Google index status and IndexNow
lib/providers.js    autocomplete, SerpApi, Open PageRank, Bing and DataForSEO clients
lib/keywords.js     keyword ideas and difficulty
lib/ranks.js        rank tracking
lib/backlinks.js    Common Crawl link-graph download and lookup
lib/content.js      content gap analysis
lib/aivis.js        AI visibility (Gemini, Perplexity, Ollama)
lib/ai.js           local AI suggestions through Ollama
lib/clients.js      clients, share links and emailed reports
lib/store.js        JSON file storage
public/             the interface, the lead form (widget.html) and embed.js
scripts/            installer for the optional Chrome and Lighthouse packages
ui/                 design-system source (Tailwind + Basecoat), compiled to public/ui.css
test/               automated tests and the fixture site they use
docs/               these guides
```
