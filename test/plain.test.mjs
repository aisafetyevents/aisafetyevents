// Reading the sources without a model: what code is sure of, and what it leaves to Claude.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { placeIn, placeOf, zoneAt } from '../lib/geo.js';
import { aboutSafety, daysIn, guessType, joinTiles, quote, readFeed, readPage, whereIs } from '../pipeline/plain.mjs';
import { openPages, seriesAbout, usable } from '../pipeline/about.mjs';
import { reportReading } from '../pipeline/report-health.mjs';
import { fromSource } from '../pipeline/extract.mjs';
import { accepts } from '../lib/llm.js';
import { typeName } from '../lib/type.js';

const today = '2026-12-28';
const place = (address) => { const p = placeIn(address); return p && [p.city, p.country, zoneAt(p)]; };

test('an address gives its city, country and time zone', () => {
  const right = {
    'Betahaus, Rudi-Dutschke-Str. 23, 10969 Berlin, Germany': ['Berlin', 'Germany', 'Europe/Berlin'],
    'Mox, 1680 Mission St, San Francisco, CA 94103, USA': ['San Francisco', 'USA', 'America/Los_Angeles'],
    'The Seattle Public Library Seattle, WA': ['Seattle', 'USA', 'America/Los_Angeles'],
    'Paris, Texas': ['Paris', 'USA', 'America/Chicago'],
    'Tbilisi, Georgia': ['Tbilisi', 'Georgia', 'Asia/Tbilisi'],
    'Atlanta, Georgia, United States': ['Atlanta', 'USA', 'America/New_York'],
    'London Street 5, Paris': ['Paris', 'France', 'Europe/Paris'],
    'King George Terrace, Parkes ACT 2600, Australia': ['Canberra', 'Australia', 'Australia/Sydney'],
    '675 Glenferrie Rd, Hawthorn VIC 3122, Australia': ['Melbourne', 'Australia', 'Australia/Melbourne'],
    '300, Royal Victoria Place, Royal Tunbridge Wells, Tunbridge Wells TN1 2SS, UK': ['Royal Tunbridge Wells', 'UK', 'Europe/London'],
    'Bay Area, USA': ['Bay Area', 'USA', 'America/Los_Angeles'],
  };
  for (const [address, is] of Object.entries(right)) assert.deepEqual(place(address), is, address);
});

test('an address that names no city, or two, gives none', () => {
  for (const address of ['', 'Building 5, Room 200', 'CIC Berlin', 'London, UK; Bay Area, USA', 'London, UK / San Francisco, USA', 'TBD']) assert.equal(placeIn(address), null, address);
});

const src = { name: 'PauseAI Germany (Luma ICS)', kind: 'ics' };
const where = (e, s = src) => { const { format, city, unsure } = whereIs({ title: 'Meetup', text: '', location: '', ...e }, s); return [format, city, unsure || '']; };

test('where an event is: said by the feed, or a question', () => {
  assert.deepEqual(where({ location: 'Hauptstr. 1, 10827 Berlin, Germany' }), ['in person', 'Berlin', '']);
  assert.deepEqual(where({ location: 'Hauptstr. 1, 10827 Berlin, Germany', text: 'A hybrid event' }), ['hybrid', 'Berlin', '']);
  assert.deepEqual(where({ title: 'Weekly online call' }), ['online', '', '']);
  assert.deepEqual(where({ location: 'https://zoom.us/j/1' }), ['online', '', '']);
  assert.deepEqual(where({ title: 'Virtual meeting', location: 'Hauptstr. 1, 10827 Berlin, Germany' }), ['in person', 'Berlin', 'online, or at that address?']);
  assert.deepEqual(where({}), ['', '', 'online, or in which city?']);
  assert.deepEqual(where({ location: 'The usual café' }), ['in person', '', 'in which city is it?']);
  assert.deepEqual(where({}, { ...src, city: 'Berlin', country: 'Germany' }), ['in person', 'Berlin', '']);
  const city = { ...src, city: 'Washington, DC', country: 'USA' };
  assert.equal(where({ text: 'We will be taking the "Learn to brief lawmakers" training together virtually.' }, city)[0], 'online');
  assert.equal(where({ text: 'Please keep your cameras and mics ON.' }, city)[0], 'online');
  assert.equal(where({ text: 'The room has cameras on every wall, and virtually everyone is welcome.' }, city)[0], 'in person');
  assert.equal(where({ text: 'Please keep your mics on.', location: 'Hauptstr. 1, 10827 Berlin, Germany' })[0], 'in person', 'an address says more');
});

