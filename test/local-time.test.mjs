import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localTimes, momentOf, otherMoment, parseIcsTime, validZone, zoneLabel } from '../lib/time.js';
import { corrections, eventPage, normalize } from '../lib/normalize.js';
import { extract, feedPages, icsFeed } from '../pipeline/extract.mjs';

const at = (s) => Date.parse(s);

test('an evening in the Americas stays on its own date', () => {
  assert.deepEqual(localTimes(at('2026-12-21T01:30Z'), at('2026-12-21T08:00Z'), 'America/Los_Angeles'), { start: '2026-12-20', end: '2026-12-20', time: '17:30–00:00 PT' });
  assert.deepEqual(localTimes(at('2027-01-07T00:00Z'), at('2027-01-07T02:00Z'), 'America/Los_Angeles'), { start: '2027-01-06', end: '2027-01-06', time: '16:00–18:00 PT' });
  assert.deepEqual(localTimes(at('2027-01-06T23:30Z'), NaN, 'America/Sao_Paulo'), { start: '2027-01-06', end: '2027-01-06', time: '20:30 Sao Paulo time' });
});

test('a morning in Asia or Australia is already the next date', () => {
  assert.deepEqual(localTimes(at('2027-01-06T23:00Z'), at('2027-01-07T01:00Z'), 'Australia/Sydney'), { start: '2027-01-07', end: '2027-01-07', time: '10:00–12:00 Sydney time' });
});

test('events of several days keep their last day and show only the start time', () => {
  assert.deepEqual(localTimes(at('2027-01-29T09:00Z'), at('2027-01-31T17:00Z'), 'Europe/Lisbon'), { start: '2027-01-29', end: '2027-01-31', time: '09:00 Lisbon time' });
  assert.equal(localTimes(at('2027-01-29T10:00Z'), at('2027-02-01T00:00Z'), 'Europe/Lisbon').end, '2027-01-31', 'until midnight');
  assert.equal(localTimes(at('2027-01-28T23:00Z'), at('2027-01-29T23:00Z'), 'Europe/Berlin').end, '2027-01-29', 'one whole day');
});

test('Vancouver no longer changes its clocks (this fails if the time zone data of Node is out of date)', () => {
  assert.equal(localTimes(at('2027-01-08T00:30Z'), at('2027-01-08T02:30Z'), 'America/Vancouver').time, '17:30–19:30 Vancouver time');
  assert.equal(localTimes(at('2027-07-08T00:30Z'), NaN, 'America/Vancouver').time, '17:30 PT');
});

test('a row in "PT" for Vancouver gets the zone of the organizer\'s feed', () => {
  assert.equal(otherMoment('2026-12-26', '16:00-18:00 PT', 'America/Vancouver'), true);
  assert.equal(otherMoment('2027-07-10', '16:00-18:00 PT', 'America/Vancouver'), false, 'the same in summer');
  assert.equal(otherMoment('2026-12-26', '16:00–18:00 PT, City Hall', 'America/Los_Angeles'), false);
  assert.equal(otherMoment('2026-12-26', '16:00–18:00 CET', 'Europe/Stockholm'), false, 'another name for the same time');
  assert.equal(otherMoment('2026-12-26', '16:00–18:00 Vancouver time', 'America/Vancouver'), false);
  assert.equal(otherMoment('2026-12-26', '16:00', 'America/Vancouver'), false, 'no zone given');

  const page = 'https://www.meetup.com/vancouver-discussing-ai-safety-and-existential-risk/events/317729461/';
  const e = normalize({ title: 'ASI Existential Threat Discussion', start: '2026-12-26', time: '16:00–18:00 Vancouver time', city: 'Vancouver', country: 'Canada', url: page });
  const row = { ...e, id: 'asi', via: 'auto', status: 'published', time: '16:00-18:00 PT' };
  const raw = { utcDay: '2026-12-26', utcClock: '23:00', tz: 'America/Vancouver', tzKnown: true };
  assert.deepEqual(corrections(e, raw, [row]), { fixes: [{ row, set: { time: '16:00–18:00 Vancouver time' } }], drop: [] });
  assert.deepEqual(corrections(e, { ...raw, tzKnown: false }, [row]).fixes, [], 'a zone the model guessed is no proof');
  assert.deepEqual(corrections(e, raw, [{ ...row, via: 'post' }]).fixes, [], 'posted by a person');
  assert.deepEqual(corrections(e, raw, [{ ...row, time: '16:00–18:00 Vancouver time' }]).fixes, [], 'right already');
});

