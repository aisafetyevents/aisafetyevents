import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { answer, bareHome, eventData, eventPath, homePage, orgPath, organizersOf, placePath, slug } from '../lib/pages.js';
import { parseFilters } from '../lib/calendar.js';
import { listedEvents } from '../lib/listed.js';
import { normalize } from '../lib/normalize.js';
import ORGS from '../orgs.js';

const NOW = Date.parse('2027-03-10T17:00:00Z');
const make = (e) => ({ end: e.start, duration: '', city: '', country: '', online: false, type: 'Meetup', org: 'Other', host: '', cost: '', applyBy: null, time: '', url: 'https://example.org/x', id: `${e.start}-${slug(e.title)}`, ...e });
const berlin = make({ title: 'Reading Group', start: '2027-03-12', city: 'Berlin', country: 'Germany', time: '18:30–20:00 CET', org: 'AI Safety Berlin', host: 'AI Safety Berlin' });
const call = make({ title: 'Weekly Call', start: '2027-03-13', online: true, time: '19:00 PT' });
const past = make({ title: 'Old Talk', start: '2027-02-20', city: 'Lund', country: 'Sweden' });
const EVENTS = [berlin, call, past];
const dataIn = (body) => JSON.parse(body.match(/ld\+json">(.*?)<\/script>/)[1]);
const vercel = () => JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url))).rewrites;
const get = (q, events = EVENTS) => answer(q, events, NOW);

test('the page of an event has its facts, its data and the link to the organizer', () => {
  const { status, body } = get({ event: berlin.id });
  assert.equal(status, 200);
  for (const x of ['<title>Reading Group · 12 Mar 2027 · Berlin</title>', 'Friday, 12 March 2027', '18:30–20:00 CET', 'Berlin, Germany', 'href="https://example.org/x"', 'href="/in/germany/berlin"', `rel="canonical" href="https://aisafetyevents.com${eventPath(berlin)}"`]) assert.ok(body.includes(x), x);
  const data = dataIn(body);
  assert.deepEqual([data.startDate, data.endDate, data.location.address.addressLocality], ['2027-03-12T18:30', '2027-03-12T20:00', 'Berlin']);
});

test('the title of an event page says when and where, also in a link preview', () => {
  const title = (x) => {
    const { body } = get({ event: 'x' }, [{ ...berlin, id: 'x', ...x }]);
    const [, shown] = body.match(/<title>(.*?)<\/title>/);
    assert.ok(body.includes(`<meta property="og:title" content="${shown}">`));
    return shown;
  };
  assert.equal(title({ ...call, id: 'x' }), 'Weekly Call · 13 Mar 2027 · Online');
  assert.equal(title({ end: '2027-03-14' }), 'Reading Group · 12 to 14 Mar 2027 · Berlin');
  assert.equal(title({ end: '2027-04-02' }), 'Reading Group · 12 Mar to 2 Apr 2027 · Berlin');
  assert.equal(title({ start: '2027-12-30', end: '2028-01-02' }), 'Reading Group · 30 Dec 2027 to 2 Jan 2028 · Berlin');
  assert.equal(title({ title: 'Cancelled: Reading Group' }), 'Cancelled: Reading Group · 12 Mar 2027 · Berlin');
  assert.equal(title({ title: 'Reading Group in BERLIN' }), 'Reading Group in BERLIN · 12 Mar 2027'); // not twice
  assert.equal(title({ title: 'Berliners Meet' }), 'Berliners Meet · 12 Mar 2027 · Berlin');
  assert.equal(title({ city: '' }), 'Reading Group · 12 Mar 2027 · Germany');
  assert.equal(title({ city: '', country: '' }), 'Reading Group · 12 Mar 2027');
});

test('an event page adds the event to a calendar, unless it is over or cancelled', () => {
  const { body } = get({ event: berlin.id });
  assert.ok(body.includes(`href="/api/events.ics?event=${encodeURIComponent(berlin.id)}"`));
  assert.ok(body.includes('dates=20270312T173000Z%2F20270312T190000Z'));
  assert.ok(!get({ event: past.id }).body.includes('Add to calendar'));
  assert.ok(!get({ event: berlin.id }, [{ ...berlin, title: 'Cancelled: Reading Group' }]).body.includes('Add to calendar'));
});

test('dates in the event data are what Google asks for', () => {
  const of = (x) => { const d = eventData({ ...berlin, ...x }); return [d.startDate, d.endDate]; };
  assert.deepEqual(of({ time: '' }), ['2027-03-12', '2027-03-12']); // no made-up midnight
  assert.deepEqual(of({ time: '22:00–01:00 CET' }), ['2027-03-12T22:00', '2027-03-13T01:00']);
  assert.deepEqual(of({ time: '18:30 CET' }), ['2027-03-12T18:30', undefined]);
  assert.deepEqual(of({ time: '', end: '2027-03-14' }), ['2027-03-12', '2027-03-14']);
});

