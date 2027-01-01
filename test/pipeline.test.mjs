import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalize, findDuplicate, checkedTwin, freeId, sameCity, cleanUrl, corrections, eventPage } from '../lib/normalize.js';
import { icsFeed, htmlToText, jsonFeed, foundEvents, extract, fromSource, pagePieces, LINES_PER_CALL } from '../pipeline/extract.mjs';
import { accepts, askJson, screen, whyRefused } from '../lib/llm.js';
import { skippedRows, urlKey } from '../lib/dedupe.js';

test('normalize keeps valid events and builds id and dedupe key', () => {
  const e = normalize({ title: '  PauseAI   London Meetup ', start: '2027-01-13', url: 'https://lu.ma/abc?utm_source=x', city: 'London', country: 'UK', type: 'Meetup' });
  assert.equal(e.title, 'PauseAI London Meetup');
  assert.equal(e.id, '2027-01-13-pauseai-london-meetup');
  assert.equal(e.url, 'https://lu.ma/abc');
  assert.equal(e.end, '2027-01-13');
  assert.equal(e.dedupeKey, '2027-01-13|pauseai-london');
});

test('normalize rejects missing date, bad link, and resolves relative links', () => {
  assert.equal(normalize({ title: 'X', start: 'soon', url: 'https://a.b' }), null);
  assert.equal(normalize({ title: 'X', start: '2027-01-01', url: 'http://a.b' }), null);
  assert.equal(normalize({ title: 'X', start: '2027-01-01', url: 'javascript:alert(1)' }), null);
  assert.equal(normalize({ title: 'X', start: '2027-01-01', url: '/aisafety-iq97' }, { base: 'https://luma.com/mox' }).url, 'https://luma.com/aisafety-iq97');
  assert.equal(normalize({ title: 'X', start: '2027-01-01', url: 'https://a.b', type: 'Party' }).type, 'Other');
});

test('duplicates are caught across sources by link, key and near-identical titles', () => {
  const existing = [normalize({ title: 'TuesdayPauseday: UK online meetup. Can we solve alignment?', start: '2027-01-19', url: 'https://lu.ma/yioiajn5' })];
  const sameLink = normalize({ title: 'Something else', start: '2027-01-19', url: 'https://lu.ma/yioiajn5' });
  const reworded = normalize({ title: 'TuesdayPauseday - UK online meetup - Can we solve alignment?', start: '2027-01-19', url: 'https://allai.events/event/x' });
  const otherDay = normalize({ title: 'TuesdayPauseday - UK online meetup - Can we solve alignment?', start: '2027-01-26', url: 'https://allai.events/event/y' });
  const different = normalize({ title: 'Canvass to Pause AI Oxford', start: '2027-01-19', url: 'https://lu.ma/zzz' });
  assert.ok(findDuplicate(sameLink, existing));
  assert.ok(findDuplicate(reworded, existing));
  assert.equal(findDuplicate(otherDay, existing), null);
  assert.equal(findDuplicate(different, existing), null);
  const site = (title, url) => normalize({ title, start: '2027-01-04', url });
  assert.ok(findDuplicate(site('T-Minus: Generalist Bootcamp', 'https://www.tminusbootcamp.org/'), [site('T-Minus (for university AI safety group organizers)', 'https://tminusbootcamp.org')]));
});

test('a row under the other address of a Luma page is the same event, even with a longer title', () => {
  const row = normalize({ title: 'Weekly Mass Call', start: '2026-12-28', url: 'https://luma.com/event/evt-EG5ssigrW78LQzF' });
  const e = normalize({ title: 'Stop The AI Race Weekly Mass Call', start: '2026-12-28', url: 'https://luma.com/oxmur967' });
  assert.equal(findDuplicate(e, [row]), null);
  assert.equal(findDuplicate(e, [row], 'https://luma.com/event/evt-EG5ssigrW78LQzF'), row);
  assert.equal(findDuplicate({ ...e, start: '2027-01-04' }, [row], 'https://luma.com/event/evt-EG5ssigrW78LQzF'), null);
});

test('two tracks with their own pages on one site are two events', () => {
  const track = (name, url) => normalize({ title: `GovAI UK Winter Fellowship: 2027, ${name} Track`, start: '2027-01-18', city: 'London', url });
  const research = track('Research', 'https://www.governance.ai/post/winter-fellowship-2027-research-track');
  assert.equal(findDuplicate(track('Applied', 'https://www.governance.ai/post/winter-fellowship-2027-applied-track'), [research]), null);
  assert.ok(findDuplicate(track('Research', 'https://aisafety.com/training/govai'), [research]));
  assert.ok(findDuplicate(track('Applied', 'https://allai.events/event/govai'), [research])); // another site: not enough to tell them apart
});

test('one title in two cities on one day is two events, each with its own id', () => {
  const meetup = (city, url) => normalize({ title: 'AI Safety Meetup', start: '2027-01-20', city, url });
  const berlin = meetup('Berlin', 'https://luma.com/berlin1');
  const newYork = meetup('New York', 'https://www.meetup.com/x/events/1/');
  assert.equal(findDuplicate(newYork, [berlin]), null);
  assert.equal(newYork.id, berlin.id);
  assert.equal(freeId(newYork, [berlin]), '2027-01-20-ai-safety-meetup-new-york');
  assert.equal(freeId(newYork, []), '2027-01-20-ai-safety-meetup');
  assert.ok(findDuplicate(meetup('NYC', 'https://allai.events/event/1'), [berlin, newYork]));
  assert.ok(findDuplicate(meetup('', 'https://allai.events/event/1'), [berlin])); // no city: not enough to tell them apart
  assert.ok(findDuplicate(meetup('Potsdam', 'https://lu.ma/berlin1'), [berlin])); // the same event page
});

test('a page that lists one march per city gives one event per city', () => {
  const march = (city, title = `March to Freeze AI (${city})`) => normalize({ title, start: '2027-03-13', city, url: 'https://marchtofreeze.ai/' });
  assert.equal(findDuplicate(march('Paris'), [march('San Francisco')]), null);
  assert.ok(findDuplicate(march('San Francisco'), [march('San Francisco')]));
  assert.ok(findDuplicate(march('Oakland', 'March to Freeze AI'), [march('San Francisco', 'March to Freeze AI')])); // one listing, read in two ways
});

test('a second event with a taken id gets one of its own, also without a city', () => {
  const march = (more) => normalize({ title: 'March to Freeze AI', start: '2027-03-13', ...more });
  const london = march({ city: 'London', country: 'UK', time: '12:00–15:00 GMT', url: 'https://lu.ma/pauseai-march-27' });
  const washington = march({ time: '11:00–13:00 ET', url: 'https://luma.com/dc-q7vw' });
  assert.equal(findDuplicate(washington, [london]), null);
  assert.equal(freeId(washington, [london]), '2027-03-13-march-to-freeze-ai-dc-q7vw');
  assert.equal(freeId({ ...washington, country: 'USA' }, [london]), '2027-03-13-march-to-freeze-ai-usa');
  const plain = { ...washington, url: 'https://example.org/march' };
  assert.equal(freeId(plain, [london]), '2027-03-13-march-to-freeze-ai-2');
  assert.equal(freeId(plain, [london, { id: '2027-03-13-march-to-freeze-ai-2' }]), '2027-03-13-march-to-freeze-ai-3');
});

