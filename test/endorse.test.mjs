import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import list from '../endorsements.js';
import { index, endorsedBy } from '../lib/endorse.js';

test('endorsements.js is a map of organization name to event ids', () => {
  assert.equal(typeof list, 'object');
  for (const [org, ids] of Object.entries(list)) {
    assert.ok(org.trim(), 'empty organization name');
    assert.ok(Array.isArray(ids), `${org}: expected a list of event ids`);
    for (const id of ids) assert.match(id, /^\d{4}-\d{2}-\d{2}-[a-z0-9-]+$/, `${org}: "${id}" is not an event id`);
  }
});

test('an event lists every org that endorses it, once each', () => {
  const byId = index({ STAIR: ['2027-02-13-treaty-march', '2027-02-13-treaty-march'], PauseAI: ['2027-02-13-treaty-march', '2027-03-01-other'] });
  assert.deepEqual(endorsedBy('2027-02-13-treaty-march', byId), ['STAIR', 'PauseAI']);
  assert.deepEqual(endorsedBy('2027-03-01-other', byId), ['PauseAI']);
  assert.deepEqual(endorsedBy('2027-01-01-nobody', byId), []);
});

test('malformed entries are ignored instead of breaking the calendar', () => {
  const byId = index({ STAIR: 'not-a-list', ' ': ['2027-01-01-x'], PauseAI: [null, 7, '', '2027-01-01-x'] });
  assert.deepEqual(endorsedBy('2027-01-01-x', byId), ['PauseAI']);
  assert.equal(index(null).size, 0);
});

test('the short-link rewrite matches /stair but not the API, files or the home page', async () => {
  const cfg = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
  const m = cfg.rewrites[0].source.match(/^\/:org\((.+)\)$/);
  assert.ok(m);
  const re = new RegExp('^/' + m[1] + '/?$');
  for (const yes of ['/stair', '/STAIR', '/stop-ai', '/stair/']) assert.ok(re.test(yes), yes);
  for (const no of ['/', '/api/events', '/index.html', '/favicon.ico', '/a/b']) assert.equal(re.test(no), false, no);
  assert.equal(cfg.rewrites[0].destination, '/index.html');
});
