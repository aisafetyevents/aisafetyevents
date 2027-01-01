import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { citiesOf, isMarch, knownMarches, marchDays, marchLabel } from '../lib/marches.js';

const march = (more) => ({ title: 'March to Freeze AI', start: '2027-03-13', end: '2027-03-13', city: 'London', country: 'UK', online: false, type: 'Protest', ...more });

test('a protest, march or rally is a march, and a meeting about one is not', () => {
  assert.equal(isMarch(march()), true);
  assert.equal(isMarch(march({ title: 'Rally for the Human Future', type: 'Other' })), true);
  assert.equal(isMarch(march({ title: 'Concentración para congelar la IA', type: 'Meetup' })), true);
  assert.equal(isMarch(march({ title: 'PauseAI-Demo vor dem Alten Rathaus', type: 'Action' })), true);
  assert.equal(isMarch(march({ title: 'Manifestation i Göteborg för att pausa AI', type: 'Other' })), true);
  assert.equal(isMarch(march({ title: 'Planeringsmöte Demonstration', type: 'Meetup' })), false);
  assert.equal(isMarch(march({ title: 'The history of protest', type: 'Talk' })), false);
  assert.equal(isMarch(march({ title: 'Canada AI Safety: March Meetup', type: 'Meetup' })), false);
  assert.equal(isMarch(march({ title: 'Cancelled: March to Freeze AI' })), false);
  assert.equal(isMarch(march({ title: 'AI Safety Monday: From Demo to Deployment', type: 'Talk' })), false);
});

test('two cities on one local date make a multi-city march day', () => {
  const days = marchDays([
    march({ city: 'London' }),
    march({ city: 'San Francisco', country: 'USA', title: 'March to Freeze AI (San Francisco)' }),
    march({ city: 'London', title: 'March to Freeze AI, second listing' }),
    march({ city: 'Berlin', country: 'Germany', start: '2027-03-14', end: '2027-03-14' }),
    march({ city: 'Worldwide', country: '', title: 'Global protest' }),
    march({ city: '', country: '', online: true, title: 'Online rally' }),
  ], []);
  assert.deepEqual(Object.keys(days), ['2027-03-13']);
  assert.equal(days['2027-03-13'].cities.length, 2);
  assert.equal(marchLabel(days['2027-03-13']), 'Multi-city march: 2 cities');
});

test('one city is not enough, unless the day is named in the override list', () => {
  const one = [march({ city: 'London' })];
  assert.deepEqual(marchDays(one, []), {});
  const named = marchDays(one, [{ date: '2027-03-13', name: 'March to Freeze AI' }]);
  assert.equal(named['2027-03-13'].name, 'March to Freeze AI');
  assert.equal(named['2027-03-13'].cities.length, 1);
  const empty = marchDays([], [{ date: '2027-01-23', name: 'Global days of action' }]);
  assert.equal(empty['2027-01-23'].label, 'Multi-city march');
});

test('an event in two cities counts both, and a protest that lasts a weekend marks each day', () => {
  assert.deepEqual(citiesOf(march({ city: 'London and Paris', country: 'UK', places: [{ city: 'London', country: 'UK' }, { city: 'Paris', country: 'France' }] })), ['london|uk', 'paris|france']);
  const days = marchDays([
    march({ city: 'London', start: '2027-04-17', end: '2027-04-18' }),
    march({ city: 'Paris', country: 'France', start: '2027-04-18', end: '2027-04-18', title: 'Rally in Paris' }),
  ], []);
  assert.deepEqual(Object.keys(days), ['2027-04-18']);
});

test('the override list names the known global days, and the page uses the same words', () => {
  const known = knownMarches();
  assert.ok(known.some((row) => row.date === '2027-03-13' && /Freeze AI/.test(row.name)));
  const home = readFileSync(new URL('../lib/home.html', import.meta.url), 'utf8');
  assert.ok(home.includes('Multi-city march'));
  assert.ok(home.includes('function isMarch(') && home.includes('function marchDays('));
  assert.ok(home.includes('march (to|for|on|against)'));
});

test('the page finds the same multi-city march days as the server', () => {
  const html = readFileSync(new URL('../lib/home.html', import.meta.url), 'utf8');
  const start = html.indexOf('var MARCH_ABOUT=');
  const end = html.indexOf('function showMarches(');
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const toDate = (s) => { const p = s.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); };
  const onPage = new Function('toDate', 'ymd', `${html.slice(start, end)}; return { isMarch, marchDays, marchLabel };`)(toDate, ymd);
  const events = [
    march({ city: 'London' }),
    march({ city: 'Oslo', country: 'Norway', title: 'Frys KI-Kappløpet! (March to Freeze AI)' }),
    march({ city: 'Madrid', country: 'Spain', title: 'Concentración para congelar la IA', type: 'Meetup' }),
    march({ title: 'Planeringsmöte Demonstration', type: 'Meetup', city: 'Stockholm', country: 'Sweden' }),
    march({ title: 'Cancelled: March to Freeze AI', city: 'Paris', country: 'France' }),
  ];
  for (const e of events) assert.equal(onPage.isMarch({ ...e, span: 0 }), isMarch(e), e.title);
  const known = [{ date: '2027-03-13', name: 'March to Freeze AI' }];
  const server = marchDays(events, known);
  const page = onPage.marchDays(events.map((e) => ({ ...e, span: 0 })), known);
  assert.deepEqual(page['2027-03-13'].cities, server['2027-03-13'].cities);
  assert.equal(onPage.marchLabel(page['2027-03-13']), marchLabel(server['2027-03-13']));
});
