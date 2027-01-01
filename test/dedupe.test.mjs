import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collapseDuplicates, findShiftedDuplicate, heldPost, rowFor, sameListing } from '../lib/dedupe.js';
import { listedEvents } from '../lib/listed.js';
import { buildCalendar } from '../lib/calendar.js';
import { extract, localizeUtcEvent } from '../pipeline/extract.mjs';

const talk = (over) => ({
  title: 'Talk to family over the holidays about the AI emergency',
  url: 'https://partiful.com/e/iHt0Tasz5NOlAZVxNCvF',
  online: true,
  type: 'Action',
  city: '',
  country: '',
  organizer: 'Firebell',
  via: 'auto',
  ...over,
});

const liveTalk = [
  talk({
    id: '2025-12-24-talk-to-family-over-the-holidays-about-the-ai-emergency',
    start: '2025-12-24', end: '2026-12-24', time: '03:00 UTC', source: 'Firebell',
    organizer: 'Katja', addedAt: '2026-12-21T19:19:46.718Z',
  }),
  talk({
    id: '2026-12-23-talk-to-family-over-the-holidays-about-the-ai-emergency',
    start: '2026-12-23', end: '2026-12-23', time: '19:00 PT', source: 'firebell.ai',
    addedAt: '2026-12-21T18:28:27.742Z',
  }),
  talk({
    id: '2026-12-24-talk-to-family-over-the-holidays-about-the-ai-emergency',
    start: '2026-12-24', end: '2026-12-24', time: '03:00 UTC', source: 'Firebell',
    organizer: 'Katja (Firebell)', addedAt: '2026-12-22T01:31:27.998Z',
  }),
];

const liveQa = [
  {
    id: '2026-12-24-the-ai-emergency-pre-christmas-q-a',
    title: 'The AI emergency: pre-Christmas Q&A',
    start: '2026-12-24', end: '2026-12-24', time: '17:30 PT',
    url: 'https://partiful.com/e/SBza8O7vfd0mGLqWF5dH', source: 'firebell.ai',
    organizer: 'Firebell', online: true, type: 'Talk', via: 'auto',
    addedAt: '2026-12-21T18:28:27.774Z',
  },
  {
    id: '2026-12-25-the-ai-emergency-pre-christmas-q-a',
    title: 'The AI emergency: pre-Christmas Q&A',
    start: '2026-12-25', end: '2026-12-25', time: '01:30 UTC',
    url: 'https://partiful.com/e/SBza8O7vfd0mGLqWF5dH', source: 'Firebell',
    organizer: 'Katja', online: true, type: 'Talk', via: 'auto',
    addedAt: '2026-12-21T19:19:46.740Z',
  },
];

const liveMox = [
  {
    id: '2027-01-07-meetup-academics-pivoting-to-ai-safety-phd-gauging-interest',
    title: 'Meetup: Academics pivoting to AI Safety (PhD) - Gauging interest',
    start: '2027-01-07', end: '2027-01-07', time: '18:30-20:00 PT',
    url: 'https://luma.com/event/evt-GN6FCtg6Pp73dCC', source: 'Mox',
    organizer: 'Mox', online: true, type: 'Meetup', via: 'auto',
    addedAt: '2026-12-22T14:26:33.195Z',
  },
  {
    id: '2027-01-08-meetup-academics-pivoting-to-ai-safety-phd-gauging-interest',
    title: 'Meetup: Academics pivoting to AI Safety (PhD) - Gauging interest',
    start: '2027-01-08', end: '2027-01-08', time: '02:30-04:00 UTC',
    url: 'https://luma.com/event/evt-GN6FCtg6Pp73dCC', source: 'Mox',
    organizer: 'Mox', online: true, type: 'Meetup', via: 'auto',
    addedAt: '2026-12-23T14:07:10.942Z',
  },
];

const weekly = [0, 7, 14].map((n) => ({
  id: `weekly-${n}`,
  title: 'Weekly pauseAI Belgium online',
  start: new Date(Date.parse('2026-12-21T00:00:00Z') + n * 864e5).toISOString().slice(0, 10),
  end: new Date(Date.parse('2026-12-21T00:00:00Z') + n * 864e5).toISOString().slice(0, 10),
  time: '18:00-19:00 CET',
  url: 'https://pauseai.info/',
  source: 'PauseAI Belgium (Luma ICS)',
  organizer: 'PauseAI',
  online: true,
  type: 'Meetup',
  via: 'auto',
}));

test('the three live Talk to family copies collapse to the local-time row', () => {
  const { events, dropped } = collapseDuplicates(liveTalk);
  assert.equal(events.length, 1);
  assert.equal(dropped.length, 2);
  assert.equal(events[0].id, '2026-12-23-talk-to-family-over-the-holidays-about-the-ai-emergency');
  assert.equal(events[0].start, '2026-12-23');
  assert.equal(events[0].time, '19:00 PT');
});

