// Builds the public pages and JSON once, so visits are served from the CDN.
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { offeredPlaces } from '../lib/geo.js';
import { listedEvents } from '../lib/listed.js';
import { answer, eventPath, homePage, orgPath, organizersOf, placePath, placesOf } from '../lib/pages.js';
import { PLACE_NAMES } from '../lib/places.js';
import { aboutPayload, eventsPayload, readSnapshot } from '../lib/snapshot.js';
import ORGS from '../orgs.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PUBLIC = join(ROOT, 'public');
const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];

async function loadRows() {
  if (process.env.DATABASE_URL) {
    const { lastRead, listPublished } = await import('../lib/db.js');
    const rows = await listPublished();
    const read = await lastRead().catch(() => null);
    const snap = { at: new Date().toISOString(), read, rows };
    await writeFile(join(ROOT, 'data/published.json'), `${JSON.stringify(snap)}\n`);
    return rows;
  }
  const snap = readSnapshot();
  if (!snap?.rows) throw new Error('Set DATABASE_URL, or add data/published.json, before building the site.');
  return snap.rows;
}

function fileFor(urlPath) {
  if (urlPath === '/') return 'index.html';
  const clean = decodeURIComponent(urlPath).replace(/^\//, '');
  const parts = clean.split('/');
  if (parts[0] === 'in' && parts.length === 2) return join(clean, 'index.html');
  return `${clean}.html`;
}

export async function buildStatic({ rows, now = Date.now(), outDir = PUBLIC } = {}) {
  const events = listedEvents(rows);
  const write = async (rel, body) => {
    const path = join(outDir, rel);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, body);
  };

  await rm(join(outDir, 'event'), { recursive: true, force: true });
  await rm(join(outDir, 'in'), { recursive: true, force: true });
  await rm(join(outDir, 'by'), { recursive: true, force: true });

  await write('index.html', homePage(events, now));
  await write('404.html', answer({ missing: '1' }, [], now).body);
  await write('action.html', answer({ action: '1' }, [], now).body);
  await write('developers.html', answer({ developers: '1' }, [], now).body);
  await write('sitemap.xml', answer({ sitemap: '1' }, events, now).body);
  await write('events.json', JSON.stringify({
    events: eventsPayload(events),
    offer: offeredPlaces(events),
    placeNames: PLACE_NAMES,
    orgs: ORGS.map(({ slug, name, short }) => ({ slug, name, short })),
  }));
  await write('about.json', JSON.stringify(aboutPayload(events)));

  for (const e of events) {
    const { status, body } = answer({ event: e.id }, events, now);
    if (status === 200) await write(fileFor(eventPath(e)), body);
  }

  const live = events.filter((e) => e.end >= new Date(now - 864e5 / 2).toISOString().slice(0, 10));
  for (const country of placesOf(live)) {
    const countrySlug = placePath(country.name).slice('/in/'.length);
    const countryPage = answer({ country: countrySlug }, events, now);
    if (countryPage.status === 200) await write(fileFor(placePath(country.name)), countryPage.body);
    for (const [city] of country.cities) {
      const cityPage = answer({ country: countrySlug, city: placePath(country.name, city).split('/').pop() }, events, now);
      if (cityPage.status === 200) await write(fileFor(placePath(country.name, city)), cityPage.body);
    }
  }
  for (const extra of ['world', 'online']) {
    const page = answer({ country: extra }, events, now);
    if (page.status === 200) await write(fileFor(`/in/${extra}`), page.body);
  }
  for (const org of organizersOf(events, now)) {
    const slug = decodeURIComponent(orgPath(org.name).slice('/by/'.length));
    const page = answer({ org: slug }, events, now);
    if (page.status === 200) await write(fileFor(orgPath(org.name)), page.body);
  }

  return { events: events.length, pages: events.length };
}

if (isMain) {
  const rows = await loadRows();
  const result = await buildStatic({ rows });
  console.log(`Built static pages for ${result.events} events.`);
}
