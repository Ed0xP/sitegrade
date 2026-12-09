// Network helpers: safe fetching with redirect tracking, SSRF protection and size caps.
import dns from 'node:dns/promises';
import net from 'node:net';
import zlib from 'node:zlib';

export const UA = process.env.SCANNER_UA ||
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 SiteGrade/6.1';

const ALLOW_PRIVATE = process.env.ALLOW_PRIVATE === '1';
const ALLOWED_PORTS = new Set(['', '80', '443', '8080', '8443']);

function ipv4ToInt(ip) {
  return ip.split('.').reduce((a, o) => (a << 8) + Number(o), 0) >>> 0;
}
function inV4(ip, cidr) {
  const [base, bits] = cidr.split('/');
  const mask = bits === '0' ? 0 : (~0 << (32 - Number(bits))) >>> 0;
  return (ipv4ToInt(ip) & mask) === (ipv4ToInt(base) & mask);
}
const PRIVATE_V4 = ['0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16',
  '172.16.0.0/12', '192.0.0.0/24', '192.168.0.0/16', '198.18.0.0/15', '224.0.0.0/3'];

export function isPrivateIp(ip) {
  if (net.isIPv4(ip)) return PRIVATE_V4.some(c => inV4(ip, c));
  const v6 = ip.toLowerCase();
  const mapped = v6.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateIp(mapped[1]);
  return v6 === '::' || v6 === '::1' || /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6) || /^ff/.test(v6);
}

export class ScanError extends Error {}

// Refuse URLs that point at private/internal networks (protects a publicly deployed scanner).
export async function assertPublicUrl(href) {
  const u = new URL(href);
  if (!['http:', 'https:'].includes(u.protocol)) throw new ScanError('Only http and https URLs can be scanned.');
  if (ALLOW_PRIVATE) return;
  if (!ALLOWED_PORTS.has(u.port)) throw new ScanError(`Port ${u.port} is not allowed.`);
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal')) {
    throw new ScanError('Internal addresses cannot be scanned.');
  }
  let ips;
  if (net.isIP(host)) ips = [host];
  else {
    try { ips = (await dns.lookup(host, { all: true })).map(a => a.address); }
    catch { throw new ScanError(`Could not resolve ${host}. Check the domain is spelled correctly.`); }
  }
  if (ips.some(isPrivateIp)) throw new ScanError('Internal addresses cannot be scanned.');
}

async function readCapped(res, maxBytes) {
  if (!res.body) return { buf: Buffer.alloc(0), truncated: false };
  const reader = res.body.getReader();
  const chunks = []; let total = 0; let truncated = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > maxBytes) { truncated = true; try { await reader.cancel(); } catch {} break; }
    chunks.push(value);
  }
  return { buf: Buffer.concat(chunks.map(c => Buffer.from(c))), truncated };
}

/**
 * Fetch a URL following redirects manually so every hop is recorded and re-checked.
 * Returns { url, status, headers, body, bytes, truncated, ttfb, total, hops }.
 */
export async function safeFetch(href, opts = {}) {
  const { method = 'GET', maxRedirects = 10, timeout = 15000, readBody = true, maxBytes = 5_000_000, headers = {} } = opts;
  const hops = [];
  let current = href;
  const t0 = performance.now();
  for (let i = 0; ; i++) {
    await assertPublicUrl(current);
    const hs = performance.now();
    const res = await fetch(current, {
      method,
      redirect: 'manual',
      headers: {
        'user-agent': UA,
        accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'accept-language': 'en-GB,en;q=0.9',
        'accept-encoding': 'gzip, deflate, br',
        ...headers,
      },
      signal: AbortSignal.timeout(timeout),
    });
    const hopMs = Math.round(performance.now() - hs);
    const loc = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && loc) {
      hops.push({ url: current, status: res.status, ms: hopMs });
      try { await res.body?.cancel(); } catch {}
      if (i >= maxRedirects) throw new ScanError('Too many redirects (possible redirect loop).');
      current = new URL(loc, current).href;
      continue;
    }
    let body = null; let truncated = false;
    if (readBody && method !== 'HEAD') ({ buf: body, truncated } = await readCapped(res, maxBytes));
    else { try { await res.body?.cancel(); } catch {} }
    return {
      url: current, status: res.status, headers: res.headers, body,
      bytes: body ? body.length : 0, truncated, ttfb: hopMs,
      total: Math.round(performance.now() - t0), hops,
    };
  }
}

export function decodeBody(buf, contentType = '', href = '') {
  if (!buf) return '';
  if (href.endsWith('.gz') && buf[0] === 0x1f && buf[1] === 0x8b) {
    try { buf = zlib.gunzipSync(buf); } catch {}
  }
  let cs = /charset=["']?([^;"'\s]+)/i.exec(contentType)?.[1];
  if (!cs) cs = /<meta[^>]+charset=["']?([\w-]+)/i.exec(buf.subarray(0, 4096).toString('latin1'))?.[1];
  try { return new TextDecoder((cs || 'utf-8').trim()).decode(buf); }
  catch { return new TextDecoder('utf-8').decode(buf); }
}

// Run a promise, never throw: returns { ok, value } or { ok:false, error }.
export async function settle(p) {
  try { return { ok: true, value: await p }; }
  catch (e) { return { ok: false, error: friendlyError(e) }; }
}

export function friendlyError(e) {
  if (e instanceof ScanError) return e.message;
  const code = e?.cause?.code || e?.code;
  if (e?.name === 'TimeoutError' || e?.name === 'AbortError') return 'The request timed out.';
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return 'The domain could not be found.';
  if (code === 'ECONNREFUSED') return 'The server refused the connection.';
  if (code === 'ECONNRESET') return 'The connection was reset by the server.';
  if (code && /CERT|SSL|TLS/i.test(code)) return `SSL certificate problem (${code}).`;
  return e?.cause?.message || e?.message || 'Request failed.';
}
