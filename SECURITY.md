# Security

SiteGrade fetches web pages that people ask it to fetch, stores API keys, and can collect email addresses. This page explains how it protects itself, what is left to you, and how to report a problem.

## Reporting a vulnerability

Please do not open a public issue for a security problem.

Use GitHub's private reporting instead: on the repository page open **Security → Report a vulnerability**. Include what you found, how to reproduce it, and which version you tested. You should get a reply within a week.

Only the latest release is supported with security fixes.

## Your checklist for a public install

- [ ] `ADMIN_TOKEN` is set to at least 32 random characters.
- [ ] SiteGrade is served over HTTPS, through a reverse proxy or hosting platform.
- [ ] `ALLOW_PRIVATE` is not set.
- [ ] `TRUST_PROXY` matches the number of proxies in front of the app.
- [ ] `.env` and the data folder are readable only by the account running SiteGrade (`chmod 600 .env`).
- [ ] `EMBED_ORIGINS` names your own website if you use the lead form.
- [ ] The data folder is backed up, and the backups are private.

## What SiteGrade does to protect itself

**Fetching only public addresses.** Before every request, including each redirect hop and every request made by a page rendered in Chrome, SiteGrade resolves the host name and refuses loopback, private, link-local, carrier-grade NAT and multicast addresses, `localhost`, and names ending in `.localhost` or `.internal`. Only ports 80, 443, 8080 and 8443 are allowed. Responses are size-capped and time-limited. `ALLOW_PRIVATE=1` switches all of this off.

**Private tabs.** Routes that read or change stored data need the admin token, compared in constant time. Without a token, access is granted only to requests from the local machine or local network that arrive directly (no forwarding headers) and are addressed by `localhost` or an IP address. The Docker images disable this address-based access entirely.

**Cross-site request protection.** State-changing requests must be JSON and must come from the same origin as the app.

**Output escaping.** Everything taken from an audited page is escaped before it is shown. Audited pages are hostile input by assumption.

**Static files.** Only named file types inside `public/` are served. `.env`, `data/` and the source code are not reachable over HTTP. An automated test checks this.

**Rate limits.** Audits, crawls and lead submissions are limited per visitor address, and the number of audits running at once is capped.

**Spreadsheet exports.** Cells that start with `=`, `+`, `-` or `@` are neutralised so a hostile page title cannot run as a formula.

**Response headers.** `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN` (the lead form uses a `frame-ancestors` policy from `EMBED_ORIGINS` instead) and a strict `Referrer-Policy`.

## Known limits

Be aware of these when deciding how to deploy.

- **DNS rebinding.** The address check and the actual request each resolve the host name. A purpose-built DNS server could answer differently the second time. If SiteGrade runs somewhere with sensitive internal services (for example a cloud network with a metadata endpoint), also block outbound traffic to private ranges at the firewall.
- **No built-in HTTPS or login system.** There is one shared admin token, sent as a header. Use HTTPS, and rotate the token if someone who knew it leaves.
- **Local network trust.** With no token set, anyone on your local network who can reach the port can use the private tabs. Set `ADMIN_TOKEN`, or `HOST=127.0.0.1`, on shared networks.
- **Secrets are stored as plain text.** API keys saved in the Settings tab are written to `data/keys.json`. The Search Console key is a JSON file. Protect the data folder with file permissions and disk encryption as you would any credentials.
- **Share links are bearer links.** A client dashboard link works for anyone who has it. Delete the client to revoke it.
- **Chrome rendering runs untrusted pages.** Keep Chrome up to date by re-running `npm run setup-render` now and then. `CHROME_NO_SANDBOX=1` (set in `Dockerfile.chrome`, and applied automatically when running as root) removes Chrome's own sandbox, leaving the container or virtual machine as the only barrier. Do not run it that way on a machine that holds anything sensitive.
- **Local Lighthouse** checks only the address you give it, not the requests the page then makes. It is an admin-only feature; use it on sites you trust.
- **The public audit page can be used to make requests to third-party sites.** Rate limits bound this. If you do not need public access, put the whole site behind your proxy's authentication or a VPN.
- **Google Fonts.** The interface loads its typeface from Google, which tells Google the visitor's IP address. [FEATURES.md](docs/FEATURES.md#the-interface) explains how to remove it.

## Personal data

The lead form stores each lead's email address, optional name, website, score, the consent wording they agreed to, and the time, in `data/leads.jsonl`. You are the data controller for this. Publish a privacy policy, honour deletion requests (each lead has a Delete button), and keep the file private.

SiteGrade has no analytics and sends no usage data anywhere. It contacts outside services only to do what you ask: the sites you audit, and the data sources you have configured.

## Scanning other people's sites

Auditing a page makes a few dozen requests to that site; a crawl makes many more, at about four pages a second. The crawler obeys robots.txt. The single-page audit also checks the status of the links on the page. Crawl sites you own or have permission to test, and expect some sites to block automated requests.