test('zone names follow the season', () => {
  assert.equal(zoneLabel('Europe/Berlin', at('2027-01-10')), 'CET');
  assert.equal(zoneLabel('Europe/Berlin', at('2027-07-10')), 'CEST');
  assert.equal(zoneLabel('Europe/London', at('2027-07-10')), 'UK time');
});

test('feed times: UTC, a named zone, all day, no zone, and nonsense', () => {
  assert.deepEqual(parseIcsTime('20270112T180000Z'), { ms: at('2027-01-12T18:00Z'), tz: '' });
  assert.deepEqual(parseIcsTime('20270112T190000', ';TZID=Europe/Berlin'), { ms: at('2027-01-12T18:00Z'), tz: 'Europe/Berlin' });
  assert.deepEqual(parseIcsTime('20270112T190000', ';TZID=UTC'), { ms: at('2027-01-12T19:00Z'), tz: '' });
  assert.deepEqual(parseIcsTime('20270112', ';VALUE=DATE'), { day: '2027-01-12' });
  assert.deepEqual(parseIcsTime('20270112T190000', ';TZID=Romance Standard Time'), { day: '2027-01-12', clock: '19:00' });
  assert.equal(parseIcsTime('soon'), null);
});

test('the day the clocks change', () => {
  assert.equal(momentOf('2027-03-14', '09:00', 'America/New_York'), at('2027-03-14T13:00Z'));
  assert.equal(momentOf('2027-03-13', '09:00', 'America/New_York'), at('2027-03-13T14:00Z'));
});

test('only real zones are accepted', () => {
  assert.equal(validZone('America/New_York'), 'America/New_York');
  for (const tz of ['', null, 'PT', 'Mars/Base', 'America']) assert.equal(validZone(tz), '');
});

const answer = (r) => async () => ({ events: [{ ref: 1, relevant: true, confidence: 1, type: 'Meetup', ...r }] });
const feed = (lines) => ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', ...lines, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');

test('a zone that puts an online call in the middle of the night is a wrong guess', async () => {
  const ics = feed(['DTSTART:20270107T000000Z', 'DTEND:20270107T020000Z', 'UID:evt-a@events.lu.ma', 'SUMMARY:Canada AI Safety Meetup', 'DESCRIPTION:https://luma.com/ehxg74ha']);
  const read = async (more, opts) => (await extract({ name: 'x', url: 'https://x.org' }, icsFeed(ics, { today: '2027-01-01', ...opts }), '2027-01-01', answer(more)))[0];
  const guessed = { title: 'Canada AI Safety Meetup', format: 'online', tz: 'Europe/London' };
  assert.equal((await read(guessed)).time, '00:00–02:00 UTC');
  const home = await read(guessed, { home: 'America/New_York' });
  assert.deepEqual([home.start, home.time], ['2027-01-06', '19:00–21:00 ET']);
  assert.equal((await read({ ...guessed, tz: 'America/Los_Angeles' })).time, '16:00–18:00 PT');
});

test('a Google Calendar row stored in UTC gets the local time', async () => {
  const url = 'https://calendar.google.com/calendar/ical/abc%40group.calendar.google.com/public/basic.ics';
  const ics = feed(['DTSTART:20270108T230000Z', 'DTEND:20270111T160000Z', 'UID:retreat1@google.com', 'SUMMARY:UChicago AI Safety Retreat']);
  const content = icsFeed(ics, { today: '2027-01-01', tz: 'America/Chicago', url });
  const [raw] = await extract({ name: 'UChicago', url }, content, '2027-01-01', answer({ title: 'UChicago AI Safety Retreat', format: 'in person' }));
  const e = normalize({ ...raw, source: 'UChicago' }, { base: url });
  const row = { ...e, time: '23:00 UTC to 16:00 UTC (Jan 11); local time not stated' };
  const { fixes, drop } = corrections(e, raw, [row], feedPages(content.refs).map((p) => eventPage(p.url)));
  assert.deepEqual([fixes.map((f) => f.set), drop], [[{ time: '17:00 CT' }], []]);
});
