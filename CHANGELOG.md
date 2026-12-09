# Changelog

Notable changes to SiteGrade. Versions follow [semantic versioning](https://semver.org).

## 6.1.0 (2026-12-09)

First public release on GitHub.

### Added

- Settings can be kept in a `.env` file. `.env.example` lists every setting.
- Automated tests (`npm test`) and GitHub Actions CI on Node.js 20, 22 and 24.
- `docker-compose.yml`, and `Dockerfile.chrome` for rendering, PDFs and Lighthouse in a container.
- Documentation: setup, API keys, configuration, deployment, features, HTTP API and troubleshooting guides.
- `LOCAL_ADMIN=0` switches off access to the private tabs by network address. The Docker images use it, so they always need `ADMIN_TOKEN`.
- The server shuts down cleanly on `SIGTERM` and explains a port clash.

### Changed

- **Node.js 20 or newer is now required** (was 18.17), because the email dependency needs it.
- **`TRUST_PROXY` is now the number of proxies in front of the app**, and rate limits use the address added by the nearest proxy. Previously they used the first address in `X-Forwarded-For`, which a visitor could fake. `TRUST_PROXY=1` still works for a single proxy; set `2` behind a CDN plus a proxy.
- The user-agent now ends with `SiteGrade/6.1` (was `FreeSEOScanner/1.0`). Update any firewall rule that allowed the old name.
- The package is now named `sitegrade`.
- `npm run setup-render` and `npm run setup-lighthouse` no longer write to `package.json`, so a cloned repository stays clean and `git pull` does not conflict.

## Before 6.1.0

Versions 1 to 6.0 were shared as zip files before the project had a repository, so they are not itemised here. Over those versions the project grew from a single-page audit into the current toolkit: site crawl, comparison, monitoring, PDF reports and the lead form; then keyword research, rank tracking, backlinks, content gap and log analysis; then the Basecoat interface, Search Console insights, index status and fix generators; then AI visibility, clients and emailed reports, bulk audit, local Lighthouse and the accessibility audit.