test('what an event is about: a general list has to show it', () => {
  const strict = { name: 'LessWrong events', strict: true };
  assert.equal(aboutSafety({ title: 'AI safety reading group', text: '' }, strict).unsure, undefined);
  assert.ok(aboutSafety({ title: 'Reading group', text: 'We read about AI alignment' }, strict).unsure);
  assert.equal(aboutSafety({ title: 'Picnic', text: 'Bring a blanket' }, strict).relevant, false);
  assert.deepEqual(aboutSafety({ title: 'Picnic', text: '' }, { name: 'A', all: true }), { relevant: true });
  assert.ok(aboutSafety({ title: 'Picnic', text: '' }, { name: 'A group' }).unsure);
});

test('the type comes from the title, or from the list', () => {
  const types = { 'March to Freeze AI': 'Protest', 'Planning meeting for the demonstration': 'Meetup', 'Worried about AI? Talk to me.': 'Meetup', 'Talk by A. Person': 'Talk', 'Lunch talk: Hugo': 'Talk', 'Open Coworking': 'Meetup', 'AI Safety Camp Course': 'Course' };
  for (const [title, type] of Object.entries(types)) assert.equal(guessType({ title }), type, title);
  assert.equal(guessType({ title: 'Iliad', type: 'Fellowship' }), 'Fellowship');
});

const ref = (extra = {}) => new Map([[1, {
  title: 'AI safety meetup', text: '', location: 'Hauptstr. 1, 10827 Berlin, Germany', url: 'https://luma.com/abc', idUrl: '', knownTz: '', homeTz: '',
  times: [{ start: { ms: Date.parse('2027-01-12T18:00:00Z') }, end: { ms: Date.parse('2027-01-12T20:00:00Z') }, lastDay: '2027-01-12' }], ...extra,
}]]);
const read = (refs, extra) => readFeed(src, refs, { today, ...extra });

test('a feed gives the event with the time at its place', () => {
  const [e] = read(ref());
  assert.deepEqual([e.start, e.time, e.city, e.unsure], ['2027-01-12', '19:00–21:00 CET', 'Berlin', '']);
});

test('an event that nobody can place is asked about, once it has an answer it is not', () => {
  const lost = ref({ location: '' });
  const [e] = read(lost);
  assert.equal(e.unsure, 'online, or in which city?');
  const answer = (x) => read(lost, { answers: { [e.key]: { day: '2027-01-12', ...x } } })[0];
  const placed = answer({ format: 'in person', city: 'Berlin', country: 'Germany' });
  assert.deepEqual([placed.unsure, placed.city, placed.time, placed.relevant], ['', 'Berlin', '19:00–21:00 CET', true]);
  const skipped = answer({ skip: 'a private party' });
  assert.deepEqual([skipped.relevant, skipped.reason], [false, 'a private party']);
  assert.equal(accepts({ ...skipped, ...fromSource(skipped, { all: true }) }), false, 'also from a calendar that is trusted as a whole');
});

test('an event whose text speaks of an invitation is asked about before it is listed', () => {
  for (const text of ['Attendance is by invitation only.', 'This dinner is invite-only', 'Delegates only']) assert.match(read(ref({ text }))[0].unsure, /can the public come/, text);
  assert.match(read(ref({ title: 'AI safety roundtable (invite-only)' }))[0].unsure, /can the public come/);
  for (const text of ['You are invited, everyone is welcome', 'Members and newcomers welcome. Subject to host approval.']) assert.equal(read(ref({ text }))[0].unsure, '', text);
});

test('an event on the site keeps the place it has there', () => {
  const [e] = read(ref({ location: '' }), { rows: [{ id: 'x', title: 'AI safety meetup', start: '2027-01-12', url: 'https://luma.com/abc', city: 'Berlin', country: 'Germany', online: false }] });
  assert.deepEqual([e.city, e.unsure, e.time], ['Berlin', '', '19:00–21:00 CET']);
});