test('events that are online, both, or without a city have data too', () => {
  const online = dataIn(get({ event: call.id }).body);
  assert.deepEqual(online.location, { '@type': 'VirtualLocation', url: 'https://example.org/x' });
  assert.equal(online.eventAttendanceMode, 'https://schema.org/OnlineEventAttendanceMode');
  assert.deepEqual(online.image, ['https://aisafetyevents.com/share.png']);
  assert.equal(online.startDate, '2027-03-13T19:00');
  assert.equal(eventData({ ...call, url: 'http://example.org' }).location.url, `https://aisafetyevents.com${eventPath(call)}`);

  const both = eventData({ ...berlin, online: true });
  assert.equal(both.eventAttendanceMode, 'https://schema.org/MixedEventAttendanceMode');
  assert.deepEqual(both.location.map((x) => x['@type']), ['Place', 'VirtualLocation']);

  assert.equal(eventData(berlin).eventAttendanceMode, 'https://schema.org/OfflineEventAttendanceMode');
  assert.deepEqual(eventData({ ...berlin, city: '' }).location, { '@type': 'Place', name: 'Germany', address: { '@type': 'PostalAddress', addressCountry: 'Germany' } });
  assert.deepEqual(eventData({ ...berlin, city: '', country: '' }).location, { '@type': 'Place', name: 'Location to be announced' });
  assert.ok(!get({ event: past.id }).body.includes('ld+json'));
});

test('only what is plainly free is called free, and no price is made up', () => {
  const free = (cost) => eventData({ ...berlin, cost }).isAccessibleForFree;
  for (const cost of ['Free', 'free', 'Free, RSVP required', 'Free, by approval']) assert.equal(free(cost), true, cost);
  for (const cost of ['', 'Free for members', 'Free, donations welcome', 'From $10', 'Stipend', 'By approval']) assert.equal(free(cost), undefined, cost);
  assert.ok(!('offers' in eventData({ ...berlin, cost: 'Free' })));
});

test('a place page names its events and where it belongs', () => {
  const [crumbs, list] = dataIn(get({ country: 'germany', city: 'berlin' }).body)['@graph'];
  assert.deepEqual(crumbs.itemListElement.map((x) => [x.position, x.name, x.item]), [
    [1, 'AI safety events', 'https://aisafetyevents.com/'], [2, 'Germany', 'https://aisafetyevents.com/in/germany'], [3, 'Berlin', 'https://aisafetyevents.com/in/germany/berlin']]);
  assert.deepEqual(list.itemListElement, [{ '@type': 'ListItem', position: 1, name: 'Reading Group', url: `https://aisafetyevents.com${eventPath(berlin)}` }]);
  assert.equal(dataIn(get({ country: 'world' }).body)['@graph'][1].itemListElement.length, 2);
  assert.equal(dataIn(get({ country: 'sweden' }).body)['@graph'].length, 1); // nothing is on, so no list
});

test('the homepage links to the next events and the page of places without JavaScript', () => {
  const second = make({ title: 'Second Group', start: '2027-03-20', city: 'Berlin', country: 'Germany' });
  const single = make({ title: 'Single <b>Talk</b> $& $1', start: '2027-03-21', city: 'Munich', country: 'Germany' });
  const html = homePage([...EVENTS, second, single], NOW).replace(/<script>[\s\S]*?<\/script>/g, '');
  for (const href of ['/in/world', eventPath(berlin), eventPath(call), eventPath(single)]) assert.ok(html.includes(`href="${href}"`), href);
  assert.ok(!html.includes('/in/germany'), 'the places take no room on the homepage');
  assert.ok(!html.includes(eventPath(past)), 'what is over has no link');
  assert.ok(html.includes('Single &lt;b&gt;Talk&lt;/b&gt; $&amp; $1'));
  assert.equal(html.match(/<h1[ >]/g).length, 1);
  const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), [], 'an id is used twice');
  assert.match(html, /<h1>AI safety events<\/h1>/);
  assert.deepEqual(dataIn(html)['@graph'].map((x) => x['@type']), ['WebSite', 'Organization']);
  const many = Array.from({ length: 30 }, (_, i) => make({ title: `Call ${i}`, start: '2027-03-22', online: true }));
  assert.equal(homePage(many, NOW).match(/href="\/event\//g).length, 20);
  for (const page of [homePage([], NOW), bareHome()]) assert.ok(page.includes('id="cal"') && !page.includes('<!-- next -->') && !page.includes('undefined'));
});

test('every place in the sitemap can be reached from the page of places', () => {
  const events = [...EVENTS, make({ title: 'Single Talk', start: '2027-03-21', city: 'Munich', country: 'Germany' }), make({ title: 'Meetup', start: '2027-03-21', city: 'Lagos', country: 'Nigeria' })];
  const placesIn = (body) => [...body.matchAll(/(?:href="|<loc>https:\/\/aisafetyevents\.com)(\/in\/[^"<]+)/g)].map((m) => m[1]);
  const reached = new Set(['/in/world']);
  for (const path of reached) {
    const [, , country, city] = path.split('/');
    for (const p of placesIn(get({ country, city }, events).body)) reached.add(p);
  }
  const listed = placesIn(get({ sitemap: '1' }, events).body);
  assert.ok(listed.includes('/in/germany/munich') && listed.includes('/in/nigeria/lagos'));
  assert.deepEqual(listed.filter((p) => !reached.has(p)), []);
});

