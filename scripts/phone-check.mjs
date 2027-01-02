// Opens the page at phone size, uses it, and fails when something is broken. Then the month at computer sizes. Made-up events, so it needs no database,
// key or live site. Nothing is submitted anywhere: requests that leave this machine are blocked.
//
//   npm install --no-save playwright@1.49.1 && npx playwright install chromium
//   npm run check:phone
//
// BROWSER_PATH uses a browser that is already installed. Screenshots go to phone-check/.
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { listedEvents } from '../lib/listed.js';
import { answer, homePage } from '../lib/pages.js';
import { cityNear, offeredPlaces, searchPlaces } from '../lib/geo.js';
import { PLACE_NAMES } from '../lib/places.js';
import ORGS from '../orgs.js';

const OUT = 'phone-check';
const NOW = new Date('2027-03-10T17:00:00Z'); // a fixed day, so that every run sees the same page
const PHONES = [
  { name: 'small', width: 360, height: 640 },
  { name: 'common', width: 390, height: 844 },
];

const event = (e) => ({
  id: `${e.start}-${e.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, end: e.start, duration: '', city: '', country: '',
  online: false, type: 'Meetup', organizer: '', cost: '', applyBy: null, time: '', source: 'check', via: 'auto',
  status: 'published', url: `https://example.org/${encodeURIComponent(e.title)}`, ...e,
});
const ROWS = [
  event({ title: 'Berlin Reading Group', start: '2027-03-12', city: 'Berlin', country: 'Germany', time: '18:30 CET', organizer: 'AI Safety Berlin', about: 'An open evening to read and discuss a recent paper on AI control. Newcomers are welcome, and no preparation is needed.' }),
  event({ title: 'New York Social', start: '2027-03-13', city: 'New York', country: 'USA', time: '19:00 ET', organizer: 'PauseAI NYC', cost: 'Free' }),
  event({ title: 'Weekly Online Call', start: '2027-03-13', online: true, time: '19:00 PT', organizer: 'Stop The AI Race' }),
  event({ title: 'Evening Talk', start: '2027-03-17', city: 'Paris', country: 'France', time: '19:00 CET', type: 'Talk' }),
  event({ title: 'Three Day Conference', start: '2027-03-16', end: '2027-03-18', city: 'London', country: 'UK', online: true, type: 'Conference', organizer: 'IASEAI' }),
  // Long names and words without a space are what usually pushes a phone page sideways.
  event({ title: 'International Workshop on Interpretability, Evaluations, Control and Governance of Advanced Artificial Intelligence Systems', start: '2027-03-20', city: 'Llanfairpwllgwyngyllgogerychwyrndrobwllllantysiliogogoch', country: 'UK', time: '09:00-17:30 GMT', type: 'Workshop', organizer: 'Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbauunterbeamtengesellschaft', cost: 'Sliding scale, 10 to 150 GBP', applyBy: '2027-03-15' }),
  event({ title: 'Follow-up Evening', start: '2027-03-25', city: 'Paris', country: 'France', time: '19:00 CET', organizer: 'Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbauunterbeamtengesellschaft' }),
];
// A meeting that repeats. Only the pages of events know it, so that the numbers of the other steps stay as they are.
const REPEATS = ['2027-03-03', '2027-03-17', '2027-03-24', '2027-03-31', '2027-04-07']
  .map((start) => event({ title: 'Weekly Evening of the Reading Group', start, city: 'Berlin', country: 'Germany', time: '18:30 CET', organizer: 'AI Safety Berlin' }));
// Two cities within 80 km of Berlin and one that is not. Only the pages of cities know them.
const NEARBY = [['Potsdam', 'Potsdam Talk'], ['Oranienburg', 'Oranienburg Walk'], ['Leipzig', 'Leipzig Social']]
  .map(([city, title]) => event({ title, start: '2027-03-19', city, country: 'Germany' }));

// Enough of California for a page of the state and of the Bay Area. Only the pages of places in the USA know them.
const CALIFORNIA = [['Berkeley', 'Berkeley Talk'], ['San Francisco', 'San Francisco Social'], ['Los Angeles', 'Los Angeles Walk'], ['Berkeley and London', 'Program in Two Cities'], ['Oakland', 'Oakland Evening'], ['Sacramento', 'Sacramento Rally'],
  ['San Diego', 'San Diego Meetup'], ['Santa Clara', 'Santa Clara Talk'], ['Stanford', 'Stanford Reading Group'], ['Fresno', 'Fresno Social'], ['Ithaca', 'Ithaca Talk']]
  .map(([city, title]) => event({ title, start: '2027-03-19', city, country: 'USA' }));

const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', png: 'image/png', ico: 'image/x-icon', svg: 'image/svg+xml', woff2: 'font/woff2', webmanifest: 'application/manifest+json' };
const { redirects: [shortLinks] } = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
const SHORT = new RegExp(`^${shortLinks.source.replace(':org', '').replace('{/}?', '/?')}$`);
let broken = false; // makes the events fail to load, as when the database is down
const asked = []; // rough positions
const sent = []; // feedback that arrived; nothing is emailed
let feedbackFails = false;
const server = createServer(async (req, res) => {
  const { pathname, searchParams } = new URL(req.url, 'http://x');
  if (pathname === '/api/cities') {
    const q = searchParams.get('q') || '';
    res.writeHead(200, { 'content-type': 'application/json' });
    if (searchParams.has('near')) { asked.push(searchParams.get('near')); return res.end(JSON.stringify({ city: cityNear(asked.at(-1).split(',').map(Number)) })); }
    return res.end(JSON.stringify(searchPlaces(q)));
  }
  if (pathname === '/api/count') return res.writeHead(204).end();
  if (pathname === '/api/feedback') {
    let body = '';
    for await (const part of req) body += part;
    sent.push(JSON.parse(body));
    return res.writeHead(feedbackFails ? 500 : 200, { 'content-type': 'application/json' }).end(feedbackFails ? '{}' : '{"status":"sent"}');
  }
  if (pathname === '/api/events') {
    if (broken) return res.writeHead(500).end('{}');
    const orgs = ORGS.map(({ slug, name, short }) => ({ slug, name, short }));
    res.writeHead(200, { 'content-type': 'application/json' });
    const events = listedEvents(ROWS);
    return res.end(JSON.stringify({ events, offer: offeredPlaces(events), placeNames: PLACE_NAMES, orgs, knownMarches: [] }));
  }
  if (pathname === '/api/about') return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(Object.fromEntries(ROWS.filter((e) => e.about).map((e) => [e.id, e.about]))));
  if (pathname === '/api/groups') {
    const groups = [
      { name: 'AI Safety Berlin', kind: 'Local group', about: 'Meetups and a reading group', city: 'Berlin', country: 'Germany', url: 'https://example.org/berlin', contact: 'https://example.org/berlin', lat: 52.52, lon: 13.41 },
      { name: 'PauseAI Germany', kind: 'PauseAI chapter', about: 'National PauseAI chapter for Germany', city: '', country: 'Germany', url: 'https://example.org/pause-de', contact: 'mailto:germany@example.org' },
    ];
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ count: groups.length, credit: 'Some groups come from AISafety.com.', groups }));
  }
  if (pathname === '/api/alerts' || (pathname === '/api/page' && searchParams.get('alerts'))) {
    let body = '';
    for await (const part of req) body += part;
    const data = body ? JSON.parse(body) : {};
    const ok = data.email && data.city;
    return res.writeHead(ok ? 200 : 400, { 'content-type': 'application/json' }).end(JSON.stringify(ok ? { status: 'pending', message: 'Check your email and confirm the address.' } : { error: 'Write your email address, such as name@example.com.' }));
  }
  if (pathname === '/alerts' || pathname.startsWith('/alerts/')) {
    return res.writeHead(200, { 'content-type': TYPES.html }).end('<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Email alerts</title><link rel="stylesheet" href="/page.css"></head><body><main><h1>Email alerts</h1></main></body></html>');
  }
  const own = /^\/(event|in|by)\/([^/]+)(?:\/([^/]+))?$/.exec(pathname); // the rewrites in vercel.json
  if (own) {
    const [a, b] = own.slice(2).map((x) => decodeURIComponent(x || ''));
    const { status, type, body } = answer(own[1] === 'event' ? { event: a } : own[1] === 'by' ? { org: a } : { country: a, city: b }, listedEvents(own[1] === 'event' ? [...ROWS, ...REPEATS] : own[1] === 'in' && a === 'usa' ? [...ROWS, ...CALIFORNIA] : own[1] === 'in' && b ? [...ROWS, ...NEARBY] : ROWS), NOW.getTime());
    return res.writeHead(status, { 'content-type': type }).end(body);
  }
  if (pathname === '/action' || pathname === '/developers') {
    const { status, type, body } = answer({ [pathname.slice(1)]: '1' }, []);
    return res.writeHead(status, { 'content-type': type }).end(body);
  }
  const link = SHORT.exec(pathname);
  if (link) return res.writeHead(307, { location: `/?endorsedBy=${link[1]}` }).end();
  if (pathname === '/') return res.writeHead(200, { 'content-type': TYPES.html }).end(homePage(listedEvents(ROWS), NOW.getTime(), Object.fromEntries(searchParams)));
  try {
    const file = pathname.slice(1);
    if (!/^[a-z0-9-]+\.(js|css|png|ico|svg|woff2|webmanifest)$/.test(file)) throw new Error('not a file of the page');
    const body = await readFile(new URL(`../public/${file}`, import.meta.url));
    res.writeHead(200, { 'content-type': TYPES[file.split('.').pop()] }).end(body);
  } catch {
    const { status, type, body } = answer({ missing: '1' }, []);
    res.writeHead(status, { 'content-type': type }).end(body);
  }
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const SITE = `http://127.0.0.1:${server.address().port}`;

