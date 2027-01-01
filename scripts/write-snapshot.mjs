// Writes data/published.json from Neon. The site build and the remaining feeds read that file.
import { writeFile } from 'node:fs/promises';
import { lastRead, listPublished } from '../lib/db.js';

const rows = await listPublished();
const read = await lastRead().catch(() => null);
const body = `${JSON.stringify({ at: new Date().toISOString(), read, rows })}\n`;
await writeFile(new URL('../data/published.json', import.meta.url), body);
console.log(`Wrote ${rows.length} published rows.`);
