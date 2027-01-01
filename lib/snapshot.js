// The published events, written once at build time (and after ingest) so a visit does not query Neon.
import { existsSync, readFileSync } from 'node:fs';
import { listedEvents } from './listed.js';

const FILE = new URL('../data/published.json', import.meta.url);

let ready;

export function snapshotPath() {
  return FILE;
}

// The Worker has no filesystem. It loads the listed events and the prebuilt calendar pieces written at build time.
export function useSnapshot(snap) {
  ready = snap || null;
}

export function readSnapshot() {
  if (ready) return ready;
  if (!existsSync(FILE)) return null;
  return JSON.parse(readFileSync(FILE, 'utf8'));
}

export function snapshotRows() {
  const snap = readSnapshot();
  if (!snap?.rows) throw new Error('published snapshot missing');
  return snap.rows;
}

export function snapshotEvents() {
  if (ready?.listed) return ready.listed;
  return listedEvents(snapshotRows());
}

export function snapshotRead() {
  return readSnapshot()?.read || null;
}

export function snapshotCalendar() {
  return ready?.calendar || null;
}

// Same JSON the homepage has always loaded from /api/events.
export function eventsPayload(events) {
  return events.map(({ updatedAt, about, ...e }) => e);
}

export function aboutPayload(events) {
  return Object.fromEntries(events.filter((e) => e.about).map((e) => [e.id, e.about]));
}