test('a list with another place for an event of the same name and day is asked about', () => {
  const rows = [{ id: 'iaps', title: 'Institute for AI Policy (IAPS) AI Policy Fellowship: Spring 2027', start: '2027-01-12', url: 'https://a.example/x', city: 'Washington', country: 'USA' }];
  const refs = ref({ title: 'IAPS AI Policy Fellowship: Spring 2027', location: 'London, UK', url: 'https://b.example/y' });
  const list = { name: 'AISafety.com training', kind: 'catalog', all: true };
  assert.match(readFeed(list, refs, { rows, today })[0].unsure, /same as iaps/);
  assert.equal(readFeed(list, refs, { rows: [], today })[0].unsure, '');
});

test('days are found in several languages, and past ones are not', () => {
  const days = (text) => daysIn(text, today).map((d) => d.day);
  assert.deepEqual(days('January 12–14, 2027 and 2027-02-01 and 12.1.2027'), ['2027-01-12', '2027-02-01', '2027-01-12']);
  assert.deepEqual(days('12. Januar 2027, 3 de febrero de 2027, 5 března 2027'), ['2027-01-12', '2027-02-03', '2027-03-05']);
  assert.deepEqual(days('March 25, 2026, February 30, 2027, 8 October'), []);
  assert.deepEqual(days('Jan 12'), ['2027-01-12']);
  assert.deepEqual(days('Tue, Jan 12'), ['2027-01-12']);
  for (const gone of ['Fri, Mar 6', 'Mar 26 (Past)', 'A talk. March 25, 2026. On March 25, we hosted', 'Updated December 29, 2026', 'Early bird, Jan 15, 2027']) assert.deepEqual(days(gone), [], gone);
  assert.deepEqual(daysIn('2nd of May, Providence. May 3, 2027', today, { years: true }).map((d) => d.day), ['2027-05-03']);
});

test('a date tile, with month and day on lines of their own, is a date', () => {
  const days = (text) => daysIn(joinTiles(text), today).map((d) => d.day);
  assert.deepEqual(days('Jan\n15\nAI Safety Social\nFEB.\n \n3\nGraduation'), ['2027-01-15', '2027-02-03']);
  assert.deepEqual(days('15\nJan\n20\nFeb\nTwo talks'), ['2027-01-15', '2027-02-20']);
  assert.equal(joinTiles('Room 12\nJanuary 15, 2027'), 'Room 12\nJanuary 15, 2027');
  assert.deepEqual(days('THU\nFEB 12\nEx Machina Screening\nEnded'), [], 'the weekday above it says that it was last year');
  assert.deepEqual(days('FRI\n\nFEB\n12\nA screening'), ['2027-02-12']);
  const rows = [{ title: 'AI Safety Social', start: '2027-01-15', end: '2027-01-15' }];
  assert.deepEqual(readPage({ name: 'A page' }, 'Fri\nJan\n15\nAI Safety Social', { rows, today }).days, ['2027-01-15']);
});

test('a page tells the days that the site has no event for', () => {
  const page = 'Our events. AI Safety Summit Berlin, January 12, 2027. Lorem ipsum. '.padEnd(500, '. ') + 'Governance Workshop Paris, February 3, 2027.';
  const rows = [{ title: 'AI Safety Summit Berlin', start: '2027-01-12', end: '2027-01-12' }];
  const { days, open } = readPage({ name: 'A page' }, page, { rows, today });
  assert.deepEqual([days, open.map((x) => x.day)], [['2027-01-12'], ['2027-02-03']]);
  assert.deepEqual(readPage({ name: 'A page' }, page, { rows, today, answers: { [open[0].key]: { skip: 'x' } } }).open, []);
  const list = readPage({ name: 'A page', strict: true }, 'Chip Fair Paris, February 3, 2027', { today });
  assert.deepEqual([list.open, list.ahead], [[], ['2027-02-03']], 'a general list has nothing for us, but it still works');
});