test('one Indybay page is one event, whatever city it is read in', () => {
  const url = 'https://www.indybay.org/newsitems/2026/12/20/18891124.php';
  const oakland = normalize({ title: 'Stop AI .live General Assembly', start: '2027-01-09', city: 'Oakland', country: 'USA', url });
  assert.ok(findDuplicate(normalize({ title: 'General Assembly', start: '2027-01-09', city: 'San Francisco', country: 'USA', url }), [oakland]));
});

test('only a clear no keeps an event off the site', () => {
  assert.ok(accepts({ relevant: true, confidence: 0.2 }));
  assert.ok(accepts({ relevant: false, confidence: 0.5 }));
  assert.ok(accepts({ relevant: false }));
  assert.ok(accepts({}));
  assert.equal(accepts({ relevant: false, confidence: 0.9 }), false);
});

test('from a general list only a clear yes counts, and the model is told so', async () => {
  assert.ok(accepts({ strict: true, relevant: true, confidence: 0.9 }));
  for (const r of [{ relevant: true, confidence: 0.5 }, { relevant: false, confidence: 0.5 }, { relevant: true }, {}]) assert.equal(accepts({ strict: true, ...r }), false);
  assert.deepEqual(fromSource({}, { name: 'LessWrong events', strict: true }), { strict: true });
  const told = async (src) => { let seen; await extract({ name: 'List', url: 'https://a.example', ...src }, 'An event', '2026-12-21', async (system) => { seen = system; return { events: [] }; }); return seen; };
  assert.match(await told({ strict: true }), /When in doubt, relevant is false[\s\S]*false when in doubt/);
  assert.doesNotMatch(await told({}), /general list/);
});

test('a page under "skip" takes its row off the site, but not an event someone posted', () => {
  const at = (r) => ({ id: 'x', via: 'auto', url: 'https://ijcnn.org/2027', ...r });
  const never = ['https://www.ijcnn.org/2027/', 'https://www.lesswrong.com/events/Cw5CCz2JgHCqRK5bH/vibecoding-schelling-meetup-1'].map(urlKey);
  const [conference, meetup] = [at(), at({ url: 'https://www.lesswrong.com/events/Cw5CCz2JgHCqRK5bH/another-title' })];
  assert.deepEqual(skippedRows([conference, meetup, at({ via: 'post' }), at({ url: 'https://ijcnn.org/2028' })], never), [conference, meetup]);
});

test('a calendar marked "all" keeps an event the model turned down, in its city when the place is open', () => {
  const src = { name: 'DC', all: true, city: 'Washington', country: 'USA' };
  const read = (r, from = src) => ({ ...r, ...fromSource(r, from) });
  const march = read({ title: 'March to Freeze AI', format: 'in person', city: '', relevant: false, confidence: 0.3 });
  assert.deepEqual([march.relevant, march.confidence, march.city, march.country], [true, 1, 'Washington', 'USA']);
  assert.equal(read({ format: 'in person', city: 'Annapolis', country: 'USA' }).city, 'Annapolis');
  assert.equal(read({ format: 'online', city: '' }).city, '');
  assert.equal(read({ format: 'in person', relevant: false }, { name: 'other' }).relevant, false);
});

test('without a city, two marches on an Eastern and a Pacific clock are two events', () => {
  const march = (more) => normalize({ title: 'March to Freeze AI', start: '2027-03-13', country: 'USA', url: 'https://luma.com/dc-q7vw', time: '11:00–13:00 ET', ...more });
  const sf = march({ title: 'March to Freeze AI (San Francisco)', city: 'San Francisco', time: '12:00 PST', url: 'https://marchtofreeze.ai/' });
  assert.equal(findDuplicate(march(), [sf]), null);
  assert.ok(findDuplicate(march({ time: '12:00–15:00 PT' }), [sf]));
  const call = (time, url) => normalize({ title: 'AI Safety Call', start: '2027-01-12', online: true, time, url });
  assert.ok(findDuplicate(call('19:00 ET', 'https://luma.com/a1'), [call('16:00 PT', 'https://allai.events/event/a')])); // online, written for two zones
});

test('two programmes on one page are two events, and one programme under two names is one', () => {
  const at = (title, url) => normalize({ title, start: '2027-01-04', city: 'Berkeley', country: 'USA', type: 'Fellowship', url });
  const fellowship = at('Iliad Fellowship: January 2027', 'https://www.iliad.ac/calendar');
  assert.equal(findDuplicate(at('Iliad Intensive: January 2027', 'https://www.iliad.ac/calendar'), [fellowship]), null);
  assert.ok(findDuplicate(at('Iliad Fellowship (January)', 'https://www.iliad.ac/calendar'), [fellowship]));
  const bootcamp = at('CEA AI-safety career pivot bootcamp: January (weekday)', 'https://www.effectivealtruism.org/courses/bootcamp');
  assert.ok(findDuplicate(at('Make your high-impact career pivot toward AI safety: January 2027 (Weekday)', 'https://www.effectivealtruism.org/courses/bootcamp'), [bootcamp]));
});

test('titles that are merely alike do not match across countries', () => {
  const canada = (country) => normalize({ title: 'Canada AI Safety - January Meetup!', start: '2027-01-07', country, url: 'https://luma.com/ehxg74ha' });
  const canberra = normalize({ title: "January '27 meetup - AI Safety Canberra", start: '2027-01-07', city: 'Canberra', country: 'Australia', url: 'https://luma.com/x1' });
  assert.equal(findDuplicate(canberra, [canada('Canada')]), null);
  const talk = (title, country) => normalize({ title, start: '2027-01-07', city: 'London', country, url: 'https://a.example/' + country.length });
  assert.ok(findDuplicate(talk('Is AI Safety Solvable? A Talk', 'United Kingdom'), [talk('Is AI Safety Solvable', 'UK')]));
});

test('the sign-up page of an event is not a second event', () => {
  const con = (title, url, over = {}) => normalize({ title, start: '2027-02-27', city: 'London', country: 'UK', type: 'Conference', url, ...over });
  const listed = con('PauseCon UK 2027', 'https://pauseai.uk/pausecon-uk-2027/sign-up');
  assert.equal(findDuplicate(con('PauseCon 2027: training, talks, panel and lobby day in Parliament', 'https://pauseai.uk/pausecon-uk-2027'), [listed]), listed);
  assert.equal(findDuplicate(con('Flyering in Camden', 'https://pauseai.uk/camden', { type: 'Action' }), [listed]), null, 'another page');
  assert.equal(findDuplicate(con('Flyering in Camden', 'https://pauseai.uk/', { type: 'Action' }), [con('PauseCon UK 2027', 'https://pauseai.uk/sign-up')]), null, 'the front page is not one event');
});

