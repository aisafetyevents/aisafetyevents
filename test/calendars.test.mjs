import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../public/calendars.js', import.meta.url), 'utf8');
const { calendarSource, calendarIssue } = new Function(`${src};return {calendarSource,calendarIssue}`)();

test('the address tells what kind of calendar it is', () => {
  const kinds = {
    'https://luma.com/mox': 'luma', ' https://lu.ma/safeai ': 'luma', 'https://luma.com/calendar/cal-abc': 'luma',
    'https://api.lu.ma/ics/get?entity=calendar&id=cal-abc': 'ics', 'webcal://club.example/events.ics': 'ics',
    'https://calendar.google.com/calendar/ical/x%40group.calendar.google.com/public/basic.ics': 'ics',
    'https://calendar.google.com/calendar/embed?src=x%40group.calendar.google.com': 'google',
    'https://www.eventbrite.co.uk/o/hub-123': 'jsonld', 'https://club.example/events': 'html',
  };
  for (const [url, kind] of Object.entries(kinds)) assert.equal(calendarSource(url).kind, kind, url);
  assert.deepEqual([calendarSource('https://www.meetup.com/de-DE/some-group/events/123/').url, calendarSource('https://meetup.com/some-group').kind], ['https://www.meetup.com/some-group/', 'meetup']);
});

test('single events, private addresses and closed platforms are turned away with a reason', () => {
  for (const url of ['', 'luma.com/mox', 'http://club.example', 'javascript:alert(1)', 'https://user:pw@club.example/', 'https://luma.com/event/evt-1', 'https://luma.com/', 'https://www.meetup.com/find/',
    'https://calendar.google.com/calendar/u/0/r', 'https://www.eventbrite.com/e/one-event-1', 'https://partiful.com/e/abc', 'https://discord.gg/x']) assert.ok(calendarSource(url).error, url);
  assert.match(calendarSource('https://calendar.google.com/calendar/ical/me%40gmail.com/private-0a1b/basic.ics').error, /private address/);
});

test('the issue is filled in, and its line is one that sources.json takes', () => {
  const link = new URL(calendarIssue({ name: 'AI "Safety" & Co', url: 'https://luma.com/x', kind: 'luma', place: 'Berlin, Germany', tz: 'Europe/Berlin' }));
  assert.equal(link.origin + link.pathname, 'https://github.com/aisafetyevents/aisafetyevents/issues/new');
  assert.deepEqual(JSON.parse(link.searchParams.get('line')), { name: 'AI "Safety" & Co', url: 'https://luma.com/x', kind: 'luma', home: 'Europe/Berlin' });
  const form = readFileSync(new URL('../.github/ISSUE_TEMPLATE/' + link.searchParams.get('template'), import.meta.url), 'utf8');
  for (const id of ['name', 'url', 'place', 'tz', 'line']) assert.match(form, new RegExp(`id: ${id}\\n`), id);
});