test('the sitemap gives a date only where a row has one', () => {
  const at = (x) => get({ sitemap: '1' }, [{ ...berlin, ...x }]).body;
  assert.ok(at({ addedAt: '2027-03-01T10:00:00.000Z' }).includes(`${eventPath(berlin)}</loc><lastmod>2027-03-01T10:00:00.000Z</lastmod>`));
  assert.ok(at({ addedAt: new Date('2027-03-01T10:00:00Z'), updatedAt: '2027-03-02T10:00:00Z' }).includes('<lastmod>2027-03-02T10:00:00.000Z</lastmod>'));
  for (const x of [{}, { addedAt: '' }, { addedAt: 'soon' }]) assert.ok(!at(x).includes('lastmod'));
  assert.equal(at({ addedAt: '2027-03-01T10:00:00Z' }).match(/lastmod>/g).length, 2); // the event alone, not the pages around it
});

test('an address that does not exist answers 404', () => {
  const { status, body } = get({ missing: '1' });
  assert.equal(status, 404);
  assert.ok(body.includes('<h1>Not listed</h1>') && body.includes('noindex') && !body.includes('canonical'));
  const { rewrites } = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url)));
  assert.ok(!rewrites.some((r) => r.source === '/(.*)')); // unknown addresses are the static 404, not a function
});

test('the icons are images of the size they say', () => {
  const file = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url));
  for (const [f, size] of [['favicon-48.png', 48], ['apple-touch-icon.png', 180], ['icon-192.png', 192], ['icon-512.png', 512], ['logo.png', 512]]) {
    const png = file(f);
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [size, size], f);
    assert.equal(png[25], 2, `${f} is RGB with no transparency`);
  }
  const ico = file('favicon.ico');
  const sizes = Array.from({ length: ico.readUInt16LE(4) }, (_, i) => ico[6 + 16 * i] || 256);
  assert.ok(ico.readUInt16LE(2) === 1 && [16, 32, 48].every((s) => sizes.includes(s)));
  const svg = file('favicon.svg').toString();
  assert.ok(svg.includes('viewBox="0 0 48 48"') && svg.includes('#1a73e8'));
  const manifest = JSON.parse(file('site.webmanifest'));
  assert.equal(manifest.name, 'AI Safety Events');
  assert.deepEqual(manifest.icons.map((i) => i.src), ['/icon-192.png', '/icon-512.png']);
  const robots = readFileSync(new URL('../public/robots.txt', import.meta.url), 'utf8');
  assert.ok(robots.includes('Allow: /') && !/Disallow: \/(favicon|icon-|apple-touch|site\.webmanifest|logo\.png)/.test(robots));
  const home = readFileSync(new URL('../lib/home.html', import.meta.url), 'utf8');
  assert.ok(home.includes('viewBox="0 0 24 24"') && home.includes('r="3.75"') && !home.includes('M18.00 26.85'));
  assert.ok(!svg.includes('M18.00 26.85') && svg.includes('r="3.75"'));
  const links = ['href="/favicon.ico"', 'href="/favicon-48.png"', 'href="/icon-192.png"', 'href="/favicon.svg"', 'href="/apple-touch-icon.png"', 'href="/site.webmanifest"'];
  for (const body of [homePage(EVENTS, NOW), get({ event: berlin.id }).body, home]) {
    for (const link of links) assert.ok(body.includes(link), link);
  }
});

test('a cancelled event says so', () => {
  const e = { ...berlin, title: 'Cancelled: Reading Group' };
  const { body } = get({ event: e.id }, [e]);
  assert.ok(body.includes('This event is cancelled.') && body.includes('schema.org/EventCancelled') && body.includes('<h1>Reading Group</h1>'));
});

test('text from outside cannot become part of the page', () => {
  const bad = '</script><script>alert(1)</script>"\'<img src=x onerror=alert(1)>';
  const e = { ...berlin, title: bad, host: bad, org: bad, organizer: bad, city: bad, cost: bad, time: bad, duration: bad, url: 'javascript:alert(1)' };
  for (const q of [{ event: e.id }, { country: 'world' }, { country: 'germany' }, { country: 'germany', city: slug(bad) }, { org: slug(bad) }, { sitemap: '1' }]) {
    const { status, body } = get(q, [e, { ...e, id: 'second' }]);
    assert.equal(status, 200);
    assert.ok(!/<script>alert|<img|javascript:/.test(body), JSON.stringify(q));
  }
  assert.ok(!get({ country: bad, city: bad }).body.includes('alert'));
  assert.ok(!homePage([e, { ...e, id: 'second' }], NOW).includes('<script>alert'));
});

