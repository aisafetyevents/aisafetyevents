import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blockedPage, boardFeed, catalogFeed, entriesFeed, feedAddress, forumFeed, forumQuery, isoTime, lumaCalendarId, refusal, structuredFeed, trackerFeed } from '../pipeline/adapters.mjs';
import { readFeed } from '../pipeline/plain.mjs';
import { extract, icsFeed, textParts, renderedPage, setRetryDelay } from '../pipeline/extract.mjs';
import { normalize } from '../lib/normalize.js';

const today = '2026-12-23';
const noPage = async () => { throw new Error('no page needed'); };

test('addresses that people know lead to the feed behind them', async () => {
  const luma = '<meta name="apple-itunes-app" content="app-id=1546150895, app-argument=luma://calendar/cal-nfkEvDFat3zN1fe">';
  assert.equal(await feedAddress({ kind: 'luma', url: 'https://luma.com/mox' }, async () => luma), 'https://api.lu.ma/ics/get?entity=calendar&id=cal-nfkEvDFat3zN1fe');
  assert.equal(await feedAddress({ kind: 'luma', url: 'https://luma.com/calendar/cal-abc' }, noPage), 'https://api.lu.ma/ics/get?entity=calendar&id=cal-abc');
  await assert.rejects(feedAddress({ kind: 'luma', url: 'https://luma.com/gone' }, async () => '<html>404</html>'), /No Luma calendar/);
  assert.equal(lumaCalendarId('{"event":{"calendar_api_id":"cal-xyz"}}'), 'cal-xyz');
  for (const url of ['https://www.meetup.com/some-group/', 'https://www.meetup.com/some-group/events/', 'https://www.meetup.com/de-DE/some-group/events/123/']) {
    assert.equal(await feedAddress({ kind: 'meetup', url }, noPage), 'https://www.meetup.com/some-group/events/ical/', url);
  }
  const google = 'https://calendar.google.com/calendar/ical/club%40group.calendar.google.com/public/basic.ics';
  const cid = Buffer.from('club@group.calendar.google.com').toString('base64');
  for (const url of [google, 'https://calendar.google.com/calendar/embed?src=club%40group.calendar.google.com&ctz=Europe%2FBerlin', `https://calendar.google.com/calendar/u/0?cid=${cid}`]) {
    assert.equal(await feedAddress({ kind: 'google', url }, noPage), google, url);
  }
});

test('a browser check is not taken for an empty page', () => {
  assert.ok(blockedPage("<title>Vercel Security Checkpoint</title><p>We're verifying your browser</p>"));
  assert.ok(blockedPage('Just a moment...'));
  assert.ok(!blockedPage('AI Safety Berlin. Upcoming events: none.'));
  assert.ok(!blockedPage('Workshop on CAPTCHAs: "Verify you are human". ' + 'Programme and speakers. '.repeat(400)));
});

const answer = (text, status = 200) => ({ ok: status < 400, status, text: async () => text });