await mkdir(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.BROWSER_PATH || undefined });
const failures = [];
let checks = 0;

for (const phone of PHONES.filter((p) => !process.env.ONLY || p.name === process.env.ONLY)) for (const colorScheme of ['light', 'dark']) {
  const label = `${phone.name}-${colorScheme}`;
  const context = await browser.newContext({
    viewport: { width: phone.width, height: phone.height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    colorScheme, reducedMotion: 'reduce', locale: 'en-US', timezoneId: 'America/New_York',
  });
  if (colorScheme === 'dark') await context.addInitScript(() => { if (!localStorage.getItem('aise-theme')) localStorage.setItem('aise-theme', 'dark'); });
  await context.route((url) => url.origin !== SITE, (route) => route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  await page.clock.setFixedTime(NOW);
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));

  let shared = '';
  const must = (ok, what) => { if (!ok) throw new Error(what); };
  const shows = (text) => page.locator('#list').getByText(text, { exact: false }).first().waitFor();
  const count = (n) => page.waitForFunction((want) => document.querySelectorAll('#list .ev').length === want, n)
    .catch(async () => { throw new Error(`expected ${n} events, found ${await page.locator('#list .ev').count()}`); });
  // Nothing may reach past the side of the screen, and an open sheet must be on it.
  const fits = async (sheet) => {
    await page.waitForLoadState(); // after a tap that opens another page, its heading can be there before its styles
    const wide = await page.evaluate(() => {
      const w = document.documentElement.clientWidth;
      if (document.documentElement.scrollWidth <= w) return '';
      const el = [...document.querySelectorAll('body *')].find((n) => n.getBoundingClientRect().right > w + 1);
      return `the page is ${document.documentElement.scrollWidth}px wide on a ${w}px screen${el ? `, because of <${el.tagName.toLowerCase()} class="${el.className}">` : ''}`;
    });
    must(!wide, wide);
    if (!sheet) return;
    const box = await page.locator(sheet).boundingBox();
    must(box && box.x >= -1 && box.y >= -1 && box.x + box.width <= phone.width + 1 && box.y + box.height <= phone.height + 1, `${sheet} is not fully on the screen`);
  };
  const step = async (name, run) => {
    checks++;
    errors.length = 0;
    try {
      await run();
      must(!errors.length, `script error: ${errors[0]}`);
    } catch (err) {
      failures.push(`${label}: ${name}: ${err.message.split('\n')[0]}`);
    }
    await page.screenshot({ path: `${OUT}/${label}-${name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.png` });
  };
  const open = async (path) => { await page.goto(SITE + path); await page.locator('#status').waitFor({ state: 'hidden' }); };

  await step('calendar', async () => {
    await open('/');
    await count(ROWS.length);
    must(await page.locator('#cal-panel').isVisible(), 'the calendar is not the first view');
    must(await page.locator('#cal .dots i').count() > 0, 'no day has a dot');
    const day = page.locator('.date', { hasText: 'Berlin Reading Group' });
    must(/Friday, March 12/.test(await day.locator('h3').textContent()), 'the day of an event has no full name');
    must(/6:30\sPM CET · Berlin/.test(await day.locator('.at').first().innerText()), 'a phone does not show the time of an event with its zone');
    const call = await page.locator('#list .ev', { hasText: 'Weekly Online Call' }).locator('.at').first().innerText();
    must(/10:00\sPM ET · Online/.test(call), `an online event does not show the time and zone of the visitor: ${call}`); // 19:00 PT
    await fits();
  });
  await step('open event', async () => {
    await page.locator('.ev', { hasText: 'International Workshop' }).locator('.row').tap();
    const link = page.locator('.ev.open .go');
    await link.waitFor();
    must((await link.getAttribute('href')).startsWith('https://'), 'the event page link is not https');
    const google = new URL(await page.locator('.ev.open .acts a', { hasText: 'Google Calendar' }).getAttribute('href'));
    must(/^\d{8}(T\d{6}Z)?\/\d{8}(T\d{6}Z)?$/.test(google.searchParams.get('dates')), 'Google Calendar gets no date');
    must((await page.locator('.ev.open .acts a', { hasText: 'Apple or Outlook' }).getAttribute('href')).startsWith('/api/events.ics?event='), 'no calendar file for this event');
    await link.scrollIntoViewIfNeeded();
    await fits();
    // Phones share with their own sheet. Here a stand-in keeps the address, which must open the page of this event.
    await page.evaluate(() => { navigator.share = async (x) => { window.shared = x.url; }; });
    await page.locator('.ev.open .acts button', { hasText: 'Share' }).tap();
    shared = await page.evaluate(() => window.shared || '');
    must(shared.startsWith(`${SITE}/event/`), 'Share does not give the page of the event');
  });
  await step('shared event', async () => {
    const res = await page.goto(shared);
    must(res.status() === 200, `the page of the event answers ${res.status()}`);
    must(/ · \d{1,2} [A-Z][a-z]+ 2027/.test(await page.title()), `the title of the event has no date: ${await page.title()}`);
    must((await page.locator('.go').getAttribute('href')).startsWith('https://example.org/'), 'no link to the organizer');
    await fits();
  });
  await step('shared online event', async () => {
    await page.goto(`${SITE}/event/2027-03-13-weekly-online-call`);
    await page.locator('#your-time', { hasText: '10:00 PM' }).waitFor(); // 19:00 PT in New York
    const google = await page.locator('.save a', { hasText: 'Google' }).getAttribute('href');
    must(google.includes('dates=20270314T030000Z%2F'), 'the event is not saved at its time'); // before the clocks change that night
    await fits();
  });
  await step('place', async () => {
    await page.goto(`${SITE}/in/world`);
    must(await page.locator('li').count() === ROWS.length, 'not every event is listed');
    must(await page.locator('h2').first().innerText() === 'Friday, March 12, 2027' && /^6:30 PM CET · Berlin/.test((await page.locator('li a > span').first().innerText()).replace(/\s/g, ' ')), 'dates and times are not in the style of the homepage');
    await fits();
    await page.locator('.places a', { hasText: 'Germany' }).tap();
    await page.locator('h1', { hasText: 'in Germany' }).waitFor();
    await page.locator('li a').tap();
    await page.locator('h1', { hasText: 'Berlin Reading Group' }).waitFor();
    await fits();
    await page.locator('.acts a', { hasText: 'More events in Berlin' }).tap();
    await page.locator('h1', { hasText: 'in Berlin' }).waitFor();
    const near = page.locator('.places', { hasText: 'Nearby' }).locator('a');
    must((await near.allInnerTexts()).map((x) => x.replace(/\s+/g, ' ')).join() === 'Oranienburg 1,Potsdam 1', 'the page of a city does not name the ones nearby');
    must((await page.locator('li a').first().boundingBox()).y < phone.height, 'the links to other places push the events off the first screen');
    await fits();
    await page.screenshot({ path: `${OUT}/${phone.name}-city.png`, fullPage: true });
    await near.last().tap();
    await page.locator('h1', { hasText: 'in Potsdam' }).waitFor();
    await open('/');
  });
  await step('state', async () => {
    await page.goto(`${SITE}/in/usa`);
    must((await page.locator('li a').first().boundingBox()).y < phone.height, 'the links to other places push the events off the first screen');
    await page.screenshot({ path: `${OUT}/${phone.name}-usa.png`, fullPage: true });
    await page.locator('summary', { hasText: 'By state' }).tap();
    await page.locator('.places a', { hasText: 'California' }).tap();
    await page.locator('h1', { hasText: 'in California' }).waitFor();
    await fits();
    await page.screenshot({ path: `${OUT}/${phone.name}-state.png`, fullPage: true });
    await page.locator('.places a', { hasText: 'Bay Area' }).tap();
    await page.locator('h1', { hasText: 'in the San Francisco Bay Area' }).waitFor();
    must(await page.locator('li').count() === 6, 'the page of the Bay Area does not have its six events');
    must((await page.locator('li a').first().boundingBox()).y < phone.height, 'the links to other places push the events off the first screen');
    await fits();
    await page.screenshot({ path: `${OUT}/${phone.name}-region.png`, fullPage: true });
    await page.locator('.places a', { hasText: 'Berkeley' }).tap();
    await page.locator('li a', { hasText: 'Program in Two Cities' }).waitFor();
    await fits();
    await page.screenshot({ path: `${OUT}/${phone.name}-region-city.png` });
    await open('/');
  });
  await step('organizer', async () => {
    await page.goto(new URL('/event/2027-03-25-follow-up-evening', shared).href);
    await page.locator('.acts a', { hasText: 'More events by' }).tap(); // the only organizer with two events
    await page.locator('h1', { hasText: 'Donaudampfschifffahrts' }).waitFor();
    must(await page.locator('li').count() === 2, 'the page of the organizer does not have its two events');
    await fits();
    await page.locator('li a', { hasText: 'Follow-up Evening' }).tap();
    await page.locator('h1', { hasText: 'Follow-up Evening' }).waitFor();
    await fits();
  });
  await step('organizer page', async () => {
    await page.locator('.acts a', { hasText: 'More events by' }).tap();
    await page.locator('.acts .go', { hasText: 'Open in the calendar' }).tap();
    await page.locator('#status').waitFor({ state: 'hidden' });
    await count(2);
    await fits();
    await open('/');
  });
  await step('choose a day', async () => {
    await page.locator('[data-day="2027-03-12"]').tap();
    await count(1);
    await shows('Berlin Reading Group');
    await page.locator('[data-day="2027-03-12"]').tap();
  });
  await step('multi-city march', async () => {
    const rows = [...ROWS,
      event({ title: 'March to Freeze AI', start: '2027-03-13', city: 'London', country: 'UK', type: 'Protest', time: '12:00 GMT' }),
      event({ title: 'March to Freeze AI (San Francisco)', start: '2027-03-13', city: 'San Francisco', country: 'USA', type: 'Protest', time: '12:00 PT' })];
    await page.route('**/api/events', (route) => route.fulfill({ json: { events: listedEvents(rows), placeNames: PLACE_NAMES, orgs: [], knownMarches: [] } }));
    await open('/');
    const mark = page.locator('[data-day="2027-03-13"]').locator('xpath=..').locator('[data-march="2027-03-13"]');
    must(await mark.count() === 1, 'a day with marches in two cities has no mark');
    must(await mark.getAttribute('aria-label') === 'Multi-city march: 2 cities', 'the mark does not name the cities');
    must(await page.locator('[data-march="2027-03-12"]').count() === 0, 'a day with one city has a mark');
    await fits();
    await mark.tap();
    await shows('March to Freeze AI');
    must(await page.locator('#list .name', { hasText: 'New York Social' }).count() === 0, 'the mark does not show that day\'s marches');
    must(/type=protest/.test(page.url()), 'the mark does not keep the protest filter in the address');
    await page.locator('#view-list').tap();
    must(await page.locator('.date [data-march="2027-03-13"]').count() === 1, 'the list does not mark the multi-city march day');
    await fits();
    await page.screenshot({ path: `${OUT}/${label}-multi-city-march-mark.png` });
    await page.unroute('**/api/events');
    await open('/?place=');
  });
  await step('own events of a day first', async () => {
    const names = async (day) => {
      await page.locator(`[data-day="${day}"]`).tap();
      return page.locator('#list .name, #list h3').allInnerTexts();
    };
    const second = (await names('2027-03-17')).join(' | ');
    must(/Evening Talk.*Three Day Conference/.test(second) && !/Already under way/.test(second), `the second day of the conference lists: ${second}`);
    const last = (await names('2027-03-18')).join(' | ');
    must(/Three Day Conference/.test(last) && !/Nothing starts/.test(last), `the last day of the conference lists: ${last}`);
    const first = (await names('2027-03-16')).join(' | ');
    must(/Three Day Conference/.test(first) && !/Already under way/.test(first), `the first day of the conference lists: ${first}`);
    await fits();
    await page.locator('[data-day="2027-03-16"]').tap();
  });
  await step('events that repeat', async () => {
    const weekly = ['03-11', '03-18', '03-25', '04-01', '04-08', '04-15', '04-22', '04-29']
      .map((day) => event({ title: 'Weekly Walk', start: `2027-${day}`, city: 'Berlin', country: 'Germany', organizer: 'AI Safety Berlin' }));
    await page.route('**/api/events', (route) => route.fulfill({ json: { events: listedEvents([...ROWS, ...weekly]), placeNames: PLACE_NAMES, orgs: [] } }));
    const walks = page.locator('#list .ev', { hasText: 'Weekly Walk' });
    const has = async (n, last) => {
      must(await walks.count() === n, `the list has ${await walks.count()} dates and not ${n}`);
      const text = (await walks.allInnerTexts()).map((x) => /\d+ later dates?/.exec(x)?.[0] || '').join();
      must(text === last, `the dates say "${text}" and not "${last}"`);
    };
    await open('/?view=list&place=c:Germany&online=0');
    await has(3, ',,5 later dates');
    await fits();
    await walks.last().locator('.row').tap();
    must(/Apr 1, Apr 8, Apr 15 and 2 more/.test(await walks.last().innerText()), 'an open event does not name its later dates');
    await page.screenshot({ path: `${OUT}/${label}-repeats.png`, fullPage: true });
    await open('/?place=c:Germany&online=0');
    await has(3, ',,'); // March has no more of them
    await page.locator('#next').tap();
    must(await page.locator('#cal .dots .in').count() === 5, 'the month does not keep a dot for every date');
    await has(3, ',,2 later dates');
    await page.locator('[data-day="2027-04-29"]').tap();
    await has(1, '');
    await page.unroute('**/api/events');
    await open('/?place=');
  });
  await step('ongoing events', async () => {
    const at = { city: 'Berlin', country: 'Germany' };
    const rows = [...ROWS, event({ ...at, title: 'Long Fellowship', type: 'Fellowship', start: '2027-03-11', end: '2027-05-20' }),
      event({ ...at, title: 'Running Residency', type: 'Fellowship', start: '2027-02-01', end: '2027-04-20' }),
      event({ ...at, title: 'Two Day Summit', type: 'Conference', start: '2027-03-23', end: '2027-03-24' })];
    await page.route('**/api/events', (route) => route.fulfill({ json: { events: listedEvents(rows), placeNames: PLACE_NAMES, orgs: [] } }));
    const names = async () => (await page.locator('#list .name, #list .part, #list .grp h3').allInnerTexts()).join('|');
    const is = async (want) => { const got = await names(); must(got === want, `the list is ${got} and not ${want}`); };
    const marks = (day) => page.locator(`[data-day="${day}"] .dots i`).evaluateAll((all) => all.map((i) => i.className.split(" ")[0]).join());
    await open('/?place=c:Germany&online=0');
    await is('Berlin Reading Group|Two Day Summit|Courses and programs|Long Fellowship|Already under way|Running Residency');
    must(await marks('2027-03-11') === 'in' && await marks('2027-03-12') === 'in', 'a first day does not have the dot of an event in person');
    must(await marks('2027-03-23') === 'in' && await marks('2027-03-24') === 'going', 'the second day of an event looks like its first');
    must(/Mar 11 to May 20/.test(await page.locator('.ev', { hasText: 'Long Fellowship' }).innerText()), 'a program does not show its dates');
    must(await page.locator('.ev.going').count() === 1, 'not only what has begun is quiet');
    await page.screenshot({ path: `${OUT}/${label}-ongoing.png`, fullPage: true });
    await fits();
    await page.locator('[data-day="2027-03-24"]').tap();
    await is('Wednesday|Two Day Summit|Already under way|Running Residency|Long Fellowship');
    must(await page.locator('.ev.going').count() === 3 && await page.locator('.ev.irl').count() === 0, 'an event is as loud on a later day as on its first');
    await page.locator('[data-day="2027-03-11"]').tap();
    await is('Tomorrow|Long Fellowship|Already under way|Running Residency');
    must(await page.locator('.ev.irl').count() === 1, 'a program is not in blue on its first day');
    await page.unroute('**/api/events');
    await open('/?place=');
  });
  await step('first visit', async () => {
    const first = page.locator('#first');
    const fresh = async (path = '/') => { await open('/?place='); await page.evaluate(() => localStorage.clear()); await open(path); };
    await fresh();
    must(await first.isVisible(), 'a first visit is not asked for a location');
    await count(ROWS.length); // the events are there all the same
    await fits();
    await page.screenshot({ path: `${OUT}/${label}-first.png` });
    for (const path of ['/?place=c:Germany', '/?type=talk', '/?online=0']) { await fresh(path); must(await first.isHidden(), `${path} asks for a location`); }
    await fresh();
    await page.locator('#first-all').tap();
    must(await first.isHidden(), 'the question stays after an answer');
    await open('/');
    must(await first.isHidden(), 'the question comes back on the next visit');
    await fresh();
    await page.locator('#first-choose').tap();
    await fits('#place-sheet');
    await page.keyboard.press('Escape');
    must(await first.isVisible(), 'closing the list without a choice puts the question away');
    await page.locator('#first-choose').tap();
    await page.locator('#place-list [data-place="@online"]').tap();
    must(await first.isHidden(), 'the question stays after a place is chosen');
    // The position is refused, then given.
    await fresh();
    await page.locator('#first-near').tap();
    await first.getByText('Choose one instead').waitFor();
    must(await page.locator('#first-near').isEnabled(), 'a refused position cannot be tried again');
    await context.grantPermissions(['geolocation'], { origin: SITE });
    await context.setGeolocation({ latitude: 52.4871, longitude: 13.4249 });
    await page.locator('#first-near').tap();
    await first.waitFor({ state: 'hidden' });
    must(asked.at(-1) === '52.5,13.4', `the position is sent as ${asked.at(-1)}`);
    must(await page.locator('#where').innerText() === 'Within 50 miles of Berlin', `the button says ${await page.locator('#where').innerText()}`);
    must(!/52\.487|13\.424/.test(await page.evaluate(() => location.href + JSON.stringify(localStorage))), 'the exact position is kept');
    await shows('Berlin Reading Group');
    await context.clearPermissions();
    await fresh();
  });
  await step('in person first', async () => {
    const rows = [...ROWS, event({ title: 'Morning Call', start: '2027-03-12', online: true, time: '08:00 ET', organizer: 'PauseAI Australia' }),
      event({ title: 'Berlin Lunch Call', start: '2027-03-12', online: true, time: '09:00 ET', organizer: 'AI Safety Berlin' }),
      event({ title: 'Conference Day Call', start: '2027-03-17', online: true, time: '08:00 ET', organizer: 'BlueDot Impact' })];
    await page.route('**/api/events', (route) => route.fulfill({ json: { events: listedEvents(rows), placeNames: PLACE_NAMES, orgs: [] } }));
    const names = async (within = '#list') => (await page.locator(`${within} .name, ${within} .part, ${within} .grp h3`).allInnerTexts()).join('|');
    const is = async (want, within) => { const got = await names(within); must(got === want, `the list is ${got} and not ${want}`); };
    await open('/?place=');
    must(/^Berlin Reading Group\|Morning Call\|Berlin Lunch Call\|/.test(await names()), `an online call stands above an event in person: ${await names()}`);
    must(await page.locator('#list .ev.irl').count() === ROWS.length - 1, 'not every event in person has its own look');
    const weight = (name) => page.locator('#list .ev', { hasText: name }).locator('.name').evaluate((n) => getComputedStyle(n).fontWeight);
    must(Number(await weight('Berlin Reading Group')) > Number(await weight('Morning Call')), 'in person and online look the same');
    await page.locator('[data-day="2027-03-17"]').tap();
    await is('Wednesday|Evening Talk|Three Day Conference|Conference Day Call'); // the conference is on its second day
    // With a place chosen: in person there, then online by groups there, then online from anywhere.
    await open('/?place=c:Germany&online=all');
    await is('In person|Berlin Reading Group|Online, in this region|Berlin Lunch Call|Online, worldwide|Morning Call|Weekly Online Call|Three Day Conference|Conference Day Call');
    await page.screenshot({ path: `${OUT}/${label}-parts.png`, fullPage: true });
    await fits();
    await page.locator('[data-day="2027-03-12"]').tap();
    await is('Friday|In person|Berlin Reading Group|Online, in this region|Berlin Lunch Call|Online, worldwide|Morning Call');
    await open('/?view=list&place=c:Australia&online=all');
    must(/^Online, in this region\|Morning Call\|Online, worldwide\|/.test(await names()), `the list for Australia is ${await names()}`);
    await open('/?place=p:Germany%7CMunich&online=all');
    must(/Online, in this region\|Berlin Lunch Call\|Online, worldwide\|Morning Call/.test(await names()), 'a call of a group in Berlin is not one of the region of Munich');
    await open('/?place=c:France&online=all');
    must((await names()).includes('Berlin Lunch Call') && (await names()).indexOf('Berlin Lunch Call') > (await names()).indexOf('Online, worldwide'), 'a Berlin chapter is not one of the region of France');
    // Each online part has its own switch while a place is chosen. The page begins with the region's alone.
    await page.evaluate(() => localStorage.clear());
    await open('/');
    must(await page.locator('#list .ev').count() === rows.length, 'online events are hidden before a place is chosen');
    await open('/?place=c:Germany');
    await is('In person|Berlin Reading Group|Online, in this region|Berlin Lunch Call');
    must(await page.locator('#filters').innerText() === 'Filters', 'what the page begins with counts as a filter');
    await page.locator('#filters').tap();
    must(!/online/i.test(await page.locator('#panel').innerText()), 'Filters still has a choice about where');
    await page.keyboard.press('Escape');
    await page.locator('#place-btn').tap();
    must(await page.locator('label[for="inc-online"]').isHidden(), 'there are three switches for online events');
    must(await page.locator('#inc-region').isChecked() && !await page.locator('#inc-world').isChecked(), 'the switches do not begin with the region on and worldwide off');
    await fits('#place-sheet');
    await page.screenshot({ path: `${OUT}/${label}-online-switches.png` });
    must(/online=region/.test(page.url()), 'the choice is not in the link');
    must((await page.locator('#sub-url').textContent()).includes('online=region'), 'the calendar feed does not follow the choice');
    await page.locator('label[for="inc-world"]').tap();
    const all = 'In person|Berlin Reading Group|Online, in this region|Berlin Lunch Call|Online, worldwide|Morning Call|Weekly Online Call|Three Day Conference|Conference Day Call';
    await is(all);
    must(/online=all/.test(page.url()), 'both switches on is not in the link');
    must(!(await page.locator('#sub-url').textContent()).includes('online='), 'the feed for all online events has changed');
    await open('/'); // the next visit keeps the choice
    await is(all);
    await page.locator('#place-btn').tap();
    await page.locator('label[for="inc-region"]').tap();
    await is('In person|Berlin Reading Group|Online, worldwide|Morning Call|Weekly Online Call|Three Day Conference|Conference Day Call');
    await page.locator('label[for="inc-world"]').tap();
    await is('Berlin Reading Group');
    must(/online=0/.test(page.url()), 'the link for no online events has changed');
    must(await page.locator('#where').innerText() === 'Germany, in person', 'the button does not say that online events are off');
    await page.locator('#place-list [data-place="@online"]').tap();
    await page.locator('#place-btn').tap();
    must(await page.locator('#place-online').isHidden(), 'online only still has switches for online events');
    await open('/?place=');
    await page.evaluate(() => localStorage.clear());
    // A visitor from before 29 December 2026 has both on saved without a word for it, and gets the same start as others.
    await page.evaluate(() => localStorage.setItem('aise-place', JSON.stringify({ p: 'c:Germany', o: true, m: '' })));
    await open('/');
    await is('In person|Berlin Reading Group|Online, in this region|Berlin Lunch Call');
    // With nothing there, the page offers the online events worldwide.
    await page.goto(`${SITE}/?place=c:Japan`);
    await page.locator('#status .link', { hasText: 'Show online events worldwide' }).waitFor();
    await fits();
    await page.screenshot({ path: `${OUT}/${label}-nothing-here.png` });
    await page.locator('#status .link').tap();
    await page.locator('#list .ev').first().waitFor();
    must(await page.locator('#status').isHidden(), 'the message stays when there are events');
    await page.evaluate(() => localStorage.clear());
    await page.unroute('**/api/events');
    await open('/?place=');
  });
  await step('location sheet', async () => {
    await page.locator('#place-btn').tap();
    const lines = async () => (await page.locator('#place-list button').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim()).join();
    must(await lines() === 'All locations,Online only,USA 1,France 2,Germany 1,UK 2', `the list is not the countries, USA first and then by name: ${await lines()}`);
    await fits('#place-sheet');
  });
  await step('states and cities', async () => {
    const more = [['Berkeley', 'USA'], ['San Francisco', 'USA'], ['Houston', 'USA'], ['Washington, DC', 'USA'], ['Munich', 'Germany']]
      .map(([city, country]) => event({ title: `${city} Meetup`, start: '2027-03-19', city, country }));
    await page.route('**/api/events', (route) => route.fulfill({ json: { events: known, offer: offeredPlaces(known), placeNames: PLACE_NAMES, orgs: [] } }));
    const known = listedEvents([...ROWS, ...more]);
    // Several places add up, so a step that wants one alone starts from none.
    const none = async () => { await page.locator('#place-list').getByRole('button', { name: 'All locations' }).tap(); await page.locator('#place-btn').tap(); };
    // A line with its count: "Boston, MA 3".
    const lines = async () => (await page.locator('#place-list button').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim()).join('|');
    const tap = (name) => page.locator('#place-list button').filter({ hasText: new RegExp(`^${name}\\s*\\d*$`) }).tap();
    const is = async (want) => must(await lines() === want, `the list is ${await lines()} and not ${want}`);
    await open('/?place=');
    await page.locator('#place-btn').tap();
    must(await page.locator('#place-list .box').count() === await page.locator('#place-list button[data-place^="c:"]').count(), 'a line that stands alone has a box, or a country has none');
    await tap('USA');
    const usa = 'USA 5|All of the USA 5|By state|Houston, TX 1|New York, NY 1|San Francisco, CA 2|Washington, DC 1';
    await is(`All locations|Online only|${usa}|France 2|Germany 2|UK 2`);
    await fits('#place-sheet');
    await page.screenshot({ path: `${OUT}/${label}-cities-open.png` });
    await tap('San Francisco, CA');
    must(await page.locator('#place-list .box.on').count() === 1, 'a chosen city has no tick in its box');
    await page.locator('#near-done').tap();
    await count(2); // Berkeley is under San Francisco
    await page.locator('#place-btn').tap();
    await tap('By state');
    await is(`All locations|Online only|USA 5|All of the USA 5|By state|California 2|New York 1|Texas 1|Houston, TX 1|New York, NY 1|San Francisco, CA 2|Washington, DC 1|France 2|Germany 2|UK 2`);
    await tap('California');
    must(await page.locator('#place-chosen button').allInnerTexts().then((t) => t.join()) === 'California', 'a state does not take the place of its city');
    await page.locator('#near-done').tap();
    await page.locator('#place-sheet').waitFor({ state: 'hidden' });
    must(/place=s%3AUSA%7CCalifornia/.test(page.url()), 'the state is not in the link');
    await count(2);
    must(await page.locator('#where').innerText() === 'California', 'the button does not name the state');
    must((await page.locator('#sub-url').textContent()).includes('place=s%3AUSA%7CCalifornia'), 'the calendar feed is not for the state');
    await page.locator('#place-btn').tap();
    must(/^California/.test(await page.locator('#place-list [aria-pressed="true"]').innerText()), 'the list does not open at the chosen state');
    const before = (await page.locator('[data-group="c:Germany"]').boundingBox()).y;
    await tap('Germany');
    await is('All locations|Online only|USA 5|France 2|Germany 2|All of Germany 2|Berlin 1|Munich 1|UK 2');
    const box = await page.locator('[data-group="c:Germany"]').boundingBox();
    must(box.y <= before + 1 && box.y >= 0, 'the tapped country jumps away');
    await tap('Germany');
    await is('All locations|Online only|USA 5|France 2|Germany 2|UK 2');
    await page.locator('#near-city').fill('texa');
    await page.locator('#near-hits button', { hasText: 'Texas, USA' }).tap();
    await shows('Houston Meetup');
    await page.locator('#near-city').fill('geneva');
    await page.locator('#near-hits button', { hasText: 'Geneva, Switzerland' }).waitFor();
    await page.locator('#near-city').fill('');
    await none();
    await page.locator('#near-city').fill('bay area');
    await page.locator('#near-hits button', { hasText: 'Bay Area, USA' }).tap();
    await page.locator('#near-done').tap();
    await page.locator('#place-sheet').waitFor({ state: 'hidden' });
    must(await page.locator('#where').innerText() === 'Bay Area', 'the button does not name the region');
    await shows('Berkeley Meetup');
    await shows('San Francisco Meetup');
    must(await page.locator('#list .ev', { hasText: 'Houston Meetup' }).count() === 0, 'an event far from the Bay Area is still listed');
    await page.screenshot({ path: `${OUT}/${label}-bay-area.png` });
    await page.locator('#place-btn').tap();
    must((await page.locator('#place-chosen').innerText()).trim() === 'Bay Area', 'a region that is not in the list does not stand above it');
    await none();
    await page.locator('#near-city').fill('los angeles');
    await page.locator('#near-hits button', { hasText: 'Los Angeles, CA, USA' }).first().tap();
    must(/^Within (50 miles|80 km) of Los Angeles$/.test(await page.locator('#where').innerText()), 'a main city without an event does not open');
    await none();
    await page.locator('#near-city').fill('socal');
    await page.locator('#near-hits button', { hasText: 'Southern California, USA' }).tap();
    must(/place=r%3AUSA%7CSouthern/.test(page.url()), 'the region is not in the link');
    await open('/?place=p:USA%7CBay%20Area');
    must(await page.locator('#where').innerText() === 'Bay Area', 'an old link to the Bay Area does not open');
    await open('/?place=s:USA%7CNew%20York');
    must(await page.locator('#where').innerText() === 'New York State', 'the state of New York looks like the city');
    await page.unroute('**/api/events');
    await open('/?place=');
    await page.locator('#place-btn').tap();
  });
  await step('choose a city', async () => {
    await page.locator('#place-list button[data-place="c:Germany"]').tap();
    await page.locator('#near-done').tap();
    await page.locator('#place-sheet').waitFor({ state: 'hidden' });
    await shows('Berlin Reading Group');
    must(await page.locator('#list .ev', { hasText: 'New York Social' }).count() === 0, 'an in-person event elsewhere is still listed');
    must(/place=c%3AGermany/.test(page.url()), 'the choice is not in the link');
    await fits();
  });
  await step('several places', async () => {
    const more = [['Berkeley', 'USA'], ['Atlanta', 'USA'], ['Houston', 'USA']].map(([city, country]) => event({ title: `${city} Meetup`, start: '2027-03-19', city, country }));
    const known = listedEvents([...ROWS, ...more]);
    await page.route('**/api/events', (route) => route.fulfill({ json: { events: known, offer: offeredPlaces(known), placeNames: PLACE_NAMES, orgs: [] } }));
    const row = (value) => page.locator(`#place-list button[data-place="${value}"]`);
    const chosen = async () => (await page.locator('#place-chosen button').allInnerTexts()).join('|');
    const is = async (want) => must(await chosen() === want, `chosen is ${await chosen()} and not ${want}`);
    await open('/?place=');
    await page.locator('#place-btn').tap();
    must(await page.locator('#place-foot').isHidden(), 'there is a button to go on before anything is chosen');
    await page.locator('[data-group="c:USA"]').tap();
    await page.locator('[data-group="states:USA"]').tap();
    await row('s:USA|California').tap();
    await row('s:USA|Georgia').evaluate((n) => n.scrollIntoView({ block: 'center' }));
    const before = (await row('s:USA|Georgia').boundingBox()).y;
    await row('s:USA|Georgia').tap();
    must(Math.abs((await row('s:USA|Georgia').boundingBox()).y - before) < 2, 'the tapped place jumps away');
    await is('California|Georgia');
    await fits('#place-sheet');
    await page.screenshot({ path: `${OUT}/${label}-several-open.png` });
    await page.locator('#near-done').tap();
    must(await page.locator('#where').innerText() === 'California and Georgia', 'the button does not name both');
    await count(2);
    await shows('Berkeley Meetup');
    await shows('Atlanta Meetup');
    must((await page.locator('#sub-url').textContent()).includes(new URL(page.url()).searchParams.get('place').replace(/[:|;]/g, encodeURIComponent)), 'the feed is not for both');
    await page.reload();
    await count(2);
    // One city takes the place of its state, and the state that of the city.
    await page.locator('#place-btn').tap();
    await page.locator('[data-place^="n:"]', { hasText: 'San Francisco' }).tap();
    await is('Georgia|San Francisco');
    await page.locator('[data-place^="n:"]', { hasText: 'Houston' }).tap();
    must((await page.locator('#near-ask').innerText()) === 'How far from each city?', 'the slider does not say that it is for every city');
    await page.locator('#near-km').fill('4');
    const far = () => [...new URL(page.url()).searchParams.get('place').matchAll(/,(\d+)\|/g)].map((m) => m[1]);
    must((await far()).length === 2 && new Set(await far()).size === 1 && (await far())[0] !== '40', `the slider does not move every city: ${await far()}`);
    await page.getByRole('button', { name: 'Remove Houston' }).tap();
    must((await page.locator('#near-ask').innerText()) === 'How far from San Francisco?', 'the slider does not name its city');
    await row('s:USA|California').tap();
    await is('Georgia|California');
    await page.getByRole('button', { name: 'Remove Georgia' }).tap();
    await is('California');
    await page.locator('#near-city').fill('texas');
    await page.locator('#near-hits button', { hasText: 'Texas, USA' }).tap();
    await is('California|Texas');
    await row('').tap();
    must(!/place=/.test(page.url()) && await page.locator('#where').innerText() === 'All locations', 'all locations does not clear the choice');
    await page.unroute('**/api/events');
    await open('/?place=');
  });
  await step('search a country', async () => {
    await open('/?place=');
    await page.locator('#place-btn').tap();
    await page.locator('#near-city').fill('deutsch');
    await page.locator('#near-hits button', { hasText: 'Germany' }).waitFor();
    must(await page.locator('#place-list').isHidden(), 'the full list is still there while searching');
    await fits('#place-sheet');
    await page.locator('#near-hits button', { hasText: 'Germany' }).tap();
    await shows('Berlin Reading Group');
    must(/place=c%3AGermany/.test(page.url()), 'the country is not in the link');
  });
  await step('search a city', async () => {
    await open('/?place=');
    await page.locator('#place-btn').tap();
    await page.locator('#near-city').fill('new y');
    await page.locator('#near-hits button', { hasText: 'New York, NY, USA' }).tap();
    await page.locator('#near-range').waitFor();
    await fits('#place-sheet');
    must(/place=n%3A40\.7/.test(page.url()), 'the city is not in the link');
    await page.locator('#near-city').fill('zzzz');
    await page.locator('#near-hits', { hasText: 'Not found' }).waitFor();
    await page.locator('#near-city').fill('');
    await page.locator('#place-list').waitFor();
    await page.keyboard.press('Escape');
  });
  await step('radius under the location', async () => {
    const rows = [...ROWS,
      event({ title: 'Oakland Meetup', start: '2027-03-14', city: 'Oakland', country: 'USA' }),
      event({ title: 'Sacramento Meetup', start: '2027-03-15', city: 'Sacramento', country: 'USA' }),
      event({ title: 'Seattle Meetup', start: '2027-03-16', city: 'Seattle', country: 'USA' })];
    await page.route('**/api/events', (route) => route.fulfill({ json: { events: listedEvents(rows), offer: offeredPlaces(listedEvents(rows)), placeNames: PLACE_NAMES, orgs: [] } }));
    await open('/?place=s:USA%7CNew%20York');
    must(await page.locator('#radius').isHidden(), 'a state still has a distance slider');
    await open(`/?place=${encodeURIComponent('n:37.77,-122.42,40|San Francisco, CA, USA')}`);
    await page.locator('#radius').waitFor();
    must(await page.locator('#radius-text').innerText() === '25 miles', `the slider says ${await page.locator('#radius-text').innerText()}`);
    must(/radius=25/.test(page.url()), `the radius is not in the link: ${page.url()}`);
    await shows('Oakland Meetup');
    must(await page.locator('#list .ev', { hasText: 'Sacramento Meetup' }).count() === 0, 'an event beyond 25 miles is still listed');
    await page.locator('#radius-km').fill('2');
    await shows('Sacramento Meetup');
    must(/radius=100/.test(page.url()), `100 miles is not in the link: ${page.url()}`);
    must(await page.locator('#list .ev', { hasText: 'Seattle Meetup' }).count() === 0, 'an event beyond 100 miles is still listed');
    await page.locator('#view-list').tap();
    await shows('Sacramento Meetup');
    must(await page.locator('#radius').isVisible(), 'the list has no distance slider');
    await page.locator('#radius-km').fill('5');
    must(/radius=any/.test(page.url()), `any distance is not in the link: ${page.url()}`);
    await shows('Seattle Meetup');
    await fits();
    await page.screenshot({ path: `${OUT}/${label}-radius.png` });
    await page.unroute('**/api/events');
    await open('/?place=');
  });
  await step('groups near a place', async () => {
    must(await page.locator('#groups').isHidden(), 'groups show before a place is chosen');
    await open('/?place=c:Germany');
    await page.locator('#groups').waitFor();
    must(await page.locator('#groups-title').innerText() === 'Active groups in Germany', `the heading is ${await page.locator('#groups-title').innerText()}`);
    must(!(await page.locator('#groups-fold').evaluate((el) => el.open)), 'the groups list is open before it is tapped');
    must(!(await page.locator('#groups-list').isVisible()), 'group rows show while the list is closed');
    await page.locator('#groups-fold summary').tap();
    must(await page.locator('#groups-fold').evaluate((el) => el.open), 'the groups list does not open');
    must(await page.locator('#groups-list li').count() >= 1, 'Germany has no groups');
    must(await page.locator('#groups-list').getByText('AI Safety Berlin').count() === 1, 'the Berlin group is missing');
    must(await page.locator('#groups-list').getByText('Website', { exact: true }).count() === 0, 'a group row still has a separate Website link');
    must(await page.locator('#groups-list a', { hasText: 'AI Safety Berlin' }).getAttribute('href') === 'https://example.org/berlin', 'the group name does not lead to its website');
    await fits();
    await page.screenshot({ path: `${OUT}/${label}-groups.png` });
    await open(`/?place=${encodeURIComponent('n:52.52,13.41,80|Berlin, Germany')}`);
    await page.locator('#groups').waitFor();
    must(/Active groups near Berlin/.test(await page.locator('#groups-title').innerText()), 'a city does not say near');
    must(!(await page.locator('#groups-fold').evaluate((el) => el.open)), 'a new place does not close the groups list');
    await open('/?place=');
    must(await page.locator('#groups').isHidden(), 'groups stay after the place is cleared');
  });
  await step('next event at a place', async () => {
    const rows = [...ROWS, event({ title: 'Cancelled: Seville Social', start: '2027-04-10', city: 'Seville', country: 'Spain' }),
      event({ title: 'Madrid Meetup', start: '2027-05-06', city: 'Madrid', country: 'Spain', time: '19:00 CEST' }), event({ title: 'Madrid Talk', start: '2027-05-20', city: 'Madrid', country: 'Spain' })];
    await page.route('**/api/events', (route) => route.fulfill({ json: { events: listedEvents(rows), placeNames: PLACE_NAMES, orgs: [] } }));
    await open('/?place=c:Spain&online=all'); // March has only online events for Spain
    const next = page.locator('.ahead');
    await next.locator('h3', { hasText: 'Next in person in Spain' }).waitFor();
    must((await next.locator('.name').allInnerTexts()).join() === 'Madrid Meetup', 'the next event that is not cancelled does not stand alone above the month');
    must(await page.locator('#list > :first-child.ahead').count() === 1, 'the next event does not come first');
    await fits();
    await next.locator('.link', { hasText: 'See May' }).tap();
    must(/May 2027/.test(await page.locator('#cal-panel').innerText()), 'the link does not open the month of the event');
    await count(2);
    must(await next.count() === 0, 'the next event is still announced in its own month');
    await page.locator('#next').tap();
    must(await next.count() === 0, 'a later month announces an event that comes before it');
    await open('/?place=c:Germany');
    must(await next.count() === 0, 'a month with an event in Germany announces another one');
    await open('/?place=');
    must(await next.count() === 0, 'a next event is announced without a place');
    await open('/?place=c:Spain&online=all');
    await page.unroute('**/api/events');
  });
  await step('next event at a place in the list', async () => {
    const rows = [...ROWS, event({ title: 'Madrid Meetup', start: '2027-05-06', city: 'Madrid', country: 'Spain', time: '19:00 CEST' })];
    await page.route('**/api/events', (route) => route.fulfill({ json: { events: listedEvents(rows), placeNames: PLACE_NAMES, orgs: [] } }));
    const next = page.locator('.ahead');
    await open('/?view=list&place=c:Spain&online=all'); // two online events stand before the one in Madrid
    must(await next.count() === 0, 'the list announces an event that is near its top');
    for (const day of [18, 19, 20, 21, 22]) rows.push(event({ title: `Call ${day}`, start: `2027-03-${day}`, online: true }));
    await open('/?view=list&place=c:Spain&online=all');
    must((await next.locator('.name').allInnerTexts()).join() === 'Madrid Meetup', 'the list does not begin with the next event in Spain');
    must(await page.locator('#list > :first-child.ahead').count() === 1, 'the next event does not stand above the list');
    must(await next.locator('.grp .link').count() === 0, 'the list offers to open a month');
    await fits();
    await page.unroute('**/api/events');
  });
  await step('last days of a month', async () => {
    const rows = [...ROWS, event({ title: 'March Call', start: '2027-03-31', online: true }), event({ title: 'April Talk', start: '2027-04-02', city: 'Berlin', country: 'Germany' }),
      event({ title: 'Fourteenth Day', start: '2027-04-12', city: 'Paris', country: 'France' }), event({ title: 'Fifteenth Day', start: '2027-04-13', city: 'Paris', country: 'France' })];
    await page.route('**/api/events', (route) => route.fulfill({ json: { events: listedEvents(rows), placeNames: PLACE_NAMES, orgs: [] } }));
    const is = async (want) => { const got = (await page.locator('#list .name, #list .part, #list .month-head, #list .grp h3').allInnerTexts()).join('|'); must(got === want, `the schedule is ${got} and not ${want}`); };
    try {
      await page.clock.setFixedTime(new Date('2027-03-30T17:00:00Z'));
      await open('/?place=');
      await is('March Call|April 2027|April Talk|Fourteenth Day');
      must(/March 2027/.test(await page.locator('#month-label').innerText()), 'the month itself has moved on');
      await fits();
      await page.locator('#earlier-btn').tap();
      await count(ROWS.length + 3);
      await page.locator('#earlier-btn').tap();
      await page.locator('#more-btn', { hasText: 'See April 2027' }).tap();
      await is('April Talk|Fourteenth Day|Fifteenth Day'); // another month is only that month
      // At a place, an event that the schedule shows anyway is not announced above it as well. One further away is.
      await open('/?place=c:Germany&online=all');
      await is('Online, worldwide|March Call|April 2027|April Talk');
      await open('/?place=p:France%7CParis&online=all');
      await is('Online, worldwide|March Call|April 2027|Fourteenth Day');
      await page.clock.setFixedTime(new Date('2027-03-29T17:00:00Z'));
      await open('/?place=p:France%7CParis&online=all');
      await is('Next in person in Paris|Fourteenth Day|Online, worldwide|March Call');
    } finally {
      await page.clock.setFixedTime(NOW);
      await page.unroute('**/api/events');
    }
  });
  await step('filters', async () => {
    await open('/?place='); // no place chosen, because a chosen place hides online events by another rule
    await page.locator('#filters').tap();
    await fits('#panel');
    await page.keyboard.press('Escape');
    await page.locator('#place-btn').tap();
    await fits('#place-sheet');
    await page.screenshot({ path: `${OUT}/${label}-online-switch.png` });
    await page.locator('label[for="inc-online"]').tap();
    await count(ROWS.length - 1); // only the online call goes; the hybrid conference stays
    await page.keyboard.press('Escape');
  });
  await step('filter by type', async () => {
    await page.evaluate(() => localStorage.removeItem('aise-place')); // the step before turned online events off
    await open('/?place=');
    const type = (name) => page.locator('#types').getByRole('button', { name, exact: true });
    must(await type('Get involved').isVisible() && await type('Meetups').isVisible(), 'the types are not in view');
    await type('Get involved').tap();
    await count(ROWS.filter((e) => ['Meetup', 'Protest', 'Action'].includes(e.type)).length);
    must(await page.locator('#types [aria-pressed="true"]').count() === 4, 'Get involved does not turn its three types on');
    await page.screenshot({ path: `${OUT}/${label}-get-involved.png` });
    await type('Get involved').tap();
    await count(ROWS.length);
    await type('Conferences').tap();
    await count(1);
    await shows('Three Day Conference');
    await type('Talks').tap();
    await count(2);
    must(/type=conference%2Ctalk/.test(page.url()), 'the types are not in the link');
    must((await page.locator('#sub-url').textContent()).includes('type=conference%2Ctalk'), 'the calendar feed does not follow the types');
    await page.reload();
    await page.locator('#status').waitFor({ state: 'hidden' });
    await count(2);
    await fits();
    const box = await type('Conferences').boundingBox();
    must(box.x >= 0 && box.x + box.width <= phone.width, 'a type from the link is past the edge of the screen');
    await type('Conferences').tap();
    await type('Talks').tap();
    await count(ROWS.length);
    must(!/type=/.test(page.url()), 'the types stay in the link');
  });
  await step('a drive away, and longer programs', async () => {
    const at = (title, city, type, x = {}) => event({ title, start: '2027-03-15', city, country: 'USA', type, ...x });
    const rows = [at('Fellowship', 'Berkeley', 'Fellowship', { end: '2027-05-20' }), at('Berkeley Social', 'Berkeley', 'Meetup', { start: '2027-03-22' }),
      at('Capitol Vigil', 'Sacramento', 'Protest'), at('Sacramento Social', 'Sacramento', 'Meetup'), at('Los Angeles March', 'Los Angeles', 'Protest')];
    await page.route('**/api/events', (route) => { const events = listedEvents(rows); return route.fulfill({ json: { events, offer: offeredPlaces(events), placeNames: PLACE_NAMES, orgs: [] } }); });
    const is = async (want) => { const got = (await page.locator('#list .name, #list .grp h3').allInnerTexts()).join('|'); must(got === want, `the list is ${got} and not ${want}`); };
    for (const place of ['p:USA|Berkeley', 'r:USA|Bay Area', 'n:37.87,-122.27,40|Berkeley, CA, USA']) {
      await open(`/?place=${encodeURIComponent(place)}`);
      await is('Capitol Vigil|Berkeley Social|Courses and programs|Fellowship');
    }
    must(/Sacramento, USA · \d+ miles away/.test(await page.locator('.ev', { hasText: 'Capitol Vigil' }).innerText()), 'the distance is not named');
    await page.screenshot({ path: `${OUT}/${label}-drive.png`, fullPage: true });
    await fits();
    await open(`/?place=${encodeURIComponent('n:37.87,-122.27,16|Berkeley, CA, USA')}`);
    await is('Berkeley Social|Courses and programs|Fellowship');
    await page.unroute('**/api/events');
    await open('/?place=');
  });
  await step('description', async () => {
    await open('/?place=');
    await page.locator('.row', { hasText: 'Berlin Reading Group' }).tap();
    await page.locator('.open .about', { hasText: 'a recent paper on AI control' }).waitFor();
    await fits();
    await page.screenshot({ path: `${OUT}/${label}-description-whole.png`, fullPage: true });
    await page.locator('.row', { hasText: 'New York Social' }).tap();
    must(await page.locator('.open .about').isHidden(), 'an event without a description has room for one');
    await page.goto(`${SITE}/event/2027-03-12-berlin-reading-group`);
    await page.locator('.about', { hasText: 'a recent paper on AI control' }).waitFor();
    await fits();
  });
  await step('repeating event', async () => {
    await page.goto(`${SITE}/event/2027-03-03-weekly-evening-of-the-reading-group`);
    must((await page.locator('.go').allInnerTexts()).join() === 'Next date: Wednesday, March 17, 2027', 'the page of a date that is over does not lead to the next one');
    await fits();
    await page.screenshot({ path: `${OUT}/${label}-date-over-whole.png`, fullPage: true });
    await page.locator('.go').tap();
    await page.locator('dd', { hasText: 'Wednesday, March 17, 2027' }).waitFor();
    must((await page.locator('.later a').allInnerTexts()).join('; ') === 'Wednesday, March 24, 2027; Wednesday, March 31, 2027; Wednesday, April 7, 2027', 'the later dates are not there');
    await fits();
    await page.screenshot({ path: `${OUT}/${label}-later-dates-whole.png`, fullPage: true });
  });
  await step('developers', async () => {
    await page.goto(`${SITE}/developers`);
    await page.getByRole('heading', { name: 'AI safety events for your site' }).waitFor();
    await fits();
    await page.screenshot({ path: `${OUT}/${label}-developers-whole.png`, fullPage: true });
  });
  await step('list', async () => {
    await open('/?view=list&place=');
    must(await page.locator('#cal-panel').isHidden(), 'the calendar is still there');
    await shows('Three Day Conference');
    await fits();
  });
  await step('subscribe sheet', async () => {
    must(await page.locator('#subscribe').evaluate((b) => Boolean(document.querySelector('#list').compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)), 'Subscribe stands before the events');
    await page.locator('#subscribe').tap();
    await fits('#sub-panel');
  });
  await step('email alerts', async () => {
    await open('/');
    const jump = page.locator('.alerts-jump');
    must(await jump.isVisible(), 'the email alerts link is missing');
    const jumpBox = await jump.boundingBox();
    must(jumpBox && jumpBox.y >= 0 && jumpBox.y + jumpBox.height <= phone.height, 'the email alerts link is not on the first screen');
    const headBox = await page.locator('header h1').boundingBox();
    must(headBox && Math.abs(jumpBox.y + jumpBox.height / 2 - (headBox.y + headBox.height / 2)) < 16, 'the email alerts control is not in the heading line');
    must(headBox.height < 36, 'the heading wraps onto a second line');
    await jump.tap();
    const titleBox = await page.locator('#alerts-title').boundingBox();
    must(titleBox && titleBox.y >= 0 && titleBox.y < phone.height, 'the email alerts link does not bring the signup into view');
    await page.locator('#alerts').scrollIntoViewIfNeeded();
    must(await page.locator('#alert-form').isVisible(), 'the email alert form is missing');
    must(await page.locator('#subscribe').evaluate((b) => Boolean(document.querySelector('#alerts').compareDocumentPosition(b) & Node.DOCUMENT_POSITION_PRECEDING)), 'email alerts stand before Subscribe');
    await page.locator('#alert-email').fill('visitor@example.org');
    await page.locator('#alert-city').fill('Berlin');
    await page.locator('#alert-hits button', { hasText: 'Berlin' }).first().waitFor();
    await page.locator('#alert-hits button', { hasText: 'Berlin' }).first().tap();
    await page.locator('#alert-form button[type=submit]').tap();
    await page.locator('#alert-msg').getByText('Check your email').waitFor();
    await fits();
    await page.screenshot({ path: `${OUT}/${label}-alerts.png` });
    await page.goto(`${SITE}/event/${ROWS[0].id}`);
    await page.locator('#alert-form').waitFor();
    must((await page.locator('#alert-city').inputValue()).includes('Berlin'), 'the event page does not name its city');
    await fits();
    await page.screenshot({ path: `${OUT}/${label}-event-alerts.png` });
  });
  await step('short link', async () => {
    await open('/stair');
    await count(1);
    await shows('Weekly Online Call');
    // The Share button of a phone's browser takes the address in such a tag, where there is one, and not the one on the screen.
    must(await page.locator('link[rel=canonical], meta[property="og:url"]').count() === 0, 'a phone would share another address than that of this view');
    must(await page.locator('meta[property="og:title"]').getAttribute('content') === 'AI safety events endorsed by Stop The AI Race', 'the preview does not say what was shared');
    await fits();
  });
  await step('unknown short link', async () => {
    await open('/?endorsedBy=nosuchorg');
    must(await page.locator('#missing').isVisible(), 'no note says that the link is unknown');
    must(await page.locator('#list .ev').count() > 1, 'the full calendar is not shown');
    await fits();
  });
  await step('address that does not exist', async () => {
    const res = await page.goto(`${SITE}/nosuchpage`);
    must(res.status() === 404, `it answers ${res.status()}`);
    await page.locator('h1', { hasText: 'Not listed' }).waitFor();
    await fits();
  });
  await step('end of the homepage', async () => {
    await open('/');
    must(await page.locator('h1:visible').count() === 1, 'the calendar does not have one heading');
    await page.locator('#next-events summary').tap();
    must(await page.locator('#next-events li').count() === ROWS.length, 'the plain list does not have the next events');
    await page.locator('#next-events').scrollIntoViewIfNeeded();
    await fits();
    const sizes = await page.locator('footer').evaluate((f) => [...f.querySelectorAll('a, p, button, summary')].map((n) => [n.closest('.ways') ? 'ways' : 'rest', parseFloat(getComputedStyle(n).fontSize)]));
    const of = (kind) => sizes.filter(([k]) => k === kind).map(([, size]) => size);
    must(Math.min(...of('ways')) > Math.max(...of('rest')), 'the two main links of the footer are not its largest text');
    await page.locator('footer .ways').scrollIntoViewIfNeeded();
    await page.locator('footer').screenshot({ path: `${OUT}/${label}-footer.png` });
    await page.locator('footer a', { hasText: 'Events by place' }).tap();
    await page.locator('h1', { hasText: 'worldwide' }).waitFor();
    await open('/');
  });
  await step('take action', async () => {
    // The page keeps the look chosen on the homepage, whatever the device says.
    await page.locator('#theme').tap();
    const paper = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    const chosen = await paper();
    await page.locator('footer a', { hasText: 'Take action' }).tap();
    await page.locator('h1', { hasText: 'Take action' }).waitFor();
    await page.waitForLoadState(); // the color comes with the styles
    must(await paper() === chosen, 'light or dark, as chosen on the homepage, is lost on another page');
    await page.evaluate(() => { localStorage.removeItem('aise-theme'); delete document.documentElement.dataset.theme; });
    must(await page.locator('h2').first().innerText() === 'USA', 'USA is not the first country');
    await fits();
    await page.screenshot({ path: `${OUT}/${label}-take-action-full.png`, fullPage: true });
    await open('/');
  });
  await step('post an event', async () => {
    await page.locator('#go-post').tap();
    await page.locator('#post').waitFor();
    await fits();
    let sent = null;
    await page.route('**/api/submit', (route) => { sent = route.request().postDataJSON(); return route.fulfill({ json: { status: 'pending' } }); });
    const says = (text) => page.locator('#post-msg', { hasText: text }).waitFor();
    await page.locator('#p-title').fill('Safety Meetup');
    await page.locator('#p-url').fill('https://example.org/meetup');
    await page.locator('#p-start').fill('2027-04-22');
    await page.locator('#p-send').tap();
    await says('Choose the nearest city, or say');
    await page.locator('#p-city').fill('pittsb');
    await page.locator('#p-cities button', { hasText: 'Pittsburgh, PA, USA' }).waitFor();
    await page.screenshot({ path: `${OUT}/${label}-post-city.png` });
    await page.locator('#p-title').tap(); // typed, but none chosen
    await page.locator('#p-send').tap();
    await says('Choose the nearest city from the list');
    must(!sent, 'a place that was not chosen is sent');
    await page.locator('#p-city').fill('xqzv');
    await page.locator('#p-cities', { hasText: 'Choose a larger city nearby' }).waitFor();
    await page.locator('#p-city').fill('pittsburgh');
    await page.locator('#p-cities button', { hasText: 'Pittsburgh, PA, USA' }).tap();
    must(await page.locator('#p-cities').isHidden() && await page.locator('#p-city').inputValue() === 'Pittsburgh, PA, USA', 'the chosen city does not stand in the field');
    await fits();
    await page.locator('#p-send').tap();
    await says('Thanks.');
    must(sent.city === 'Pittsburgh, PA' && sent.country === 'USA', `the place sent is ${sent.city} in ${sent.country}`);
    await page.unroute('**/api/submit');
    await page.locator('#pick-cal').tap();
    await page.locator('#cal-form').waitFor();
    await fits();
  });
  await step('feedback', async () => {
    await open('/');
    await page.locator('#feedback').tap();
    await fits('#fb-panel');
    await page.locator('#fb-send').tap();
    await page.locator('#fb-msg', { hasText: 'Write a message first' }).waitFor();
    await page.locator('#fb-text').fill('Events in Lagos are often missing.');
    await page.locator('#fb-email').fill('visitor@example.org');
    feedbackFails = true;
    await page.locator('#fb-send').tap();
    await page.locator('#fb-msg', { hasText: 'could not be sent' }).waitFor();
    must(await page.locator('#fb-text').inputValue() !== '', 'a message that failed to send is gone');
    feedbackFails = false;
    await page.locator('#fb-send').tap();
    await page.locator('#fb-msg', { hasText: 'Thanks' }).waitFor();
    const got = sent.at(-1);
    must(got.message === 'Events in Lagos are often missing.' && got.email === 'visitor@example.org' && got.website === '', 'the message did not arrive as written');
    await fits('#fb-panel');
  });
  await step('feedback from an event page', async () => {
    await page.goto(`${SITE}/event/2027-03-13-weekly-online-call`);
    await page.locator('footer a', { hasText: 'Send feedback.' }).tap();
    await page.locator('#fb-panel').waitFor();
    await fits('#fb-panel');
  });
  await step('events cannot load', async () => {
    broken = true;
    try {
      await page.goto(SITE + '/');
      await page.locator('#status', { hasText: 'could not load' }).waitFor();
      await fits();
    } finally { broken = false; }
  });
  await context.close();
}