test('marches with one name in several cities keep their own rows and links', () => {
  const march = (title, city, country, url) => normalize({ title, start: '2027-03-13', city, country, url, type: 'Protest', time: '12:00–15:00', source: 'PauseAI Global' });
  const london = { ...march('March to Freeze AI', 'London', 'UK', 'https://luma.com/pauseai-march-27'), via: 'auto', url: 'https://api.lu.ma/ics/get?entity=calendar&id=cal-E' };
  const oslo = march('Frys KI-Kappløpet! (March to Freeze AI)', 'Oslo', 'Norway', 'https://luma.com/j0wg1hj9');
  const raw = { utcDay: '2027-03-13', utcClock: '11:00', tz: 'Europe/Oslo' };
  assert.deepEqual(corrections(oslo, raw, [london]), { fixes: [], drop: [] });
  assert.equal(findDuplicate(oslo, [london]), null);
  assert.equal(findDuplicate(march('March to Freeze AI', '', 'USA', 'https://luma.com/dc-m1'), [london]), null);
  assert.ok(findDuplicate(march('March to Freeze AI', '', 'United Kingdom', 'https://luma.com/x9'), [london]));
  const noPlace = (time) => ({ ...march('March to Freeze AI', '', '', 'https://luma.com/dc-m1'), time });
  assert.equal(findDuplicate(noPlace('11:00–13:00 ET'), [{ ...london, time: '12:00-15:00 GMT' }]), null);
  assert.ok(findDuplicate(noPlace('12:00–15:00 UK time'), [{ ...london, time: '12:00-15:00 GMT' }]));
  const checked = march('March to Freeze AI', 'London', 'UK', 'https://lu.ma/pauseai-march-27');
  const wrongLink = { ...london, url: 'https://luma.com/j0wg1hj9' };
  assert.deepEqual(corrections(checked, { checked: true }, [wrongLink]).fixes.map((f) => f.set), [{ url: 'https://lu.ma/pauseai-march-27' }]);
});

test('a title that names the city is one event, also under the name of a suburb', () => {
  const flyer = (title, city, url) => normalize({ title, start: '2027-01-07', city, country: 'Australia', url, source: 'PauseAI Australia', time: '18:30–19:15 Melbourne time' });
  const title = 'PauseAI Melbourne - Flyering outside the screening of Artificial';
  const row = { ...flyer(title, 'Melbourne', 'https://luma.com/a'), via: 'auto', url: 'https://api.lu.ma/ics/get?entity=calendar&id=cal-g' };
  const e = flyer(title, 'Hawthorn', 'https://luma.com/qsq73yte');
  assert.equal(findDuplicate(e, [row]), row);
  assert.deepEqual(corrections(e, { utcDay: '2027-01-07', utcClock: '07:30', tz: 'Australia/Melbourne' }, [row]).fixes.map((f) => f.set), [{ url: 'https://luma.com/qsq73yte' }]);
  assert.equal(findDuplicate(flyer(title.replace('Melbourne', 'Sydney'), 'Sydney', 'https://luma.com/o68dg94y'), [row]), null);
});

test('one city under two spellings is one city', () => {
  for (const [a, b] of [['Montréal', 'Montreal'], ['London, UK', 'London'], ['Washington D.C.', 'Washington, DC'], ['Bay Area and London', 'Berkeley'], ['', 'Rome']]) assert.ok(sameCity(a, b), `${a} / ${b}`);
  for (const [a, b] of [['Berlin', 'New York'], ['San Francisco', 'Berkeley'], ['York', 'New York']]) assert.ok(!sameCity(a, b), `${a} / ${b}`);
});

test('duplicates under a slightly different name are caught', () => {
  const kent = (title, url) => normalize({ title, start: '2027-01-23', city: 'Royal Tunbridge Wells', url });
  assert.ok(findDuplicate(kent('PauseAI Kent Flyering', 'https://allai.events/event/k'), [kent('Pause AI Kent Flyering', 'https://lu.ma/yw9ncd5i')]));
  const conf = (title, extra = {}) => normalize({ title, start: '2027-02-09', end: '2027-02-11', city: 'Paris', type: 'Conference', url: 'https://a.example/' + title.length, ...extra });
  const iaseai = conf("IASEAI '27");
  assert.ok(findDuplicate(conf('IASEAI 2027 Conference'), [iaseai]));
  assert.ok(findDuplicate(conf('IASEAI’27 Flagship Conference (UNESCO House)'), [iaseai]));
  assert.equal(findDuplicate(conf('Workshop on Social Choice at IASEAI 2027'), [iaseai]), null);
  assert.equal(findDuplicate(conf('IASEAI 2027 Agents Day', { type: 'Workshop' }), [iaseai]), null);
  assert.equal(findDuplicate(conf('IASEAI Flagship Forum', { city: 'Geneva' }), [iaseai]), null);
  assert.equal(findDuplicate(conf('AI Safety Law Congress'), [conf('AI Safety Conference')]), null);
});

test('a second row for one page that links to the feed is removed, and a similar event is not', () => {
  const feed = 'https://api.lu.ma/ics/get?entity=calendar&id=cal-Z';
  const e = normalize({ title: 'Pause AI Kent Flyering', start: '2027-01-23', city: 'Kent', url: 'https://luma.com/yw9ncd5i', time: '11:00–13:00 UK time', source: 'PauseAI UK (Luma)' });
  const row = (id, title, url) => ({ id, title, start: '2027-01-23', end: '2027-01-23', city: 'Kent', url, time: '11:00-13:00 GMT', source: 'PauseAI UK (Luma)', via: 'auto' });
  const rows = [row('a', 'Pause AI Kent Flyering', 'https://lu.ma/yw9ncd5i'), row('b', 'PauseAI Kent Flyering', feed), row('c', 'PauseAI Kent Flyering and Social', feed)];
  const { drop } = corrections(e, { utcDay: '2027-01-23', utcClock: '11:00', tzKnown: true, tz: 'Europe/London' }, rows);
  assert.deepEqual(drop.map((x) => x.id), ['b']);
});

test('cleanUrl strips tracking and invite codes', () => {
  assert.equal(cleanUrl('https://partiful.com/e/abc?c=KgJS2Nrp#x'), 'https://partiful.com/e/abc');
  assert.equal(cleanUrl('https://www.meetup.com/de-DE/pauseai-freiburg/events/317746353/'), 'https://www.meetup.com/pauseai-freiburg/events/317746353/');
});

