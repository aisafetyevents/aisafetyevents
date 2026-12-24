// Where cities are, for "events within 50 km of Berlin". Everything is looked up in lib/cities.js, so what a visitor types
// goes to no other service.
import CITIES from './cities.js';
import { cityName, countryName } from './places.js';

// Places in the listings that the list does not have, or has under another name.
const EXTRA = {
  'USA|New York': [40.71, -74.01], 'USA|Washington, DC': [38.9, -77.04], 'USA|Bay Area': [37.6, -122.2],
  'Switzerland|Geneva': [46.2, 6.15], 'Denmark|Brøndby': [55.65, 12.42], 'Czech Republic|Hostačov': [49.83, 15.5],
};

const plain = (s) => String(s || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/ø/g, 'o').replace(/ł/g, 'l').replace(/ß/g, 'ss').replace(/æ/g, 'ae').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

let all; // [{ name, state, country, lat, lon, size, key }], biggest first
let byKey;
function load() {
  if (all) return;
  const names = new Intl.DisplayNames(['en'], { type: 'region' });
  all = Object.entries(CITIES).flatMap(([code, text]) => {
    const country = code === 'US' ? 'USA' : code === 'GB' ? 'UK' : countryName(names.of(code));
    return text.split(';').map((line) => {
      const [name, state, lat, lon, size] = line.split('|');
      return { name: cityName(name), state, country, lat: Number(lat), lon: Number(lon), size: Number(size), key: plain(cityName(name)) };
    });
  }).sort((a, b) => b.size - a.size);
  byKey = new Map();
  for (const c of all) byKey.set(c.key, [...(byKey.get(c.key) || []), c]);
}

const point = (c) => (c ? [c.lat, c.lon] : null);

function locate(city, country) {
  load();
  const extra = EXTRA[`${country}|${cityName(city)}`];
  if (extra) return extra;
  const [name, state] = String(city).split(',').map((s) => s.trim()); // "Edison, NJ"
  const known = byKey.get(plain(name)) || [];
  return point(known.find((c) => c.country === country && state && c.state === state.toUpperCase())
    || known.find((c) => c.country === country) || (country ? null : known[0]));
}

// The points of an event: usually one, two for "Berkeley and London", none when the place is not known.
export function pointsOf(e) {
  if (!e.city) return [];
  const whole = locate(e.city, e.country);
  if (whole) return [whole];
  return String(e.city).split(/ and | & |\//).map((part) => part.replace(/\(.*?\)/g, '').trim()).filter(Boolean)
    .map((part) => locate(part, e.country) || locate(part, '')).filter(Boolean);
}

// Cities that start with what was typed, the biggest first. "cambridge, ma" and "cambridge uk" narrow it down.
export function suggest(typed, limit = 7) {
  load();
  const q = plain(typed);
  if (q.length < 2) return [];
  const label = (c) => [c.name.replace(/, DC$/, ''), c.name.endsWith(', DC') ? 'DC' : c.state, c.country].filter(Boolean).join(', ');
  const out = [];
  for (const c of all) {
    if (!c.key.startsWith(q) && !(q.startsWith(c.key + ' ') && plain(label(c)).startsWith(q))) continue;
    const name = label(c);
    if (!out.some((x) => x.name === name)) out.push({ name, lat: c.lat, lon: c.lon });
    if (out.length === limit) break;
  }
  return out;
}

export function distanceKm([aLat, aLon], [bLat, bLon]) {
  const rad = Math.PI / 180;
  const h = Math.sin(((bLat - aLat) * rad) / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(((bLon - aLon) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}

// "n:52.52,13.40,80|Berlin, Germany" is everything within 80 km of there. Returns null for any other place.
export function nearPlace(place) {
  const m = String(place || '').match(/^n:(-?\d{1,2}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?),(\d{1,5})\|(.{1,80})$/);
  return m ? { at: [Number(m[1]), Number(m[2])], km: Number(m[3]), name: m[4] } : null;
}
export const isNear = (e, near) => (e.at || []).some((p) => distanceKm(p, near.at) <= near.km);
