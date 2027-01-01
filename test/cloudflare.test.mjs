import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runHandler } from '../lib/node-handler.js';
import ORGS from '../orgs.js';

test('the Worker adapter gives a handler the query, the body and the visitor address', async () => {
  const seen = {};
  const handler = (req, res) => {
    Object.assign(seen, { method: req.method, query: req.query, body: req.body, ip: req.headers['x-forwarded-for'] });
    res.setHeader('cache-control', 'no-store');
    res.status(201).json({ ok: true });
  };
  const res = await runHandler(handler, new Request('https://aisafetyevents.com/api/submit?x=1', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.9' },
    body: JSON.stringify({ title: 'Talk' }),
  }));
  assert.equal(res.status, 201);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await res.json(), { ok: true });
  assert.equal(seen.method, 'POST');
  assert.equal(seen.query.x, '1');
  assert.deepEqual(seen.body, { title: 'Talk' });
  assert.equal(seen.ip, '203.0.113.9');
});

test('Cloudflare short links cover every organization, in small letters and capitals', () => {
  const text = readFileSync(new URL('../public/_redirects', import.meta.url), 'utf8');
  for (const o of ORGS) {
    assert.match(text, new RegExp(`^/${o.slug} /\\?endorsedBy=${o.slug} 302$`, 'm'));
    assert.match(text, new RegExp(`^/${o.slug.toUpperCase()} /\\?endorsedBy=${o.slug.toUpperCase()} 302$`, 'm'));
  }
  assert.match(text, /^\/api\/events \/events\.json 200$/m);
  assert.match(text, /^\/api\/about \/about\.json 200$/m);
});