test('iCal feeds become one line per event, with folded lines joined', () => {
  const ics = 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:AI Safety Reading\r\n  Group\r\nDTSTART;TZID=Europe/Berlin:20270112T190000\r\nLOCATION:TU Berlin\\, Institut\r\nURL:https://luma.com/u07\r\nEND:VEVENT\r\nEND:VCALENDAR';
  const text = icsFeed(ics, { today: '2026-12-21' }).lines.join('\n');
  assert.match(text, /EVENT: AI Safety Reading Group \| START: 2027-01-12 19:00 \(Europe\/Berlin\)/);
  assert.match(text, /LOCATION: TU Berlin, Institut \| URL: https:\/\/luma\.com\/u07/);
});

test('iCal loader drops past events and sorts upcoming ones before the 45k truncation', () => {
  const today = '2026-12-21';
  const past = [];
  for (let i = 0; i < 500; i++) {
    const title = `Past archive event ${String(i).padStart(3, '0')} ${'x'.repeat(80)}`;
    past.push(`BEGIN:VEVENT\nSUMMARY:${title}\nDTSTART:20240101T120000Z\nDTEND:20240101T130000Z\nEND:VEVENT`);
  }
  const ics = [
    'BEGIN:VCALENDAR',
    ...past,
    'BEGIN:VEVENT\nSUMMARY:Later upcoming workshop\nDTSTART:20270120T180000Z\nDTEND:20270120T200000Z\nEND:VEVENT',
    'BEGIN:VEVENT\nSUMMARY:Soonest upcoming meetup\nDTSTART:20261222T180000Z\nDTEND:20261222T200000Z\nEND:VEVENT',
    'BEGIN:VEVENT\nSUMMARY:Ended yesterday still kept\nDTSTART:20261220T180000Z\nDTEND:20261220T200000Z\nEND:VEVENT',
    'BEGIN:VEVENT\nSUMMARY:Ended before yesterday dropped\nDTSTART:20261219T180000Z\nDTEND:20261219T200000Z\nEND:VEVENT',
    'END:VCALENDAR',
  ].join('\n');
  const unfilteredPast = past.map((block) => {
    const title = block.match(/SUMMARY:(.*)/)[1];
    return `EVENT: ${title} | START: 20240101T120000Z (UTC) | END: 20240101T130000Z (UTC) | LOCATION:  | URL: `;
  }).join('\n');
  assert.ok(unfilteredPast.length > 45000, 'fixture must exceed the truncation limit if past events were kept');
  const text = icsFeed(ics, { today }).lines.join('\n');
  assert.ok(text.length <= 45000);
  assert.match(text, /EVENT: Soonest upcoming meetup/);
  assert.match(text, /EVENT: Later upcoming workshop/);
  assert.match(text, /EVENT: Ended yesterday still kept/);
  assert.doesNotMatch(text, /Past archive event/);
  assert.doesNotMatch(text, /Ended before yesterday dropped/);
  assert.ok(text.indexOf('Soonest upcoming meetup') < text.indexOf('Later upcoming workshop'));
});

test('html keeps structured data and link targets, drops scripts', () => {
  const text = htmlToText('<html><script>evil()</script><script type="application/ld+json">{"name":"Talk","startDate":"2027-02-04"}</script><body><a href="/events/tiap">TIAP Brussels</a></body></html>');
  assert.match(text, /"startDate":"2027-02-04"/);
  assert.match(text, /\[\/events\/tiap\] TIAP Brussels/);
  assert.doesNotMatch(text, /evil/);
});

test('JSON APIs become one compact line per dated record', () => {
  const text = jsonFeed(JSON.stringify({
    data: [
      { name: 'ARENA 10.0', startDate: '2027-03-01', endDate: '2027-03-31', location: 'London, UK', mode: 'In person', type: ['Bootcamp'], applicationsClose: '2027-01-15', url: 'https://arena.example/apply' },
      { name: 'Undated reading group', url: 'https://example.com/reading' },
      { name: 'Early 2027 residency', startDate: '2027-01-01', startDateApprox: 'Early 2027', url: 'https://example.com/residency' },
    ],
  })).lines.join('\n');
  assert.match(text, /EVENT: ARENA 10.0 \| START: 2027-03-01 \| END: 2027-03-31/);
  assert.match(text, /APPLY_BY: 2027-01-15 \| URL: https:\/\/arena\.example\/apply/);
  assert.doesNotMatch(text, /Undated reading group|Early 2027/);
});

test('extract and screen pass untrusted content to the model and read its JSON verdict', async () => {
  const fake = async (system, user) => {
    assert.match(system, /untrusted data/);
    return user.startsWith('SOURCE:')
      ? { events: [{ title: 'Alignment Workshop', start: '2027-04-24', url: '/sf-aw', relevant: true, confidence: 0.9 }, { title: 'AI Sales Summit', start: '2027-04-25', url: '/x', relevant: false, confidence: 0.9 }] }
      : { keep: false, confidence: 0.95, category: 'spam', reason: 'advert' };
  };
  const found = await extract({ name: 'FAR.AI', url: 'https://www.far.ai/events' }, 'PAGE TEXT: ...', '2026-12-21', fake);
  assert.equal(found.length, 2);
  assert.equal(found.filter((r) => r.relevant).length, 1);
  const verdict = await screen({ title: 'Buy followers', start: '2027-01-01', url: 'https://spam.example' }, fake);
  assert.deepEqual(verdict, { keep: false, confidence: 0.95, category: 'spam', reason: 'advert' });
});

const feed = (...events) => 'BEGIN:VCALENDAR\r\n' + events.map((lines) => ['BEGIN:VEVENT', ...lines, 'END:VEVENT'].join('\r\n')).join('\r\n') + '\r\nEND:VCALENDAR';
const answer = (...events) => async () => ({ events: events.map((e) => ({ relevant: true, confidence: 0.9, ...e })) });
const source = { name: 'Feed', url: 'https://api.lu.ma/ics/get?entity=calendar&id=cal-1' };

test('feed times are set by code, whatever date the model wrote', async () => {
  const call = ['SUMMARY:Weekly Mass Call', 'DTSTART:20261222T010000Z', 'DTEND:20261222T013000Z', 'UID:evt-abc@events.lu.ma', 'DESCRIPTION:Get up-to-date information at: https://luma.com/4x2bg2l7\\n\\nHosted by'];
  const model = answer({ ref: 1, title: 'Weekly Mass Call', start: '2026-12-22', end: '2026-12-22', time: '01:00 PT', tz: 'America/Los_Angeles', url: '' });
  const [e] = await extract(source, icsFeed(feed(call), { today: '2026-12-21' }), '2026-12-21', model);
  assert.deepEqual([e.start, e.end, e.time, e.url, e.tzKnown], ['2026-12-21', '2026-12-21', '17:00–17:30 PT', 'https://luma.com/4x2bg2l7', false]);
  const [set] = await extract(source, icsFeed(feed(call), { today: '2026-12-21', tz: 'America/New_York' }), '2026-12-21', model);
  assert.deepEqual([set.start, set.time, set.tzKnown], ['2026-12-21', '20:00–20:30 ET', true], "the source's own zone wins over the model's");
  const home = icsFeed(feed(call), { today: '2026-12-21', home: 'America/Los_Angeles' });
  const [unsure] = await extract(source, home, '2026-12-21', answer({ ref: 1, title: 'Weekly Mass Call', start: '2026-12-22', tz: '' }));
  assert.deepEqual([unsure.start, unsure.time, unsure.tzKnown], ['2026-12-21', '17:00–17:30 PT', true], 'the home zone counts when the model cannot tell');
  const placed = icsFeed(feed(call), { today: '2026-12-21' });
  const [city] = await extract(source, placed, '2026-12-21', answer({ ref: 1, title: 'Weekly Mass Call', start: '2026-12-22', tz: 'America/Los_Angeles', city: 'San Francisco', format: 'in person' }));
  assert.equal(city.tzKnown, true, 'the zone of the city is proof');
});

