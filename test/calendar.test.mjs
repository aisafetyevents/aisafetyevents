import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCalendar, buildEvent, calendarHeaders, calendarName, escapeText, eventPasses, eventTimes, feedQuery, foldLine, googleLink,
  parseEventTime, parseFilters, publishedEvents, subscribeLinks,
} from '../lib/calendar.js';

const orgs = [
  { slug: 'pauseai', name: 'PauseAI' },
  { slug: 'stair', name: 'Stop The AI Race', short: 'STAIR' },
];

const ev = (over = {}) => ({
  id: '2027-01-12-berlin-meetup',
  title: 'Berlin meetup',
  start: '2027-01-12',
  end: '2027-01-12',
  city: 'Berlin',
  country: 'Germany',
  online: false,
  type: 'Meetup',
  organizer: 'PauseAI',
  cost: '',
  url: 'https://example.com/berlin',
  time: '19:00-21:00 CET',
  source: 'PauseAI',
  via: 'auto',
  addedAt: '2026-12-21T19:19:46.718Z',
  org: 'PauseAI',
  endorsedBy: ['pauseai'],
  ...over,
});

test('filters match the page: country, city, online, organizer, endorser', () => {
  const berlin = ev();
  const london = ev({ id: 'lon', city: 'London', country: 'UK', title: 'London', org: 'PauseAI UK', endorsedBy: ['pauseai'] });
  const online = ev({ id: 'on', city: '', country: '', online: true, title: 'Call', org: 'Other', endorsedBy: [] });
  const hybrid = ev({ id: 'hy', online: true, title: 'Hybrid' });
  const all = { place: '', org: '', endorser: '', incOnline: true };

  assert.equal(eventPasses(berlin, all), true);
  assert.equal(eventPasses(online, { ...all, incOnline: false }), false);
  assert.equal(eventPasses(hybrid, { ...all, place: 'c:Germany', incOnline: false }), true);
  assert.equal(eventPasses(london, { ...all, place: 'c:Germany' }), false);
  assert.equal(eventPasses(online, { ...all, place: 'c:Germany' }), true);
  assert.equal(eventPasses(online, { ...all, place: 'c:Germany', incOnline: false }), false);
  assert.equal(eventPasses(berlin, { ...all, place: 'p:Germany|Berlin' }), true);
  assert.equal(eventPasses(london, { ...all, place: 'p:Germany|Berlin' }), false);
  assert.equal(eventPasses(online, { ...all, place: '@online' }), true);
  assert.equal(eventPasses(berlin, { ...all, place: '@online' }), false);
  assert.equal(eventPasses(berlin, { ...all, org: 'PauseAI' }), true);
  assert.equal(eventPasses(berlin, { ...all, org: 'Firebell' }), false);
  assert.equal(eventPasses(berlin, { ...all, endorser: 'pauseai' }), true);
  assert.equal(eventPasses(online, { ...all, endorser: 'pauseai' }), false);
});

test('query params follow the page URLs, including org slugs', () => {
  const events = publishedEvents([
    { ...ev(), organizer: 'PauseAI', source: 'luma.com' },
    { ...ev({ id: 'x', organizer: 'Firebell', source: 'Firebell' }) },
  ], orgs);
  const filters = parseFilters({ place: 'c:Germany', org: 'pauseai', endorsedBy: 'stair', online: '0' }, events, orgs);
  assert.deepEqual(filters, { place: 'c:Germany', org: 'PauseAI', endorser: 'stair', incOnline: false });
  assert.equal(feedQuery(filters, orgs), 'place=c%3AGermany&org=pauseai&endorsedBy=stair&online=0');
  assert.equal(parseFilters({ place: '@online', online: '0' }, events, orgs).incOnline, true);
  assert.equal(parseFilters({ endorsedBy: 'no-such-org' }, events, orgs).endorser, '');
});