// On a computer the month fills the window and names its events, and the schedule scrolls beside it.
for (const [width, height] of [[1100, 700], [1440, 900], [3171, 1277]]) {
  const label = `computer-${width}`;
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce', locale: 'en-US', timezoneId: 'America/New_York' });
  await context.route((url) => url.origin !== SITE, (route) => route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  await page.clock.setFixedTime(NOW);
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const must = (ok, what) => { if (!ok) throw new Error(what); };
  const day = (n) => page.locator(`[data-day="2027-03-${n}"]`);
  checks++;
  try {
    const busy = Array.from({ length: 12 }, (_, i) => event({ title: `Call ${i + 1}`, start: '2027-03-13', online: true, time: '08:00 ET' }));
    await page.route('**/api/events', (route) => route.fulfill({ json: { events: listedEvents([...ROWS, ...busy]), placeNames: PLACE_NAMES, orgs: [] } }));
    await page.goto(`${SITE}/`);
    await page.locator('#status').waitFor({ state: 'hidden' });
    must(await page.locator('#first').isVisible(), 'a first visit is not asked for a location');
    must(await page.locator('.alerts-jump').isVisible(), 'the email alerts link is missing');
    const [jumpBox, headBox] = [await page.locator('.alerts-jump').boundingBox(), await page.locator('header h1').boundingBox()];
    must(jumpBox && headBox && Math.abs(jumpBox.y - headBox.y) < 16, 'the email alerts control is not in the heading line');
    await page.screenshot({ path: `${OUT}/${label}-first.png` });
    // In a low window the question of a first visit pushes the end of the month down, until it is answered.
    if (height < 800) await page.locator('#first-all').click();
    const cal = await page.locator('#cal').boundingBox();
    must(cal.width > width * 0.6, `the month is ${Math.round(cal.width)}px wide in a window of ${width}px`);
    must(cal.y + cal.height <= height, 'the month does not fit in the window');
    must(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the page is wider than the window');
    const chips = await day(13).locator('.chip').allInnerTexts();
    must(/New York Social/.test(chips[0]), `the day does not start with its event in person: ${chips}`);
    must(chips.length - 1 + Number(/^\+(\d+) more$/.exec(chips.at(-1))?.[1]) === 14, `the day does not count its 14 events: ${chips}`);
    must(chips.filter((t) => !/^\+\d+ more$/.test(t)).length >= 3, `a busy day names only ${chips.filter((t) => !/^\+\d+ more$/.test(t)).length} events: ${chips}`);
    must(await day(13).evaluate((b) => b.lastChild.getBoundingClientRect().bottom <= b.getBoundingClientRect().bottom + 1), 'a name is cut off at the end of its day');
    const whole = day(20).locator('.chip').first(); // a long name alone on its day
    must(await whole.evaluate((chip) => chip.getBoundingClientRect().height <= parseFloat(getComputedStyle(chip).lineHeight) + 2), 'a name in the month is more than one line');
    must(await whole.locator('.name').evaluate((n) => n.getBoundingClientRect().height <= parseFloat(getComputedStyle(n).lineHeight) + 2 && getComputedStyle(n).whiteSpace === 'nowrap'), 'a name in the month wraps inside its chip');
    must(await page.evaluate(() => [...document.querySelectorAll('#cal .day')].every((b) => !b.querySelector('.chip') || b.lastChild.getBoundingClientRect().bottom <= b.getBoundingClientRect().bottom + 1)), 'a name reaches past the end of its day');
    await page.screenshot({ path: `${OUT}/${label}.png` });
    await day(17).locator('.chip', { hasText: 'Three Day Conference' }).click();
    must(await page.locator('#list .ev.open .name').innerText() === 'Three Day Conference', 'a click on an event does not open it');
    must(await page.locator('#list .ev.open .go').isVisible(), 'the opened event has no link');
    await day(17).locator('.n').click();
    must(await page.locator('#list .part, #list .grp').count() === 0, 'a second click on the day does not show the month again');
    // The schedule stands on the lines of the month, and the weeks are full.
    const [grid, table, side] = [await page.locator('.month').boundingBox(), await page.locator('#cal').boundingBox(), await page.locator('#agenda').boundingBox()];
    must(Math.abs(table.y - side.y) < 2 && Math.abs(grid.y + grid.height - side.y - side.height) < 8, `the schedule (${side.y} to ${side.y + side.height}) does not stand with the month (${table.y} to ${grid.y + grid.height})`);
    must(await page.locator('#cal td.empty').count() === 0 && await page.locator('#cal td.other').count() > 0, 'the first or last week has empty days');
    await page.locator('.other .day').last().click();
    must(await page.locator('#month-label').innerText() === 'April 2027', 'a day of the next month does not lead there');
    await page.locator('#today').click();
    must(await page.locator('#month-label').innerText() === 'March 2027', 'Today does not lead back');
    // Menus open under their button, and give the focus back.
    await page.goto(`${SITE}/?place=c:Germany`);
    for (const [button, menu] of [['#place-btn', '#place-sheet'], ['#filters', '#panel']]) {
      await page.locator(button).click();
      const [b, m] = [await page.locator(button).boundingBox(), await page.locator(menu).boundingBox()];
      must(Math.abs(b.x - m.x) < 2 && m.y >= b.y + b.height && m.y - b.y - b.height < 12, `${menu} does not open under its button`);
      must(m.y + m.height <= height, `${menu} is cut off`);
      await page.screenshot({ path: `${OUT}/${label}${menu.replace('#', '-')}.png` });
      await page.keyboard.press('Escape');
      must(await page.evaluate((id) => document.activeElement === document.querySelector(id), button), `closing ${menu} loses the focus`);
    }
    await page.goto(`${SITE}/?place=`);
    await page.locator('#status').waitFor({ state: 'hidden' });
    await page.locator('#view-list').click();
    must(await page.locator('#list .ev').first().isVisible(), 'the list is empty');
    const bare = await page.locator('#list .when').evaluateAll((all) => all.filter((w) => /\d:\d\d/.test(w.textContent) && !w.querySelector('.tz')?.textContent).length);
    must(!bare, `${bare} times in the list do not name their zone`);
    await page.setViewportSize({ width: 800, height });
    await page.locator('#view-cal').click();
    must(await page.locator('.chip').count() === 0 && await page.locator('#cal .dots i').count() > 0, 'a narrow window does not go back to dots');
    await page.setViewportSize({ width, height });
    await page.locator('.chip').first().waitFor();
    must(!errors.length, `script error: ${errors[0]}`);
  } catch (err) {
    failures.push(`${label}: ${err.message.split('\n')[0]}`);
    await page.screenshot({ path: `${OUT}/${label}.png` });
  }
  await context.close();
}

await browser.close();
server.close();
for (const f of failures) console.log(`${process.env.GITHUB_ACTIONS ? '::error::' : 'FAIL  '}${f}`);
console.log(`${checks - failures.length} of ${checks} phone checks pass. Screenshots: ${OUT}/`);
process.exitCode = failures.length ? 1 : 0;