test('all-day events, events past midnight, and events without a link or a zone', async () => {
  const ics = feed(
    ['SUMMARY:Retreat', 'DTSTART;VALUE=DATE:20270110', 'DTEND;VALUE=DATE:20270113', 'URL:https://a.example/retreat'],
    ['SUMMARY:Party', 'DTSTART;TZID=Europe/Berlin:20270115T220000', 'DTEND;TZID=Europe/Berlin:20270116T010000', 'UID:evt-xyz@events.lu.ma'],
    ['SUMMARY:Call', 'DTSTART:20270120T170000Z', 'URL:https://a.example/call'],
  );
  const found = await extract(source, icsFeed(ics, { today: '2026-12-21' }), '2026-12-21', answer(
    { ref: 1, title: 'Retreat', start: '2027-01-09' }, { ref: 2, title: 'Party', start: '2027-01-15' }, { ref: 3, title: 'Call', start: '2027-01-20', tz: 'Nowhere/Town' }, { title: 'Invented', start: '2027-01-21' },
  ));
  assert.deepEqual(found.map((e) => [e.start, e.end, e.time, e.url]), [
    ['2027-01-10', '2027-01-12', '', 'https://a.example/retreat'],
    ['2027-01-15', '2027-01-15', '22:00–01:00 CET', 'https://luma.com/event/evt-xyz'],
    ['2027-01-20', '2027-01-20', '17:00 UTC', 'https://a.example/call'],
  ]);
});

test('long feeds go to the model in parts', async () => {
  const lines = Array.from({ length: LINES_PER_CALL + 5 }, (_, i) => ({ name: 'Event ' + i, startDate: '2027-02-01', url: 'https://a.example/' + i }));
  const sizes = [];
  await extract(source, jsonFeed(JSON.stringify(lines)), '2026-12-21', async (_, user) => { sizes.push(user.match(/EVENT:/g).length); return { events: [] }; });
  assert.deepEqual(sizes, [LINES_PER_CALL, 5]);
});

test('normalize refuses feed links and repairs a year that is one too early', () => {
  const e = { title: 'X', start: '2027-01-05' };
  for (const url of ['https://api.lu.ma/ics/get?entity=calendar&id=cal-1', 'https://a.example/events.ics', 'https://www.meetup.com/g/events/ical/']) assert.equal(normalize({ ...e, url }), null, url);
  const today = '2026-12-21';
  const url = 'https://partiful.com/e/iHt0';
  assert.equal(normalize({ title: 'Talk', start: '2025-12-24', end: '2026-12-24', url }, { today }).start, '2026-12-24');
  assert.equal(normalize({ title: 'Fellowship', type: 'Fellowship', start: '2025-12-24', end: '2026-12-24', url }, { today }).start, '2025-12-24');
});

const row = (r) => ({ via: 'auto', url: 'https://luma.com/abc', title: 'Weekly Mass Call', time: '', ...r, id: r.id || r.start + '-x' });
const call = normalize({ title: 'Weekly Mass Call', start: '2026-12-21', url: 'https://luma.com/abc', time: '17:00–17:30 PT' });
const utc = { utcDay: '2026-12-22', utcClock: '01:00' };

test('a row stored on the UTC date is moved, or dropped when the right one exists', () => {
  const wrong = row({ start: '2026-12-22', time: '01:00–01:30 PT', url: 'https://lu.ma/abc' });
  assert.deepEqual(corrections(call, utc, [wrong]), { fixes: [{ row: wrong, set: { start: '2026-12-21', end: '2026-12-21', time: '17:00–17:30 PT' } }], drop: [] });
  assert.deepEqual(corrections(call, utc, [wrong, row({ start: '2026-12-21', time: '17:00 PT' })]).drop, [wrong]);
});

test('a LessWrong or EA Forum event is known by its page, so a row on the UTC date is moved', () => {
  const page = 'https://www.lesswrong.com/events/avMcNpKkaThc8B9Tz/midwest-ai-safety-coalition';
  const raw = { title: 'Midwest AI Safety Coalition', start: '2027-01-15', time: '18:00–20:00 CT', city: 'Kansas City', country: 'USA', url: page, utcDay: '2027-01-16', utcClock: '00:00', tz: 'America/Chicago' };
  const stored = row({ title: raw.title, start: '2027-01-16', end: '2027-01-16', time: 'Kansas City Public Library, Plaza Branch', city: 'Kansas City', country: 'USA', url: page });
  const moved = { fixes: [{ row: stored, set: { start: '2027-01-15', end: '2027-01-15', time: '18:00–20:00 CT' } }], drop: [] };
  assert.deepEqual(corrections(normalize(raw), raw, [stored]), moved);
  const renamed = page.replace('coalition', 'coalition-first-meeting');
  assert.deepEqual(corrections(normalize({ ...raw, url: renamed }), raw, [stored]), moved, 'the words after the id do not count');
  assert.equal(eventPage('https://forum.effectivealtruism.org/events/LM2f7oXW4GnDntt8s?utm_source=x'), 'forum.effectivealtruism.org/events/LM2f7oXW4GnDntt8s');
  for (const url of ['https://www.lesswrong.com/upcomingEvents', 'https://forum.effectivealtruism.org/events', 'https://www.lesswrong.com/posts/zzGf853ZbsuZ5tpEs/memo-firebell']) assert.equal(eventPage(url), '', url);
});

test('a conference listed under the city and under its suburb is one event, a march in two cities is two', () => {
  const at = (r) => normalize({ title: 'Danish AI Safety Conference', start: '2027-02-27', type: 'Conference', country: 'Denmark', url: 'https://www.lesswrong.com/events/ByCSowmfewEtdazFm/danish-ai-safety-conference-1', city: 'Brøndby', ...r });
  const other = { title: 'Danish AI Safety Conference 2027', url: 'https://aisafetyconference.dk/', city: 'Copenhagen' };
  assert.ok(findDuplicate(at(other), [at()]));
  assert.equal(findDuplicate(at({ ...other, country: 'Sweden', city: 'Malmö' }), [at()]), null, 'another country');
  assert.equal(findDuplicate(at({ ...other, title: 'Danish AI Safety Conference: Workshop Day' }), [at()]), null, 'another title');
  assert.equal(findDuplicate(at({ ...other, type: 'Protest' }), [at({ type: 'Protest' })]), null, 'a march');
});

