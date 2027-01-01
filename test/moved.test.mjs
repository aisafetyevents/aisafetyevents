import test from 'node:test';
import assert from 'node:assert/strict';
import { checkedTwin, corrections, normalize } from '../lib/normalize.js';
import { claim, dateWarning, datesTable, leftBehind, openDates, undisputed, unreported } from '../lib/moved.js';
import { reportDates } from '../pipeline/report-health.mjs';
import { mark } from '../pipeline/github.mjs';

const page = 'https://luma.com/37s6mwv8';
const leeds = (start, extra = {}) => normalize({ title: 'PauseAI Leeds – Intro Event', start, city: 'Leeds', country: 'UK', url: page, ...extra });
const stored = (e, id = e.id) => ({ ...e, id, via: 'auto', status: 'published' });
const feed = { utcDay: '2027-01-09', utcClock: '15:00', tz: 'Europe/London' }; // the model read the zone

test('the old date of a moved event goes when the feed confirms the new one', () => {
  const [now, old] = [stored(leeds('2027-01-09')), stored(leeds('2027-01-04'))];
  assert.deepEqual(corrections(leeds('2027-01-09'), feed, [old, now]).drop, [old]);
  assert.deepEqual(corrections(leeds('2027-01-09'), { ...feed, tz: 'UTC' }, [old, now]).drop, [old], 'also when the zone is unknown');
  assert.deepEqual(corrections(leeds('2027-01-09'), {}, [old, now]).drop, [], 'a list is no proof');
  assert.deepEqual(corrections(leeds('2027-01-09'), feed, [{ ...old, via: 'post' }, now]).drop, [], 'posted by a person');
  assert.deepEqual(corrections(leeds('2027-01-09'), feed, [old, now], ['luma.com/37s6mwv8', 'luma.com/37s6mwv8']).drop, [], 'a page with several dates');
  const long = { ...old, end: '2027-01-12' };
  assert.deepEqual(corrections(leeds('2027-01-09'), feed, [long, now]).drop, [], 'days that overlap');
});

test('the only row of a moved event gets the date of the organizer\'s feed', () => {
  const old = stored(leeds('2027-01-04'));
  const now = leeds('2027-01-09', { time: '15:00–16:00 UK time' });
  assert.deepEqual(corrections(now, feed, [old]), { fixes: [{ row: old, set: { start: '2027-01-09', end: '2027-01-09', time: '15:00–16:00 UK time' } }], drop: [] });
  const kept = (raw, row = old, pages) => assert.deepEqual(corrections(now, raw, [row], pages), { fixes: [], drop: [] });
  kept({ ...feed, tz: 'UTC' }); // nobody could tell the zone: reported, not corrected
  kept({}); // a list
  kept(feed, { ...old, via: 'post' });
  kept(feed, { ...old, end: '2027-01-12' });
  kept(feed, stored(leeds('2027-01-08'))); // one day off may be the zone
  kept(feed, old, ['luma.com/37s6mwv8', 'luma.com/37s6mwv8']);
});

test('a disputed date is not corrected, only reported', () => {
  const old = stored(leeds('2027-01-04'));
  const now = leeds('2027-01-09', { time: '15:00–16:00 UK time' });
  const found = corrections(now, feed, [old]);
  assert.equal(found.fixes.length, 1);
  assert.deepEqual(undisputed(found, ['luma.com/37s6mwv8']), { fixes: [], drop: [] });
  assert.deepEqual(undisputed(found, ['luma.com/other']), found);
  const title = { fixes: [{ row: old, set: { title: 'Cancelled: x' } }], drop: [old] };
  assert.deepEqual(undisputed(title, ['luma.com/37s6mwv8']), { fixes: title.fixes, drop: [] }, 'a cancellation still counts');
  assert.equal(openDates([claim(old, now, feed, 'The organizer')], [old]).length, 1);
});