test('LessWrong and EA Forum events come with exact times, and the model still judges them', async () => {
  const rows = [
    { title: 'AI Safety Meetup', startTime: '2027-01-12T18:00:00.000Z', endTime: '2027-01-12T20:00:00.000Z', location: 'Berlin, Germany', onlineEvent: false, pageUrl: 'https://www.lesswrong.com/events/a/x' },
    { title: 'Online reading group', startTime: '2027-01-13T18:00:00.000Z', endTime: null, location: null, onlineEvent: true, pageUrl: 'https://www.lesswrong.com/events/b/y' },
    { title: 'Long over', startTime: '2026-11-13T18:00:00.000Z', pageUrl: 'https://www.lesswrong.com/events/c/z' },
    { title: 'No date yet', startTime: null, pageUrl: 'https://www.lesswrong.com/events/d/z' },
  ];
  const asked = [];
  const get = async (url, options) => { asked.push([url, options.method, JSON.parse(options.body).query, options.headers['user-agent']]); return answer(JSON.stringify({ data: { posts: { results: rows } } })); };
  const content = await forumFeed('https://www.lesswrong.com/upcomingEvents', get, { today });
  assert.equal(asked[0][0], 'https://www.lesswrong.com/graphql');
  assert.match(asked[0][2], /upcomingEvents/);
  assert.equal(asked[0][3], 'aisafetyevents.com calendar', 'the exact name on the allow list of the EA Forum');
  assert.equal(content.refs.size, 2);
  const model = async () => ({ events: [
    { ref: 1, title: 'AI Safety Meetup', start: '2027-01-11', tz: 'Europe/Berlin', city: 'Berlin', country: 'Germany', format: 'in person', relevant: true, confidence: 1 },
    { ref: 2, title: 'Online reading group', city: 'Boston', country: 'USA', format: 'in person', relevant: true, confidence: 1 }] });
  const [berlin, online] = (await extract({ name: 'LessWrong events', url: 'https://www.lesswrong.com' }, content, today, model)).map((r) => normalize(r, { today }));
  assert.deepEqual([berlin.start, berlin.time, berlin.city, berlin.online], ['2027-01-12', '19:00–21:00 CET', 'Berlin', false]);
  assert.deepEqual([online.time, online.city, online.country, online.online], ['18:00 UTC', '', '', true], 'the forum says it is online');
  assert.match(forumQuery('https://forum.effectivealtruism.org/events'), /terms: \{ view: "upcomingEvents"/);
});

test('a refusal says whether it is a browser check', () => {
  const res = (status, headers = {}) => ({ status, headers: new Headers(headers) });
  assert.equal(refusal(res(429)), 'HTTP 429');
  assert.match(refusal(res(429, { 'x-vercel-mitigated': 'challenge' })), /^HTTP 429, a browser check/);
  assert.match(refusal(res(403, { 'cf-mitigated': 'challenge' })), /^HTTP 403, a browser check/);
});

test('a forum that shows a browser check or changes its API is an error, not an empty list', async () => {
  await assert.rejects(forumFeed('https://forum.effectivealtruism.org/events', async () => answer('<title>Vercel Security Checkpoint</title>'), { today }), /browser check/);
  await assert.rejects(forumFeed('https://forum.effectivealtruism.org/events', async () => answer('{"errors":[{"message":"Unknown argument"}]}'), { today }), /Unknown argument/);
});

const page = (...data) => `<html>${data.map((d) => `<script type="application/ld+json">${JSON.stringify(d)}</script>`).join('')}</html>`;

test('event data in a page gives the clock at the venue, the format and cancellations', async () => {
  const html = page({ '@type': 'ItemList', itemListElement: [
    { '@type': 'ListItem', item: { '@type': 'EducationEvent', name: 'Evals night', startDate: '2027-01-12T19:00:00+01:00', endDate: '2027-01-12T21:00:00+01:00', url: '/e/1', eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode', location: { '@type': 'Place', name: 'Hub', address: { addressLocality: 'Paris', addressCountry: 'FR' } } } },
    { '@type': 'ListItem', item: { '@type': 'Event', name: 'Webinar', startDate: '2027-01-14T10:00:00-0500', url: '/e/2', location: { '@type': 'VirtualLocation', url: 'https://zoom.us/x' } } },
    { '@type': 'ListItem', item: { '@type': 'Event', name: 'Called off', startDate: '2027-01-15', url: '/e/3', eventStatus: 'https://schema.org/EventCancelled' } },
  ] }, { '@type': 'Organization', name: 'Hub' });
  const content = structuredFeed(html, { base: 'https://www.eventbrite.com/o/hub-1', today });
  assert.match(content.lines[0], /START: 2027-01-12 19:00 \(local time\).*LOCATION: Hub, Paris, FR/);
  const model = async () => ({ events: [{ ref: 1, title: 'Evals night', tz: 'Europe/Paris' }, { ref: 2, title: 'Webinar', tz: 'Europe/London' }, { ref: 3, title: 'Called off' }] });
  const found = await extract({ name: 'Hub', url: 'https://www.eventbrite.com/o/hub-1' }, content, today, model);
  assert.deepEqual(found.map((e) => [e.title, e.start, e.time, e.format, e.url]), [
    ['Evals night', '2027-01-12', '19:00–21:00 CET', 'in person', 'https://www.eventbrite.com/e/1'],
    ['Webinar', '2027-01-14', '10:00 UTC-5', 'online', 'https://www.eventbrite.com/e/2'],
    ['Cancelled: Called off', '2027-01-15', '', undefined, 'https://www.eventbrite.com/e/3'],
  ]);
  assert.throws(() => structuredFeed('<html>New design</html>', { base: 'https://a.example', today }), /no event data/);
  assert.deepEqual(isoTime('2027-01-12T19:00'), { day: '2027-01-12', clock: '19:00' });
});

const feed = (n) => 'BEGIN:VCALENDAR\n' + Array.from({ length: n }, (_, i) => `BEGIN:VEVENT\nSUMMARY:Event ${i}\nDTSTART:20270201T1000${String(i % 60).padStart(2, '0')}Z\nURL:https://a.example/${i}\nEND:VEVENT`).join('\n') + '\nEND:VCALENDAR';
const refsIn = (user) => [...user.matchAll(/REF: (\d+) \| EVENT: ([^|]+) \|/g)].map((m) => ({ ref: Number(m[1]), title: m[2] }));

test('events that the model passes over are asked for again, then reported', async () => {
  const calls = [];
  const forgetful = async (_, user) => { const list = refsIn(user); calls.push(list.length); return { events: calls.length === 1 ? list.slice(0, 7) : list.filter((e) => e.title !== 'Event 9') }; };
  const report = {};
  const found = await extract({ name: 'F', url: 'https://a.example' }, icsFeed(feed(10), { today }), today, forgetful, report);
  assert.deepEqual(calls, [10, 3]);
  assert.equal(found.length, 9);
  assert.deepEqual(report.unanswered, ['Event 9']);
});

test('an answer that is cut off is asked for in halves', async () => {
  const short = async (_, user) => { const list = refsIn(user); if (list.length > 10) throw new SyntaxError('Unterminated string in JSON'); return { events: list }; };
  const found = await extract({ name: 'F', url: 'https://a.example' }, icsFeed(feed(35), { today }), today, short);
  assert.equal(found.length, 35);
});

test('one lost connection does not cost the source its events', async () => {
  setRetryDelay(0);
  let n = 0;
  const shaky = async (_, user) => { if (n++ === 0) throw new TypeError('fetch failed'); return { events: refsIn(user) }; };
  assert.equal((await extract({ name: 'F', url: 'https://a.example' }, icsFeed(feed(3), { today }), today, shaky)).length, 3);
  await assert.rejects(extract({ name: 'F', url: 'https://a.example' }, icsFeed(feed(3), { today }), today, async () => { throw new Error('LLM request failed with HTTP 529'); }), /529/);
});

test('long pages are read to the end, in parts that overlap', async () => {
  const text = 'x'.repeat(59990) + 'EVENT-AT-THE-SEAM' + 'y'.repeat(90000) + 'LAST-EVENT';
  const parts = textParts(text);
  assert.ok(parts.some((p) => p.includes('EVENT-AT-THE-SEAM')) && parts.at(-1).endsWith('LAST-EVENT'));
  assert.deepEqual(textParts('short'), ['short']);
  const { parts: pages } = renderedPage('z'.repeat(100000), Array.from({ length: 900 }, (_, i) => `Link ${i} -> https://a.example/${i}`), 'UTC');
  assert.equal(pages.length, 3);
  assert.ok(pages[0].includes('Link 0 ') && pages[2].includes('Link 899 '));
  let n = 0;
  const same = async () => { n++; return { events: [{ title: 'Talk', start: '2027-01-05', url: '/talk' }] }; };
  assert.equal((await extract({ name: 'P', url: 'https://a.example' }, { parts: ['a', 'b'] }, today, same)).length, 1);
  assert.equal(n, 2);
});

test('an answer that is not a calendar is an error', () => {
  assert.throws(() => icsFeed('<html>Sign in</html>', { today }), /not a calendar feed/);
});

test('the list behind pauseai.info/events gives every country, each event in its own zone', async () => {
  const body = JSON.stringify({ entries: [
    { event: { name: 'setkání v Praze', url: 'https://calendar.google.com/event?eid=abc', start_at: '2026-12-24T15:00:00.000Z', timezone: 'Europe/Prague', place: 'Municipal Library of Prague, Praha 1, Czechia', country_code: 'CZ' } },
    { event: { name: 'PauseAI Boise', url: 'https://lu.ma/boise1', start_at: '2027-01-08T02:00:00.000Z', timezone: 'America/Boise', place: 'Boise, ID, USA' } },
    { event: { name: 'Old', url: 'https://lu.ma/old1', start_at: '2026-10-01T02:00:00.000Z', timezone: 'UTC' } }] });
  const ask = async () => ({ events: [{ ref: 1, title: 'setkání v Praze', city: 'Prague', country: 'Czech Republic', format: 'in person', relevant: true, confidence: 1 }, { ref: 2, title: 'PauseAI Boise', city: 'Boise', country: 'USA', format: 'in person', relevant: true, confidence: 1 }] });
  const events = await extract({ name: 'PauseAI', url: 'https://pauseai.info/api/calendar' }, entriesFeed(body, { today }), today, ask);
  assert.deepEqual(events.map((e) => [e.start, e.time]), [['2026-12-24', '16:00 CET'], ['2027-01-07', '19:00 Boise time']]);
  assert.ok(events.every((e) => normalize(e)));
  assert.throws(() => entriesFeed('<html>', { today }), /not a list/);
  const weekly = Array.from({ length: 52 }, (_, i) => ({ event: { name: 'setkání v Praze', url: 'https://calendar.google.com/event?eid=w' + i, start_at: new Date(Date.parse('2026-12-24T15:00:00Z') + i * 7 * 864e5).toISOString(), timezone: 'Europe/Prague' } }));
  const other = [{ event: { name: 'Party', url: 'pauseai-achieved', start_at: '2027-11-01T12:00:00Z', timezone: 'UTC' } }, { event: { name: 'All day', url: 'https://calendar.google.com/event?eid=z', start_at: '2027-02-27T00:00:00.000Z', end_at: '2027-02-28T00:00:00.000Z', timezone: 'Europe/Prague' } }];
  const { refs } = entriesFeed(JSON.stringify({ entries: [...weekly, ...other] }), { today });
  const read = [...refs.values()];
  assert.equal(read.filter((r) => r.title === 'setkání v Praze').length, 13);
  assert.equal(read.find((r) => r.title === 'Party').url, 'https://lu.ma/pauseai-achieved');
  const [day] = read.find((r) => r.title === 'All day').times;
  assert.deepEqual([day.start, day.lastDay], [{ day: '2027-02-27' }, '2027-02-27'], 'it ends at midnight, not on the next day');
  const students = entriesFeed(JSON.stringify({ entries: [{ event: { name: 'Setkání Studentské PauseAI CZ', url: 'https://calendar.google.com/event?eid=s1', start_at: '2027-01-08T16:00:00.000Z', timezone: 'Europe/Prague', place: '', country_code: 'CZ' } }] }), { today });
  assert.equal([...students.refs.values()][0].location, 'Prague, Czech Republic');
});

test("the 80,000 Hours list gives the organizer's page and local time, but no moment that could move an event", () => {
  const row = { url: 'https://luma.com/tgjum4xt', category: 'Talk / panel', problem_areas: ['AI safety & policy'], start_date: '2027-01-12', end_date: '2027-01-12', starts_at: '2027-01-12T19:00+01:00', time_zones: ['Europe/Berlin'], locations: ['Berlin, Germany'], online: false, organisations: [{ name: 'PauseAI' }] };
  const content = boardFeed(JSON.stringify({ events: [
    { ...row, name: 'Talk, Pause Is All You Need' },
    { ...row, name: 'Residency on AI risk', url: 'https://example.org/r', end_date: '2027-01-15' },
    { ...row, name: 'Canada AI Safety Meetup', url: 'https://luma.com/ehxg74ha', locations: ['Remote, Canada'], online: true },
    { ...row, name: 'Effective Altruism Meetup', problem_areas: ['Building effective altruism'] },
    { ...row, name: 'Over', start_date: '2026-11-01', end_date: '2026-11-01' },
  ] }), { today });
  const events = readFeed({ name: '80,000 Hours events', kind: 'board' }, content.refs, { today });
  assert.deepEqual(events.map((e) => [e.title, e.start, e.end, e.time, e.format, e.city, e.organizer, e.type]), [
    ['Pause Is All You Need', '2027-01-12', '2027-01-12', '19:00 CET', 'in person', 'Berlin', 'PauseAI', 'Talk'],
    ['Residency on AI risk', '2027-01-12', '2027-01-15', '', 'in person', 'Berlin', 'PauseAI', 'Talk'],
    ['Canada AI Safety Meetup', '2027-01-12', '2027-01-12', '19:00 CET', 'online', '', 'PauseAI', 'Talk'],
  ]);
  assert.ok(events.every((e) => !e.utcDay), 'an exact time would let the list move a row');
  assert.throws(() => boardFeed('{"error":"gone"}'), /not a list/);
});

test('the AI Protest Tracker is read protest by protest, and an entry with a warning is asked about', () => {
  const li = (date, time, where, details) => `<li class="protest" id="p"><div class="when"><span class="date">${date}</span>${time && `<span class="time">${time}</span>`}<span class="org">PauseAI</span></div>
<div class="what"><h3><a href="https://example.org/r" rel="nofollow">Visit &amp; march</a></h3><p class="where">${where}</p><p class="details">${details}</p></div></li>`;
  const page = (...items) => `<ul class="protests">${items.join('')}</ul>`;
  const read = (html) => readFeed({ name: 'AI Protest Tracker', kind: 'tracker', all: true }, trackerFeed(html, { today }).refs, { today });
  const events = read(page(
    li('Mon, Jan 4, 2027', '11:00 AM', 'Washington, D.C., District of Columbia, United States', 'Don&#39;t miss it'),
    li('Sat, Feb 6, 2027', '', 'Gothenburg, Sweden', 'Time not announced yet'),
    li('Sat, Apr 10, 2027', '12:30 PM', 'London, United Kingdom', '⚠️ The listing for this event is gone. ⚠️'),
  ));
  assert.deepEqual(events.map((e) => [e.title, e.start, e.end, e.time, e.city, e.format, e.type, e.organizer, Boolean(e.unsure)]), [
    ['Visit & march', '2027-01-04', '2027-01-04', '11:00 ET', 'Washington, DC', 'in person', 'Protest', 'PauseAI', false],
    ['Visit & march', '2027-02-06', '2027-02-06', '', 'Göteborg', 'in person', 'Protest', 'PauseAI', false],
    ['Visit & march', '2027-04-10', '2027-04-10', '12:30 UK time', 'London', 'in person', 'Protest', 'PauseAI', true],
  ]);
  assert.ok(events.every((e) => !e.utcDay));
  assert.match(trackerFeed(page(li('Soon', '', 'Oslo, Norway', '')), { today }).problems[0], /1 protests not read/);
  assert.deepEqual(read(page()), [], 'no protest ahead is no fault');
  assert.throws(() => trackerFeed('<p>Moved</p>'), /no list of protests/);
});

test("AISafety.com's list is read in full, and an entry without a day is named", async () => {
  const body = JSON.stringify({ meta: { count: 4 }, data: [
    { name: 'Eight Ways', type: 'Talk', mode: 'Hybrid', location: 'Montréal, Canada', startDate: '2027-01-12', endDate: '2027-01-12', url: 'https://luma.com/ebjjfr6h' },
    { name: 'Sprint', type: ['Hackathon'], mode: 'Online', startDate: '2027-01-08', endDate: '2027-01-10', url: 'https://example.org/sprint', applicationsClose: '2027-01-05' },
    { name: 'TAIS 2027', startDate: null, datesApprox: 'May 2027', url: 'https://www.tais2027.cc/' },
    { name: 'Residency', startDate: '2027-01-01', startDateApprox: 'early 2027', url: 'https://example.org/residency' },
    { name: 'Every year', url: 'https://example.org/program' },
    { name: 'Over', startDate: '2026-11-01', endDate: '2026-11-02', url: 'https://example.org/over' },
  ] });
  const content = catalogFeed(body, { today });
  assert.equal(content.lines.length, 2);
  assert.deepEqual(content.undated, ['TAIS 2027 (May 2027)', 'Residency (early 2027)']);
  assert.match(content.lines[1], /TYPE: Hackathon\. APPLY BY: 2027-01-05/);
  // The model passes over one entry: it is asked again, and then reported.
  const report = {};
  const ask = async (_, user) => ({ events: /Eight/.test(user) ? [{ ref: 1, title: 'Eight Ways', start: '2027-01-13', format: 'online' }] : [] });
  const events = await extract({ name: 'AISafety.com events', url: 'https://aisafety.com/api/v1/events' }, content, today, ask, report);
  assert.deepEqual(events.map((e) => [e.start, e.end, e.format]), [['2027-01-12', '2027-01-12', 'hybrid']]);
  assert.deepEqual(report.unanswered, ['Sprint']);
  assert.throws(() => catalogFeed('{"error":"gone"}'), /not a list/);
});