test('older rows that link to the feed are matched by source, day and title', () => {
  const link = 'https://api.lu.ma/ics/get?entity=calendar&id=cal-1';
  const e = { ...call, title: 'Stop The AI Race Weekly Mass Call', source: 'Feed' };
  const old = row({ start: '2026-12-22', time: '01:00–01:30 PT', url: link, source: 'Feed' });
  assert.deepEqual(corrections(e, utc, [old]), { fixes: [{ row: old, set: { start: '2026-12-21', end: '2026-12-21', time: '17:00–17:30 PT', url: 'https://luma.com/abc' } }], drop: [] });
  const viaCalendar = { ...old, url: 'https://luma.com/stop-the-ai-race' };
  assert.equal(corrections(e, utc, [viaCalendar]).fixes[0].set.url, 'https://luma.com/abc', 'a link to the calendar page');
  assert.deepEqual(corrections(e, utc, [viaCalendar], ['luma.com/abc', 'luma.com/stop-the-ai-race']).fixes, [], 'that page is another event of the feed');
  for (const other of [{ source: 'Another feed' }, { title: 'Weekly Planning Call' }, { start: '2026-12-29' }]) {
    assert.deepEqual(corrections(e, utc, [{ ...old, ...other }]), { fixes: [], drop: [] }, JSON.stringify(other));
  }
});

test('a long title in two languages, with accents, still matches its short form', () => {
  const both = 'Rencontre sociale PauseAI Montréal + court métrage (PauseAI Montreal Social Gathering w short video)';
  const feedUrl = 'https://api.lu.ma/ics/get?entity=calendar&id=cal-x';
  const x = row({ start: '2026-12-28', time: '19:00-22:00 ET', title: both, source: 'Feed', url: feedUrl });
  for (const title of ['PauseAI Montreal Social Gathering w short video', 'Rencontre sociale PauseAI Montreal + court metrage']) {
    const e = normalize({ title, start: '2026-12-28', url: 'https://luma.com/c9v1y894', time: '19:00–22:00 Montreal time', source: 'Feed' });
    assert.deepEqual(corrections(e, { utcDay: '2026-12-29', utcClock: '00:00', tz: 'America/Toronto' }, [x]), { fixes: [{ row: x, set: { url: e.url } }], drop: [] });
  }
});

test('of two rows for one page a day apart, the unconverted copy goes', () => {
  const page = 'https://luma.com/ehxg74ha';
  const title = 'Canada AI Safety - January Meetup!';
  const good = row({ title, start: '2027-01-06', time: '16:00–18:00 PT', url: page });
  const copy = row({ title, start: '2027-01-07', time: '00:00–02:00 UTC', url: page });
  const e = normalize({ title: 'Canada AI Safety - January Meetup!', start: '2027-01-07', url: page, time: '00:00–02:00 UTC', online: true });
  const noZone = { utcDay: '2027-01-07', utcClock: '00:00', tz: 'UTC' };
  assert.deepEqual(corrections(e, noZone, [good, copy]), { fixes: [], drop: [copy] });
  assert.deepEqual(corrections(e, noZone, [good]), { fixes: [], drop: [] });
  assert.deepEqual(corrections(e, noZone, [copy]), { fixes: [], drop: [] });
  const shown = { ...e, start: '2027-01-06', end: '2027-01-06', time: '16:00 PT' };
  assert.deepEqual(corrections(shown, { zoned: true }, [good, copy]).drop, [copy], 'a page read in its own zone');
  const twin = { ...copy, url: 'https://firebell.ai/', source: 'Firebell' };
  const lastYear = { ...twin, start: '2026-01-07', end: '2027-01-07', id: 'old' };
  const listed = { ...shown, source: 'Firebell' };
  assert.deepEqual(corrections(listed, { zoned: true, titleDays: ['2027-01-06'] }, [good, twin]).drop, [twin], 'a copy with another link');
  assert.deepEqual(corrections(listed, { zoned: true, titleDays: ['2027-01-06', '2027-01-07'] }, [good, twin]).drop, [], 'held on both days');
  if (Date.now() - Date.parse('2026-01-07') > 300 * 864e5) assert.deepEqual(corrections(listed, { zoned: true }, [good, lastYear]).drop, [lastYear], 'a copy with the wrong year');
  const noLink = { ...listed, url: 'https://firebell.ai/' };
  assert.deepEqual(corrections(noLink, { zoned: true, titleDays: ['2027-01-06'] }, [good, twin]).drop, [twin], 'the page left out the link');
  const byId = row({ title, start: '2027-01-06', time: '16:00–18:00 PT', url: 'https://luma.com/event/evt-abc', id: 'by-id' });
  const zone = { ...noZone, tz: 'America/Vancouver', idUrl: 'https://luma.com/event/evt-abc' };
  assert.deepEqual(corrections(shown, zone, [good, byId]).drop, [byId], 'listed under both addresses of its page');
  assert.deepEqual(corrections(shown, { ...zone, idUrl: 'https://luma.com/event/evt-xyz' }, [good, byId], ['luma.com/ehxg74ha', 'luma.com/event/evt-xyz', 'luma.com/event/evt-abc']).drop, [], 'the id of another event');
  const unread = { ...noZone, idUrl: 'https://luma.com/event/evt-abc' };
  assert.deepEqual(corrections(e, unread, [byId, good]), { fixes: [], drop: [byId] }, 'keeps the short address, also when the zone is unknown');
  assert.deepEqual(corrections(e, unread, [byId]).fixes, [{ row: byId, set: { url: page } }], 'an address by id becomes the short one');
  assert.deepEqual(corrections(shown, {}, [good, copy]).drop, [], 'a page read in an unknown zone proves nothing');
  assert.deepEqual(corrections(shown, { zoned: true }, [copy]), { fixes: [], drop: [] }, 'nothing is moved on the word of a page');
});

test('rows are left alone without proof', () => {
  const none = { fixes: [], drop: [] };
  const wrong = { start: '2026-12-22', time: '01:00 PT' };
  assert.deepEqual(corrections(call, utc, [row({ ...wrong, via: 'post' })]), none, 'posted by a person');
  assert.deepEqual(corrections(call, utc, [row({ ...wrong, url: 'https://luma.com/other' })]), none, 'another event');
  assert.deepEqual(corrections(call, utc, [row({ start: '2026-12-28' })]), none, 'zone read by the model and not the UTC date');
  assert.deepEqual(corrections(call, utc, [row(wrong)], ['luma.com/abc', 'luma.com/abc']), none, 'several events share the link');
  assert.deepEqual(corrections({ ...call, time: '03:00–03:30 Tokyo time' }, utc, [row(wrong)]), none, 'the model read the wrong place');
  assert.deepEqual(corrections(call, {}, [row(wrong)]), none, 'no exact time');
});

