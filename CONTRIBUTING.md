# Contributing

Thanks for wanting to improve SiteGrade. Bug reports, new checks, fixes and documentation are all welcome.

## Reporting a bug

Open an issue using the bug template. The most useful reports include the page you audited (if you can share it), what you expected, what happened, and anything printed in the terminal. Never include API keys, your admin token, or the contents of `.env` or `data/`.

Security problems go through private reporting instead. See [SECURITY.md](SECURITY.md).

## Getting set up

```bash
git clone https://github.com/Ed0xP/sitegrade.git
cd sitegrade
npm install
npm test
npm start
```

There is no build step. Edit a file, restart the server, reload the browser.

To audit pages served from your own machine while developing, start with `ALLOW_PRIVATE=1 npm start`.

## How the code is organised

- `server.js` is the web server and every API route.
- `lib/` holds one module per feature. [docs/FEATURES.md](docs/FEATURES.md#project-layout) lists them.
- `public/` is the interface: plain HTML and JavaScript, no framework.
- `ui/` is the stylesheet source. `public/ui.css` is its compiled output and is committed.
- `test/` holds the tests and the small fixture website they audit.

## Ground rules

- **Keep it dependency-light.** The app runs on three runtime dependencies. Please discuss in an issue before adding another.
- **Keep it free to run.** New features should work without a paid service. Paid sources are welcome as optional extras that are off by default.
- **All outbound requests go through `safeFetch` or `assertPublicUrl`** in `lib/net.js`, so the private-network block cannot be bypassed.
- **Escape everything shown in the interface** with the existing `esc()` helper. Audited pages are hostile input.
- **Routes that read or change stored data call `needAdmin(req)`**, and routes that change anything call `sameOrigin(req)`.
- **New settings** are read from `process.env`, added to `.env.example`, and documented in `docs/CONFIGURATION.md`.
- **Write messages for people who are not developers.** Say what went wrong and what to do about it.

## Adding an audit check

Checks live in `runChecks` in `lib/scanner.js` and `extraChecks` in `lib/extra.js`. Each one is a call like:

```js
add('onpage', 'my-check', 'Readable title', weight, status, value, detail, fix);
```

- The first argument is the category id.
- `status` is one of the pass, warn, fail or info constants defined at the top of the file.
- `detail` explains why it matters; `fix` says what to do.
- A weight of 0, or an info status, shows the check without affecting the score.

Add a case to the fixture site in `test/helpers/site.js` and an assertion in `test/scan.test.js`.

## Tests

```bash
npm test
```

The tests need no internet access. They start a small local website, audit and crawl it, then start the real server and exercise its API and access rules. Please add a test with any fix or feature that can be tested this way. CI runs the suite on Node.js 20, 22 and 24.

Connections to outside services cannot be tested in CI. If you change one, say in the pull request how you checked it against the live service.

## Changing the design

```bash
# edit ui/ui.src.css, then
npm run build-ui
```

Commit both `ui/ui.src.css` and the regenerated `public/ui.css`. Check your change in dark and light mode and at phone width.

## Pull requests

- One topic per pull request.
- Describe what changed and how you tested it.
- Update the docs and `CHANGELOG.md` when behaviour changes.

By contributing you agree that your work is released under the [MIT License](LICENSE).
