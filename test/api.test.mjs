import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { apiEvent, eventsAnswer, PARAMS } from '../lib/api.js';
import { buildCalendar, calendarName, feedQuery, parseFilters } from '../lib/calendar.js';
import { eventProblems, freshProblems } from '../lib/live.js';
import { listedEvents } from '../lib/listed.js';
import { answer } from '../lib/pages.js';
import { isProgram, TYPES, typeName, typeOf } from '../lib/type.js';

const NOW = Date.parse('2027-03-10T17:00:00Z');
const row = (e) => ({ id: `${e.start}-${e.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, end: e.start, duration: '', city: '', country: '', online: false, type: 'Meetup',
  organizer: '', cost: '', applyBy: null, time: '', source: 'check', via: 'auto', status: 'published', url: `https://example.org/${encodeURIComponent(e.title)}`,
  addedAt: new Date('2027-01-01T00:00:00Z'), updatedAt: new Date('2027-01-02T00:00:00Z'), ...e });
const EVENTS = listedEvents([
  row({ title: 'Berlin Talk', type: 'Talk', start: '2027-03-12', city: 'Berlin', country: 'Germany', time: '18:30–20:00 CET' }),
  row({ title: 'Big Conference', type: 'Conference', start: '2027-03-09', end: '2027-03-11', city: 'London', country: 'United Kingdom', online: true }),
  row({ title: 'Cancelled: Late Call', start: '2027-07-13', online: true, time: '23:00-00:30 ET', organizer: 'PauseAI UK' }),
  row({ title: 'Over', start: '2027-03-01', city: 'New York City', country: 'USA' }),
]);
const ask = (q) => eventsAnswer(q, EVENTS, { at: new Date(NOW - 36e5) }, NOW);
const titles = (q) => ask(q).body.events.map((e) => e.title).join('|');

test('the API gives events that are not over, soonest first, and says when the sources were read', () => {
  assert.equal(titles({}), 'Big Conference|Berlin Talk|Late Call');
  assert.equal(ask({}).body.count, 3);
  assert.equal(ask({}).body.sourcesReadAt, '2027-03-10T16:00:00.000Z');
  assert.equal(eventsAnswer({}, EVENTS, null, NOW).body.sourcesReadAt, null);
});

test('the fields of the API stay: other sites are built on them', () => {
  assert.deepEqual(Object.keys(ask({}).body), ['sourcesReadAt', 'count', 'documentation', 'events']);
  assert.deepEqual(ask({ type: 'talk' }).body.events[0], {
    id: '2027-03-12-berlin-talk', title: 'Berlin Talk', status: 'scheduled', type: 'Talk', description: null, startDate: '2027-03-12', endDate: '2027-03-12',
    startsAt: '2027-03-12T17:30:00Z', endsAt: '2027-03-12T19:00:00Z', timeZone: 'Europe/Berlin', timeText: '18:30–20:00 CET', format: 'in-person',
    city: 'Berlin', state: null, country: 'Germany', latitude: 52.52, longitude: 13.41, organizer: null, cost: null, applyBy: null,
    url: 'https://example.org/Berlin%20Talk', page: 'https://aisafetyevents.com/event/2027-03-12-berlin-talk', source: 'check',
    addedAt: '2027-01-01T00:00:00.000Z', updatedAt: '2027-01-02T00:00:00.000Z',
  });
});

test('exact times cross midnight and follow summer time, and are not guessed', () => {
  const late = ask({ from: '2027-07-01' }).body.events[0];
  assert.deepEqual([late.status, late.startsAt, late.endsAt], ['cancelled', '2027-07-14T03:00:00Z', '2027-07-14T04:30:00Z']);
  const plain = apiEvent({ id: 'x', title: 'X', start: '2027-03-12', end: '2027-03-12', time: '12 EST', url: 'https://a.b' });
  assert.deepEqual([plain.startsAt, plain.endsAt, plain.timeZone, plain.timeText], [null, null, null, '12 EST']);
  assert.equal(apiEvent({ id: 'x', title: 'X', start: '2027-03-12', end: '2027-03-12', time: '19:00 CET', url: 'https://a.b' }).endsAt, null);
});

test('each parameter filters, in the spellings people use', () => {
  assert.equal(titles({ type: 'talks, Conference' }), 'Big Conference|Berlin Talk');
  assert.equal(titles({ type: ['talk', 'meetup'] }), 'Berlin Talk|Late Call');
  assert.equal(titles({ format: 'online' }), 'Big Conference|Late Call');
  assert.equal(titles({ format: 'in-person' }), 'Big Conference|Berlin Talk');
  assert.equal(titles({ country: 'england' }), 'Big Conference');
  assert.equal(titles({ city: 'berlin' }), 'Berlin Talk');
  assert.equal(titles({ city: 'nyc', from: '2027-02-20' }), 'Over');
  assert.equal(titles({ organizer: 'pauseai uk' }), 'Late Call');
  const both = listedEvents([row({ title: 'Tokyo', start: '2027-03-12', city: 'Tokyo', country: 'Japan', organizer: 'PauseAI' }), row({ title: 'Texas', start: '2027-03-13', city: 'Houston', country: 'USA', organizer: 'PauseAI' })]);
  const by = (organizer) => eventsAnswer({ organizer }, both, null, NOW).body.events.map((e) => e.title).join('|');
  assert.deepEqual([by('PauseAI'), by('PauseAI Global'), by('PauseAI US')], ['Tokyo|Texas', 'Tokyo', 'Texas'], 'the name from before the split finds both');
  assert.equal(titles({ from: '2027-03-11', to: '2027-03-12' }), 'Big Conference|Berlin Talk');
});