test('a row one day off the organizer\'s local date is moved when the zone is known', () => {
  const local = normalize({ title: 'Weekly Mass Call', start: '2027-01-05', url: 'https://luma.com/b5gy1br8', time: '17:00–17:30 PT', online: true });
  const stored = { ...local, id: '2027-01-05-weekly-mass-call', start: '2027-01-04', end: '2027-01-04', via: 'auto', status: 'published' };
  const raw = { utcDay: '2027-01-06', utcClock: '01:00', tz: 'America/Los_Angeles', tzKnown: true };
  assert.equal(corrections(local, raw, [stored]).fixes[0].set.start, '2027-01-05');
  assert.deepEqual(corrections(local, { ...raw, tzKnown: false }, [stored]).fixes, [], 'a guessed zone is no proof');
});

test('a moved event is followed when the zone is known, and a UTC clock on the right day is replaced', () => {
  const known = { ...utc, tzKnown: true };
  assert.equal(corrections(call, known, [row({ start: '2026-12-28' })]).fixes[0].set.start, '2026-12-21');
  assert.deepEqual(corrections(call, known, [row({ start: '2026-12-21', time: '01:00-00:00 PT' })]).fixes[0].set, { time: '17:00–17:30 PT' });
  assert.deepEqual(corrections(call, known, [row({ start: '2026-12-21', time: '17:00 PT' })]).fixes, []);
  const rally = row({ start: '2026-12-21', time: '15:00-17:00 UTC' });
  const madrid = { ...call, city: 'Madrid', time: '16:00–18:00 CET' };
  const read = { utcDay: '2026-12-21', utcClock: '15:00', tz: 'Europe/Madrid' };
  assert.deepEqual(corrections(madrid, read, [rally]).fixes[0].set, { time: '16:00–18:00 CET' }, 'in person but shown in UTC');
  assert.deepEqual(corrections({ ...madrid, online: true }, read, [rally]).fixes, [], 'UTC is a fair way to show an online call');
});

test("the organizer's calendar corrects the last day", async () => {
  const url = 'https://luma.com/9tperzmd';
  const read = async (start, end) => {
    const [raw] = await extract(source, icsFeed(feed(['SUMMARY:Iberia Hackathon', `DTSTART${start}`, `DTEND${end}`, `URL:${url}`]), { today: '2026-12-21', tz: 'Europe/Lisbon' }), '2026-12-21', answer({ ref: 1, title: 'Iberia Hackathon', start: '2027-01-29' }));
    return [normalize(raw), raw];
  };
  const listed = (end) => row({ title: 'Iberia Hackathon', start: '2027-01-29', end, time: '', url });
  const sets = async (days, end, raw = {}) => { const [e, r] = await read(...days); return corrections(e, { ...r, ...raw }, [listed(end)]).fixes.map((f) => f.set); };
  const whole = [';VALUE=DATE:20270129', ';VALUE=DATE:20270201'];
  assert.deepEqual(await sets(whole, '2027-02-01'), [{ end: '2027-01-31' }], 'whole days');
  assert.deepEqual(await sets(whole, '2027-01-31'), [], 'already right');
  assert.deepEqual(await sets(whole, '2027-02-01', { feedEnd: false }), [], 'not from the organizer');
  assert.deepEqual(await sets([':20270129T100000Z', ':20270131T180000Z'], '2027-02-01'), [{ end: '2027-01-31' }], 'with hours');
  const evening = [':20270129T180000Z', ':20270129T200000Z'];
  assert.deepEqual(await sets(evening, '2027-01-30'), [{ end: '2027-01-29' }], 'one day too long');
  assert.deepEqual(await sets(evening, '2027-03-05'), [], 'the first meeting of a course');
});

test('checked events correct the time, cancel a listed one and replace a feed link', () => {
  assert.deepEqual(corrections(call, { checked: true }, [row({ start: '2026-12-21', time: '01:30 PT' })]).fixes[0].set, { time: '17:00–17:30 PT' });
  const { ready: [raw] } = foundEvents('{"events":[{"title":"Cancelled: The Trusted AI Social","start":"2027-01-06","url":"https://www.meetup.com/g/events/abc/"}]}');
  const e = normalize(raw);
  const listed = row({ start: '2027-01-06', title: 'The Trusted AI Social: Drinks & Conversations', url: 'https://www.meetup.com/g/events/abc/' });
  assert.deepEqual(corrections(e, raw, [listed]).fixes, [{ row: listed, set: { title: 'Cancelled: The Trusted AI Social: Drinks & Conversations' } }]);
  const site = normalize({ title: 'Symbiosis Workshop at AAAI-27', start: '2027-02-23', city: 'Montreal', country: 'Canada', url: 'https://a.example/workshop', time: 'Hours not announced yet' });
  const stale = row({ ...site, via: 'auto', time: 'The day is not set yet' });
  assert.deepEqual(corrections(site, { checked: true }, [stale]).fixes, [{ row: stale, set: { time: 'Hours not announced yet' } }], "on the organizer's own website");
  assert.deepEqual(corrections(site, {}, [stale]).fixes, [], 'not checked by hand');
  assert.deepEqual(corrections(site, { checked: true }, [{ ...stale, title: 'Symbiosis Workshop at AAAI-27: Dinner' }]).fixes, [], 'another title');
  const bootcamp = { title: 'T-Minus: Generalist Bootcamp', start: '2027-01-04', end: '2027-01-14', city: 'Berkeley', country: 'USA', url: 'https://tminusbootcamp.org/' };
  const longer = row({ ...normalize({ ...bootcamp, end: '2027-01-15' }), via: 'auto' });
  assert.deepEqual(corrections(normalize(bootcamp), { ...bootcamp, checked: true }, [longer]).fixes, [{ row: longer, set: { end: '2027-01-14' } }], 'the last day');
  assert.deepEqual(corrections(normalize(bootcamp), bootcamp, [longer]).fixes, [], 'a last day not checked by hand');
  const { end, ...open } = bootcamp;
  assert.deepEqual(corrections(normalize(open), { ...open, checked: true }, [longer]).fixes, [], 'no last day in the file');
  const feedLink = row({ start: '2026-12-21', url: 'https://api.lu.ma/ics/get?entity=calendar&id=cal-1' });
  assert.deepEqual(corrections(call, {}, [feedLink]).fixes, [{ row: feedLink, set: { url: 'https://luma.com/abc' } }]);
});

test('without a zone from the model, an online event gets the zone of its organizer', async () => {
  const ics = 'BEGIN:VCALENDAR\nBEGIN:VEVENT\nSUMMARY:Call\nDTSTART:20270108T023000Z\nDTEND:20270108T040000Z\nURL:https://luma.com/abc\nEND:VEVENT\nEND:VCALENDAR';
  const ask = async () => ({ events: [{ ref: 1, title: 'Call', start: '2027-01-08', tz: '', online: true }] });
  const [r] = await extract({}, icsFeed(ics, { today: '2027-01-01', home: 'America/Los_Angeles' }), '2027-01-01', ask);
  assert.deepEqual([r.start, r.time], ['2027-01-07', '18:30–20:00 PT']);
});