test('a place page lists only what is there, and stays between two events', () => {
  const de = get({ country: 'germany' }).body;
  assert.ok(de.includes('AI safety events in Germany') && de.includes('Reading Group') && !de.includes('Weekly Call'));
  assert.ok(de.includes('href="/?place=c%3AGermany"'));
  assert.ok(get({ country: 'germany', city: 'berlin' }).body.includes('in Berlin, Germany'));
  const se = get({ country: 'sweden' });
  assert.equal(se.status, 200);
  assert.ok(se.body.includes('Nothing is listed here') && se.body.includes('noindex'));
  assert.equal(get({ country: 'atlantis' }).status, 404);
  assert.equal(get({ country: 'germany', city: 'paris' }).status, 404);
  assert.equal(get({}).status, 404);
  assert.equal(get({ event: 'nope' }).status, 404);
});

test('an evening in the Americas is not over while it is on', () => {
  const e = { ...berlin, start: '2027-03-12', end: '2027-03-12' };
  assert.ok(!answer({ event: e.id }, [e], Date.parse('2027-03-13T04:00:00Z')).body.includes('is over'));
  assert.ok(answer({ event: e.id }, [e], Date.parse('2027-03-14T00:00:00Z')).body.includes('is over'));
});

test('a date that is over or cancelled leads to the next one, and one still to come names up to three later ones', () => {
  const on = (start, x) => make({ ...berlin, start, end: start, id: `${start}-reading-group`, ...x });
  const dates = ['2027-03-03', '2027-03-12', '2027-03-19', '2027-03-26', '2027-04-02', '2027-04-09'].map((d) => on(d));
  const page = (id, events = dates) => get({ event: id }, events).body;
  const go = (body) => body.match(/<a class="go" href="([^"]+)"/)?.[1];
  const later = (body) => [...(body.match(/<dd class="later">.*?<\/dd>/)?.[0] || '').matchAll(/href="\/event\/(.{10})/g)].map((m) => m[1]);

  const over = page(dates[0].id);
  assert.equal(go(over), eventPath(dates[1]));
  assert.ok(over.includes('Friday, 12 March 2027') && over.includes('href="https://example.org/x"'), 'the date, and still the way to the organizer');
  assert.deepEqual(later(over), []); // the button is enough
  assert.equal(go(page(dates[1].id)), 'https://example.org/x');
  assert.deepEqual(later(page(dates[1].id)), ['2027-03-19', '2027-03-26', '2027-04-02']);
  assert.deepEqual(later(page(dates[5].id)), []);

  const off = { title: 'Cancelled: Reading Group' };
  assert.equal(go(page(dates[1].id, [on('2027-03-12', off), dates[2]])), eventPath(dates[2]));
  assert.equal(go(page(dates[0].id, [dates[0], on('2027-03-12', off), dates[2]])), eventPath(dates[2]), 'never to a cancelled date');
  assert.equal(go(page(dates[0].id, [dates[0], on('2027-03-05')])), 'https://example.org/x', 'nor to one that is over too');

  // The name alone does not make two events one.
  for (const x of [{ title: 'Reading Group for Beginners' }, { city: 'Munich' }, { city: '', country: '', online: true }, { host: 'AI Safety Hamburg' }, { via: 'post' }]) {
    assert.deepEqual(later(page(dates[1].id, [dates[1], on('2027-03-19', { id: 'other', ...x })])), [], JSON.stringify(x));
  }
  for (const host of ['AI Safety', 'AI Safety (students)', 'AI Safety student group']) assert.equal(later(page(dates[1].id, [dates[1], on('2027-03-19', { host })])).length, 1, host);
  const nobody = { host: '', org: 'Other' };
  const two = (a, b) => later(page('a', [on('2027-03-12', { id: 'a', ...nobody, source: a }), on('2027-03-19', { ...nobody, source: b })])).length;
  assert.deepEqual([two('One list', 'One list'), two('One list', 'Another list')], [1, 0]);
  const chapters = (a, b) => later(page('a', [on('2027-03-12', { ...call, id: 'a', start: '2027-03-12', host: 'ControlAI', source: a }), on('2027-03-19', { ...call, id: '2027-03-19-call', start: '2027-03-19', end: '2027-03-19', host: 'ControlAI', source: b })])).length;
  assert.deepEqual([chapters('ControlAI Ohio', 'ControlAI Ohio'), chapters('ControlAI Ohio', 'ControlAI Texas')], [1, 0]);
});

test('every address in the sitemap opens, with the events in this repository', () => {
  const read = (f) => { const d = JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url))); return d.events || d; };
  const rows = [...read('seed.json'), ...read('found.json')].map((e) => normalize(e, { via: 'auto', source: e.source || 'x' })).filter(Boolean);
  const events = listedEvents(rows.map((r) => ({ status: 'published', addedAt: '', ...r })));
  const now = Date.parse('2026-12-24T03:00:00Z');
  const paths = [...answer({ sitemap: '1' }, events, now).body.matchAll(/<loc>https:\/\/aisafetyevents\.com([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.ok(paths.length > 60, String(paths.length));
  assert.ok(paths.includes('/action'));
  for (const p of paths.filter((x) => !['/', '/action', '/developers'].includes(x))) {
    const [, kind, a, b] = p.replace(/&amp;/g, '&').split('/').map(decodeURIComponent);
    const res = answer(kind === 'event' ? { event: a } : kind === 'by' ? { org: a } : { country: a, city: b }, events, now);
    assert.equal(res.status, 200, p);
    assert.ok(!/undefined|null|NaN|Invalid Date/.test(res.body), p);
  }
});

test('page addresses do not clash with the short links of organizations', () => {
  assert.ok(!ORGS.some((o) => ['in', 'by', 'event', 'action'].includes(o.slug)));
  assert.equal(placePath('USA', 'Washington, DC'), '/in/usa/washington-dc');
  assert.equal(placePath('Sweden', 'Göteborg'), '/in/sweden/goteborg');
});

test('USA is the first country on the page of places, even when another has more events', () => {
  const at = (title, country) => make({ title, country, city: '', start: '2027-03-12' });
  const events = [at('One', 'Germany'), at('Two', 'Germany'), at('Three', 'Austria'), at('Four', 'USA')];
  const { body } = get({ country: 'world' }, events);
  assert.deepEqual([...new Set(body.match(/\/in\/(?:usa|germany|austria)(?=")/g))], ['/in/usa', '/in/germany', '/in/austria']);
});

test('the page of a city names the busiest cities near it, also across a border and when nothing is coming up there', () => {
  const at = (title, city, country, x = {}) => ({ title, city, country, start: '2027-03-12', end: '2027-03-12', time: '', type: 'Meetup', online: false, url: `https://example.org/${title}`, id: title, via: 'auto', status: 'published', ...x });
  const events = listedEvents([
    at('a', 'Malmö', 'Sweden'), at('b', 'Copenhagen', 'Denmark'), at('c', 'Copenhagen', 'Denmark', { start: '2027-03-13', end: '2027-03-13' }), at('d', 'Stockholm', 'Sweden'),
    at('e', 'Lund', 'Sweden', { start: '2027-02-20', end: '2027-02-20' }), at('f', 'Berkeley', 'USA'), at('g', 'Bay Area', 'USA'), at('h', 'Berkeley and London', 'USA'),
    at('i', 'San Francisco', 'USA'), at('j', 'Oakland', 'USA'), at('k', 'Stanford', 'USA'), at('l', 'Santa Clara', 'USA'), at('m', 'Santa Clara', 'USA', { start: '2027-03-15', end: '2027-03-15' }), at('n', 'San Jose', 'USA'),
    at('o', 'San Francisco', 'USA', { start: '2027-02-21', end: '2027-02-21' }), at('p', 'Paris', 'France'),
  ]);
  const near = (country, city) => [...(get({ country, city }, events).body.split('<span>Nearby</span>')[1] || '').split('</p>')[0].matchAll(/href="([^"]+)">([^<]+) <small>(\d+)/g)].map((m) => m.slice(1).join(' '));
  assert.deepEqual(near('sweden', 'malmo'), ['/in/denmark/copenhagen Copenhagen, Denmark 2']); // nothing is coming up in Lund
  assert.deepEqual(near('sweden', 'lund'), ['/in/denmark/copenhagen Copenhagen, Denmark 2', '/in/sweden/malmo Malmö 1']);
  assert.deepEqual(near('usa', 'berkeley'), ['/in/usa/santa-clara Santa Clara 2', '/in/usa/oakland Oakland 1', '/in/usa/san-francisco San Francisco 1', '/in/usa/san-jose San Jose 1']);
  for (const [country, city] of [['france', 'paris'], ['sweden', 'stockholm'], ['usa', ''], ['sweden', '']]) assert.ok(!get({ country, city }, events).body.includes('Nearby'), country + city);
  // The number is the one that the page behind the link gives.
  for (const link of near('usa', 'berkeley')) {
    const [path, n] = [link.split(' ')[0], link.split(' ').pop()];
    assert.ok(get({ country: 'usa', city: path.split('/')[3] }, events).body.includes(`>${n} coming up.<`), link);
  }
});

const group = (org, title, x = {}) => make({ title, org, host: org, organizer: org, start: '2027-03-14', city: 'Lyon', country: 'France', ...x });

test('an organizer has a page with its events, its feed and its place in the data', () => {
  const events = [group('Stop The AI Race', 'March', { host: 'STAIR Lyon' }), group('Stop The AI Race', 'Sign Making'), group('Stop The AI Race', 'Old March', { start: '2027-02-01', end: '2027-02-01' }), berlin];
  assert.equal(orgPath('Stop The AI Race'), '/by/stair');
  const { status, body } = get({ org: 'stair' }, events);
  assert.equal(status, 200);
  for (const x of ['<h1>Stop The AI Race events</h1>', '2 coming up.', 'href="/?org=stair"', 'webcal://aisafetyevents.com/api/events.ics?org=stair"', 'STAIR Lyon', 'rel="canonical" href="https://aisafetyevents.com/by/stair"']) assert.ok(body.includes(x), x);
  assert.ok(!body.includes('Old March') && !body.includes('Reading Group'));
  assert.deepEqual(dataIn(body)['@graph'][0].itemListElement.map((x) => x.name), ['AI safety events', 'Stop The AI Race']);
  assert.equal(get({ org: 'nobody' }, events).status, 404);
  assert.equal(get({ org: 'other' }, [call]).status, 404);
  assert.deepEqual(vercel().filter((r) => r.source.startsWith('/by/')), [{ source: '/by/:org', destination: '/api/page?org=:org' }]);
});

test('the calendar and the feed understand the address an organizer page gives them', () => {
  for (const name of ['PauseAI Global', 'PauseAI US', 'AI Safety Montréal', 'Lisbon AI Safety Hub – LAISH', 'NYC AI Governance & Safety']) {
    const events = [group(name, 'One'), group(name, 'Two')];
    const { body } = get({ org: decodeURIComponent(orgPath(name).slice(4)) }, events);
    const org = new URLSearchParams(body.match(/class="go" href="\/\?([^"]+)"/)[1].replace(/&amp;/g, '&')).get('org');
    assert.equal(parseFilters({ org }, events).org, name);
  }
});

test('an event leads to the other events of its organizer when there are any', () => {
  const [one, two] = [group('Lyon Group', 'One'), group('Lyon Group', 'Two')];
  assert.ok(get({ event: one.id }, [one, two]).body.includes('<a href="/by/lyon-group">More events by Lyon Group</a>'));
  assert.ok(!get({ event: one.id }, [one, berlin]).body.includes('/by/'));
  assert.ok(!get({ event: one.id }, [one, { ...two, start: '2027-02-01', end: '2027-02-01' }]).body.includes('/by/'));
});

test('only organizers with two upcoming events are in the sitemap, and posts and names of sources do not count', () => {
  const events = [group('Two Events', 'A'), group('Two Events', 'B'), group('One Event', 'C'),
    group('One Post', 'D'), group('One Post', 'E', { via: 'post' }), group('Only Posts', 'F', { via: 'post' }), group('Only Posts', 'G', { via: 'post' }),
    group('A List', 'H', { organizer: '' }), group('A List', 'I', { organizer: '' })];
  assert.deepEqual(organizersOf(events, NOW).map((o) => [o.name, o.live.length, o.linked]), [['One Post', 2, false], ['Two Events', 2, true], ['One Event', 1, false]]);
  assert.deepEqual(get({ sitemap: '1' }, events).body.match(/\/by\/[a-z-]+/g), ['/by/two-events']);
  assert.ok(get({ org: 'one-post' }, events).body.includes('noindex') && !get({ org: 'two-events' }, events).body.includes('noindex'));
  for (const org of ['only-posts', 'a-list']) assert.equal(get({ org }, events).status, 404);
  const spelled = organizersOf([group('SAIN Utrecht', 'A'), group('Sain Utrecht', 'B')], NOW);
  assert.deepEqual(spelled.map((o) => o.live.length), [2]); // one address, so one page
});

test('the preview of a shared view says what it shows, with known names only', () => {
  const stair = make({ title: 'March', start: '2027-03-14', city: 'London', country: 'UK', org: 'Stop The AI Race', endorsedBy: ['stair'] });
  const ny = make({ title: 'Social "one"', start: '2027-03-15', city: 'New York', state: 'New York', country: 'USA', org: 'PauseAI US', at: [[40.71, -74.01]] });
  const events = [...EVENTS, stair, ny, make({ title: 'Cancelled: Dinner', start: '2027-03-11', city: 'Berlin', country: 'Germany' })];
  const said = (query) => ['title', 'description'].map((k) => homePage(events, NOW, query).match(new RegExp(`og:${k}" content="([^"]*)"`))[1]);
  const plain = said({});
  assert.deepEqual(plain, ['AI Safety Events', 'AI safety events near you and online. Meetups, talks, protests, conferences.']);
  assert.deepEqual(said({ place: 'p:Germany|Berlin' }), ['AI safety events in Berlin, Germany', 'Coming up: Reading Group.']);
  for (const [query, title] of [
    [{ place: 'c:UK' }, 'AI safety events in the UK'], [{ place: 's:USA|New York' }, 'AI safety events in New York State, USA'],
    [{ place: 'n:40.71,-74.01,80|New York, NY, USA' }, 'AI safety events near New York, NY, USA'], [{ place: '@online' }, 'AI safety events online'],
    [{ endorsedBy: 'STAIR' }, 'AI safety events endorsed by Stop The AI Race'], [{ org: 'pauseai-us', place: 'c:USA' }, 'PauseAI US events in the USA'],
    [{ org: 'ai-safety-berlin' }, 'AI Safety Berlin events'],
    [{ place: 'c:UK;p:Germany|Berlin' }, 'AI safety events in the UK and Berlin'], [{ place: 'c:UK;n:40.71,-74.01,80|New York, NY, USA' }, 'AI safety events in or near the UK and New York'],
  ]) assert.equal(said(query)[0], title);
  assert.equal(said({ place: 'c:USA' })[1], 'Coming up: Social &quot;one&quot;.');
  // An address anyone can write must not put words on the page.
  for (const query of [{ place: 'c:Buy now' }, { place: 'c:UK;c:Buy now' }, { place: 'p:Germany|Buy now' }, { place: 'n:52.5,13.4,80|Buy now' }, { org: 'Buy now' }, { org: 'other' }, { endorsedBy: 'buy-now' }, { place: ['c:UK', 'x'] }, { view: 'list' }, { place: 'x' }]) {
    assert.deepEqual(said(query), plain, JSON.stringify(query));
  }
  assert.equal(said({ place: 'c:Buy now', org: 'pauseai' })[0], 'PauseAI Global events');
});

test('search engines learn the address of the homepage from a header, and phones find no other address to share', async () => {
  const { default: handler } = await import('../api/home.js');
  const headers = {};
  let body = '';
  const res = { setHeader: (k, v) => { headers[k] = v; }, status: () => res, send: (b) => { body = b; } };
  const { error } = console;
  console.error = () => {}; // there is no snapshot here
  await handler({ query: { endorsedBy: 'stair' } }, res);
  console.error = error;
  assert.equal(headers.link, '<https://aisafetyevents.com/>; rel="canonical"');
  assert.ok(body.includes('id="cal"') && !body.includes('canonical') && !body.includes('og:url'));
});

test('a list begins with what people can go to, then has programs, then what began before today', () => {
  const at = { city: 'Berlin', country: 'Germany' };
  const events = [make({ ...at, title: 'Running Residency', type: 'Fellowship', start: '2027-02-01', end: '2027-05-01' }),
    make({ ...at, title: 'New Fellowship', type: 'Fellowship', start: '2027-03-11', end: '2027-06-01' }), berlin];
  const { body } = get({ country: 'germany', city: 'berlin' }, events);
  const seen = [...body.matchAll(/<h2[^>]*>(.*?)<\/h2>|<li[^>]*><a[^>]*><b>(.*?)<\/b>/g)].map((m) => m[1] || m[2]);
  assert.deepEqual(seen, ['Friday, 12 March 2027', 'Reading Group', 'Courses and programs', 'New Fellowship', 'Already under way', 'Running Residency']);
  assert.match(body, /upcoming AI safety events in Berlin, Germany: Reading Group, New Fellowship, Running Residency/);
  assert.match(homePage(events, NOW, { place: 'c:Germany' }), /Coming up: Reading Group, New Fellowship\./);
});

test('events have no color of their type or their organizer', () => {
  const home = readFileSync(new URL('../lib/home.html', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../public/page.css', import.meta.url), 'utf8');
  for (const text of [home, css]) {
    assert.doesNotMatch(text, /--meet:|--act:|--talk:|--learn:|--other:/);
    assert.doesNotMatch(text, /\.k-meet|\.k-act|function paint\(|function fallbackColor\(/);
  }
  const api = readFileSync(new URL('../api/events.js', import.meta.url), 'utf8');
  assert.doesNotMatch(api, /hue, color/);
});

test('a list has only the next three dates of an event that repeats', () => {
  const weekly = ['2027-03-05', '2027-03-12', '2027-03-19', '2027-03-26', '2027-04-02', '2027-04-09']
    .map((start) => make({ ...berlin, id: start, title: start === '2027-03-19' ? 'Cancelled: Weekly' : 'Weekly', start, end: start }));
  const dates = (body) => [...body.matchAll(/<li[^>]*><a href="\/event\/([^"]+)/g)].map((m) => m[1]);
  const { body } = get({ country: 'germany' }, [...weekly, call]);
  // The cancelled one is shown and does not count. What is over does not count either.
  assert.deepEqual(dates(body), ['2027-03-12', '2027-03-19', '2027-03-26', '2027-04-02']);
  assert.match(body, /5 coming up\. An event that repeats is listed with its next three dates\./);
  assert.match(body, /name="description" content="[^"]*in Germany: Weekly and more/);
  assert.deepEqual(dates(homePage(weekly, NOW)).length, 4);
  assert.match(homePage([...weekly, { ...berlin, start: '2027-04-10', end: '2027-04-10' }], NOW, { place: 'c:Germany' }), /Coming up: Weekly, Reading Group\./);
  assert.ok(!get({ country: 'germany' }).body.includes('repeats'));
});

test('the embed list can be filtered by city and framed by another site', () => {
  const { status, body } = get({ embed: '1', city: 'Berlin' });
  assert.equal(status, 200);
  assert.ok(body.includes('Reading Group') && body.includes('Berlin'));
  assert.ok(!body.includes('Weekly Call'));
  assert.ok(body.includes('noindex') && body.includes('aisafetyevents.com'));
  assert.ok(!get({ embed: '1', city: 'Paris' }).body.includes('Reading Group'));
  assert.ok(answer({ developers: '1' }, []).body.includes('/embed?city=Berlin'));
});

test('the embed list finds places and organizers by the names people type', () => {
  const row = (title, x = {}) => ({ title, start: '2027-03-12', end: '2027-03-12', duration: '', city: '', country: '', online: false, type: 'Meetup', organizer: '', cost: '', applyBy: null, time: '', source: 'check', url: `https://example.org/${slug(title)}`, id: slug(title), status: 'published', ...x });
  const events = listedEvents([
    row('Social', { city: 'New York', country: 'USA', organizer: 'PauseAI NYC' }), row('Demo', { city: 'Göteborg', country: 'Sweden', type: 'Protest' }),
    row('Talk A', { city: 'Cambridge', country: 'UK', time: '19:00 GMT' }), row('Talk B', { city: 'Cambridge, MA', country: 'USA' }), row('Walk', { city: 'Oakland', country: 'USA' }),
    row('Potsdam Rally', { city: 'Potsdam', country: 'Germany', type: 'Protest' }), row('Evening', { city: 'Berlin', country: 'Germany' }),
    row('Mass Call', { online: true, organizer: 'Stop The AI Race' }), row('Running Course', { start: '2027-01-01', end: '2027-06-01', city: 'Lund', country: 'Sweden', type: 'Course', organizer: 'Lund Club' }),
  ]);
  const see = (query, list = events) => {
    const { body } = get({ embed: '1', ...Object.fromEntries(new URLSearchParams(query)) }, list);
    return { title: /<title>(.*?)<\/title>/.exec(body)[1], rows: [...body.matchAll(/<b>(.*?)<\/b>/g)].map((m) => m[1]), body, more: /embed-foot"><a href="https:\/\/aisafetyevents\.com\/([^"]*)/.exec(body)[1] };
  };
  const is = (query, title, rows) => { const x = see(query); assert.deepEqual([x.title, x.rows.sort()], [title, rows.sort()], query); };
  is('city=nyc', 'AI safety events in New York', ['Social']);
  is('city=New York&country=US', 'AI safety events in New York', ['Social']);
  is('city=Gothenburg', 'AI safety events in Göteborg', ['Demo']);
  is('city=goteborg', 'AI safety events in Göteborg', ['Demo']);
  is('city=Cambridge&country=United Kingdom', 'AI safety events in Cambridge', ['Talk A']);
  is('city=Bay Area', 'AI safety events in the Bay Area, USA', ['Walk']);
  is('city=Berlin', 'AI safety events in Berlin', ['Evening']); // the rally in Potsdam is not in Berlin
  is('city=Zurich', 'AI safety events in Zürich', []);
  is('country=deutschland', 'AI safety events in Germany', ['Evening', 'Potsdam Rally']);
  is('place=c:Germany', 'AI safety events in Germany', ['Evening', 'Potsdam Rally']);
  is('place=c:Germany&online=all', 'AI safety events in Germany', ['Evening', 'Potsdam Rally', 'Mass Call']);
  is('place=@online', 'AI safety events online', ['Mass Call']);
  is('org=stair', 'Stop The AI Race events', ['Mass Call']);
  is('org=lund club', 'Lund Club events', ['Running Course']);
  is('type=protest', 'AI safety events', ['Demo', 'Potsdam Rally']);
  assert.match(see('city=Cambridge&country=UK').body, /12 March 2027 · 19:00 GMT · Cambridge, UK/);
  assert.equal(see('city=Gothenburg').more, '?place=p%3ASweden%7CG%C3%B6teborg');
  assert.equal(see('org=stair').more, '?org=stair');

  // A mistake is not an empty city, and words from an address never stand in the page.
  for (const [query, word] of [['city=Berl', 'city'], ['city=<i>x', 'city'], ['country=Wakanda', 'country'], ['org=<i>nobody', 'organizer'], ['place=Germany', 'place']]) {
    assert.ok(see(query).body.includes(`No ${word} of that name is known here.`), query);
    assert.deepEqual(see(query).rows, []);
  }
  for (const query of ['city=<i>x', 'country=<i>x', 'org=<i>x', 'place=c:Call 555', 'place=n:1,1,80|Call 555']) assert.doesNotMatch(see(query).body.replace(/href="[^"]*"/g, ''), /<i>|555/, query);

  // At most 20 rows, the next three dates of what repeats, and what is under way last.
  const many = [...events, ...listedEvents(Array.from({ length: 25 }, (_, i) => row(`Meeting ${i}`, { city: 'Lund', country: 'Sweden', start: '2027-03-20', end: '2027-03-20' })))];
  const all = see('', many);
  assert.equal(all.rows.length, 20);
  assert.ok(!all.rows.includes('Running Course') && all.body.includes('More on aisafetyevents.com'));
  assert.equal(see('').rows.at(-1), 'Running Course');
  const weekly = listedEvents(['12', '19', '26', '27'].map((d) => row('Weekly', { id: d, city: 'Lund', country: 'Sweden', start: `2027-03-${d}`, end: `2027-03-${d}` })));
  assert.equal(see('city=Lund', weekly).rows.length, 3);
});