test('the pre-Christmas Q&A UTC copy collapses onto the Pacific listing', () => {
  const { events } = collapseDuplicates(liveQa);
  assert.equal(events.length, 1);
  assert.equal(events[0].start, '2026-12-24');
  assert.equal(events[0].time, '17:30 PT');
});

test('the Mox Luma UTC copy collapses onto the Pacific listing', () => {
  const { events } = collapseDuplicates(liveMox);
  assert.equal(events.length, 1);
  assert.equal(events[0].start, '2027-01-07');
  assert.equal(events[0].time, '18:30-20:00 PT');
});

test('weekly events that share a URL stay separate when they are a week apart', () => {
  const { events, dropped } = collapseDuplicates(weekly);
  assert.equal(events.length, 3);
  assert.equal(dropped.length, 0);
  assert.equal(sameListing(weekly[0], weekly[1]), false);
  assert.equal(findShiftedDuplicate(weekly[1], [weekly[0]]), null);
});

test('VASH weekly meetups eight days apart stay separate', () => {
  const rows = [
    { title: '[VASH] Vancouver AI Safety Weekly Meetup & Coworking', start: '2026-12-30', end: '2026-12-30', url: 'https://api.lu.ma/ics/get?entity=calendar&id=cal-EjFNZF4RWHWwDan', time: '16:30-18:30 PST' },
    { title: '[VASH] Vancouver AI Safety Weekly Meetup & Coworking', start: '2027-01-07', end: '2027-01-07', url: 'https://api.lu.ma/ics/get?entity=calendar&id=cal-EjFNZF4RWHWwDan', time: '16:30-18:30 PST' },
  ];
  assert.equal(collapseDuplicates(rows).events.length, 2);
});

test('/api/events and /api/events.ics both return the deduplicated list', () => {
  const rows = [...liveTalk, ...liveQa, ...liveMox, ...weekly].map((e) => ({ ...e, status: 'published', dedupeKey: e.start + '|' + e.title }));
  const listed = listedEvents(rows);
  const titles = listed.map((e) => e.title);
  assert.equal(titles.filter((t) => t === liveTalk[0].title).length, 1);
  assert.equal(titles.filter((t) => t === liveQa[0].title).length, 1);
  assert.equal(titles.filter((t) => t === liveMox[0].title).length, 1);
  assert.equal(titles.filter((t) => t === weekly[0].title).length, 3);
  assert.equal(listed.find((e) => e.title === liveTalk[0].title).time, '19:00 PT');
  assert.equal(listed.find((e) => e.title === liveQa[0].title).time, '17:30 PT');
  assert.equal(listed.find((e) => e.title === liveMox[0].title).time, '18:30-20:00 PT');
  assert.ok(listed.every((e) => e.status === undefined && e.dedupeKey === undefined && Array.isArray(e.endorsedBy)));

  const ics = buildCalendar(listed, { place: '', org: '', endorser: '', incOnline: true }).replace(/\r\n /g, '');
  assert.equal((ics.match(/SUMMARY:Talk to family over the holidays about the AI emergency/g) || []).length, 1);
  assert.equal((ics.match(/SUMMARY:The AI emergency: pre-Christmas Q&A/g) || []).length, 1);
  assert.equal((ics.match(/SUMMARY:Meetup: Academics pivoting to AI Safety \(PhD\) - Gauging interest/g) || []).length, 1);
  assert.equal((ics.match(/SUMMARY:Weekly pauseAI Belgium online/g) || []).length, 3);
  assert.match(ics, /UID:event-2026-12-23-talk-to-family-over-the-holidays-about-the-ai-emergency@aisafetyevents.com/);
});

test('a Firebell page read in Pacific time converts leftover UTC clocks', async () => {
  assert.deepEqual(
    [localizeUtcEvent({ start: '2026-12-24', end: '2026-12-24', time: '03:00 UTC' }, 'America/Los_Angeles').start,
      localizeUtcEvent({ start: '2026-12-24', end: '2026-12-24', time: '03:00 UTC' }, 'America/Los_Angeles').time],
    ['2026-12-23', '19:00 PT'],
  );
  const ask = async () => ({
    events: [{
      title: 'Talk to family over the holidays about the AI emergency',
      start: '2026-12-24', end: '2026-12-24', time: '03:00 UTC',
      url: 'https://partiful.com/e/iHt0Tasz5NOlAZVxNCvF', relevant: true, confidence: 0.9,
    }],
  });
  const [e] = await extract({ name: 'Firebell', url: 'https://firebell.ai/#calendar', tz: 'America/Los_Angeles' }, 'PAGE TEXT: ...', '2026-12-23', ask);
  assert.equal(e.start, '2026-12-23');
  assert.equal(e.time, '19:00 PT');
});

test('one campaign page with a like-named march in several countries keeps every march', () => {
  const march = (city, country, start = '2027-03-13') => ({ title: 'March to Freeze AI', url: 'https://marchtofreeze.ai/', start, end: start, city, country });
  assert.equal(collapseDuplicates([march('Paris', 'France'), march('London', 'UK'), march('London', 'United Kingdom')]).events.length, 2);
  assert.equal(collapseDuplicates([march('Berkeley', 'USA'), march('Boston', 'USA', '2027-03-14')]).events.length, 2);
});