test('a mistake in the address gets an error and not the whole list', () => {
  for (const q of [{ typ: 'talk' }, { type: 'party' }, { type: 'talk,party' }, { format: 'hybrid' }, { from: 'tomorrow' }, { from: '2027-02-30' }, { to: '2027-01-01' }]) {
    const { status, body } = ask(q);
    assert.equal(status, 400, JSON.stringify(q));
    assert.ok(body.error && !body.events);
  }
});

test('the calendar feed filters by type and says so', () => {
  const filters = parseFilters({ type: 'talk,nonsense' }, EVENTS);
  assert.deepEqual(filters.types, ['Talk']);
  assert.equal(buildCalendar(EVENTS, filters).match(/BEGIN:VEVENT/g).length, 1);
  assert.equal(calendarName(filters), 'AI Safety Events: Talk');
  assert.equal(feedQuery(filters), 'type=talk');
  assert.equal(parseFilters({}, EVENTS).types, undefined);
});

test('where the title says what an event is, it decides', () => {
  const is = (title, type, want, end = '2027-01-01') => assert.equal(typeOf({ title, type, start: '2027-01-01', end }), want, title);
  is('PauseAI Demonstration Malmö', 'Action', 'Protest');
  is('Planeringsmöte Demonstration', 'Meetup', 'Meetup');
  is('DASC Protest Table', 'Action', 'Action');
  is('Outreach at rally and Tabling at FLARE tent', 'Action', 'Action');
  is('Characterizing Capability Progress Hackathon', 'Workshop', 'Competition');
  is('Hackathon info evening', 'Meetup', 'Meetup');
  is('Open Coworking', 'Other', 'Meetup');
  is('P4P Comms Team All-Hands Meeting', 'Other', 'Meetup');
  is('Flyering in Kent', 'Meetup', 'Action');
  is('Cancelled: Rally for the Human Future', 'Other', 'Protest');
  is('Iliad Intensive', 'Workshop', 'Course', '2027-01-29');
  is('A workshop of a week', 'Workshop', 'Workshop', '2027-01-07');
  is('The history of protest', 'Talk', 'Talk');
  is('Graduation Ceremony', 'Party', 'Other');
  assert.equal(typeName('fellowships'), 'Fellowship');
  assert.equal(typeName('constructor'), '');
});

test('the page has the same types and the same words for the feed as the server', () => {
  const home = readFileSync(new URL('../lib/home.html', import.meta.url), 'utf8');
  assert.deepEqual(JSON.parse(/var TYPES=(\[.*?\])/.exec(home)[1].replaceAll("'", '"')), TYPES);
});

test('the page for developers names every parameter and type', () => {
  const { status, body } = answer({ developers: '1' }, []);
  assert.equal(status, 200);
  for (const word of [...PARAMS, ...TYPES, '/api/groups']) assert.ok(body.includes(word), word);
  const { rewrites } = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  assert.ok(rewrites.some((r) => r.source === '/developers'));
  assert.ok(rewrites.some((r) => r.source === '/embed'));
  assert.ok(!rewrites.some((r) => r.source === '/(.*)'));
});

test('the live check finds an empty, broken or old list', () => {
  const good = Array.from({ length: 60 }, (_, i) => apiEvent({ ...EVENTS[1], id: `e${i}` }));
  assert.deepEqual(eventProblems(good), []);
  assert.equal(eventProblems([]).length, 1);
  assert.equal(eventProblems(undefined).length, 1);
  assert.match(eventProblems([...good, { ...good[0], type: 'Party' }]).join(), /unknown type.*twice/);
  assert.deepEqual(freshProblems(new Date(NOW - 6 * 36e5).toISOString(), NOW), []);
  assert.match(freshProblems(new Date(NOW - 20 * 36e5).toISOString(), NOW)[0], /20 hours/);
  assert.equal(freshProblems(null, NOW).length, 1);
});

test('courses and long programs are told from events that people can simply go to, alike on the server and on the page', () => {
  const html = readFileSync(new URL('../lib/home.html', import.meta.url), 'utf8');
  const [long, program] = ['isLong', 'isProgram'].map((name) => html.match(new RegExp(`function ${name}\\(e\\)\\{.*\\}`))[0]);
  const onPage = new Function(`${html.match(/var JOIN=.*;/)[0]}\n${long}\n${program}\nreturn isProgram`)();
  for (const [want, type, end, duration] of [
    [true, 'Fellowship', '2027-03-26', ''], [true, 'Course', '2027-01-06', ''], [true, 'Competition', '2027-02-12', ''],
    [true, 'Fellowship', '2027-01-04', '8 weeks'], [true, 'Other', '2027-01-04', '1 month'],
    [false, 'Conference', '2027-01-11', ''], [false, 'Protest', '2027-01-05', ''], [false, 'Course', '2027-01-04', '1 day'],
    [false, 'Workshop', '2027-01-04', '1 week'], [false, 'Protest', '2027-02-04', ''], [false, 'Talk', '2027-01-04', '90 minutes'],
  ]) {
    const e = { type, start: '2027-01-04', end, duration, span: (Date.parse(end) - Date.parse('2027-01-04')) / 864e5 };
    assert.equal(isProgram(e), want, `${type} until ${end} ${duration}`);
    assert.equal(onPage(e), want, `on the page: ${type} until ${end} ${duration}`);
  }
});
