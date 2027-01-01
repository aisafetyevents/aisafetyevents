// Active AI safety groups near a chosen place. Curated rows are in data/groups.json. Organizers with a
// recent or upcoming event in a city are added at build time, so a group with nothing posted still shows
// when it is on the curated list, and a group that is posting shows even if the list does not name it.
import { distanceKm, nearPlace, pointsOf, withRadius } from './geo.js';
import { cityName, countryName, placeKey, placesIn } from './places.js';
import { displayOrg, isAggregator } from './org.js';
import { slug } from './series.js';
import { eventLink } from './event-link.js';
import SOURCES from '../sources.json' with { type: 'json' };
import CURATED from '../data/groups.json' with { type: 'json' };

const DAY = 864e5;
const RECENT = 90;

const str = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
const https = (url) => (/^https:\/\//.test(str(url)) ? str(url) : '');
const keyName = (name) => slug(name).replace(/-/g, '');

export function curatedGroups() {
  return CURATED;
}

function sourcePage(source) {
  const s = (SOURCES.sources || []).find((x) => x.name === source || x.name.replace(/\s*\((?:Luma ICS|Meetup ICS|Google Calendar ICS|Luma|ICS)\)\s*$/i, '') === source);
  if (!s) return '';
  const url = https(s.url);
  if (!url) return '';
  if (/meetup\.com/.test(url)) return url.replace(/\/events\/ical\/?$/, '');
  if (s.kind === 'luma' || /luma\.com|lu\.ma/.test(url)) return url.replace('://lu.ma', '://luma.com');
  if (s.kind === 'google' || /calendar\.google\.com/.test(url)) return https(eventLink(url));
  if (['html', 'render', 'jsonld', 'entries'].includes(s.kind)) return url;
  return '';
}

function eventPage(e) {
  const url = https(e.url);
  if (!url) return '';
  if (/meetup\.com\/[^/]+\/?$/.test(url) || /luma\.com\/[^/]+\/?$/.test(url) && !/\/event\//.test(url)) return url;
  const page = eventLink(url);
  return page && page !== url ? https(page) : '';
}

const todayOf = (now) => new Date(now - DAY / 2).toISOString().slice(0, 10);
const recentFrom = (now) => new Date(now - RECENT * DAY).toISOString().slice(0, 10);

function withPoint(g) {
  if (g.lat != null && g.lon != null) return g;
  const at = g.city && g.country ? pointsOf({ city: g.city, country: g.country })[0] : null;
  return at ? { ...g, lat: at[0], lon: at[1] } : g;
}

function clean(g) {
  const name = str(g.name);
  const url = https(g.url);
  if (!name || !url) return null;
  const contact = str(g.contact);
  const mail = /^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact) ? contact : https(contact);
  return withPoint({
    name,
    kind: str(g.kind) || 'Local group',
    about: str(g.about) || str(g.kind) || 'Local group',
    city: cityName(g.city),
    state: str(g.state),
    country: countryName(g.country),
    url,
    contact: mail && mail !== url ? mail : '',
    source: str(g.source),
    ...(g.lat != null ? { lat: Number(g.lat), lon: Number(g.lon) } : {}),
  });
}

// Organizers that have an in-person event in a city, still to come or ended in the last 90 days.
export function groupsFromEvents(events, now = Date.now()) {
  const today = todayOf(now);
  const from = recentFrom(now);
  const by = new Map();
  for (const e of events || []) {
    if (!e.city || !e.country) continue;
    if (e.end < from) continue;
    const name = displayOrg(e) || str(e.organizer) || str(e.host);
    if (!name || name === 'Other' || isAggregator(name) || isAggregator(e.source)) continue;
    const city = cityName(e.city);
    const country = countryName(e.country);
    const key = `${keyName(name)}|${city.toLowerCase()}|${country.toLowerCase()}`;
    const prev = by.get(key);
    const url = sourcePage(e.source) || eventPage(e) || prev?.url || `https://aisafetyevents.com/by/${encodeURIComponent(slug(name))}`;
    const live = e.end >= today;
    if (!prev) {
      by.set(key, {
        name, kind: 'Group with events here', about: live ? 'Has events on this calendar' : 'Had events on this calendar recently',
        city, state: str(e.state), country, url, contact: '', source: 'events', live,
      });
    } else {
      if (!prev.url && url) prev.url = url;
      if (live) { prev.live = true; prev.about = 'Has events on this calendar'; }
    }
  }
  return [...by.values()].map(withPoint).filter((g) => g.url);
}

const sameGroup = (a, b) => keyName(a.name) === keyName(b.name)
  && countryName(a.country) === countryName(b.country)
  && (!a.city || !b.city || cityName(a.city) === cityName(b.city));

export function allGroups(events = [], now = Date.now()) {
  const curated = (curatedGroups().groups || []).map(clean).filter(Boolean);
  const extra = [];
  for (const g of groupsFromEvents(events, now)) {
    if (curated.some((c) => sameGroup(c, g) || (c.url === g.url && c.city === g.city))) continue;
    extra.push(g);
  }
  return [...curated, ...extra].sort((a, b) => a.country.localeCompare(b.country) || (a.city || '').localeCompare(b.city || '') || a.name.localeCompare(b.name));
}

function scopeOf(p) {
  const near = nearPlace(p);
  if (near) {
    const bits = near.name.split(', ');
    const country = countryName(bits.pop());
    return { near, country, city: bits[0] || '' };
  }
  const kind = p.charAt(0);
  const [country, rest] = p.slice(2).split('|');
  if (kind === 'c') return { country: countryName(country) };
  if (kind === 's') return { country: countryName(country), state: rest };
  if (kind === 'r') return { country: countryName(country), area: rest };
  if (kind === 'p') return { country: countryName(country), city: rest };
  return {};
}

function inOne(g, p) {
  const scope = scopeOf(p);
  if (scope.near) {
    if (!scope.near.km) return !!(g.city || g.country);
    if (g.lat != null) return distanceKm([scope.near.at[0], scope.near.at[1]], [g.lat, g.lon]) <= scope.near.km;
    if (g.city) return cityName(g.city).toLowerCase() === cityName(scope.city).toLowerCase();
    return g.country && g.country === scope.country;
  }
  if (!scope.country) return false;
  if (g.country !== scope.country) return false;
  if (scope.state) return !g.state || g.state === scope.state || !g.city;
  if (scope.city) return !g.city || cityName(g.city) === cityName(scope.city);
  return true;
}

export function groupsNear(groups, query = {}) {
  const place = withRadius(placeKey(str(query.place)), query.radius);
  const city = str(query.city) || placesIn(place).map((p) => nearPlace(p)?.name.split(',')[0] || (p.startsWith('p:') ? p.slice(2).split('|')[1] : '')).find(Boolean) || '';
  const country = countryName(str(query.country));
  let list = groups;
  if (place && place !== '@online') list = list.filter((g) => placesIn(place).some((p) => inOne(g, p)));
  else if (city || country) {
    list = list.filter((g) => (!country || g.country === country) && (!city || !g.city || cityName(g.city) === cityName(city) || !g.city));
  }
  return list.sort((a, b) => rank(a, city) - rank(b, city) || (a.city || '').localeCompare(b.city || '') || a.name.localeCompare(b.name));
}

function rank(g, city) {
  if (city && g.city && cityName(g.city) === cityName(city)) return 0;
  if (g.city) return 1;
  return 2;
}

export function groupsPayload(groups) {
  return groups.map(({ source, live, ...g }) => g);
}

export function groupsAnswer(query, events, now = Date.now()) {
  const unknown = Object.keys(query || {}).filter((k) => !['place', 'radius', 'city', 'country'].includes(k));
  if (unknown.length) return { status: 400, body: { error: `Unknown parameter "${unknown[0].slice(0, 40)}". Use place, radius, city, country.` } };
  const all = allGroups(events, now);
  const groups = groupsPayload(groupsNear(all, query));
  return {
    status: 200,
    body: {
      count: groups.length,
      credit: curatedGroups().credit,
      groups,
    },
  };
}
