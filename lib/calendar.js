// Live iCalendar feeds for the public site. Filters match the page: place, organizer, endorser, online.
import { fullAddress } from './address.js';
import { displayOrg, hostOrg } from './org.js';
import { endorsers } from './endorse.js';
import { eventLink } from './event-link.js';
import { areasOf, cityOfGroup, eventPlaces, groupAreas, isDrive, isNear, isFrom, nearPlace, onlineFrom, pointsOf, radiusOf, stateOf, withRadius } from './geo.js';
import { listed, placed, placeKey, placeName, placesIn } from './places.js';
import { momentOf, validZone } from './time.js';
import { typeName, typeOf } from './type.js';
import ORGS from '../orgs.js';

const SITE = 'https://aisafetyevents.com';
const PRODID = '-//aisafetyevents.com//AI Safety Events//EN';

const ZONES = {
  UTC: 'UTC', GMT: 'UTC', UK: 'Europe/London', BST: 'Europe/London', WET: 'Europe/Lisbon', WEST: 'Europe/Lisbon',
  CET: 'Europe/Berlin', CEST: 'Europe/Berlin', AEST: 'Australia/Brisbane', AEDT: 'Australia/Sydney',
  JST: 'Asia/Tokyo', ET: 'America/New_York', EST: 'America/New_York', EDT: 'America/New_York', 'US Eastern': 'America/New_York',
  CT: 'America/Chicago', CDT: 'America/Chicago', 'US Central': 'America/Chicago',
  MT: 'America/Denver', MDT: 'America/Denver', 'US Mountain': 'America/Denver',
  PT: 'America/Los_Angeles', PST: 'America/Los_Angeles', PDT: 'America/Los_Angeles', 'US Pacific': 'America/Los_Angeles',
};

const CITY_ZONES = {
  Amsterdam: 'Europe/Amsterdam', Annapolis: 'America/New_York', Augsburg: 'Europe/Berlin', Berkeley: 'America/Los_Angeles',
  Berlin: 'Europe/Berlin', Bristol: 'Europe/London', Brussels: 'Europe/Brussels', Brøndby: 'Europe/Copenhagen',
  Cambridge: 'Europe/London', Canberra: 'Australia/Sydney', 'Edison, NJ': 'America/New_York', Geneva: 'Europe/Zurich',
  Göteborg: 'Europe/Stockholm', Hostačov: 'Europe/Prague', Houston: 'America/Chicago', 'Kansas City': 'America/Chicago',
  Leeds: 'Europe/London', Lille: 'Europe/Paris', Lisbon: 'Europe/Lisbon', London: 'Europe/London', Lund: 'Europe/Stockholm',
  Melbourne: 'Australia/Melbourne', Montreal: 'America/Toronto', Montréal: 'America/Toronto', 'New York': 'America/New_York',
  Oakland: 'America/Los_Angeles', Oxford: 'Europe/London', Paris: 'Europe/Paris', Perth: 'Australia/Perth',
  Philadelphia: 'America/New_York', Riga: 'Europe/Riga', 'Royal Tunbridge Wells': 'Europe/London',
  'San Francisco': 'America/Los_Angeles', Seattle: 'America/Los_Angeles', Stuttgart: 'Europe/Berlin',
  Sydney: 'Australia/Sydney', Tokyo: 'Asia/Tokyo', Toronto: 'America/Toronto', Utrecht: 'Europe/Amsterdam',
  Vancouver: 'America/Vancouver', Washington: 'America/New_York', 'Washington D.C.': 'America/New_York',
  'Washington, DC': 'America/New_York',
};

const COUNTRY_ZONES = {
  UK: 'Europe/London', Germany: 'Europe/Berlin', Sweden: 'Europe/Stockholm', France: 'Europe/Paris',
  Netherlands: 'Europe/Amsterdam', Belgium: 'Europe/Brussels', Denmark: 'Europe/Copenhagen', Portugal: 'Europe/Lisbon',
  Latvia: 'Europe/Riga', 'Czech Republic': 'Europe/Prague', Switzerland: 'Europe/Zurich', Japan: 'Asia/Tokyo',
};

const str = (v) => (typeof v === 'string' ? v.trim() : '');
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const pad = (n) => String(n).padStart(2, '0');
const slugify = (name) => str(name).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');

export function isOnlineOnly(e) {
  return e.online === true && !e.city && !e.country;
}

export function placeLabel(e) {
  const p = [e.city, e.country].filter(Boolean).join(', ');
  if (e.online) return p ? `Online and ${p}` : 'Online';
  return p || 'Location to be announced';
}