test('with a place chosen, a feed can have only the online events of that region, or only the others', () => {
  const call = (id, organizer) => ({ ...ev({ id, title: `Call ${id}`, organizer, source: 'x', city: '', country: '' }), online: true });
  const events = publishedEvents([ev({ id: 'berlin', city: 'Berlin', country: 'Germany' }), call('de', 'PauseAI Deutschland'), call('muc', 'PauseAI München'),
    call('wi', 'ControlAI Wisconsin'), call('any', 'BlueDot Impact')], orgs);
  const ids = (place, online) => { const f = parseFilters({ place, online }, events, orgs); return events.filter((e) => eventPasses(e, f)).map((e) => e.id).join(); };
  assert.equal(ids('c:Germany'), 'berlin,de,muc,wi,any');
  assert.equal(ids('c:Germany', 'region'), 'berlin,de,muc');
  assert.equal(ids('c:Germany', 'worldwide'), 'berlin,wi,any');
  assert.equal(ids('c:Germany', '0'), 'berlin');
  assert.equal(ids('p:Germany|Berlin', 'region'), 'berlin,de,muc', 'the region of a city is its whole country');
  assert.equal(ids('c:France', 'region'), 'de', 'a neighbor country gets a national group, not a city chapter');
  assert.equal(ids('p:Canada|Toronto', 'region'), '', 'a Wisconsin group is not one of Toronto');
  assert.equal(ids('s:USA|California', 'region'), '', 'a Wisconsin group is not one of California');
  assert.equal(ids('p:USA|San Francisco', 'region'), '');
  assert.equal(ids('s:USA|Wisconsin', 'region'), 'wi');
  assert.equal(ids('c:USA', 'region'), 'wi');
  assert.equal(ids('c:India', 'region'), '');
  assert.equal(ids('p:USA|Milwaukee', 'region'), 'wi', 'a group for the state is one of its city');
  assert.equal(ids('n:43.07,-89.40,40|Madison, WI, USA', 'region'), 'wi');
  assert.equal(ids('', 'region'), 'berlin,de,muc,wi,any', 'without a place there is no region');
  const f = parseFilters({ place: 'c:Germany', online: 'region' }, events, orgs);
  assert.equal(feedQuery(f, orgs), 'place=c%3AGermany&online=region');
  assert.equal(calendarName(f, orgs), 'AI Safety Events — Germany · Online in this region');
});

test('calendar names say which region and filters the feed covers', () => {
  assert.equal(calendarName({ place: '', org: '', endorser: '', incOnline: true }, orgs), 'AI Safety Events');
  assert.equal(calendarName({ place: 'p:USA|San Francisco', org: '', endorser: '', incOnline: true }, orgs), 'AI Safety Events — San Francisco');
  assert.equal(calendarName({ place: 'c:Germany', org: '', endorser: '', incOnline: false }, orgs), 'AI Safety Events — Germany · In person');
  assert.equal(calendarName({ place: '@online', org: '', endorser: 'stair', incOnline: true }, orgs), 'AI Safety Events — Online · Endorsed by STAIR');
});

test('subscribe links keep query params and use webcal for Google Calendar', () => {
  const feed = 'https://aisafetyevents.com/api/events.ics?place=p%3AUSA%7CSan+Francisco&online=0';
  const links = subscribeLinks(feed, 'AI Safety Events — San Francisco');
  assert.equal(links.webcal, 'webcal://aisafetyevents.com/api/events.ics?place=p%3AUSA%7CSan+Francisco&online=0');
  assert.equal(links.google, 'https://calendar.google.com/calendar/r?cid=' + encodeURIComponent(links.webcal));
  assert.match(links.google, /webcal%3A%2F%2Faisafetyevents.com%2Fapi%2Fevents.ics%3Fplace%3D/);
  assert.match(links.outlook, /^https:\/\/outlook\.live\.com\/calendar\/0\/addfromweb\?url=/);
  assert.match(links.office365, /^https:\/\/outlook\.office\.com\/calendar\/0\/addfromweb\?url=/);
  assert.ok(links.google.includes(encodeURIComponent('online=0')) || links.google.includes('online%3D0'));
});

test('ICS escaping, folding, UIDs, and required calendar properties', () => {
  assert.equal(escapeText('Talk; drinks, later\\n'), 'Talk\\; drinks\\, later\\\\n');
  const folded = foldLine('DESCRIPTION:' + 'é'.repeat(80));
  assert.ok(folded.includes('\r\n '));
  for (const line of folded.split('\r\n')) assert.ok(Buffer.byteLength(line, 'utf8') <= 75);

  const ics = buildCalendar([
    ev({ title: 'Safety; drinks, and a very long title that should fold across lines because calendar clients expect seventy-five octets' }),
  ], { place: 'c:Germany', org: '', endorser: '', incOnline: true }, { now: Date.parse('2026-12-23T20:00:00Z') });

  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /\r\nVERSION:2.0\r\n/);
  assert.match(ics, /\r\nPRODID:-\/\/aisafetyevents.com\/\/AI Safety Events\/\/EN\r\n/);
  assert.match(ics, /\r\nCALSCALE:GREGORIAN\r\n/);
  assert.match(ics, /\r\nMETHOD:PUBLISH\r\n/);
  assert.match(ics, /\r\nX-WR-CALNAME:AI Safety Events — Germany\r\n/);
  assert.match(ics, /\r\nREFRESH-INTERVAL;VALUE=DURATION:PT6H\r\n/);
  assert.match(ics, /\r\nX-PUBLISHED-TTL:PT6H\r\n/);
  assert.match(ics, /\r\nUID:event-2027-01-12-berlin-meetup@aisafetyevents.com\r\n/);
  assert.match(ics, /\r\nDTSTAMP:20261221T191946Z\r\n/);
  assert.match(ics, /\r\nLAST-MODIFIED:20261221T191946Z\r\n/);
  assert.match(ics, /\r\nSUMMARY:Safety\\; drinks\\, and a very long title/);
  assert.match(ics, /\r\nLOCATION:Berlin\\, Germany\r\n/);
  assert.match(ics, /\r\nURL:https:\/\/example.com\/berlin\r\n/);
  assert.match(ics.replace(/\r\n /g, ''), /Listed on https:\/\/aisafetyevents.com/);
  assert.match(ics, /\r\nEND:VCALENDAR\r\n$/);
  assert.equal(ics.includes('\n') && !ics.includes('\r\n'), false);

  const again = buildCalendar([ev()], { place: '', org: '', endorser: '', incOnline: true });
  assert.match(again, /UID:event-2027-01-12-berlin-meetup@aisafetyevents.com/);
});

