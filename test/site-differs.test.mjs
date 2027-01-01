import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { difference } from '../scripts/site-differs.mjs';

const NOW = Date.parse('2027-01-01T12:00:00Z');
const live = { events: '{"events":[{"id":"a"}]}', about: '{"a":"A talk."}', api: '{"sourcesReadAt":"2027-01-01T11:30:00Z"}' };

test('the site is deployed when visitors would see a difference, and not after a quiet read', () => {
  assert.equal(difference({ events: live.events, about: live.about }, live, NOW), '');
  assert.match(difference({ events: '{"events":[{"id":"a"},{"id":"b"}]}', about: live.about }, live, NOW), /events/);
  assert.match(difference({ events: live.events, about: '{}' }, live, NOW), /about/);
  assert.match(difference(live, { ...live, api: '{"sourcesReadAt":"2027-01-01T08:30:00Z"}' }, NOW), /old reading time/);
});

test('a live site that does not answer, or says nothing of its reading time, is deployed again', () => {
  assert.match(difference(live, { ...live, events: '' }, NOW), /could not compare/);
  assert.ok(difference(live, { ...live, api: '{"sourcesReadAt":null}' }, NOW));
});

test('every workflow that the publish job starts can be started', async () => {
  const yml = (name) => readFile(new URL(`../.github/workflows/${name}`, import.meta.url), 'utf8');
  const started = [...(await yml('ingest.yml')).matchAll(/gh workflow run (\S+)/g)].map((m) => m[1]);
  assert.ok(started.includes('cloudflare.yml'));
  for (const name of started) assert.match(await yml(name), /^ {2}workflow_dispatch:/m, name);
});
