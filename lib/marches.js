// Days when a march, rally or protest is listed in two or more cities, or named in data/march-days.json
// before every city is on the calendar. The homepage uses the same rules.
import { typeOf } from './type.js';
import rows from '../data/march-days.json' with { type: 'json' };

export function knownMarches() {
  return Array.isArray(rows) ? rows.filter((row) => row && /^\d{4}-\d{2}-\d{2}$/.test(row.date)) : [];
}

const CANCELLED = /^cancell?ed:?\s*/i;
const ABOUT = /\b(planning|planer\w*|prep\w*|meeting|meetup|möte|call|briefing|training|workshop|social|debrief|table|tabling|outreach|flyer\w*|flyering|sign[- ]making|poster|info|q&a|ceremony|talk|screening|history of)\b/i;
const MARCH = /\b(protests?|rally|rallies|demonstration\w*|picket|march (to|for|on|against)\b|manifestaci[oó]n(?:es)?|concentraci[oó]n(?:es)?|manifestation(?:er)?|marche (pour|contre)|kundgebung|protestmarsch|demonstratie|manifestazione|corteo|manifesta[cç][aã]o|protesto|mielenosoitus|demonstrasjon|demonstrace|marsz)\b|デモ|抗議|游行|遊行|抗议|시위/i;
const NOT_CITY = /^(worldwide|online|global|various|multiple cities|several cities|tbd|tba|location to be announced)$/i;
const SKIP_TYPE = new Set(['Talk', 'Workshop', 'Conference', 'Course', 'Fellowship', 'Competition']);

const titleOf = (e) => String(e?.title || '').replace(CANCELLED, '');

export function isMarch(e) {
  if (!e || CANCELLED.test(e.title || '')) return false;
  const title = titleOf(e);
  const type = typeOf({ title, type: e.type, start: e.start, end: e.end || e.start });
  if (type === 'Protest') return true;
  if (SKIP_TYPE.has(type) || ABOUT.test(title)) return false;
  return MARCH.test(title);
}

const cityKey = (city, country) => {
  const name = String(city || '').trim();
  if (!name || NOT_CITY.test(name)) return '';
  return `${name.toLowerCase()}|${String(country || '').trim().toLowerCase()}`;
};

export function citiesOf(e) {
  const places = Array.isArray(e?.places) && e.places.length ? e.places : [{ city: e?.city, country: e?.country }];
  return [...new Set(places.map((p) => cityKey(p.city, p.country)).filter(Boolean))];
}

const dayCount = (start, end) => Math.round((Date.parse(end || start) - Date.parse(start)) / 864e5);

export function daysOf(e) {
  if (!e?.start) return [];
  const span = dayCount(e.start, e.end);
  if (!(span > 0) || span > 7) return [e.start];
  const out = [];
  const d = new Date(`${e.start}T00:00:00Z`);
  for (let i = 0; i <= span; i++) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

const inPerson = (e) => e && e.online !== true || !!(e?.city || e?.country || e?.places?.length);

export function marchLabel(day) {
  const n = day?.cities?.length || 0;
  if (n >= 2) return `Multi-city march: ${n} cities`;
  if (n === 1) return 'Multi-city march: 1 city';
  return 'Multi-city march';
}

// { [date]: { date, cities: ['london|uk', ...], name } }
export function marchDays(events, known = knownMarches()) {
  const by = {};
  for (const e of events || []) {
    if (!isMarch(e) || !inPerson(e)) continue;
    const cities = citiesOf(e);
    if (!cities.length) continue;
    for (const date of daysOf(e)) {
      const day = by[date] || (by[date] = { date, cities: new Set(), name: '' });
      cities.forEach((city) => day.cities.add(city));
    }
  }
  for (const row of known || []) {
    if (!row?.date) continue;
    const day = by[row.date] || (by[row.date] = { date: row.date, cities: new Set(), name: '' });
    if (row.name) day.name = String(row.name);
  }
  const out = {};
  for (const day of Object.values(by)) {
    const cities = [...day.cities].sort();
    if (cities.length < 2 && !day.name) continue;
    out[day.date] = { date: day.date, cities, name: day.name, label: marchLabel({ cities }) };
  }
  return out;
}
