import test from 'node:test';
import assert from 'node:assert/strict';
import { areaLabel, checkToken, confirmMail, eventsFor, eventsMail, kmOfMiles, links, readArea, readPrefs, token, blastMail } from '../lib/alerts.js';
import { allowedRecipient, mailSafe } from '../lib/mail.js';
import { listedEvents } from '../lib/listed.js';
import { pointsOf } from '../lib/geo.js';

Object.assign(process.env, {
  REVIEW_SECRET: 'test', SITE_URL: 'https://aisafetyevents.com', MAIL_ADDRESS: '1 Example Street',
  OWNER_EMAIL: 'owner@example.org', MAIL_SAFE: '1',
});

const berlinAt = pointsOf({ city: 'Berlin', country: 'Germany' })[0];
const row = (e) => ({
  id: e.id, title: e.title, start: e.start, end: e.end || e.start, duration: '', city: e.city || '', country: e.country || '',
  online: Boolean(e.online), type: e.type || 'Meetup', organizer: e.organizer || '', cost: '', applyBy: null, about: '',
  url: 'https://example.org/x', time: e.time || '', source: 'test', via: 'auto', status: 'published', dedupeKey: e.id,
  addedAt: e.addedAt || '2027-03-01T00:00:00Z',
});
const EVENTS = listedEvents([
  row({ id: 'berlin', title: 'Berlin Reading Group', start: '2027-03-12', city: 'Berlin', country: 'Germany' }),
  row({ id: 'paris', title: 'Paris Talk', start: '2027-03-17', city: 'Paris', country: 'France', type: 'Talk' }),
  row({ id: 'online', title: 'Weekly Call', start: '2027-03-13', online: true }),
]);

test('a city signup stores a radius, and a country does not', () => {
  const city = readArea({ city: 'Berlin, Germany', lat: berlinAt[0], lon: berlinAt[1], radius: 80, kind: 'city' });
  assert.match(city.place, /^n:/);
  assert.equal(city.radiusKm, 80);
  assert.match(city.label, /50 miles of Berlin/);
  const land = readArea({ city: 'Germany', kind: 'country' });
  assert.equal(land.place, 'c:Germany');
  assert.equal(land.radiusKm, null);
  assert.equal(areaLabel('c:Germany'), 'Germany');
  assert.equal(kmOfMiles(50), 80);
});

test('signup refuses a bad address or a missing area', () => {
  assert.equal(readPrefs({ email: 'nope', city: 'Berlin' }).error, 'Write your email address, such as name@example.com.');
  assert.equal(readPrefs({ email: 'a@example.org' }).error, 'Choose a city, a state or a country from the list.');
  const ok = readPrefs({ email: 'A@Example.org', city: 'Berlin, Germany', lat: berlinAt[0], lon: berlinAt[1], radius: 80, kind: 'city', types: ['Talk'], online: 'none', frequency: 'weekly' });
  assert.equal(ok.email, 'a@example.org');
  assert.deepEqual(ok.types, ['Talk']);
  assert.equal(ok.online, 'none');
});

test('alerts stay inside the area, the types and the online choice', () => {
  const near = { place: `n:${berlinAt[0]},${berlinAt[1]},80|Berlin, Germany`, online: 'none', types: [] };
  assert.deepEqual(eventsFor(near, EVENTS).map((e) => e.id), ['berlin']);
  const talks = { ...near, types: ['Talk'] };
  assert.deepEqual(eventsFor(talks, EVENTS).map((e) => e.id), []);
  const germany = { place: 'c:Germany', online: 'none', types: [] };
  assert.deepEqual(eventsFor(germany, EVENTS).map((e) => e.id), ['berlin']);
  const withOnline = { place: 'c:Germany', online: 'all', types: [] };
  assert.ok(eventsFor(withOnline, EVENTS).some((e) => e.id === 'online'));
});

test('confirmation and alert mail escape titles and carry unsubscribe links', () => {
  const sub = { id: 'sub-1', email: 'a@example.org', place: 'c:Germany', place_label: 'Germany', radius_km: null, frequency: 'both' };
  const confirm = confirmMail(sub);
  assert.match(confirm.subject, /Confirm/);
  assert.match(confirm.html, /alerts\/confirm/);
  assert.match(confirm.html, /Unsubscribe/);
  assert.match(confirm.html, /1 Example Street/);
  assert.ok(confirm.headers['List-Unsubscribe']);
  const mail = eventsMail(sub, [{ ...EVENTS[0], title: '<script>x</script>' }], 'new');
  assert.ok(mail.html.includes('&lt;script&gt;'));
  assert.ok(!mail.html.includes('<script>'));
  const blast = blastMail(sub, { subject: 'Hello', message: '<b>Come</b>', events: [] });
  assert.ok(blast.html.includes('&lt;b&gt;Come'));
});

test('confirm tokens expire, manage tokens do not', () => {
  const exp = String(Date.now() + 10000);
  assert.equal(checkToken('sub-1', 'confirm', token('sub-1', 'confirm', exp), exp), true);
  assert.equal(checkToken('sub-1', 'confirm', token('sub-1', 'confirm', exp), String(Date.now() - 1)), false);
  assert.equal(checkToken('sub-1', 'manage', token('sub-1', 'manage')), true);
  assert.match(links('sub-1').unsubscribe, /alerts\/unsubscribe/);
});

test('safe mode only allows the owner and resend.dev', () => {
  assert.equal(mailSafe(), true);
  assert.equal(allowedRecipient('owner@example.org'), true);
  assert.equal(allowedRecipient('delivered@resend.dev'), true);
  assert.equal(allowedRecipient('visitor@example.org'), false);
});
