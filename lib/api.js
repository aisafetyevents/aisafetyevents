// /api/v1/events: the events for other sites. Its fields and parameters are a promise (docs/PRODUCT.md): new ones may come,
// but none goes away, changes its name or gets another meaning. /api/events is the homepage's own and may change at any time.
import { eventPasses, isOnlineOnly, parseEventTime, resolveOrg } from './calendar.js';
import { countryName, placeKey } from './places.js';
import { momentOf } from './time.js';
import { TYPES, typeName } from './type.js';
import { PAUSE_BOTH } from './org.js';
import ORGS from '../orgs.js';

const SITE = 'https://aisafetyevents.com';
const DAY = 864e5;
export const PARAMS = ['type', 'format', 'country', 'city', 'organizer', 'from', 'to'];

const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s);
const iso = (ms) => new Date(ms).toISOString().replace('.000Z', 'Z');
const stamp = (v) => (Number.isNaN(new Date(v ?? NaN).getTime()) ? null : new Date(v).toISOString());

// The exact start and end, only where the listing gives a clock time and its zone is known. Nothing is guessed.
function exactTimes(e) {
  const at = parseEventTime(e);
  if (!at?.zone) return { startsAt: null, endsAt: null, timeZone: null };
  const start = momentOf(e.start, at.start, at.zone);
  // "19:00-02:00" ends on the next day.
  const last = at.end && at.end <= at.start && e.end === e.start ? new Date(Date.parse(e.end) + DAY).toISOString().slice(0, 10) : e.end;
  const end = at.end ? momentOf(last, at.end, at.zone) : 0;
  return { startsAt: iso(start), endsAt: end > start ? iso(end) : null, timeZone: at.zone };
}

let cachedApi;

// The Worker loads API rows written at build time, so a filtered request does not convert every time zone again.
export function useApiEvents(map) {
  cachedApi = map || null;
}

export function apiEvent(e) {
  if (cachedApi?.[e.id]) return cachedApi[e.id];
  const [lat, lon] = e.at?.[0] || [];
  return {
    id: e.id,
    title: e.title.replace(/^cancelled:\s*/i, ''),
    status: /^cancelled:/i.test(e.title) ? 'cancelled' : 'scheduled',
    type: e.type,
    description: e.about || null,
    startDate: e.start,
    endDate: e.end,
    ...exactTimes(e),
    timeText: e.time || null,
    format: isOnlineOnly(e) ? 'online' : e.online ? 'hybrid' : 'in-person',
    city: e.city || null,
    state: e.state || null,
    country: e.country || null,
    address: e.address || null,
    latitude: lat ?? null,
    longitude: lon ?? null,
    organizer: (e.organizer && e.host) || null, // the page falls back to the name of the source, which is not the organizer
    cost: e.cost || null,
    applyBy: e.applyBy || null,
    url: e.url,
    page: `${SITE}/event/${encodeURIComponent(e.id)}`,
    source: e.source || null,
    addedAt: stamp(e.addedAt),
    updatedAt: stamp(e.updatedAt),
  };
}

const list = (v) => [].concat(v ?? []).join(',').split(',').map((s) => s.trim()).filter(Boolean);
const same = (a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }) === 0;

// A wrong parameter gets an answer that says so. Passed over, it would look like a filter that worked.
export function readParams(query = {}, now = Date.now()) {
  const unknown = Object.keys(query).filter((k) => !PARAMS.includes(k));
  if (unknown.length) return { error: `Unknown parameter "${unknown[0].slice(0, 40)}". Use ${PARAMS.join(', ')}.` };
  const one = (k) => list(query[k])[0] || '';
  const words = list(query.type);
  if (words.some((w) => !typeName(w))) return { error: `Unknown type. Use ${TYPES.join(', ')}, or several with commas between them.` };
  const format = one('format').toLowerCase().replace('-', ' ');
  if (format && !['online', 'in person'].includes(format)) return { error: 'Unknown format. Use "online" or "in-person". Hybrid events are in both.' };
  for (const k of ['from', 'to']) if (one(k) && !isDay(one(k))) return { error: `"${k}" has to be a day such as 2027-03-31.` };
  // Half a day late, so that an evening in the Americas is not over while it is still going on.
  const from = one('from') || new Date(now - DAY / 2).toISOString().slice(0, 10);
  if (one('to') && one('to') < from) return { error: '"to" is before "from", which is today when it is not given.' };
  // A name can have a comma in it, as "Washington, DC" has.
  const text = (k) => String([].concat(query[k] ?? '')[0]).trim();
  return { types: words.map(typeName), format, from, to: one('to'), country: countryName(text('country')), city: text('city'), organizer: text('organizer') };
}

// Gives { status, body }. read: when the sources were last read (lastRead in lib/db.js), or null.
export function eventsAnswer(query, events, read = null, now = Date.now()) {
  const p = readParams(query, now);
  if (p.error) return { status: 400, body: { error: p.error, documentation: `${SITE}/developers` } };
  const org = resolveOrg(p.organizer, events, ORGS);
  // "PauseAI" was one organization here until December 2026, so that name still finds the events of both.
  const orgs = /^pause ?ai$/i.test(p.organizer) ? PAUSE_BOTH : [org];
  const city = p.city && placeKey(`p:${p.country}|${p.city}`).split('|')[1];
  const found = events.filter((e) => e.end >= p.from && (!p.to || e.start <= p.to)
    && eventPasses(e, { incOnline: true, types: p.types })
    && (!p.format || (p.format === 'online' ? e.online === true : !isOnlineOnly(e)))
    && (!p.country || same(e.country, p.country))
    && (!city || same(e.city, city))
    && (!org || orgs.includes(e.org) || same(e.host || '', p.organizer)))
    .sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  return {
    status: 200,
    body: { sourcesReadAt: stamp(read?.at), count: found.length, documentation: `${SITE}/developers`, events: found.map(apiEvent) },
  };
}
