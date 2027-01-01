import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { allGroups, curatedGroups, groupsAnswer, groupsFromEvents, groupsNear } from '../lib/groups.js';
import { listedEvents } from '../lib/listed.js';

const NOW = Date.parse('2027-03-10T17:00:00Z');
const { groups } = curatedGroups();

test('the curated list has real https pages, a place, and no invented contact', () => {
  assert.ok(groups.length >= 50, `only ${groups.length} curated groups`);
  const names = groups.map((g) => `${g.name}|${g.city}|${g.country}`);
  assert.equal(new Set(names).size, names.length);
  for (const g of groups) {
    assert.ok(g.name && g.kind && g.about && g.country, JSON.stringify(g));
    assert.match(g.url, /^https:\/\//, g.name);
    if (g.contact) assert.ok(/^https:\/\//.test(g.contact) || /^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/.test(g.contact), g.contact);
    assert.doesNotMatch(JSON.stringify(g), /[\u2013\u2014]/, g.name);
  }
  const toronto = groups.filter((g) => g.city === 'Toronto');
  assert.ok(toronto.some((g) => g.name === 'Toronto AI Safety Reading Group'));
  assert.ok(toronto.some((g) => g.name === 'Toronto AI Safety Initiative'));
  assert.ok(groups.some((g) => g.name === 'PauseAI Leicester' && g.city === 'Leicester'));
});

test('Toronto shows local groups, including ones with no event on the calendar', () => {
  const near = groupsNear(allGroups([], NOW), { city: 'Toronto', country: 'Canada' });
  assert.ok(near.some((g) => g.name === 'Toronto AI Safety Reading Group'));
  assert.ok(near.some((g) => g.name === 'PauseAI Canada'));
  assert.ok(!near.some((g) => g.city === 'Berlin'));
});

test('a city and a radius keep groups that are close, and a country keeps the whole country', () => {
  const all = allGroups([], NOW);
  const berlin = groupsNear(all, { place: 'n:52.52,13.41,80|Berlin, Germany' });
  assert.ok(berlin.some((g) => g.city === 'Berlin' || g.name === 'PauseAI Germany'));
  assert.ok(!berlin.some((g) => g.city === 'Toronto'));
  const germany = groupsNear(all, { place: 'c:Germany' });
  assert.ok(germany.length > berlin.length);
  assert.ok(germany.every((g) => g.country === 'Germany'));
});

test('an organizer with a recent event is added when the curated list does not have it', () => {
  const events = listedEvents([{
    id: '2027-03-12-reading', title: 'Reading', start: '2027-03-12', end: '2027-03-12', duration: '', city: 'Lund', country: 'Sweden',
    online: false, type: 'Meetup', organizer: 'Lund AI Safety Circle', cost: '', applyBy: null, url: 'https://example.org/lund',
    time: '', source: 'Checked by hand', via: 'hand', status: 'published',
  }]);
  const derived = groupsFromEvents(events, NOW);
  assert.ok(derived.some((g) => g.name === 'Lund AI Safety Circle' && g.city === 'Lund' && /^https:\/\//.test(g.url)));
  const all = allGroups(events, NOW);
  assert.ok(all.some((g) => g.name === 'Lund AI Safety Circle'));
});

test('the groups API filters by place and turns down an unknown parameter', () => {
  const ok = groupsAnswer({ city: 'Toronto', country: 'Canada' }, [], NOW);
  assert.equal(ok.status, 200);
  assert.ok(ok.body.count > 0);
  assert.ok(ok.body.groups.every((g) => g.country === 'Canada'));
  assert.ok(ok.body.credit.includes('AISafety.com'));
  const bad = groupsAnswer({ colour: 'blue' }, [], NOW);
  assert.equal(bad.status, 400);
});

test('groups.json is the file the site reads', () => {
  const raw = JSON.parse(readFileSync(new URL('../data/groups.json', import.meta.url), 'utf8'));
  assert.equal(raw.groups.length, groups.length);
});