test('the issue for Claude is written while something is open, without links or mentions from outside', async () => {
  const log = [];
  let issue = null;
  const github = { findIssue: async () => issue, saveIssue: async (_, x) => { log.push(x.body); issue = x; return x; }, closeIssue: async () => log.push('closed') };
  const reading = { events: [{ key: 'k1', source: 'S', title: 'T', start: '2027-01-01', url: 'https://a.example/x', location: '', ask: 'where?', text: 'hi @someone' }], pages: [{ source: 'P', url: 'javascript:x', strict: true, days: [{ key: 'k2', day: '2027-01-02', text: 'words' }] }], describe: [{ id: 'an-event', title: 'E', start: '2027-01-03', url: 'https://a.example/y', text: '' }] };
  await reportReading({ at: '2026-12-28T17:00:00Z', reading }, github);
  assert.match(log[0], /`k1` 2027-01-01[\s\S]*`k2` 2027-01-02[\s\S]*`an-event`/);
  assert.doesNotMatch(log[0], /@someone|javascript:/);
  await reportReading({ at: '2026-12-28T17:00:00Z', reading: { events: [], pages: [], describe: [] } }, github);
  assert.equal(log[1], 'closed');
});

test('what Claude decided can be read by the run', () => {
  const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
  for (const [key, x] of Object.entries(json('../data/read.json').read)) {
    assert.match(key, /^[0-9a-f]{10}$/);
    assert.match(x.day, /^\d{4}-\d\d-\d\d$/, key);
    if (x.skip) { assert.deepEqual(Object.keys(x).sort(), ['day', 'skip'], key); continue; }
    assert.ok(['online', 'in person', 'hybrid'].includes(x.format), key);
    if (x.format !== 'online') assert.ok(placeOf(x.city, x.country), `${key}: ${x.city}`);
    if (x.type) assert.equal(typeName(x.type), x.type, key);
  }
  for (const [id, text] of Object.entries(json('../data/about.json').about)) assert.ok(id && (text === '' || usable(text, text) === text), id);
});

test('phone numbers and email addresses stay out of the public log and issue', () => {
  assert.equal(quote('call +1 (608) 555-0185 or 608-555-0185, mail a.b@c.example. Room 62-250, 10623 Berlin, 2027-01-12'), 'call [phone] or [phone], mail [email] Room 62-250, 10623 Berlin, 2027-01-12');
});

test('the pages of the events that Claude has to read are opened by the run', async () => {
  const page = (words) => `<html><head><meta name="description" content="${words}"></head><body></body></html>`;
  const long = 'An evening on how to evaluate models, with short talks and time for questions afterwards.';
  const web = { 'https://a.example/1': page(long), 'https://a.example/2': page('Hi') };
  const entry = (n, text = '') => ({ url: `https://a.example/${n}`, start: `2027-01-0${n}`, text });
  const list = [entry(3), entry(2), entry(1, 'Room 5'), entry(4, 'x'.repeat(400)), entry(5)];
  const opened = [];
  const load = async (url) => { opened.push(url.at(-1)); if (!web[url]) throw new Error('HTTP 403'); return web[url]; };
  const empty = await openPages(list, { load, enough: 2 });
  assert.deepEqual(opened, ['1', '2', '3'], 'the soonest first, none for a long text, and no more than enough');
  assert.match(list[2].text, /An evening on how/);
  assert.deepEqual(empty, [list[1]], 'a page that says nothing, but not one that was closed');
  assert.equal(list[0].text, '');
});

test('the dates of a series share a description, unless one has a text of its own', () => {
  const row = (id, about = null, extra = {}) => ({ id, title: 'Reading group', organizer: 'A', about, ...extra });
  const rows = [row(1, 'We read papers together.'), row(2), row(3), row(4, null, { organizer: 'B' }), row(5, null, { title: 'Another group' })];
  const texts = new Map([[rows[2], 'This time a guest speaks about interpretability, and we read nothing at all beforehand.']]);
  assert.deepEqual(rows.slice(1).map((x) => seriesAbout(x, rows, texts)), ['We read papers together.', '', '', '']);
});

test('a protest about AI or its data centers belongs here, also from a general list', () => {
  const list = { name: 'Indybay calendar', strict: true };
  for (const title of ['Protest to Ban All Data Center Construction', 'Rally against AI layoffs']) assert.deepEqual(aboutSafety({ title, text: '' }, list), { relevant: true }, title);
  assert.equal(aboutSafety({ title: 'Rally for higher wages', text: '' }, list).relevant, false);
  assert.ok(aboutSafety({ title: 'Data center investor day', text: '' }, list).relevant === false);
});