// Where to go, for a calendar app: the address alone where the site has one, so that a tap on it opens a map.
const spot = (e) => e.address || placeLabel(e);

// Whether an event is at "c:Germany", "s:USA|California", "r:USA|Bay Area", "p:Germany|Berlin" or near a point. isAt in lib/home.html is the same.
const isAt = (e, place) => placesIn(place).some((p) => isAtOne(e, p));
function isAtOne(e, p) {
  const near = nearPlace(p);
  if (near) return isNear(e, near);
  const [kind, name] = [p.charAt(0), p.slice(2)];
  if (kind === 'r') return (e.areas || []).some((a) => name === `USA|${a}`);
  return [e, ...(e.places || [])].some((x) => (kind === 'c' ? x.country : `${x.country}|${kind === 's' ? x.state : x.city}`) === name);
}

// Same rules as the page: a chosen city or country still keeps online events unless they are turned off,
// or only those of groups in that region (part 'region') or of all others ('worldwide') are wanted.
export function eventPasses(e, filters) {
  if (!filters.incOnline && isOnlineOnly(e)) return false;
  if (filters.org && e.org !== filters.org) return false;
  if (filters.types?.length && !filters.types.includes(e.type)) return false;
  if (filters.endorser && !(e.endorsedBy || []).includes(filters.endorser)) return false;
  const p = filters.place;
  if (!p) return true;
  if (p === '@online') return e.online === true;
  const hit = isAt(e, p) || isDrive(e, p);
  if (hit || !filters.incOnline || e.online !== true) return hit;
  return !filters.part || isFrom(e.from, p) === (filters.part === 'region');
}

export function resolveOrg(param, events, orgs = ORGS) {
  const raw = str(param);
  if (!raw) return '';
  const want = slugify(raw);
  const named = orgs.find((o) => o.slug === raw.toLowerCase() || o.slug === want);
  if (named) return named.name;
  const names = [...new Set(events.map((e) => e.org).filter(Boolean))];
  return names.find((n) => n === raw || slugify(n) === want) || raw;
}

export function parseFilters(query = {}, events = [], orgs = ORGS) {
  const place = withRadius(placeKey(str(query.place)), query.radius);
  const endorser = str(query.endorsedBy).toLowerCase();
  const incOnline = place === '@online' ? true : str(query.online) !== '0';
  const part = place && place !== '@online' && ['region', 'worldwide'].includes(str(query.online)) ? str(query.online) : '';
  const org = resolveOrg(query.org, events, orgs);
  const types = str(query.type).split(',').map(typeName).filter(Boolean);
  const knownEndorser = !endorser || orgs.some((o) => o.slug === endorser);
  return { place, org, endorser: knownEndorser ? endorser : '', incOnline, ...(part ? { part } : {}), ...(types.length ? { types } : {}) };
}

export function calendarName(filters, orgs = ORGS) {
  const bits = [];
  const p = filters.place;
  const near = nearPlace(p);
  if (p === '@online') bits.push('Online');
  else if (placesIn(p).length > 1) bits.push(listed(placesIn(p).map((x) => nearPlace(x)?.name.split(',')[0] || placeName(x))));
  else if (near) bits.push(`Near ${near.name}`);
  else if (/^[cspr]:/.test(p)) bits.push(placeName(p));
  else if (!filters.incOnline) bits.push('In person');
  if (filters.types?.length) bits.push(filters.types.join(', '));
  if (filters.org) bits.push(filters.org);
  if (filters.endorser) {
    const o = orgs.find((x) => x.slug === filters.endorser);
    bits.push(`Endorsed by ${o ? o.short || o.name : filters.endorser}`);
  }
  if (!filters.incOnline && p && p !== '@online') bits.push('In person');
  if (filters.part) bits.push(filters.part === 'region' ? 'Online in this region' : 'Online worldwide');
  return bits.length ? `AI Safety Events — ${bits.join(' · ')}` : 'AI Safety Events';
}

export function feedQuery(filters, orgs = ORGS) {
  const q = new URLSearchParams();
  if (filters.place) q.set('place', filters.place);
  const radius = radiusOf(filters.place);
  if (radius) q.set('radius', radius);
  if (filters.org) {
    const named = orgs.find((o) => o.name === filters.org);
    q.set('org', named ? named.slug : slugify(filters.org));
  }
  if (filters.endorser) q.set('endorsedBy', filters.endorser);
  if (filters.types?.length) q.set('type', filters.types.join(',').toLowerCase());
  if (!filters.incOnline) q.set('online', '0');
  else if (filters.part) q.set('online', filters.part);
  return q.toString();
}

