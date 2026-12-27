import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ACTIONS from '../actions.js';
import { answer, homePage } from '../lib/pages.js';
import { countryName } from '../lib/places.js';
import { look, report } from '../pipeline/check-actions.mjs';

test('every action is complete, listed once and in a country the site knows', () => {
  assert.equal(new Set(ACTIONS.map((a) => a.url)).size, ACTIONS.length);
  for (const a of ACTIONS) {
    assert.ok(new URL(a.url).protocol === 'https:' && a.title && a.by && a.asks, a.url);
    assert.ok(['Call', 'Email', 'Sign'].includes(a.act), a.url);
    if (a.country) assert.equal(countryName(a.country), a.country);
  }
});

test('the page has every action and who runs it, USA first and any country last', () => {
  const { status, body } = answer({ action: '1' }, []);
  assert.equal(status, 200);
  for (const a of ACTIONS) assert.ok(body.includes(`href="${a.url}"`) && body.includes(`<span>${a.by}</span>`), a.url);
  const heads = [...body.matchAll(/<h2>(.*?)<\/h2>/g)].map((m) => m[1]);
  assert.deepEqual([heads[0], heads.at(-1)], ['USA', 'Any country']);
  assert.deepEqual(heads.slice(1, -1), heads.slice(1, -1).sort());
  assert.ok(body.includes('rel="canonical" href="https://aisafetyevents.com/action"'));
  assert.ok(homePage([]).includes('href="/action"'));
  const { rewrites } = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url)));
  assert.ok(rewrites.some((r) => r.source === '/action' && r.destination === '/api/page?action=1'));
});

test('a link counts as gone only when the page is missing, not when it refuses our reader', async () => {
  const at = (status) => look('https://example.org/', async () => ({ ok: status === 200, status }), 0);
  assert.deepEqual((await Promise.all([200, 403, 429, 404, 500].map(at))).map(([s]) => s), ['opens', 'unclear', 'unclear', 'gone', 'gone']);
  assert.equal((await look('https://example.org/', async () => { throw new Error('no such host'); }, 0))[0], 'gone');
  let tries = 0;
  assert.equal((await look('https://example.org/', async () => ({ ok: ++tries > 1, status: 502 }), 0))[0], 'opens');
});

test('the issue names what is gone, and closes when all is well', async () => {
  const done = [];
  const github = { findIssue: async () => ({ number: 1 }), saveIssue: async (i, x) => done.push(x.body), closeIssue: async () => done.push('closed') };
  await report([[ACTIONS[0], ['gone', 'HTTP 404']], [ACTIONS[1], ['unclear', 'HTTP 403']]], github);
  await report([[ACTIONS[0], ['opens', 'HTTP 200']]], github);
  assert.ok(done[0].includes(ACTIONS[0].url) && !done[0].includes(ACTIONS[1].url));
  assert.equal(done[1], 'closed');
});
