import { test } from 'node:test';
import assert from 'node:assert/strict';
import { discover, discoveryBody, gentle } from '../pipeline/discover.mjs';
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

test('a list of local groups is followed to the page of each group, and a page that fails is reported', async () => {
  const pages = { 'https://list.example/': '<a href="/groups/a">A</a><a href="/groups/b">B</a><a href="/other">o</a>', 'https://list.example/groups/a': 'https://luma.com/two', ...web };
  const found = await discover({ today: '2026-12-25', load: async (u) => { if (!(u in pages)) throw new Error('HTTP 500'); return pages[u]; }, lists: [{ url: 'https://list.example/', follow: /\/groups\/\w+$/ }], sources: [], communities: [], events: [] });
  assert.deepEqual(found.calendars.map((c) => [sourceKey(c.feed), c.site]), [['cal-2', 'https://list.example/groups/a']]);
  assert.deepEqual(found.lost, [{ url: 'https://list.example/groups/b', why: 'HTTP 500' }]);
});

test('a calendar that is read under its short address is not proposed under its feed', async () => {
  const ask = { today: '2026-12-26', load, lists: [], communities: [], events: [{ title: 'Found by hand', url: 'https://luma.com/abc123' }] };
  const pages = { ...web, 'https://luma.com/group': lumaPage('cal-4') };
  const from = async (url) => { if (url in pages) return pages[url]; return load(url); };
  assert.equal((await discover({ ...ask, load: from, sources: [] })).calendars.length, 1);
  assert.equal((await discover({ ...ask, load: from, sources: [{ name: 'Group', kind: 'luma', url: 'https://luma.com/group' }] })).calendars.length, 0);
  assert.equal((await discover({ ...ask, load: from, sources: [{ name: 'Gone', kind: 'luma', url: 'https://luma.com/gone' }] })).calendars.length, 1, 'a source that cannot be opened stops nothing');
});

test('campaigns on the map and events of other groups on a calendar we read lead to calendars, outside the coverage number', async () => {
  const found = await discover({
    today: '2026-12-25', load, lists: [], sources: [{ name: 'Known', kind: 'ics', url: 'https://api.lu.ma/ics/get?entity=calendar&id=cal-1' }],
    communities: [community('Read already', 'https://luma.com/one')],
    organizations: [
      { title: 'Campaign', link: 'https://site.example/', category: 'Advocacy', status: 'Active' }, { title: 'Paper', link: 'https://paper.example/', category: 'Governance, Advocacy', status: 'Active' },
      { title: 'Over', link: 'https://gone.example/', status: 'Inactive' },
    ],
    events: [{ title: 'With friends', source: 'Known', url: 'https://luma.com/two' }, { title: 'With friends', source: 'Known', url: 'https://luma.com/two' }],
  });
  assert.deepEqual(found.calendars.map((c) => sourceKey(c.feed)).sort(), ['cal-2', 'cal-3']);
  const body = discoveryBody(found);
  assert.match(body, /1 of the 1 active communities/);
  assert.match(body, /Campaigns with an events page but no calendar \(1\)[\s\S]*paper\.example\/agenda/);
});

test('a calendar that was turned down is not proposed again', async () => {
  const found = await discover({ today: '2026-12-25', load, lists: [], sources: [], declined: [{ url: 'https://luma.com/calendar/cal-2', why: 'x' }, { url: 'https://site.example/events', why: 'y' }], communities: [community('Not read', 'https://luma.com/two'), community('Old page', 'https://site.example/')], events: [] });
  assert.deepEqual(found.calendars, []);
  assert.equal(found.active[1].state, 'declined');
});

test('calendar addresses are found in links, embeds and page data, without the pages of the service itself', () => {
  assert.deepEqual(calendarLinks(`<a href="https://lu.ma/group?utm=1"> <a href="https://luma.com/discover"> <a href="https://luma.com/user/usr-1">
    "https:\\/\\/api.lu.ma\\/ics\\/get?entity=calendar\\u0026id=cal-9" <a href="webcal://calendar.google.com/calendar/ical/a%40b.com/public/basic.ics">
    {"cid":"https://calendar.google.com/calendar/render?cid=webcal%3A%2F%2Fapi.luma.com%2Fics%2Fget%3Fentity%3Dcalendar%26id%3Dcal-8&quot;}
    <iframe src="https://calendar.google.com/calendar/embed?src=c%40d.com&amp;ctz=UTC"> <a href="https://www.meetup.com/Some-Group/events/123/">`), [
    'https://lu.ma/group', 'https://luma.com/calendar/cal-9', 'https://calendar.google.com/calendar/ical/a%40b.com/public/basic.ics', 'https://luma.com/calendar/cal-8',
    'https://calendar.google.com/calendar/embed?src=c%40d.com&ctz=UTC', 'https://www.meetup.com/Some-Group/events/123/']);
  assert.deepEqual(eventPages('<a href="/">Events</a><a href="/x/events/old">o</a><a href="/events">e</a><a href="https://other.example/events">x</a>', 'https://a.example/'), ['https://a.example/events', 'https://a.example/x/events/old']);
});

test('addresses are told apart by the kind of calendar behind them', () => {
  assert.deepEqual(['https://luma.com/mox', 'https://www.meetup.com/x/', 'https://calendar.google.com/calendar/embed?src=a', 'https://www.eventbrite.co.uk/o/x-1', 'https://luma.com/event/evt-1', 'https://discord.gg/x'].map(kindOf), ['luma', 'meetup', 'google', 'jsonld', '', '']);
  assert.equal(sourceKey('https://www.meetup.com/Some-Group/events/'), sourceKey('https://www.meetup.com/some-group/events/ical/'));
});

test('single events only lead to a calendar when the page names none', () => {
  assert.deepEqual(calendarLinks('https://luma.com/abc12345 https://luma.com/caish'), ['https://luma.com/caish']);
  assert.deepEqual(calendarLinks('https://luma.com/abc12345 https://luma.com/abc12346 https://luma.com/abc12347').length, 2);
});

test('a site that asks for fewer requests is left alone after waiting, and others go on', async () => {
  let asked = 0;
  const waits = [];
  const load = gentle(async (url) => {
    if (!url.includes('luma.com')) return new Response('fine');
    asked++;
    return new Response('', { status: 429, headers: { 'retry-after': '7' } });
  }, { pause: async (ms) => { waits.push(ms); } });
  const answers = await Promise.allSettled(['https://luma.com/a', 'https://luma.com/b', 'https://api.lu.ma/c', 'https://other.example/'].map(load));
  assert.deepEqual(answers.map((a) => a.status), ['rejected', 'rejected', 'rejected', 'fulfilled']);
  assert.equal(asked, 3);
  assert.ok(waits.includes(7000));
});

test('no request is made once the time is up', async () => {
  let clock = 0;
  const load = gentle(async () => { clock += 100; return new Response('x'); }, { pause: async () => {}, now: () => clock, limitMs: 50 });
  assert.equal(await load('https://a.example/1'), 'x');
  await assert.rejects(load('https://a.example/2'), /no time left/);
});