test('a page whose answer stays broken is asked in smaller and smaller pieces', async () => {
  const events = Array.from({ length: 300 }, (_, i) => `Event ${i} ${'x'.repeat(180)}`);
  // One event that the model cannot answer well as long as much else is on the page.
  const ask = async (_, user) => {
    if (user.length > 5000 && user.includes('Event 150 ')) JSON.parse('{"events":[{} {}]}');
    return { events: [...user.matchAll(/Event (\d+) /g)].map((m) => ({ title: m[1], start: '2027-01-08' })) };
  };
  const found = await extract({}, events.join('\n'), '2027-01-01', ask);
  assert.deepEqual([...new Set(found.map((r) => r.title))].length, 300);
});

test('a piece of a page that the model never answers is reported, and the rest is read', async () => {
  const text = Array.from({ length: 300 }, (_, i) => `Event ${i} ${'x'.repeat(180)}`).join('\n');
  const ask = async (_, user) => {
    if (user.includes('Event 150 ')) JSON.parse('{');
    return { events: [...user.matchAll(/Event (\d+) /g)].map((m) => ({ title: m[1], start: '2027-01-08' })) };
  };
  const report = {};
  const found = await extract({}, text, '2027-01-01', ask, report);
  assert.ok(found.length > 270 && found.length < 300);
  assert.equal(report.unread.length, 1);
  assert.match(report.unread[0], /^Event 1\d\d x+$/);
  await assert.rejects(extract({}, text, '2027-01-01', async () => JSON.parse('{')), SyntaxError, 'nothing could be read');
});

test('an answer without any JSON counts as a broken one, a refusal does not', async () => {
  const { fetch: real } = globalThis;
  const key = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = 'test';
  const reply = (stop_reason) => { globalThis.fetch = async () => ({ ok: true, json: async () => ({ stop_reason, content: [{ text: 'Let me look at the page' }] }) }); };
  try {
    reply('max_tokens');
    await assert.rejects(askJson('', ''), (err) => err instanceof SyntaxError && /no JSON \(max_tokens\)/.test(err.message));
    reply('refusal');
    await assert.rejects(askJson('', ''), (err) => !(err instanceof SyntaxError) && /no JSON \(refusal\)/.test(err.message));
  } finally {
    globalThis.fetch = real;
    if (key === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = key;
  }
});

test('a page is cut into pieces at the end of a line, and nothing gets lost', () => {
  const text = Array.from({ length: 90 }, (_, i) => `Line ${i}`).join('\n');
  const pieces = pagePieces(text, 100);
  assert.equal(pieces.join(''), text);
  assert.ok(pieces.every((p) => p.length <= 100) && pieces.slice(0, -1).every((p) => p.endsWith('\n')));
  const long = 'y'.repeat(250);
  assert.deepEqual(pagePieces(long, 100).map((p) => p.length), [100, 100, 50]);
  assert.deepEqual(pagePieces(''), ['']);
});

test('an answer that is not valid JSON is asked for once more, a refusal is not', async () => {
  let calls = 0;
  const once = async () => { calls++; if (calls === 1) JSON.parse('{"events":[{} {}]}'); return { events: [{ title: 'A' }] }; };
  assert.equal((await extract({}, 'PAGE TEXT: ...', '2026-12-22', once)).length, 1);
  assert.equal(calls, 2);
  calls = 0;
  await assert.rejects(extract({}, 'PAGE TEXT: ...', '2026-12-22', async () => { calls++; return JSON.parse('{'); }), SyntaxError);
  assert.equal(calls, 2);
  calls = 0;
  await assert.rejects(extract({}, 'PAGE TEXT: ...', '2026-12-22', async () => { calls++; throw new Error('LLM request failed with HTTP 401'); }), /401/);
  assert.equal(calls, 1);
});

test('a source that is a day off does not list a hand-checked event again', () => {
  const url = 'https://www.aialign.net/en/symposium/intellisym-2027';
  const row = normalize({ title: 'IntelliSym 2027: Intelligence Symbiosis Workshop at AAAI-27', start: '2027-02-23', city: 'Montreal', country: 'Canada', type: 'Workshop', url });
  const read = (x) => normalize({ title: 'AAAI-27 Workshop: IntelliSym 2027 (Montréal)', start: '2027-02-22', city: 'Montréal', country: 'Canada', type: 'Workshop', url, ...x });
  assert.equal(checkedTwin(read(), [row]), row, '"February 22 or 23" read as the 22nd');
  assert.equal(checkedTwin(read({ start: '2027-02-21' }), [row]), null, 'more than a day off');
  assert.equal(checkedTwin(read({ url: 'https://www.aialign.net/en/events' }), [row]), null, 'another address');
  assert.equal(checkedTwin(read({ title: 'ALIGN dinner in Montréal' }), [row]), null, 'another event on the page');
  assert.equal(checkedTwin(read({ city: 'Tokyo', country: 'Japan' }), [row]), null, 'another city');
  assert.equal(checkedTwin(read(), [row, { ...row, start: '2027-02-21' }]), null, 'not clear which one');
});

test('an event in two countries is one with its listing under one of them', () => {
  const at = (city, country, start = '2027-01-04') => normalize({ title: 'Iliad Fellowship: January 2027', start, end: '2027-03-26', city, country, type: 'Fellowship', url: 'https://www.iliad.ac/calendar' });
  const row = at('Bay Area', 'USA');
  assert.equal(findDuplicate(at('Bay Area; London', 'USA; UK'), [row]), row);
  assert.equal(findDuplicate(at('London', 'UK'), [row]), null, 'another place');
  assert.equal(findDuplicate(at('Paris; London', 'France; UK'), [row]), null, 'two other places');
});

test('the model is told that an address in a page stands before the words of its link', async () => {
  const text = htmlToText('<a href="/a">Film screening, 28 December</a><a href="/b">Talk, 31 December</a>');
  assert.match(text, /\[\/a\] Film screening, 28 December\s+\[\/b\] Talk/);
  let asked = '';
  await extract({ name: 'A page', url: 'https://a.example/' }, text, '2026-12-27', async (system) => { asked = system; return { events: [] }; });
  assert.match(asked, /stands before the words that carry the link/);
});

test('the log says why the model did not answer, and nothing else from its answer', () => {
  const why = (message, type = 'invalid_request_error') => whyRefused({ type: 'error', error: { type, message } });
  assert.equal(why('Your credit balance is too low to access the Anthropic API.'), ': the model account is out of credit');
  assert.equal(why('You have reached your specified API usage limits. You will regain access on 2027-01-01.'), ': the model account reached its limit');
  assert.equal(why('something about org-123'), ' (invalid_request_error)');
  assert.equal(why('', 'Bad <b>type</b>'), '');
  for (const body of [null, {}, { error: 'text' }]) assert.equal(whyRefused(body), '');
});
