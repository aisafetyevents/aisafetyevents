// Creates the tables and loads the starter events. Safe to run more than once.
import { readFile } from 'node:fs/promises';
import { raw, insertEvent } from '../lib/db.js';
import { normalize } from '../lib/normalize.js';

const schema = await readFile(new URL('../schema.sql', import.meta.url), 'utf8');
for (const statement of schema.split(';').map((s) => s.trim()).filter(Boolean)) await raw(statement);
console.log('Tables are ready.');

const seed = JSON.parse(await readFile(new URL('../data/seed.json', import.meta.url), 'utf8'));
let added = 0;
let skipped = 0;
for (const item of seed) {
  const e = normalize(item, { via: item.via === 'post' ? 'post' : 'auto' });
  if (!e) { skipped++; continue; }
  if (await insertEvent(e, 'published')) added++;
}
console.log(`Starter events: ${added} added, ${seed.length - added - skipped} already there, ${skipped} skipped.`);
