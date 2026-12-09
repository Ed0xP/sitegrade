# HTTP API

The interface talks to the same API you can call from scripts. All responses are JSON unless noted.

- Base address: wherever SiteGrade runs, for example `http://localhost:3000`.
- Errors return a 4xx or 5xx status and `{ "error": "a readable message" }`.
- `POST` and `DELETE` requests must send `Content-Type: application/json`.
- Private routes need the header `x-admin-token: <your ADMIN_TOKEN>`. When no token is configured they work from the local machine only (see [access control](CONFIGURATION.md#access-control)).
- Public routes are rate limited per visitor address (`RATE_LIMIT`, default 30 audits per 10 minutes). Over the limit you get status 429.

This API is not versioned. Routes can change between releases; check [CHANGELOG.md](../CHANGELOG.md).

## Public routes

### Audit a page

```
GET /api/scan?url=<address>
```

| Parameter | Meaning |
|---|---|
| `url` | Page to audit. `https://` is added if missing. Required. |
| `keyword` | Target keyword. Adds the Target keyword category. |
| `local=1` | Force the local-business checks. |
| `render=1` | Render with Chrome first, if Chrome rendering is installed. |
| `fresh=1` | Ignore the cached result. |

```bash
curl "http://localhost:3000/api/scan?url=example.com&keyword=oak%20tables"
```

Response, shortened:

```json
{
  "url": "https://example.com/",
  "finalUrl": "https://example.com/",
  "scannedAt": "2026-12-09T10:00:00.000Z",
  "score": 74,
  "grade": "B-",
  "categories": [
    { "id": "onpage", "label": "On-page SEO", "weight": 30, "score": 81, "grade": "B+", "pass": 11, "warn": 3, "fail": 1 }
  ],
  "checks": [
    { "cat": "onpage", "id": "title", "title": "Title tag", "status": "pass", "weight": 8, "value": "…", "detail": "…", "fix": "…" }
  ],
  "recommendations": [],
  "page": { "title": "…", "description": "…", "wordCount": 412 },
  "http": { "status": 200, "ttfb": 180 }
}
```

`status` on a check is `pass`, `warn`, `fail` or `info`. A page that cannot be audited (not found, blocked, not HTML, a private address) returns status 422 with the reason.

### Core Web Vitals

```
GET /api/pagespeed?url=<address>&strategy=mobile|desktop
```

Runs Google PageSpeed Insights. Returns lab scores, real-user field data when Google has it, and the top opportunities.

### PDF report

```
GET /api/report.pdf?url=<address>[&keyword=…][&local=1][&render=1]
```

Returns a PDF file. Needs Chrome rendering; otherwise status 501.

```bash
curl -o report.pdf "http://localhost:3000/api/report.pdf?url=example.com"
```

### Crawl a site

Crawls run in the background. Start one, then poll for progress.

```bash
# Start
curl -X POST http://localhost:3000/api/crawl \
  -H "Content-Type: application/json" \
  -d '{"url": "example.com", "max": 100}'
# → { "id": "k3j2h1…", "max": 100 }

# Poll until status is "done" or "error"
curl "http://localhost:3000/api/crawl?id=k3j2h1…"
# → { "status": "running", "progress": { "crawled": 37, "queued": 12, "max": 100 }, "result": null }

# Cancel
curl -X POST http://localhost:3000/api/crawl/cancel \
  -H "Content-Type: application/json" -d '{"id": "k3j2h1…"}'
```

| Body field | Meaning |
|---|---|
| `url` | Where to start. Required. |
| `max` | Page limit. Capped at `PUBLIC_CRAWL_PAGES` (50) for anonymous callers and `MAX_CRAWL_PAGES` (500) with the admin token. |
| `render` | `true` to render each page with Chrome. Admin only. |

The finished `result` contains `score`, `grade`, `totals`, `counts`, `issues` (each with an `id`, `severity`, `title`, `fix` and the affected `rows`), `pages`, `linkSuggestions` and the comparison with the previous crawl. Two crawls can run at once. Results are kept in memory for an hour.

### Audit a list of pages

```bash
curl -X POST http://localhost:3000/api/bulk \
  -H "Content-Type: application/json" \
  -d '{"urls": ["example.com", "example.com/about"], "keyword": ""}'
# → { "id": "…", "of": 2 }

curl "http://localhost:3000/api/bulk?id=…"
# → { "status": "done", "done": 2, "of": 2, "rows": [ { "url": "…", "score": 74, "grade": "B-", "fails": 6 } ] }
```

Up to 20 addresses anonymously, 200 with the admin token. One bulk audit runs at a time. `POST /api/bulk/cancel` with `{"id": "…"}` stops it.

### Content gap

```
POST /api/content      { "url": "…", "keyword": "…", "competitors": ["…", "…"] }
```

Compares a page with competitor pages. With the admin token and a SerpApi key, competitors can be left empty and are found from Google's results for `keyword`.

### Other public routes

| Route | Purpose |
|---|---|
| `GET /health` | Returns `{ "ok": true }`. Use it for uptime checks and container health checks. |
| `GET /api/config` | What this install has switched on (rendering, Search Console, email and so on), and whether the caller is an admin. |
| `POST /api/lead` | Used by the lead form: `{ "email", "url", "name", "consent": true }`. |
| `GET /api/share?token=…` | Data for a client's shared dashboard. |

## Private routes

Send `x-admin-token` with each of these.

```bash
curl -H "x-admin-token: $ADMIN_TOKEN" http://localhost:3000/api/history
```

| Area | Routes |
|---|---|
| History | `GET /api/history` (sites), `GET /api/history?url=…` (one page's scores over time) |
| Monitoring | `GET /api/monitors`, `POST /api/monitors`, `POST /api/monitors/run`, `DELETE /api/monitors?id=…` |
| Scheduled crawls | `GET /api/crawl/last?site=…`, `POST /api/crawl/schedule`, `DELETE /api/crawl/schedule?id=…` |
| Leads | `GET /api/leads`, `GET /api/leads.csv`, `DELETE /api/leads?id=…` |
| Settings and keys | `POST /api/settings`, `GET /api/sources`, `POST /api/sources` |
| Search Console | `GET /api/gsc?url=…`, `GET /api/insights?site=…` |
| Index status | `POST /api/index/inspect`, `GET /api/index/inspect`, `GET /api/indexnow?site=…`, `POST /api/indexnow` |
| Keywords | `GET /api/keywords?seed=…`, `GET /api/keywords/difficulty?keyword=…`, `POST /api/keywords/volumes` |
| Rankings | `GET /api/rank`, `POST /api/rank`, `POST /api/rank/check`, `DELETE /api/rank?id=…` |
| Backlinks | `GET /api/backlinks/authority?domains=…`, `GET /api/backlinks/graph`, `POST /api/backlinks/download`, `POST /api/backlinks/lookup` |
| AI visibility | `GET /api/aivis`, `POST /api/aivis`, `POST /api/aivis/run`, `DELETE /api/aivis?id=…` |
| Clients | `GET /api/clients`, `POST /api/clients`, `POST /api/clients/report`, `DELETE /api/clients?id=…` |
| Local tools | `GET /api/lighthouse?url=…&strategy=…`, `POST /api/ai/meta` |

These routes exist to serve the interface, and their request bodies follow what its forms send. The quickest way to see an exact request is to perform the action in the app with your browser's developer tools open on the Network tab. The handlers are all in `server.js`.

## Calling the API from another website

Browsers block cross-site calls by default. To let one other site call the public routes from the browser, set `CORS_ORIGIN=https://www.your-site.com`. Server-to-server calls (curl, scripts, back ends) are not affected.

## Using the scanner as a library

The audit and crawl functions can be imported directly in Node.js:

```js
import './lib/env.js';
import { scan } from './lib/scanner.js';
import { crawl } from './lib/crawler.js';

const report = await scan('example.com', { keyword: 'oak tables' });
console.log(report.score, report.grade);

const site = await crawl('example.com', { maxPages: 100 }, {
  progress: p => console.log(p.crawled, 'pages'),
});
console.log(site.issues.map(i => `${i.severity}: ${i.title} (${i.count})`));
```