test('one page a day apart is one event, also with the words of its title in another order', () => {
  const at = (title, start, city) => ({ title, start, end: start, city, country: 'Canada', time: '', url: 'https://www.aialign.net/en/symposium/intellisym-2027' });
  assert.ok(sameListing(at('IntelliSym 2027: AAAI-27 Workshop on Intelligence Symbiosis', '2027-02-22', 'Montréal'), at('IntelliSym 2027: Intelligence Symbiosis Workshop at AAAI-27', '2027-02-23', 'Montreal')));
});

test("the row with the event's own page comes before a like title on the day the feed gives in UTC", () => {
  const canada = { id: 'canada', title: 'Canada AI Safety: January Meetup', start: '2027-01-06', end: '2027-01-06', time: '16:00–18:00 PT', online: true, url: 'https://luma.com/ehxg74ha' };
  const canberra = { id: 'canberra', title: "January '27 meetup: AI Safety Canberra", start: '2027-01-07', end: '2027-01-07', time: '16:30', online: false, city: 'Canberra', country: 'Australia', url: 'https://www.facebook.com/share/1FBmopKTmN/' };
  const fed = { title: 'Canada AI Safety - January Meetup!', start: '2027-01-07', end: '2027-01-07', time: '00:00–02:00 UTC', online: true, city: '', country: '', url: 'https://luma.com/ehxg74ha', dedupeKey: '' };
  assert.equal(rowFor(fed, [canberra, canada], [canada]).id, 'canada');
  // Without a row of its own, or with the several dates of a series, the title and the day still decide.
  assert.equal(rowFor({ ...canada, id: '', url: 'https://allai.events/event/canada' }, [canberra, canada]).id, 'canada');
  assert.equal(rowFor({ ...canada, start: '2027-01-13', end: '2027-01-13' }, [canberra, canada, { ...canada, id: 'next', start: '2027-01-13', end: '2027-01-13' }], [canada, { ...canada, id: 'next' }]).id, 'next');
  assert.equal(rowFor({ ...fed, title: 'Something else', url: 'https://luma.com/x' }, [canberra, canada]), null);
});

test('the list compares only rows that can be copies, and gives what comparing all of them gives', () => {
  const row = (i, more) => ({ id: `${i}`, title: `Evening ${i % 40}`, url: `https://example.org/${i % 40}`, start: '2027-03-01', end: '2027-03-01', city: '', country: '', time: '', ...more });
  const rows = Array.from({ length: 200 }, (_, i) => row(i, i % 3 ? { start: '2027-03-02', end: '2027-03-02' } : i % 5 ? {} : { city: 'Oslo', country: 'Norway' }));
  rows.push(row(900, { title: 'The' }), row(901, { title: 'The' }), row(902, { url: '' }), row(903, { url: '' }));
  const { events, dropped } = collapseDuplicates(rows);
  const apart = rows.filter((e, i) => !rows.slice(0, i).some((x) => sameListing(x, e)));
  assert.equal(events.length + dropped.length, rows.length);
  assert.equal(events.length, apart.length);
  // Every visit runs this. Looking at each title again for every other row took over half a second with 486 events.
  let reads = 0;
  const counted = rows.map(({ title, ...e }) => Object.defineProperty({ ...e }, 'title', { enumerable: true, get() { reads++; return title; } }));
  collapseDuplicates(counted);
  assert.ok(reads < rows.length * 20, `${reads} reads of ${rows.length} titles`);
});

test('a pending post does not hide a checked application window', () => {
  const pending = {
    id: '2027-11-20-apply-to-ai-safety-camp', title: 'Apply to AI Safety Camp',
    start: '2027-11-20', end: '2027-11-20', url: 'https://www.aisafety.camp/',
    status: 'pending', via: 'post', time: '', city: '', country: '',
  };
  const checked = {
    id: '2027-11-15-apply-to-ai-safety-camp', title: 'Apply to AI Safety Camp',
    start: '2027-11-15', end: '2027-11-29', url: 'https://www.aisafety.camp/',
    status: 'published', via: 'auto', time: '', city: '', country: '',
    organizer: 'AI Safety Camp', cost: 'By application', applyBy: '2027-11-29', type: 'Fellowship',
  };
  assert.equal(heldPost(pending), true);
  assert.equal(heldPost(checked), false);
  assert.equal(heldPost({ ...pending, status: 'pending', via: 'auto' }), false);
  assert.ok(sameListing(checked, pending));
  const collapsed = collapseDuplicates([pending, checked].filter((row) => !heldPost(row)));
  assert.equal(collapsed.events.length, 1);
  assert.equal(collapsed.events[0].id, checked.id);
  assert.equal(rowFor(checked, collapsed.events).id, checked.id);
});