test('timed events use UTC; events without a zone stay all-day', () => {
  const timed = buildCalendar([ev()], { place: '', org: '', endorser: '', incOnline: true });
  // 19:00 CET in January is 18:00 UTC.
  assert.match(timed, /\r\nDTSTART:20270112T180000Z\r\n/);
  assert.match(timed, /\r\nDTEND:20270112T200000Z\r\n/);

  const pacific = buildCalendar([
    ev({ city: 'San Francisco', country: 'USA', time: '16:00-18:00 PT', start: '2027-01-07', end: '2027-01-07' }),
  ], { place: '', org: '', endorser: '', incOnline: true });
  assert.match(pacific, /\r\nDTSTART:20270108T000000Z\r\n/);
  assert.match(pacific, /\r\nDTEND:20270108T020000Z\r\n/);

  const local = buildCalendar([
    ev({ time: '18:00-21:00', city: 'London', country: 'UK' }),
  ], { place: '', org: '', endorser: '', incOnline: true });
  assert.match(local, /\r\nDTSTART:20270112T180000Z\r\n/);

  const allDay = buildCalendar([
    ev({ time: '', start: '2027-02-01', end: '2027-02-03' }),
  ], { place: '', org: '', endorser: '', incOnline: true });
  assert.match(allDay, /\r\nDTSTART;VALUE=DATE:20270201\r\n/);
  assert.match(allDay, /\r\nDTEND;VALUE=DATE:20270204\r\n/);

  const unknown = parseEventTime(ev({ time: '19:00', city: '', country: '', online: true }));
  assert.equal(unknown.zone, '');
});

test('the feed omits events outside the chosen filters', () => {
  const ics = buildCalendar([
    ev(),
    ev({ id: 'sf', city: 'San Francisco', country: 'USA', title: 'SF night', time: '18:00 PT' }),
  ], { place: 'p:USA|San Francisco', org: '', endorser: '', incOnline: false });
  assert.match(ics, /SUMMARY:SF night/);
  assert.equal(ics.includes('Berlin meetup'), false);
});

test('calendar response headers are fit for subscriptions', () => {
  const h = calendarHeaders();
  assert.equal(h['content-type'], 'text/calendar; charset=utf-8');
  assert.match(h['cache-control'], /max-age=300/);
  assert.match(h['content-disposition'], /ai-safety-events\.ics/);
});

test('an event over several days takes whole days, and a night out does not', () => {
  const span = (x) => { const t = eventTimes(ev(x)); return `${t.start}/${t.end}`; };
  assert.equal(span({ end: '2027-01-14', time: '09:00 CET' }), '20270112/20270115');
  assert.equal(span({ end: '2027-01-14', time: '10:00–17:00 CET' }), '20270112/20270115');
  assert.equal(span({ end: '2027-01-13', time: '10:00–17:00 CET' }), '20270112/20270114');
  for (const end of ['2027-01-12', '2027-01-13']) assert.equal(span({ end, time: '22:00–01:00 CET' }), '20270112T210000Z/20270113T000000Z');
  assert.equal(span({ time: '19:00 CET' }), '20270112T180000Z/20270112T190000Z');
  assert.equal(span({ time: '' }), '20270112/20270113');
});

test('every way to save one event gives the same time', () => {
  const [e] = publishedEvents([{ ...ev(), status: 'published' }], orgs);
  assert.equal(e.save, '20270112T180000Z/20270112T200000Z');
  assert.equal(new URL(googleLink(e)).searchParams.get('dates'), e.save);
  const file = buildEvent(e);
  assert.match(file, /\r\nDTSTART:20270112T180000Z\r\nDTEND:20270112T200000Z\r\n/);
  assert.equal(file.match(/BEGIN:VEVENT/g).length, 1);
  assert.ok(!file.includes('X-WR-CALNAME'), 'an app would make a new calendar for it');
  assert.ok(file.replace(/\r\n /g, '').includes(`https://aisafetyevents.com/event/${e.id}`));
});
