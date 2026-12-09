// Starts the real server as a child process and checks the HTTP API, admin access and the private-network block.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, rmSync } from 'node:fs';
import { startSite, freePort } from './helpers/site.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const started = [];

// Start from the real environment (Windows needs some of it), minus any SiteGrade settings in your shell.
const cleanEnv = { ...process.env };
for (const k of ['ADMIN_TOKEN', 'ALLOW_PRIVATE', 'LOCAL_ADMIN', 'TRUST_PROXY', 'RATE_LIMIT', 'CACHE_MINUTES', 'MAX_CONCURRENT', 'CORS_ORIGIN', 'EMBED_ORIGINS', 'SCANNER_UA']) delete cleanEnv[k];

async function startServer(env) {
  const port = await freePort();
  const dataDir = mkdtempSync(path.join(os.tmpdir(), 'sitegrade-server-'));
  const child = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: { ...cleanEnv, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dataDir, ENV_FILE: path.join(dataDir, 'none.env'), ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', d => { log += d; });
  child.stderr.on('data', d => { log += d; });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(base + '/health')).ok) break; } catch { /* not up yet */ }
    if (child.exitCode != null) throw new Error('Server exited early:\n' + log);
    await new Promise(r => setTimeout(r, 100));
    if (i === 99) throw new Error('Server did not start:\n' + log);
  }
  const entry = { base, stop: () => new Promise(r => { child.once('exit', () => { rmSync(dataDir, { recursive: true, force: true }); r(); }); child.kill('SIGTERM'); }) };
  started.push(entry);
  return entry;
}

let site, local, locked, container, proxied;
before(async () => {
  site = await startSite();
  local = await startServer({ ALLOW_PRIVATE: '1' });            // how you run it on your own computer
  locked = await startServer({ ADMIN_TOKEN: 'test-token-123' }); // how you run it online
  container = await startServer({ LOCAL_ADMIN: '0' });           // the Docker images, before a token is set
  proxied = await startServer({ TRUST_PROXY: '1', RATE_LIMIT: '2', ADMIN_TOKEN: 'test-token-123' }); // behind one reverse proxy
});
after(async () => { await Promise.all(started.map(s => s.stop())); await site.close(); });

const json = async (url, init) => { const r = await fetch(url, init); return { status: r.status, headers: r.headers, body: await r.json() }; };

test('health check and interface are served', async () => {
  assert.deepEqual((await json(local.base + '/health')).body, { ok: true });
  const home = await fetch(local.base + '/');
  assert.equal(home.status, 200);
  assert.match(home.headers.get('content-type'), /text\/html/);
  assert.match(await home.text(), /SiteGrade/);
  assert.equal((await fetch(local.base + '/ui.css')).status, 200);
  assert.equal((await fetch(local.base + '/app.js')).status, 200);
});

test('files outside the public folder are not served', async () => {
  for (const p of ['/package.json', '/server.js', '/.env', '/lib/net.js', '/data/keys.json', '/..%2fpackage.json']) {
    assert.equal((await fetch(local.base + p)).status, 404, p);
  }
});

test('GET /api/scan audits a page', async () => {
  const r = await json(`${local.base}/api/scan?url=${encodeURIComponent(site.url + '/')}`);
  assert.equal(r.status, 200);
  assert.equal(typeof r.body.score, 'number');
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
});

test('bad input gets a clear error', async () => {
  const r = await json(`${local.base}/api/scan?url=`);
  assert.ok(r.status >= 400 && r.status < 500);
  assert.equal(typeof r.body.error, 'string');
});

test('private addresses are refused unless ALLOW_PRIVATE is set', async () => {
  const total = () => Object.values(site.hits).reduce((a, b) => a + b, 0);
  const before = total();
  for (const target of [site.url + '/', 'http://localhost/', 'http://169.254.169.254/latest/meta-data/', 'http://10.0.0.1/', 'http://[::1]/']) {
    const r = await json(`${locked.base}/api/scan?url=${encodeURIComponent(target)}`);
    assert.equal(r.status, 422, target);
    assert.equal(typeof r.body.error, 'string');
  }
  assert.equal(total(), before, 'the locked server must never contact the fixture site');
});

test('admin pages need the token when ADMIN_TOKEN is set', async () => {
  const cfg = await json(locked.base + '/api/config');
  assert.equal(cfg.body.admin, false);
  assert.equal(cfg.body.tokenRequired, true);
  for (const p of ['/api/leads', '/api/monitors', '/api/sources', '/api/clients']) {
    assert.equal((await fetch(locked.base + p)).status, 401, p);
    assert.equal((await fetch(locked.base + p, { headers: { 'x-admin-token': 'wrong' } })).status, 401, p + ' with a wrong token');
  }
  const ok = await json(locked.base + '/api/leads', { headers: { 'x-admin-token': 'test-token-123' } });
  assert.equal(ok.status, 200);
});

test('without a token, admin pages open only from this machine', async () => {
  const cfg = await json(local.base + '/api/config');
  assert.equal(cfg.body.admin, true);
  const proxied = await json(local.base + '/api/config', { headers: { 'x-forwarded-for': '203.0.113.9' } });
  assert.equal(proxied.body.admin, false, 'a request that came through a proxy is never treated as local');
});

test('LOCAL_ADMIN=0 switches off access by network address', async () => {
  const cfg = await json(container.base + '/api/config');
  assert.equal(cfg.body.admin, false);
  assert.equal((await fetch(container.base + '/api/leads')).status, 401);
  assert.equal((await json(container.base + '/health')).body.ok, true);
});

test('behind a proxy, rate limits use the address the proxy added, not one the visitor sent', async () => {
  const scan = xff => fetch(`${proxied.base}/api/scan?url=${encodeURIComponent('http://10.0.0.1/')}`, { headers: { 'x-forwarded-for': xff } });
  // The visitor fakes a new address each time; the proxy appends the real one (198.51.100.7).
  assert.equal((await scan('1.1.1.1, 198.51.100.7')).status, 422);
  assert.equal((await scan('2.2.2.2, 198.51.100.7')).status, 422);
  assert.equal((await scan('3.3.3.3, 198.51.100.7')).status, 429, 'the third request from the same real address is limited');
  assert.equal((await scan('3.3.3.3, 198.51.100.8')).status, 422, 'a different real address has its own allowance');
});

test('cross-site and non-JSON posts are rejected', async () => {
  const cross = await fetch(local.base + '/api/settings', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.example' }, body: '{}' });
  assert.equal(cross.status, 403);
  const form = await fetch(local.base + '/api/settings', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'a=1' });
  assert.equal(form.status, 415);
});

test('unknown routes return 404', async () => {
  assert.equal((await fetch(local.base + '/api/nope')).status, 404);
});
