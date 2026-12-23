import { test } from 'node:test';
import assert from 'node:assert/strict';
import { icsFeed, extract, datedEvents } from '../pipeline/extract.mjs';
import { normalize, findDuplicate } from '../lib/normalize.js';
import { collapseDuplicates } from '../lib/dedupe.js';

const today = '2026-12-23';
const feed = (...events) => 'BEGIN:VCALENDAR\r\n' + events.map((lines) => ['BEGIN:VEVENT', ...lines, 'END:VEVENT'].join('\r\n')).join('\r\n') + '\r\nEND:VCALENDAR';
const weekly = ['UID:abc123@google.com', 'SUMMARY:Reading group', 'DTSTART;TZID=America/New_York:20260909T180000', 'DTEND;TZID=America/New_York:20260909T193000'];
const starts = (ics, opts = {}) => [...icsFeed(ics, { today, ...opts }).refs.values()].flatMap((r) => r.times.map((t) => t.start.day || new Date(t.start.ms).toISOString().slice(0, 16)));

test('a series that began months ago is listed, at the same local hour across a clock change', () => {
  const days = starts(feed([...weekly, 'RRULE:FREQ=WEEKLY;BYDAY=WE']));
  assert.equal(days[0], '2026-12-23T23:00');
  assert.equal(days.at(-1), '2027-03-17T22:00', 'summer time starts on 14 March');
  assert.equal(days.length, 13, '90 days ahead');
});

test('UNTIL, COUNT and INTERVAL end or thin out a series', () => {
  const rule = (r) => starts(feed([...weekly, `RRULE:${r}`]));
  assert.deepEqual(rule('FREQ=WEEKLY;UNTIL=20261216T230000Z'), [], 'over before today');
  assert.deepEqual(rule('FREQ=WEEKLY;UNTIL=20261230T230000Z'), ['2026-12-23T23:00', '2026-12-30T23:00'], 'the last moment counts');
  assert.deepEqual(rule('FREQ=WEEKLY;UNTIL=20261230T225959Z'), ['2026-12-23T23:00']);
  assert.deepEqual(rule('FREQ=WEEKLY;COUNT=16'), ['2026-12-23T23:00'], '16 weeks from 9 September');
  assert.deepEqual(rule('FREQ=WEEKLY;INTERVAL=4').slice(0, 2), ['2026-12-30T23:00', '2027-01-27T23:00']);
});

test('EXDATE takes a date out, and marks it cancelled in case it is on the site', async () => {
  const ics = feed([...weekly, 'RRULE:FREQ=WEEKLY;COUNT=18', 'EXDATE;TZID=America/New_York:20261230T180000']);
  const found = await extract({ name: 'Club', url: 'https://a.example' }, icsFeed(ics, { today }), today, async () => ({ events: [{ ref: 1, title: 'Reading group', relevant: true, confidence: 1 }] }));
  assert.deepEqual(found.map((e) => [e.start, e.title]), [['2026-12-23', 'Reading group'], ['2026-12-30', 'Cancelled: Reading group'], ['2027-01-06', 'Reading group']]);
  assert.equal(starts(feed([...weekly, 'RRULE:FREQ=WEEKLY;COUNT=18', 'EXDATE;VALUE=DATE:20261230'])).length, 3, 'a day without a time');
});

test('RECURRENCE-ID moves, renames or cancels one date', () => {
  const rule = 'RRULE:FREQ=WEEKLY;COUNT=19';
  const change = (id, ...lines) => ['UID:abc123@google.com', `RECURRENCE-ID;TZID=America/New_York:${id}T180000`, ...lines];
  const ics = feed([...weekly, rule],
    change('20261230', 'SUMMARY:Reading group', 'DTSTART;TZID=America/New_York:20261231T170000', 'DTEND;TZID=America/New_York:20261231T180000'),
    change('20270106', 'SUMMARY:Guest talk on evals', 'DTSTART;TZID=America/New_York:20270106T180000'),
    change('20270113', 'STATUS:CANCELLED'));
  const { groups } = datedEvents(ics, today);
  const list = groups.flatMap((g) => g.times.map((t) => `${new Date(t.start.ms).toISOString().slice(0, 16)} ${g.ev.SUMMARY}${t.cancelled ? ' x' : ''}`)).sort();
  assert.deepEqual(list, ['2026-12-23T23:00 Reading group', '2026-12-31T22:00 Reading group', '2027-01-06T23:00 Guest talk on evals', '2027-01-13T23:00 Reading group x']);
});

