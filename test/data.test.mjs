// The lists people and agents edit by hand: no source or event twice, and nothing the pipeline cannot read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalize, findDuplicate } from '../lib/normalize.js';
import { collapseDuplicates, urlKey } from '../lib/dedupe.js';
import { validZone } from '../lib/time.js';

const read = (path) => JSON.parse(readFileSync(new URL('../' + path, import.meta.url), 'utf8'));
const { sources, skip } = read('sources.json');
const { events: found } = read('data/found.json');
const today = '2026-12-21'; // fixed, so that an entry whose day has passed does not fail the test

// A Luma calendar is its id, whichever address it is written under.
const key = (url) => (url.match(/\bcal-\w+/) || [url.toLowerCase().replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, '')])[0];
const repeated = (list) => list.filter((x, i) => list.indexOf(x) !== i);

test('no source is listed twice', () => {
  assert.deepEqual(repeated(sources.map((s) => key(s.url))), []);
  assert.deepEqual(repeated(sources.map((s) => s.name.toLowerCase())), []);
});

test('every source has a name, an https address, a kind and real time zones', () => {
  for (const s of sources) {
    assert.ok(s.name && s.kind, JSON.stringify(s));
    assert.match(s.url, /^https:\/\//, s.name);
    for (const zone of [s.tz, s.home]) assert.ok(!zone || validZone(zone), `${s.name}: ${zone}`);
  }
});

test('a page to leave out is https, says why, and is not a source or an event checked by hand', () => {
  const used = [...sources, ...found].map((x) => urlKey(x.url));
  for (const x of skip) assert.ok(/^https:/.test(x.url) && x.why && !used.includes(urlKey(x.url)), x.url);
  assert.equal(new Set(skip.map((x) => urlKey(x.url))).size, skip.length);
});

test('only a calendar is trusted as a whole', () => {
  for (const s of sources.filter((x) => 'all' in x)) {
    assert.equal(s.all, true, s.name);
    assert.ok(['ics', 'luma', 'meetup', 'google', 'entries', 'catalog', 'tracker'].includes(s.kind), s.name);
  }
});

test('every kind of source is one the pipeline has a reader for', () => {
  const kinds = ['file', 'html', 'render', 'ics', 'json', 'luma', 'meetup', 'google', 'forum', 'jsonld', 'entries', 'catalog', 'board', 'tracker'];
  for (const s of sources) assert.ok(kinds.includes(s.kind), `${s.name}: ${s.kind}`);
});

test('every hand-checked event is complete and listed once', () => {
  const events = found.map((raw) => {
    const e = normalize(raw, { today });
    assert.ok(e, 'title, start or https link missing: ' + JSON.stringify(raw));
    assert.ok(raw.online || raw.city, 'neither online nor in a city: ' + raw.title);
    assert.ok(raw.type === e.type && raw.type !== 'Other', 'unknown type: ' + raw.title);
    assert.match(raw.checked || '', /^\d{4}-\d\d-\d\d$/, 'day it was checked: ' + raw.title);
    return e;
  });
  events.forEach((e, i) => assert.equal(findDuplicate(e, events.slice(0, i)), null, e.title));
  assert.deepEqual(collapseDuplicates(events).dropped, []);
});