test('an event that its organizer renamed gets the new title', () => {
  const named = (title, extra = {}) => normalize({ title, start: '2027-01-04', city: 'Washington', country: 'USA', url: 'https://luma.com/x30v225v', source: 'DC group', ...extra });
  const row = stored(named('Swarm the office and demand AI safety now!'));
  const now = named('Visit the office and demand AI safety now!');
  const raw = { utcDay: '2027-01-04', tz: 'America/New_York' };
  const set = (e, r = raw, x = row, pages) => corrections(e, r, [x], pages).fixes.map((f) => f.set);
  assert.deepEqual(set(now), [{ title: 'Visit the office and demand AI safety now!' }]);
  assert.deepEqual(set(now, {}), [], 'a list is no proof');
  assert.deepEqual(set({ ...now, source: 'A list' }), [], 'another calendar may shorten a title');
  assert.deepEqual(set(now, raw, { ...row, source: 'Checked by hand' }), [], 'a title written by hand stays');
  assert.deepEqual(set(now, raw, { ...row, via: 'post' }), [], 'posted by a person');
  assert.deepEqual(set(now, raw, row, ['luma.com/x30v225v', 'luma.com/x30v225v']), [], 'a page with several dates');
  assert.deepEqual(set(now, { ...raw, byHand: true }), [], 'the row was checked by hand');
  assert.deepEqual(set(named('Tabling at the tent'), raw, stored(named('Outreach at the rally and tabling at the tent'))), [{ title: 'Tabling at the tent' }], 'a part is gone');
  assert.deepEqual(set(named('Monthly meeting'), raw, stored(named('Monthly meeting (DC group, Washington)'))), [], 'only the group and the city are missing');
  const loss = { title: 'Superintelligent AI and Loss of Control', source: 'AI Safety Awareness Project' };
  assert.deepEqual(set({ ...now, ...loss }, raw, { ...row, ...loss }), [], 'the same title, before a group whose name starts with AI');
  assert.deepEqual(set(named('Monthly meeting with a guest'), raw, stored(named('Monthly meeting'))), [], 'only longer');
  assert.deepEqual(set(now, raw, { ...row, title: `Cancelled: ${row.title}` }), [], 'a cancelled event stays so');
  assert.deepEqual(set({ ...now, title: `Cancelled: ${now.title}` }), [{ title: `Cancelled: ${row.title}` }]);
});

test('an event moved within its day gets the new hour from its own calendar', () => {
  const at = (time, extra = {}) => normalize({ title: 'Tabling at the tent', start: '2027-01-03', city: 'Washington', country: 'USA', url: 'https://luma.com/dc-pazd', source: 'DC group', time, ...extra });
  const raw = { utcDay: '2027-01-03', utcClock: '16:15', tz: 'America/New_York' }; // the zone comes from the place only
  const now = at('11:15–12:30 ET');
  const set = (row, r = raw, e = now) => corrections(e, r, [stored(row)]).fixes.map((f) => f.set);
  assert.deepEqual(set(at('09:00–12:30 ET')), [{ time: '11:15–12:30 ET' }]);
  assert.deepEqual(set(at('10:15 CT')), [], 'the same moment under another zone');
  assert.deepEqual(set(at('11:15-12:30 ET')), [], 'the same start');
  assert.deepEqual(set(at('09:00 Lima time')), [], 'a zone we do not know');
  assert.deepEqual(set(at('In the morning')), [], 'no clock');
  assert.deepEqual(set(at('09:00–12:30 ET', { source: 'A list' })), [], 'from another calendar');
  assert.deepEqual(set(at('09:00–12:30 ET'), { ...raw, byHand: true }), [], 'checked by hand');
  assert.deepEqual(set(at('09:00–12:30 ET'), {}), [], 'a list is no proof');
  assert.deepEqual(set(at('09:00–12:30 ET', { online: true, city: '' }), raw, at('11:15–12:30 ET', { online: true, city: '' })), [], 'online, the zone is a guess');
});

test('an event people can also join online gets marked so by the organizer\'s calendar', () => {
  const row = stored(leeds('2027-01-09'));
  const now = leeds('2027-01-09', { format: 'hybrid' });
  const set = (raw, x = row, pages) => corrections(now, { ...feed, format: 'hybrid', ...raw }, [x], pages).fixes.map((f) => f.set);
  assert.deepEqual(set({}), [{ online: true }]);
  assert.deepEqual(set({}, { ...row, online: true }), [], 'already so');
  assert.deepEqual(set({ format: 'online' }), [], 'a hidden address looks the same');
  assert.deepEqual(set({ utcDay: '' }), [], 'a list is no proof');
  assert.deepEqual(set({}, { ...row, via: 'post' }), [], 'posted by a person');
  assert.deepEqual(set({}, row, ['luma.com/37s6mwv8', 'luma.com/37s6mwv8']), [], 'a page with several dates');
});

test('a hand-checked event can say that people can also join online', () => {
  const row = stored(leeds('2027-01-09'));
  const set = (extra, x = row) => corrections(leeds('2027-01-09', { online: true, ...extra }), { checked: true }, [x]).fixes.map((f) => f.set);
  assert.deepEqual(set({}), [{ online: true }]);
  assert.deepEqual(set({ online: false }), [], 'checked as in person only');
  assert.deepEqual(set({ city: '', country: '' }), [{ online: true, city: '', country: '' }], 'online only: the city was that of the group');
  assert.deepEqual(set({ city: '', country: '' }, { ...row, online: true }), [], 'nothing is taken from a row that people can join online');
  assert.ok(!set({}, { ...row, url: 'https://luma.com/another1' }).some((s) => 'online' in s), 'another page');
});

