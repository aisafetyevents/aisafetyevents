import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import directory from '../orgs.js';
import { compile, endorsers, publicOrgs, isSlug, ORGS } from '../lib/endorse.js';

test('every org in orgs.js is valid and has its own link', () => {
  assert.equal(ORGS.length, directory.length, 'an entry in orgs.js was dropped: check its slug and name');
  for (const o of directory) assert.ok(isSlug(o.slug), `bad slug: ${o.slug}`);
  assert.equal(new Set(directory.map((o) => o.slug)).size, directory.length);
});

test('slugs are lower-case, short and cannot shadow site paths', () => {
  assert.ok(isSlug('stair'));
  assert.ok(isSlug('pauseai-uk'));
  for (const bad of ['api', 'index', 'STAIR', 'a b', '-x', '', 'x.y', 'a/b', null]) assert.equal(isSlug(bad), false, String(bad));
});

test('an event is endorsed through organizer, calendar or an explicit id', () => {
  const orgs = compile([
    { slug: 'stair', name: 'Stop The AI Race', organizers: ['Stop The AI Race'], sources: ['Stop The AI Race (Luma ICS)'], events: ['2027-02-01-treaty-march'] },
    { slug: 'other', name: 'Other Org', events: ['2027-02-01-treaty-march'] },
  ]);
  assert.deepEqual(endorsers({ id: 'a', organizer: 'stop the AI race', source: 'luma.com' }, orgs), ['stair']);
  assert.deepEqual(endorsers({ id: 'b', organizer: '', source: 'Stop The AI Race (Luma ICS)' }, orgs), ['stair']);
  assert.deepEqual(endorsers({ id: '2027-02-01-treaty-march', organizer: 'Someone', source: 'x' }, orgs), ['stair', 'other']);
  assert.deepEqual(endorsers({ id: 'c', organizer: 'Stop The AI Race Fan Club', source: 'x' }, orgs), []);
  assert.deepEqual(endorsers({ id: 'd', organizer: '', source: '' }, orgs), []);
});

test('bad or repeated entries are dropped and the public list hides the matching rules', () => {
  const orgs = compile([{ slug: 'ok', name: 'Ok' }, { slug: 'ok', name: 'Again' }, { slug: 'api', name: 'Api' }, { slug: 'x', name: ' ' }, null]);
  assert.deepEqual(publicOrgs(orgs), [{ slug: 'ok', name: 'Ok' }]);
});

test('the short-link rewrite matches /stair but not the API, files or the home page', async () => {
  const cfg = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
  const m = cfg.rewrites[0].source.match(/^\/:org\((.+)\)$/);
  assert.ok(m);
  const re = new RegExp('^/' + m[1] + '/?$');
  for (const yes of ['/stair', '/STAIR', '/pauseai-uk', '/stair/']) assert.ok(re.test(yes), yes);
  for (const no of ['/', '/api/events', '/index.html', '/favicon.ico', '/a/b']) assert.equal(re.test(no), false, no);
  assert.equal(cfg.rewrites[0].destination, '/index.html');
});
