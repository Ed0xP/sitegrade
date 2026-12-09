// Pure-function tests: no network, no files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gradeFor, normalizeUrl, parseRobots, robotsAllows } from '../lib/scanner.js';
import { isPrivateIp } from '../lib/net.js';
import { extract, tokenize } from '../lib/extract.js';
import { siteOf, readability } from '../lib/extra.js';
import { canonUrl } from '../lib/crawler.js';
import { intentOf } from '../lib/keywords.js';
import { parseEnv } from '../lib/env.js';

test('gradeFor maps scores to letter grades', () => {
  assert.equal(gradeFor(100), 'A+');
  assert.equal(gradeFor(95), 'A+');
  assert.equal(gradeFor(94), 'A');
  assert.equal(gradeFor(72), 'B-');
  assert.equal(gradeFor(40), 'D-');
  assert.equal(gradeFor(39), 'F');
  assert.equal(gradeFor(0), 'F');
});

test('normalizeUrl adds https and rejects bad input', () => {
  assert.equal(new URL(normalizeUrl('example.com')).protocol, 'https:');
  assert.equal(new URL(normalizeUrl('  http://example.com/a  ')).pathname, '/a');
  assert.throws(() => normalizeUrl(''), /Enter a website address/);
  assert.throws(() => normalizeUrl('ftp://example.com'), /Only http and https/);
  assert.throws(() => normalizeUrl('file:///etc/passwd'));
});

test('isPrivateIp blocks loopback, private and link-local ranges', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.1.10', '172.16.0.1', '172.31.255.255', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', '::ffff:127.0.0.1', 'fd00::1', 'fe80::1']) {
    assert.equal(isPrivateIp(ip), true, ip + ' should be private');
  }
  for (const ip of ['8.8.8.8', '1.1.1.1', '172.32.0.1', '93.184.216.34', '2606:4700:4700::1111']) {
    assert.equal(isPrivateIp(ip), false, ip + ' should be public');
  }
});

test('robots.txt rules are parsed and matched per crawler', () => {
  const robots = parseRobots([
    'User-agent: *',
    'Disallow: /private/',
    'Allow: /private/open',
    '',
    'User-agent: GPTBot',
    'Disallow: /',
    '',
    'Sitemap: https://example.com/sitemap.xml',
  ].join('\n'));
  assert.deepEqual(robots.sitemaps, ['https://example.com/sitemap.xml']);
  assert.equal(robotsAllows(robots, '/').allowed, true);
  assert.equal(robotsAllows(robots, '/private/x').allowed, false);
  assert.equal(robotsAllows(robots, '/private/open').allowed, true, 'the longer Allow rule wins');
  assert.equal(robotsAllows(robots, '/', 'gptbot').allowed, false);
  assert.equal(robotsAllows(parseRobots(''), '/anything').allowed, true);
});

test('extract reads the facts an audit needs from HTML', () => {
  const page = extract(`<!DOCTYPE html><html lang="en"><head><title>Oak tables</title>
    <meta name="description" content="Handmade oak tables."><link rel="canonical" href="/tables">
    <script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Table"}</script></head>
    <body><h1>Oak tables</h1><h2>Sizes</h2><p>Solid oak dining tables made to order.</p>
    <a href="/about">About</a><a href="https://other.example/">Other</a><img src="a.jpg"><img src="b.jpg" alt="A table"></body></html>`, 'https://example.com/');
  assert.equal(page.title, 'Oak tables');
  assert.equal(page.description, 'Handmade oak tables.');
  assert.equal(page.lang, 'en');
  assert.equal(page.canonical, 'https://example.com/tables');
  assert.ok(page.schemaTypes.includes('Product'));
  assert.equal(page.images.length, 2);
  assert.equal(page.links.filter(l => l.internal).length, 1);
  assert.equal(page.links.filter(l => !l.internal).length, 1);
  assert.ok(page.wordCount > 5);
});

test('tokenize lowercases and splits words, keeping accents and hyphens', () => {
  assert.deepEqual(tokenize('The Oak-Framed café, 2024!'), ['the', 'oak-framed', 'café', '2024']);
  assert.deepEqual(tokenize(''), []);
});

test('siteOf reduces a hostname to its registrable site', () => {
  assert.equal(siteOf('www.example.com'), 'example.com');
  assert.equal(siteOf('shop.example.co.uk'), 'example.co.uk');
  assert.equal(siteOf('example.com'), 'example.com');
  assert.equal(siteOf('127.0.0.1'), '127.0.0.1');
});

test('readability needs enough text and scores simple prose as easy', () => {
  assert.equal(readability('Too short to judge.'), null);
  const easy = readability(Array.from({ length: 40 }, () => 'The cat sat on the mat. It was a warm day.').join(' '));
  const hard = readability(Array.from({ length: 20 }, () => 'Organisational interoperability considerations necessitate comprehensive infrastructural rationalisation notwithstanding departmental prioritisation.').join(' '));
  assert.ok(easy && hard);
  assert.ok(easy.score > hard.score, 'simple sentences should score as easier to read');
});

test('canonUrl strips fragments and tracking parameters', () => {
  assert.equal(canonUrl('https://example.com/a#top'), 'https://example.com/a');
  assert.equal(canonUrl('https://example.com/a?utm_source=x&id=2'), 'https://example.com/a?id=2');
  assert.equal(canonUrl('mailto:hi@example.com'), null);
  assert.equal(canonUrl('not a url'), null);
});

test('intentOf classifies search intent', () => {
  assert.equal(intentOf('buy oak table'), 'Transactional');
  assert.equal(intentOf('best oak tables'), 'Commercial');
  assert.equal(intentOf('how to oil an oak table'), 'Informational');
  assert.equal(intentOf('oak table'), 'General');
});

test('parseEnv reads .env syntax', () => {
  const env = parseEnv([
    '# a comment',
    'PORT=4000',
    'export ADMIN_TOKEN="long secret # not a comment"',
    "SMTP_URL='smtps://user:p@ss@mail.example.com'",
    'RATE_LIMIT=30   # scans per 10 minutes',
    'EMPTY=',
    'not a setting',
  ].join('\r\n'));
  assert.deepEqual(env, {
    PORT: '4000',
    ADMIN_TOKEN: 'long secret # not a comment',
    SMTP_URL: 'smtps://user:p@ss@mail.example.com',
    RATE_LIMIT: '30',
    EMPTY: '',
  });
});