test('the organizer\'s page and time replace those of a listing site', () => {
  const talk = (extra) => normalize({ title: 'Pause Is All You Need', start: '2027-01-12', city: 'Augsburg', country: 'Germany', source: 'PauseAI Deutschland', ...extra });
  const now = talk({ url: 'https://luma.com/tgjum4xt', time: '18:10–20:00 CET' });
  const raw = { utcDay: '2027-01-12', utcClock: '17:10', tz: 'Europe/Berlin', tzKnown: true };
  const listed = stored(talk({ url: 'https://allai.events/event/pause-is-all-you-need', source: 'allai.events', time: '18:00–20:00' }));
  assert.deepEqual(corrections(now, raw, [listed]).fixes.map((f) => f.set), [{ url: 'https://luma.com/tgjum4xt', time: '18:10–20:00 CET' }]);
  assert.deepEqual(corrections(now, { ...raw, tz: 'UTC', tzKnown: false }, [listed]).fixes.map((f) => f.set), [{ url: 'https://luma.com/tgjum4xt' }], 'the zone is unknown');
  assert.deepEqual(corrections(now, {}, [listed]).fixes, [], 'another list');
  const own = stored(talk({ url: 'https://wi.example/talk', source: 'WI', time: '18:00–20:00' }));
  assert.deepEqual(corrections(now, raw, [own]).fixes, [], 'a page of the organizer');
  assert.deepEqual(corrections(now, raw, [{ ...listed, via: 'post' }]).fixes, [], 'posted by a person');
});

test('an event checked by hand replaces the link of a listing site, also with a page on the organizer\'s own website', () => {
  const panel = (extra) => normalize({ title: 'Responsible AI Governance', start: '2027-01-21', city: 'Toronto', country: 'Canada', source: 'allai.events', ...extra });
  const listed = stored(panel({ url: 'https://allai.events/event/responsible-ai-governance' }));
  const url = 'https://www.eventbrite.ca/e/responsible-ai-governance-tickets-1';
  const set = (row, raw = { checked: true }, extra = {}) => corrections(panel({ url, ...extra }), raw, [row]).fixes.map((f) => f.set);
  assert.deepEqual(set(listed), [{ url }]);
  assert.deepEqual(set({ ...listed, url }), [], 'already so');
  assert.deepEqual(set(listed, {}), [], 'another list');
  assert.deepEqual(set(listed, { checked: true }, { city: 'Ottawa' }), [], 'another city');
  assert.deepEqual(set(listed, { checked: true }, { title: 'Responsible AI Governance: Evening Panel' }), [], 'another title');
  assert.deepEqual(set(listed, { checked: true }, { url: 'https://ethics.ai/events/1' }), [], 'one listing site for another');
  assert.deepEqual(set({ ...listed, url: 'https://wiis.example/panel' }), [], 'a page of the organizer');
  assert.deepEqual(set({ ...listed, via: 'post' }), [], 'posted by a person');
});

test('a date is reported unless the organizer confirms the one on the site', () => {
  const row = stored(leeds('2027-01-09'));
  const list = claim(row, leeds('2027-01-04'), {}, 'A list');
  const calendar = claim(row, leeds('2027-01-09', { time: '15:00 UK time' }), feed, 'The organizer');
  assert.deepEqual(openDates([list, calendar], [row]), []);
  assert.deepEqual(openDates([list], [row])[0].says, [{ start: '2027-01-04', time: '', source: 'A list' }]);
  const moved = claim(row, leeds('2027-03-13'), { ...feed, utcDay: '2027-03-13' }, 'The organizer');
  assert.equal(openDates([moved, claim(row, leeds('2027-01-09'), {}, 'A list')], [row]).length, 1, 'a list does not outvote the feed');
  assert.deepEqual(openDates([moved], []), [], 'the row is gone');
  row.start = '2027-03-13';
  assert.deepEqual(openDates([moved], [row]), [], 'corrected later in the run');
});

test('a day of difference counts only when the time zone is known', () => {
  const row = stored(leeds('2027-01-08'));
  assert.deepEqual(openDates([claim(row, leeds('2027-01-09'), { ...feed, tz: 'UTC' }, 'x')], [row]), []);
  assert.equal(openDates([claim(row, leeds('2027-01-09'), feed, 'x')], [row]).length, 1);
});

