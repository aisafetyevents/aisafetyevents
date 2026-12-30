// The published events, written once at build time (and after ingest) so a visit does not query Neon.
import { existsSync, readFileSync } from 'node:fs';
import { listedEvents } from './listed.js';

const FILE = new URL('../data/published.json', import.meta.url);

export function snapshotPath() {
  return FILE;
}

export function readSnapshot() {
  if (!existsSync(FILE)) return null;
  return JSON.parse(readFileSync(FILE, 'utf8'));
}

export function snapshotRows() {
  const snap = readSnapshot();
  if (!snap?.rows) throw new Error('published snapshot missing');
  return snap.rows;
}

export function snapshotEvents() {
  return listedEvents(snapshotRows());
}

export function snapshotRead() {
  return readSnapshot()?.read || null;
}

// Same JSON the homepage has always loaded from /api/events.
export function eventsPayload(events) {
  return events.map(({ updatedAt, about, ...e }) => e);
}

export function aboutPayload(events) {
  return Object.fromEntries(events.filter((e) => e.about).map((e) => [e.id, e.about]));
}
