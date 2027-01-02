import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildStatic } from '../scripts/build-static.mjs';
import { listedEvents } from '../lib/listed.js';
import { homePage } from '../lib/pages.js';

const NOW = Date.parse('2027-03-10T17:00:00Z');
const rows = [
  { id: '2027-03-12-reading-group', title: 'Reading Group', start: '2027-03-12', end: '2027-03-12', duration: '', city: 'Berlin', country: 'Germany', online: false, type: 'Meetup', organizer: 'AI Safety Berlin', cost: '', applyBy: null, url: 'https://example.org/x', about: 'A reading evening.', time: '18:30 CET', source: 'check', via: 'auto', status: 'published', dedupeKey: 'a' },
  { id: '2027-03-13-weekly-call', title: 'Weekly Call', start: '2027-03-13', end: '2027-03-13', duration: '', city: '', country: '', online: true, type: 'Meetup', organizer: 'Stop The AI Race', cost: '', applyBy: null, url: 'https://example.org/y', about: '', time: '19:00 PT', source: 'check', via: 'auto', status: 'published', dedupeKey: 'b' },
  ...['Berkeley and London', 'Oakland'].map((city, i) => ({ id: `both-${i}`, title: `Program ${i}`, start: '2027-03-14', end: '2027-03-14', duration: '', city, country: 'USA', online: false, type: 'Meetup', organizer: '', cost: '', applyBy: null, url: `https://example.org/b${i}`, about: '', time: '', source: 'check', via: 'auto', status: 'published', dedupeKey: `c${i}` })),
];

test('the build writes the same homepage the server used to write, and the event JSON the calendar loads', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'aise-static-'));
  await buildStatic({ rows, now: NOW, outDir: dir });
  const events = listedEvents(rows);
  assert.equal(await readFile(join(dir, 'index.html'), 'utf8'), homePage(events, NOW));
  const data = JSON.parse(await readFile(join(dir, 'events.json'), 'utf8'));
  assert.equal(data.events.length, 4);
  assert.ok(Array.isArray(data.knownMarches));
  const grouped = JSON.parse(await readFile(join(dir, 'groups.json'), 'utf8'));
  assert.ok(grouped.groups.length > 0);
  assert.ok(grouped.groups.every((g) => g.name && /^https:\/\//.test(g.url)));
  assert.ok(data.events.every((e) => e.about === undefined && e.updatedAt === undefined));
  assert.deepEqual(JSON.parse(await readFile(join(dir, 'about.json'), 'utf8')), { '2027-03-12-reading-group': 'A reading evening.' });
  const home = await readFile(join(dir, 'index.html'), 'utf8');
  assert.ok(home.includes('id="cal"') && home.includes('AI safety events') && home.includes('/event/2027-03-12-reading-group'));
  assert.ok((await readFile(join(dir, 'event/2027-03-12-reading-group.html'), 'utf8')).includes('Reading Group'));
  assert.ok((await readFile(join(dir, 'in/germany.html'), 'utf8')).includes('Germany'));
  assert.ok((await readFile(join(dir, 'in/germany/berlin.html'), 'utf8')).includes('Berlin'));
  for (const place of ['usa/bay-area', 'usa/california', 'usa/berkeley', 'uk/london', 'usa/berkeley-and-london']) assert.ok((await readFile(join(dir, `in/${place}.html`), 'utf8')).includes('/event/both-0'), place);
  assert.ok((await readFile(join(dir, 'sitemap.xml'), 'utf8')).includes('/event/2027-03-12-reading-group'));
  assert.ok((await readFile(join(dir, '404.html'), 'utf8')).includes('Not listed'));
});
