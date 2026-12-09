// A small website with deliberate SEO problems, served on a random local port for the tests.
import http from 'node:http';

const para = n => Array.from({ length: n }, () => 'We build each oak table by hand in our Yorkshire workshop. Every piece is made to order from English timber. Our team has thirty years of experience making furniture that lasts.').join(' ');

function page({ title, desc, h1, body = '', head = '', lang = 'en' }) {
  return `<!DOCTYPE html><html${lang ? ` lang="${lang}"` : ''}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
${title ? `<title>${title}</title>` : ''}${desc ? `<meta name="description" content="${desc}">` : ''}${head}</head><body>
<nav><a href="/">Home</a> <a href="/about">About</a> <a href="/services">Services</a> <a href="/blog">Blog</a></nav>
${h1 ? `<h1>${h1}</h1>` : ''}${body}</body></html>`;
}

const routes = base => ({
  '/': page({
    title: 'Handmade Oak Furniture | Ashby Workshop, Yorkshire',
    desc: 'Handmade oak furniture built to order in our Yorkshire workshop. Tables, chairs and dressers made from sustainably sourced English oak.',
    h1: 'Handmade oak furniture',
    head: `<link rel="canonical" href="${base}/"><meta property="og:title" content="Ashby Workshop">`,
    body: `<h2>Why choose oak furniture?</h2><p>${para(5)}</p><img src="/img/table.jpg" alt="Oak dining table" width="800" height="600"><img src="/img/chair.jpg">
<a href="/missing">Broken link</a> <a href="/old-page">Old page</a> <a href="/private/area">Private</a>`,
  }),
  '/about': page({ title: 'Ashby Workshop', desc: 'About us.', h1: 'About', body: '<p>Short page.</p>' }),
  '/services': page({ title: 'Ashby Workshop', desc: 'About us.', h1: 'Services', body: `<p>${para(6)} These are our services.</p>` }),
  '/blog': page({ title: 'Oak furniture blog and workshop news', desc: 'News and guides from the Ashby Workshop team on caring for oak furniture and choosing timber.', h1: 'Blog', body: `<p>${para(4)} Read the blog.</p>` }),
  '/orphan': page({ title: 'Orphan page nobody links to at all', desc: 'A page that appears in the sitemap but has no internal links pointing to it from anywhere.', h1: 'Orphan', body: `<p>${para(4)} An orphan.</p>` }),
  '/no-title': page({ h1: 'Untitled', body: `<p>${para(2)}</p>`, lang: '' }),
});

/** Starts the site. Resolves to { url, close(), hits } where hits counts requests per path. */
export function startSite() {
  return new Promise(resolve => {
    const hits = {};
    const server = http.createServer((req, res) => {
      const base = `http://127.0.0.1:${server.address().port}`;
      const p = new URL(req.url, base).pathname;
      hits[p] = (hits[p] || 0) + 1;
      const send = (status, type, body, headers = {}) => { res.writeHead(status, { 'content-type': type, ...headers }); res.end(req.method === 'HEAD' ? undefined : body); };
      if (p === '/robots.txt') return send(200, 'text/plain', `User-agent: *\nDisallow: /private/\n\nSitemap: ${base}/sitemap.xml\n`);
      if (p === '/sitemap.xml') return send(200, 'application/xml', `<?xml version="1.0"?><urlset>${['/', '/about', '/services', '/blog', '/orphan'].map(x => `<url><loc>${base}${x}</loc></url>`).join('')}</urlset>`);
      if (p === '/old-page') return send(301, 'text/plain', '', { location: '/services' });
      if (p.startsWith('/img/')) return send(200, 'image/jpeg', Buffer.alloc(2000));
      if (p === '/favicon.ico') return send(200, 'image/x-icon', Buffer.alloc(100));
      const html = routes(base)[p];
      if (html) return send(200, 'text/html; charset=utf-8', html);
      send(404, 'text/html', '<html><title>Not found</title><body>404</body></html>');
    });
    server.listen(0, '127.0.0.1', () => resolve({
      url: `http://127.0.0.1:${server.address().port}`,
      hits,
      close: () => new Promise(r => { server.closeAllConnections?.(); server.close(r); }),
    }));
  });
}

/** Finds a free local port. */
export function freePort() {
  return new Promise(resolve => {
    const s = http.createServer();
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}
