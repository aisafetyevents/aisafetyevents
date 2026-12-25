import { test } from 'node:test';
import assert from 'node:assert/strict';
import { discover, discoveryBody } from '../pipeline/discover.mjs';
import { calendarLinks, eventPages, kindOf, likely, sourceKey } from '../pipeline/leads.mjs';

const ics = (name, ...titles) => ['BEGIN:VCALENDAR', `X-WR-CALNAME:${name}`, ...titles.flatMap((t, i) => ['BEGIN:VEVENT', `UID:evt-${i}@x`, 'DTSTART:20270105T180000Z', 'DTEND:20270105T190000Z', `SUMMARY:${t}`, 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n');
const lumaPage = (id) => `<a href="luma://calendar/${id}">open</a>`;

const web = {
  'https://luma.com/one': lumaPage('cal-1'),
  'https://luma.com/two': lumaPage('cal-2'),
  'https://site.example/': '<a href="/about">About</a> <a href="/events">What is on</a>',
  'https://site.example/events': '<iframe src="https://lu.ma/embed/calendar/cal-3/events?lt=light"></iframe>',
  'https://paper.example/': '<a href="/agenda">Agenda</a>',
  'https://paper.example/agenda': 'Reading group on Mondays',
  'https://luma.com/abc123': lumaPage('cal-4'),
  'https://api.lu.ma/ics/get?entity=calendar&id=cal-2': ics('Two [x](y) @a', 'AI safety social', 'AI alignment reading group'),
  'https://api.lu.ma/ics/get?entity=calendar&id=cal-3': ics('Three', 'AI governance night'),
  'https://api.lu.ma/ics/get?entity=calendar&id=cal-4': ics('Startup Hub', 'Pitch night', 'Founders breakfast', 'Hiring fair', 'AI safety for founders'),
};
const load = async (url) => { if (!(url in web)) throw new Error('HTTP 404'); return web[url]; };
const community = (name, joinLink, extra = {}) => ({ name, joinLink, activityLevel: 'Active', ...extra });

test('groups are followed to their calendar, also through their website, and nothing is left out quietly', async () => {
  const found = await discover({
    today: '2026-12-25', load, lists: [],
    sources: [{ url: 'https://www.meetup.com/known-group/events/ical/' }, { url: 'https://api.lu.ma/ics/get?entity=calendar&id=cal-1' }, { url: 'https://known.example/events' }],
    communities: [
      community('Known', 'https://www.meetup.com/Known-Group/'), community('Read already', 'https://luma.com/one'), community('Own site read', 'https://www.known.example/'),
      community('Not read', 'https://luma.com/two'), community('Calendar on its site', 'https://site.example/'), community('Page only', 'https://paper.example/'),
      community('Chat', 'https://discord.gg/x'), community('Gone', 'https://gone.example/'), community('Asleep', 'https://luma.com/three', { activityLevel: 'Inactive' }),
    ],
    events: [{ title: 'Found by hand', url: 'https://luma.com/abc123' }],
  });
  assert.deepEqual(found.active.map((c) => c.state), ['read', 'read', 'read', 'calendar not read', 'calendar not read', 'events page', 'chat only', 'not opened: HTTP 404']);
  assert.deepEqual(found.calendars.map((c) => [sourceKey(c.feed), likely(c)]), [['cal-2', true], ['cal-3', true], ['cal-4', false]]);
  const body = discoveryBody(found);
  assert.match(body, /3 of the 7 active communities/);
  assert.match(body, /"url":"https:\/\/api\.lu\.ma\/ics\/get\?entity=calendar&id=cal-3","kind":"ics"/);
  assert.match(body, /paper\.example\/agenda/);
  assert.match(body, /gone\.example/);
  assert.ok(!body.includes('[x](y)') && !body.includes('@a'));
});

test('a calendar that was turned down is not proposed again', async () => {
  const found = await discover({ today: '2026-12-25', load, lists: [], sources: [], declined: [{ url: 'https://luma.com/calendar/cal-2', why: 'x' }], communities: [community('Not read', 'https://luma.com/two')], events: [] });
  assert.deepEqual(found.calendars, []);
});

test('calendar addresses are found in links, embeds and page data, without the pages of the service itself', () => {
  assert.deepEqual(calendarLinks(`<a href="https://lu.ma/group?utm=1"> <a href="https://luma.com/discover"> <a href="https://luma.com/user/usr-1">
    "https:\\/\\/api.lu.ma\\/ics\\/get?entity=calendar\\u0026id=cal-9" <a href="webcal://calendar.google.com/calendar/ical/a%40b.com/public/basic.ics">
    <iframe src="https://calendar.google.com/calendar/embed?src=c%40d.com&amp;ctz=UTC"> <a href="https://www.meetup.com/Some-Group/events/123/">`), [
    'https://lu.ma/group', 'https://luma.com/calendar/cal-9', 'https://calendar.google.com/calendar/ical/a%40b.com/public/basic.ics',
    'https://calendar.google.com/calendar/embed?src=c%40d.com&ctz=UTC', 'https://www.meetup.com/Some-Group/events/123/']);
  assert.deepEqual(eventPages('<a href="/">Events</a><a href="/x/events/old">o</a><a href="/events">e</a><a href="https://other.example/events">x</a>', 'https://a.example/'), ['https://a.example/events', 'https://a.example/x/events/old']);
});

test('addresses are told apart by the kind of calendar behind them', () => {
  assert.deepEqual(['https://luma.com/mox', 'https://www.meetup.com/x/', 'https://calendar.google.com/calendar/embed?src=a', 'https://www.eventbrite.co.uk/o/x-1', 'https://luma.com/event/evt-1', 'https://discord.gg/x'].map(kindOf), ['luma', 'meetup', 'google', 'jsonld', '', '']);
  assert.equal(sourceKey('https://www.meetup.com/Some-Group/events/'), sourceKey('https://www.meetup.com/some-group/events/ical/'));
});
