import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { answer, eventData, eventPath, placePath, slug } from '../lib/pages.js';
import { listedEvents } from '../lib/listed.js';
import { normalize } from '../lib/normalize.js';
import ORGS from '../orgs.js';

const NOW = Date.parse('2027-03-10T17:00:00Z');
const make = (e) => ({ end: e.start, duration: '', city: '', country: '', online: false, type: 'Meetup', org: 'Other', host: '', cost: '', applyBy: null, time: '', url: 'https://example.org/x', id: `${e.start}-${slug(e.title)}`, ...e });
const berlin = make({ title: 'Reading Group', start: '2027-03-12', city: 'Berlin', country: 'Germany', time: '18:30–20:00 CET', org: 'AI Safety Berlin', host: 'AI Safety Berlin' });
const call = make({ title: 'Weekly Call', start: '2027-03-13', online: true, time: '19:00 PT' });
const past = make({ title: 'Old Talk', start: '2027-02-20', city: 'Lund', country: 'Sweden' });
const EVENTS = [berlin, call, past];
const get = (q, events = EVENTS) => answer(q, events, NOW);

test('the page of an event has its facts, its data and the link to the organizer', () => {
  const { status, body } = get({ event: berlin.id });
  assert.equal(status, 200);
  for (const x of ['<title>Reading Group, Berlin</title>', 'Friday, 12 March 2027', '18:30–20:00 CET', 'Berlin, Germany', 'href="https://example.org/x"', 'href="/in/germany/berlin"', `rel="canonical" href="https://aisafetyevents.com${eventPath(berlin)}"`]) assert.ok(body.includes(x), x);
  const data = JSON.parse(body.match(/ld\+json">(.*?)<\/script>/)[1]);
  assert.deepEqual([data.startDate, data.endDate, data.location.address.addressLocality], ['2027-03-12T18:30', '2027-03-12T20:00', 'Berlin']);
});

test('dates in the event data are what Google asks for', () => {
  const of = (x) => { const d = eventData({ ...berlin, ...x }); return [d.startDate, d.endDate]; };
  assert.deepEqual(of({ time: '' }), ['2027-03-12', '2027-03-12']); // no made-up midnight
  assert.deepEqual(of({ time: '22:00–01:00 CET' }), ['2027-03-12T22:00', '2027-03-13T01:00']);
  assert.deepEqual(of({ time: '18:30 CET' }), ['2027-03-12T18:30', undefined]);
  assert.deepEqual(of({ time: '', end: '2027-03-14' }), ['2027-03-12', '2027-03-14']);
  assert.equal(eventData(call), null);
});

test('a cancelled event says so', () => {
  const e = { ...berlin, title: 'Cancelled: Reading Group' };
  const { body } = get({ event: e.id }, [e]);
  assert.ok(body.includes('This event is cancelled.') && body.includes('schema.org/EventCancelled') && body.includes('<h1>Reading Group</h1>'));
});

test('text from outside cannot become part of the page', () => {
  const bad = '</script><script>alert(1)</script>"\'<img src=x onerror=alert(1)>';
  const e = { ...berlin, title: bad, host: bad, org: bad, city: bad, cost: bad, time: bad, duration: bad, url: 'javascript:alert(1)' };
  for (const q of [{ event: e.id }, { country: 'world' }, { country: 'germany' }, { country: 'germany', city: slug(bad) }, { sitemap: '1' }]) {
    const { status, body } = get(q, [e]);
    assert.equal(status, 200);
    assert.ok(!/<script>alert|<img|javascript:/.test(body), JSON.stringify(q));
  }
  assert.ok(!get({ country: bad, city: bad }).body.includes('alert'));
});

test('a place page lists only what is there, and stays between two events', () => {
  const de = get({ country: 'germany' }).body;
  assert.ok(de.includes('AI safety events in Germany') && de.includes('Reading Group') && !de.includes('Weekly Call'));
  assert.ok(de.includes('href="/?place=c%3AGermany"'));
  assert.ok(get({ country: 'germany', city: 'berlin' }).body.includes('in Berlin, Germany'));
  const se = get({ country: 'sweden' });
  assert.equal(se.status, 200);
  assert.ok(se.body.includes('Nothing is listed here') && se.body.includes('noindex'));
  assert.equal(get({ country: 'atlantis' }).status, 404);
  assert.equal(get({ country: 'germany', city: 'paris' }).status, 404);
  assert.equal(get({}).status, 404);
  assert.equal(get({ event: 'nope' }).status, 404);
});

test('an evening in the Americas is not over while it is on', () => {
  const e = { ...berlin, start: '2027-03-12', end: '2027-03-12' };
  assert.ok(!answer({ event: e.id }, [e], Date.parse('2027-03-13T04:00:00Z')).body.includes('is over'));
  assert.ok(answer({ event: e.id }, [e], Date.parse('2027-03-14T00:00:00Z')).body.includes('is over'));
});

test('every address in the sitemap opens, with the events in this repository', () => {
  const read = (f) => { const d = JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url))); return d.events || d; };
  const rows = [...read('seed.json'), ...read('found.json')].map((e) => normalize(e, { via: 'auto', source: e.source || 'x' })).filter(Boolean);
  const events = listedEvents(rows.map((r) => ({ status: 'published', addedAt: '', ...r })));
  const now = Date.parse('2026-12-24T03:00:00Z');
  const paths = [...answer({ sitemap: '1' }, events, now).body.matchAll(/<loc>https:\/\/aisafetyevents\.com([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.ok(paths.length > 60, String(paths.length));
  for (const p of paths.filter((x) => x !== '/')) {
    const [, kind, a, b] = p.replace(/&amp;/g, '&').split('/').map(decodeURIComponent);
    const res = answer(kind === 'event' ? { event: a } : { country: a, city: b }, events, now);
    assert.equal(res.status, 200, p);
    assert.ok(!/undefined|null|NaN|Invalid Date/.test(res.body), p);
  }
});

test('page addresses do not clash with the short links of organizations', () => {
  assert.ok(!ORGS.some((o) => ['in', 'event'].includes(o.slug)));
  assert.equal(placePath('USA', 'Washington, DC'), '/in/usa/washington-dc');
  assert.equal(placePath('Sweden', 'Göteborg'), '/in/sweden/goteborg');
});
