// End-to-end: audit and crawl a local fixture site. No outside network is used.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { startSite } from './helpers/site.js';

// These must be set before the project modules load, so the modules are imported inside before().
const dataDir = mkdtempSync(path.join(os.tmpdir(), 'sitegrade-test-'));
process.env.ALLOW_PRIVATE = '1';
process.env.DATA_DIR = dataDir;
process.env.ENV_FILE = path.join(dataDir, 'none.env');

let site, scan, crawl;
before(async () => {
  site = await startSite();
  ({ scan } = await import('../lib/scanner.js'));
  ({ crawl } = await import('../lib/crawler.js'));
});
after(async () => { await site.close(); rmSync(dataDir, { recursive: true, force: true }); });

const check = (report, id) => report.checks.find(c => c.id === id);

test('page audit returns a scored report', async () => {
  const report = await scan(site.url + '/', {});
  assert.equal(typeof report.score, 'number');
  assert.ok(report.score > 0 && report.score <= 100);
  assert.match(report.grade, /^[A-F][+-]?$/);
  assert.equal(report.page.title, 'Handmade Oak Furniture | Ashby Workshop, Yorkshire');
  assert.equal(report.http.status, 200);
  assert.ok(report.categories.length >= 6);
  assert.ok(report.checks.length >= 40, `expected 40+ checks, got ${report.checks.length}`);
  assert.equal(check(report, 'title').status, 'pass');
  assert.equal(check(report, 'https').status, 'fail', 'the fixture is served over plain HTTP');
  assert.notEqual(check(report, 'alt').status, 'pass', 'one image has no alt text');
  assert.notEqual(check(report, 'broken-links').status, 'pass', 'the page links to a missing page');
  assert.ok(report.recommendations.length > 0);
});

test('page audit flags a page with no title or description', async () => {
  const report = await scan(site.url + '/no-title', {});
  assert.equal(check(report, 'title').status, 'fail');
  assert.equal(check(report, 'description').status, 'fail');
  assert.notEqual(check(report, 'lang').status, 'pass');
});

test('target keyword adds the keyword category', async () => {
  const report = await scan(site.url + '/', { keyword: 'oak furniture' });
  assert.ok(report.categories.some(c => c.id === 'keyword' && c.score != null));
  assert.equal(report.options.keyword, 'oak furniture');
});

test('a missing page is reported as an error, not scored', async () => {
  await assert.rejects(() => scan(site.url + '/missing', {}), e => e.name === 'ScanError' || /404|not found/i.test(e.message));
});

test('site crawl finds site-wide problems and obeys robots.txt', async () => {
  const before = site.hits['/private/area'] || 0;   // the page audit above checks link status; the crawler must not
  const result = await crawl(site.url + '/', { maxPages: 30, delayMs: 0 });
  const ids = new Set(result.issues.map(i => i.id));
  assert.ok(result.counts.html >= 5);
  assert.ok(ids.has('broken'), 'broken internal link');
  assert.ok(ids.has('dup-title'), 'two pages share a title');
  assert.ok(ids.has('orphan'), 'a sitemap page has no internal links');
  assert.ok(ids.has('thin'), 'one page has very little text');
  assert.equal(result.sitemap.found, true);
  assert.equal(site.hits['/private/area'] || 0, before, 'the crawler must not fetch a path disallowed in robots.txt');
  assert.ok(result.pages.some(p => p.url.endsWith('/private/area') && p.type === 'blocked'));
  assert.ok(result.pages.some(p => p.url.endsWith('/old-page') && p.type === 'redirect'));
  assert.equal(typeof result.score, 'number');
});