test('an event on the organizer\'s website that changes its date leaves a row behind', () => {
  const talk = (start, extra = {}) => normalize({ title: 'Safety Symposium', start, city: 'Paris', url: 'https://a.example/', source: 'A', ...extra });
  const [old, now] = [stored(talk('2027-02-01')), stored(talk('2027-03-01'))];
  assert.deepEqual(leftBehind([talk('2027-03-01')], [old, now]).map((c) => [c.row, c.start]), [[old, '2027-03-01']]);
  assert.deepEqual(leftBehind([talk('2027-02-01'), talk('2027-03-01')], [old, now]), [], 'a series');
  assert.deepEqual(leftBehind([talk('2027-03-01', { city: 'Rome' })], [old]), [], 'another city');
  assert.deepEqual(leftBehind([talk('2027-03-01', { source: 'B' })], [old]), [], 'another source');
});

test('a starter event under the older name of a source is left behind too, when the link is the same', () => {
  const form = 'https://docs.google.com/forms/d/e/abc/viewform';
  const residency = (title, start, source, url = form) => normalize({ title, start, city: 'Hostačov', country: 'Czech Republic', url, source });
  const old = stored(residency('AI, Power and Cooperation: Winter Residency', '2027-01-04', 'aisafety.com/training'));
  const now = residency('AI, Power and Cooperation: A Winter Residency', '2027-01-31', 'AISafety.com training');
  const read = ['AISafety.com training', 'Another list'];
  assert.deepEqual(leftBehind([now], [old, stored(now)], read).map((c) => [c.row, c.start]), [[old, '2027-01-31']]);
  assert.deepEqual(leftBehind([now], [{ ...old, source: 'Another list' }], read), [], 'the other list is read, and speaks for its own row');
  assert.deepEqual(leftBehind([now], [{ ...old, url: 'https://a.example/' }], read), [], 'another link');
  assert.deepEqual(leftBehind([now], [{ ...old, via: 'post' }], read), [], 'posted by a person');
});

const dates = [{ id: '2027-04-17-rally', title: 'Rally | [x](y) @someone', url: 'https://a.example/(1)', start: '2027-04-17', says: [{ start: '2027-03-13', time: '17:00 CET', source: 'Feed' }] }];

test('text from a source cannot format the table', () => {
  const table = datesTable(dates);
  assert.ok(!table.includes('[x](y)') && !table.includes('@someone') && !table.includes('/(1)'));
  assert.match(dateWarning(dates[0]), /^::warning title=Date to check%3A Rally.*::2027-04-17 on the site, but 2027-03-13 17:00 CET \(Feed\)$/);
});

test('a date to check opens an issue, a new one adds a comment, and the issue closes when nothing is left', async () => {
  const log = [];
  let issue = null;
  const github = { findIssue: async () => issue, saveIssue: async (i, x) => { log.push('save'); return (issue = { number: 7, body: `${mark(x.name)}\n${x.body}` }); }, comment: async (i, body) => log.push(body), closeIssue: async () => log.push('close') };
  const at = '2026-12-24T06:23:00Z';
  await reportDates({ at, dates }, github);
  await reportDates({ at, dates }, github);
  assert.deepEqual(log.splice(0), ['save', 'save'], 'said once');
  const other = { ...dates[0], says: [{ start: '2027-03-20', time: '', source: 'Feed' }] };
  assert.equal(unreported([other], issue.body).length, 1);
  await reportDates({ at, dates: [other] }, github);
  assert.match(log.splice(0)[1], /is on 2027-04-17, but: 2027-03-20 \(Feed\)/);
  await reportDates({ at, dates: [] }, github);
  assert.deepEqual(log, ['close']);
});

test('an event on the organizer\'s own website moves when a person writes down the old day', () => {
  const sprint = (start, extra) => normalize({ title: 'Evals Research Sprint', start, end: start, online: true, url: 'https://ai-plans.com/event/evals-sprint', ...extra });
  const old = stored(sprint('2027-01-08'));
  const now = sprint('2027-01-23', { time: '16:00 UTC' });
  assert.deepEqual(corrections(now, { checked: true, was: '2027-01-08' }, [old]).fixes, [{ row: old, set: { start: '2027-01-23', end: '2027-01-23', time: '16:00 UTC' } }]);
  assert.deepEqual(corrections(now, { checked: true }, [old]).fixes, [], 'nobody wrote it down');
  assert.deepEqual(corrections(now, { checked: true, was: '2027-01-08' }, [stored(now), old]), { fixes: [], drop: [] }, 'moved already');
  const row = { ...stored(now), was: '2027-01-08' };
  assert.equal(checkedTwin(sprint('2027-01-08'), [row]), row, 'a list that still has the old day adds no second row');
  assert.equal(checkedTwin(sprint('2027-01-15'), [row]), null);
});