test('THISANDFUTURE changes a date and all later ones', () => {
  const ics = feed([...weekly, 'RRULE:FREQ=WEEKLY;COUNT=19'],
    ['UID:abc123@google.com', 'RECURRENCE-ID;RANGE=THISANDFUTURE;TZID=America/New_York:20270106T180000', 'SUMMARY:Reading group', 'DTSTART;TZID=America/New_York:20270107T190000', 'DTEND;TZID=America/New_York:20270107T200000']);
  assert.deepEqual(starts(ics), ['2026-12-23T23:00', '2026-12-30T23:00', '2027-01-08T00:00', '2027-01-15T00:00']);
});

test('RDATE, DURATION, all-day series and rare meetings', () => {
  assert.deepEqual(starts(feed([...weekly.slice(0, 3), 'DURATION:PT1H', 'RDATE;TZID=America/New_York:20270105T180000,20270202T180000'])), ['2027-01-05T23:00', '2027-02-02T23:00']);
  assert.deepEqual(starts(feed(['SUMMARY:Retreat', 'DTSTART;VALUE=DATE:20250110', 'DTEND;VALUE=DATE:20250112', 'RRULE:FREQ=YEARLY'])), ['2027-01-10']);
  assert.deepEqual(starts(feed(['SUMMARY:Yearly summit', 'DTSTART;VALUE=DATE:20250910', 'RRULE:FREQ=YEARLY'])), ['2027-09-10'], 'the next date shows although it is far off');
  assert.deepEqual(starts(feed(['SUMMARY:First Thursday', 'DTSTART:20260903T170000Z', 'RRULE:FREQ=MONTHLY;BYDAY=1TH'])), ['2027-01-07T17:00', '2027-02-04T17:00', '2027-03-04T17:00']);
});

test('a rule that cannot be read is reported, and its first date still counts', () => {
  const content = icsFeed(feed(['SUMMARY:Odd', 'DTSTART:20270103T170000Z', 'RRULE:FREQ=SOMETIMES']), { today });
  assert.equal(content.refs.size, 1);
  assert.match(content.problems[0], /"Odd" repeats in a way that could not be read/);
});

test('each date of a Google series has its own page, so none is lost for want of a link', async () => {
  const url = 'https://calendar.google.com/calendar/ical/club%40group.calendar.google.com/public/basic.ics';
  const content = icsFeed(feed([...weekly, 'RRULE:FREQ=WEEKLY;COUNT=17'], ['UID:other9@google.com', 'SUMMARY:Social', 'DTSTART:20261223T233000Z']), { today, url });
  const found = await extract({ name: 'Club', url }, content, today, async () => ({ events: [{ ref: 1, title: 'Reading group', tz: 'America/New_York' }, { ref: 2, title: 'Social', tz: 'America/New_York' }] }));
  const events = found.map((r) => normalize(r, { base: url, today }));
  assert.ok(events.every(Boolean));
  assert.equal(new Set(events.map((e) => e.url)).size, 3);
  const eid = (u) => Buffer.from(new URL(u).searchParams.get('eid'), 'base64').toString();
  assert.deepEqual(events.map((e) => eid(e.url)), ['abc123_20261223T230000Z club@g', 'abc123_20261230T230000Z club@g', 'other9 club@g']);
  assert.equal(findDuplicate(events[2], [events[0]]), null, 'two events of one evening');
});

test('the dates of a daily series on one page stay apart, and a slipped copy still goes', () => {
  const day = (start, time) => ({ title: 'Coworking week', url: 'https://luma.com/cowork', start, end: start, time });
  assert.equal(collapseDuplicates([day('2027-01-04', '10:00–16:00 PT'), day('2027-01-05', '10:00–16:00 PT')]).events.length, 2);
  assert.equal(collapseDuplicates([day('2027-01-04', '17:00–18:00 PT'), day('2027-01-05', '01:00–02:00 UTC')]).events.length, 1);
});

test('a reminder inside an event does not replace its description', () => {
  const ics = feed(['SUMMARY:Talk', 'DTSTART:20270103T170000Z', 'DESCRIPTION:https://luma.com/abc123', 'BEGIN:VALARM', 'DESCRIPTION:This is an event reminder', 'END:VALARM']);
  assert.equal([...icsFeed(ics, { today }).refs.values()][0].url, 'https://luma.com/abc123');
});