export function subscribeLinks(httpsUrl, name) {
  const webcal = httpsUrl.replace(/^https?:\/\//, 'webcal://');
  const encoded = encodeURIComponent(webcal);
  return {
    url: httpsUrl,
    webcal,
    google: `https://calendar.google.com/calendar/r?cid=${encoded}`,
    outlook: `https://outlook.live.com/calendar/0/addfromweb?url=${encoded}&name=${encodeURIComponent(name)}`,
    office365: `https://outlook.office.com/calendar/0/addfromweb?url=${encoded}&name=${encodeURIComponent(name)}`,
  };
}

function zoneFromLabel(label) {
  const name = str(label).replace(/,.*$/, '').trim();
  if (!name) return '';
  if (ZONES[name]) return ZONES[name];
  const offset = name.match(/^(?:UTC|GMT) ?([+−-])(\d+)$/);
  if (offset) return validZone('Etc/GMT' + (offset[1] === '+' ? '-' : '+') + Number(offset[2]));
  const city = name.replace(/ time$/i, '');
  if (CITY_ZONES[city]) return CITY_ZONES[city];
  const guess = ['Europe', 'America', 'Asia', 'Australia', 'Africa', 'Pacific']
    .map((r) => validZone(`${r}/${city.replace(/ /g, '_')}`))
    .find(Boolean);
  return guess || '';
}

function zoneForEvent(e, given) {
  if (given) return given;
  if (e.city && CITY_ZONES[e.city]) return CITY_ZONES[e.city];
  if (e.country && COUNTRY_ZONES[e.country] && (e.city || !e.online)) return COUNTRY_ZONES[e.country];
  return '';
}

// Reads the free-text time on an event. Returns clocks and a zone when they can be known.
export function parseEventTime(e) {
  const time = str(e.time);
  const m = time.match(/^([01]?\d|2[0-3]):([0-5]\d)(?:\s*[–-]\s*([01]?\d|2[0-3]):([0-5]\d))?(?![\d:])(.*)$/);
  if (!m || /^\s*[ap]\.?m\b/i.test(m[5]) || /\d\s*[ap]\.?m\b/i.test(time)) return null;
  const start = `${pad(m[1])}:${m[2]}`;
  const end = m[3] ? `${pad(m[3])}:${m[4]}` : '';
  const rest = str(m[5]);
  const given = rest.match(/^(US [A-Z][a-z]+|(?:UTC|GMT) ?[+−-]\d{1,2}|[A-Z]{2,4}|[A-Z][\w ]+?(?= time)|[A-Z][\w ]+ time)/);
  const zone = zoneForEvent(e, given ? zoneFromLabel(given[1] || given[0]) : zoneFromLabel(rest.split(',')[0]));
  if (!zone) return { start, end, zone: '' };
  return { start, end, zone };
}

function addDays(day, n) {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
}

function stampUtc(ms) {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
}

function stampDate(day) {
  return day.replace(/-/g, '');
}

// When an event is, as calendar apps write it. Whole days when the time or its zone is not known, and for an event over
// several days: a conference at "09:00" is neither one hour long nor does it run through the nights.
export function eventTimes(e) {
  const parsed = parseEventTime(e);
  const pastMidnight = parsed && parsed.end && parsed.end < parsed.start;
  const oneDay = e.end === e.start || (pastMidnight && e.end === addDays(e.start, 1));
  if (parsed && parsed.zone && oneDay) {
    const startMs = momentOf(e.start, parsed.start, parsed.zone);
    let endMs = parsed.end ? momentOf(pastMidnight ? addDays(e.start, 1) : e.start, parsed.end, parsed.zone) : 0;
    if (!(endMs > startMs)) endMs = startMs + 36e5;
    return { start: stampUtc(startMs), end: stampUtc(endMs), allDay: false };
  }
  return { start: stampDate(e.start), end: stampDate(addDays(e.end, 1)), allDay: true };
}

// The same as "start/end", which is how a Google Calendar link takes it.
const saveDates = (e) => { const { start, end } = eventTimes(e); return `${start}/${end}`; };

export function googleLink(e, site = SITE) {
  const q = new URLSearchParams({ action: 'TEMPLATE', text: e.title, dates: saveDates(e), details: description(e, site), location: spot(e) });
  return `https://calendar.google.com/calendar/render?${q}`;
}

export function escapeText(value) {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\n|\r/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

export function foldLine(line) {
  const bytes = Buffer.from(line, 'utf8');
  if (bytes.length <= 75) return line;
  const parts = [];
  let start = 0;
  let limit = 75;
  while (start < bytes.length) {
    let end = Math.min(start + limit, bytes.length);
    while (end > start && (bytes[end] & 0xc0) === 0x80) end--;
    parts.push(bytes.subarray(start, end).toString('utf8'));
    start = end;
    limit = 74;
  }
  return parts.join('\r\n ');
}

function stampOf(e, fallback) {
  const raw = e.updatedAt || e.addedAt;
  const ms = raw ? Date.parse(raw) : NaN;
  return stampUtc(Number.isFinite(ms) ? ms : fallback);
}

function description(e, site) {
  const lines = [];
  if (e.about) lines.push(e.about, '');
  if (e.time) lines.push(e.time);
  if (e.org && e.org !== 'Other') lines.push(e.org);
  if (e.type) lines.push(e.type);
  if (e.cost) lines.push(e.cost);
  if (e.address && e.online) lines.push('People can also join online');
  if (e.url) lines.push(e.url);
  // The way back to the current date, for when the organizer moves the event.
  lines.push(`Listed on ${site}/event/${encodeURIComponent(e.id)}`);
  return lines.join('\n');
}

function vevent(e, site, now) {
  const when = eventTimes(e);
  const stamp = stampOf(e, now);
  const lines = [
    'BEGIN:VEVENT',
    `UID:event-${e.id}@aisafetyevents.com`,
    `DTSTAMP:${stamp}`,
    `LAST-MODIFIED:${stamp}`,
    when.allDay ? `DTSTART;VALUE=DATE:${when.start}` : `DTSTART:${when.start}`,
    when.allDay ? `DTEND;VALUE=DATE:${when.end}` : `DTEND:${when.end}`,
    `SUMMARY:${escapeText(e.title)}`,
    `LOCATION:${escapeText(spot(e))}`,
    `DESCRIPTION:${escapeText(description(e, site))}`,
  ];
  if (e.url) lines.push(`URL:${e.url}`);
  lines.push('END:VEVENT');
  return lines;
}

export function publishedEvents(rows, orgs = ORGS) {
  return rows.map(({ status, dedupeKey, ...e }) => {
    const host = displayOrg(e);
    const at = placed(e);
    const shown = { ...at, city: cityOfGroup(at.city, at.country, host) };
    const from = isOnlineOnly(shown) ? onlineFrom({ ...e, host }).map((f) => { const areas = groupAreas(f); return areas.length ? { ...f, areas } : f; }) : []; // where the group behind an online event is
    const places = eventPlaces(shown); // only for an event in several cities
    const areas = areasOf(shown, places);
    return { ...shown, address: isOnlineOnly(shown) ? '' : fullAddress(shown), ...(places.length ? { places } : {}), ...(areas.length ? { areas } : {}), type: typeOf(e), ...(from.length ? { from } : {}), url: eventLink(e.url), at: pointsOf(shown), state: stateOf(shown), org: hostOrg(e), host, endorsedBy: endorsers(e, orgs), save: saveDates(e) };
  });
}

export function buildCalendar(events, filters, { site = SITE, now = Date.now(), orgs = ORGS } = {}) {
  const chosen = events.filter((e) => e && isDate(e.start) && str(e.title) && eventPasses(e, filters));
  const name = calendarName(filters, orgs);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${PRODID}`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(name)}`,
    'REFRESH-INTERVAL;VALUE=DURATION:PT6H',
    'X-PUBLISHED-TTL:PT6H',
  ];
  for (const e of chosen) lines.push(...vevent({ ...e, end: isDate(e.end) && e.end >= e.start ? e.end : e.start }, site, now));
  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join('\r\n') + '\r\n';
}

// One event, to add to a calendar. It has no name or refresh time of its own, or apps would make a new calendar for it.
export function buildEvent(e, { site = SITE, now = Date.now() } = {}) {
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:${PRODID}`, 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', ...vevent(e, site, now), 'END:VCALENDAR']
    .map(foldLine).join('\r\n') + '\r\n';
}

export function calendarHeaders(filename = 'ai-safety-events.ics') {
  return {
    'content-type': 'text/calendar; charset=utf-8',
    'content-disposition': `inline; filename="${filename}"`,
    'cache-control': 'public, max-age=300, s-maxage=300, stale-while-revalidate=600',
  };
}
