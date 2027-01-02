// Reads the sources without a model.
//
// A calendar feed already gives the title, the day, the time and the link of each event. What a person still has to add is where
// it is, whether people can join online, what kind of event it is and whether it is about AI safety. Code answers that where the
// feed, the title or the group says it plainly. Everything else is "unsure": it is never published, and goes to the list
// that Claude works off four times a day (pipeline/report-health.mjs).
//
// A web page has no such fields. There, code only looks for days that the site does not have an event of that page for.
import { createHash } from 'node:crypto';
import { groupPlaces, placeIn, placeOf, zoneAt } from '../lib/geo.js';
import { eventPage, tokens } from '../lib/normalize.js';
import { stripSourceSuffix, isAggregator } from '../lib/org.js';
import { isUtc } from '../lib/time.js';
import { typeName, typeOf } from '../lib/type.js';
import { plain } from './about.mjs';
import { COPIES } from './adapters.mjs';
import { applyFeedTimes } from './extract.mjs';

export const keyOf = (...parts) => createHash('sha256').update(parts.join('|').toLowerCase()).digest('hex').slice(0, 10);

const AI = /\bA\.?I\.?\b|\bAGI\b|\bASI\b|artificial (general |super)?intelligence|superintelligen|machine learning|\bLLMs?\b/i;
// Words that make an event one about AI safety, on a list that also has others.
const SAFETY = /\bAI (safety|alignment|risk|governance|security|control|policy|treaty|pause|x-risk|existential)|\b(pause|stop|freeze) ?AI\b|\bcontrol ?AI\b|alignment (research|problem|of AI)|existential risk (from|of) (AI|artificial)|AI existential|superintelligen|mechanistic interpretability|\bif anyone builds it\b|(catastrophic|extinction|existential)[^.]{0,40}\bAI\b|\bAI\b[^.]{0,40}(catastroph|extinction)/i;

// Protests about AI belong here whatever they object to, data centers included (Michael, 29 December 2026).
const aiProtest = (text) => typeOf({ title: text, type: '' }) === 'Protest' && (AI.test(text) || /\bdata ?cent(er|re)s?\b/i.test(text));

// { sure, relevant, why } for an event of a list. all: every event of the calendar counts. strict: a general list.
export function aboutSafety({ title, text }, src) {
  if (src.all) return { relevant: true };
  const words = `${title} ${plain(text)}`;
  if (SAFETY.test(words)) return src.strict && !SAFETY.test(title) ? { relevant: true, unsure: 'is it about AI safety?' } : { relevant: true };
  if (aiProtest(title)) return { relevant: true };
  if (src.strict) return AI.test(words) ? { relevant: true, unsure: 'is it about AI safety?' } : { relevant: false, reason: 'nothing in it is about AI' };
  return /AI Safety|PauseAI|ControlAI|Alignment/i.test(src.name) && AI.test(words) ? { relevant: true } : { relevant: true, unsure: 'is it about AI safety?' };
}

// Words that say the public cannot come. Claude reads the text before such an event is listed, because "not invite-only" has them too.
const PRIVATE = /\binvit(e|ation)[- ]only\b|\bby (personal )?invitation\b|\b(closed|private) (event|meeting|dinner|session|workshop|roundtable)\b|\b(delegates|members) only\b/i;

// On a page of a general list, the words that make a day worth a look.
const NEAR_AI = /\b(responsible|trustworthy|ethical|safe) AI\b|\bAI (ethics|standards|regulation|act)\b|\bethics of AI\b/i;

const LINK = /zoom|google meet|meet\.google|teams\.microsoft|\bdiscord\b|jitsi|youtube|^https?:|\b(online|virtual|webinar|remote)\b/i;
const CALL = /\b(online|virtual|webinar|zoom|livestream|(mass|onboarding|weekly|monthly|team|member|members|squad|video|phone|country|community|national|regional|global) (call|calls)|all-hands|call squad|calls?)\b/i;
const CALL_TEXT = /\b(on|via|over|by|through|join|the) (zoom|google meet|discord|jitsi|microsoft teams|teams)\b|zoom (call|link|meeting)|google meet|\b(online|virtual) (event|meeting|session|call|talk|workshop|course|reading|discussion|meetup)|(held|takes place|meet|happening|hosted|join( us)?|attend|together) (entirely |fully |completely )?(online|virtually)|100% online|\b(keep|leave|turn) your (cameras?|mics?|microphones?)( (and|or|&) (cameras?|mics?|microphones?))? (on|off|muted)\b/i;

// { format, city, country, tz } of an event from its address, words and group, with unsure when that is not settled.
export function whereIs({ title, text, location, format }, src) {
  const words = plain(text);
  const both = format === 'hybrid' || /\bhybrid\b/i.test(`${title} ${location} ${words}`);
  const at = placeIn(location);
  const there = (p) => ({ format: both ? 'hybrid' : 'in person', city: p.city, country: p.country, tz: zoneAt(p) });
  if (format === 'online') return { format, city: '', country: '', tz: '' };
  if (at) {
    const place = there(at);
    if (!both && /\b(online|virtual|webinar)\b/i.test(title)) return { ...place, unsure: 'online, or at that address?' };
    return place.tz ? place : { ...place, unsure: 'in which time zone is it?' };
  }
  const address = String(location || '').trim();
  if (address && !LINK.test(address)) return { format: both ? 'hybrid' : 'in person', city: '', country: '', tz: '', unsure: 'in which city is it?' };
  if (both) return { format: 'hybrid', city: '', country: '', tz: '', unsure: 'in which city is it?' };
  if (address || CALL.test(title) || CALL_TEXT.test(words)) return { format: 'online', city: '', country: '', tz: '' };
  // No address: many groups show it only to people who register. The group's own city stands for it.
  const [group, more] = src.city ? [placeOf(src.city, src.country)] : groupPlaces(src.name).filter((p) => p.city);
  const home = group && !more && (src.city ? group : placeOf(group.city, group.country));
  if (home && zoneAt(home)) return there(home);
  return { format: '', city: '', country: '', tz: '', unsure: 'online, or in which city?' };
}

const GUESS = [
  ['Protest', /\b(protest|rally|march (to|for|on|against)|demonstration|picket|vigil)\b/i], ['Competition', /\b(hackathon|research sprint|competition)\b/i],
  ['Fellowship', /\b(fellowship|residency|mentorship program(me)?)\b/i], ['Course', /\b(course|bootcamp|boot camp|summer school|winter school|intensive|curriculum)\b/i],
  ['Conference', /\b(conference|summit|symposium|unconference|congress)\b/i],
  ['Action', /\b(flyer\w*|leaflet\w*|canvass\w*|tabling|lobby\w*|call squad|call congress|phone ?bank\w*|public comment|call-in|write to your)\b/i],
  ['Talk', /\b(lunch|expert|guest) talk\b/i],
  ['Meetup', /\b(co-?working|meet-?up|reading (group|club)|book club|discussion|social|stammtisch|dinner|drinks|picnic|coffee|lunch|call|meeting|hangout|orientation|get-together|treffen|möte)\b/i],
  ['Workshop', /\b(workshop|seminar|training|tutorial|hands-on)\b/i],
  ['Talk', /\b(talk(?! to)|lecture|panel|webinar|q&a|speaker|fireside|screening|film|debate|presentation|info session|keynote|interview|vortrag|with (dr|prof)\b)/i],
];
const OTHER_WORDS = { hackathon: 'Competition', retreat: 'Workshop', bootcamp: 'Course', program: 'Course', programme: 'Course', residency: 'Fellowship', internship: 'Fellowship' };
export function guessType({ title, type }) {
  const said = String(type || '').split(',').map((t) => typeName(t) || OTHER_WORDS[t.trim().toLowerCase()]).find(Boolean);
  if (said && said !== 'Other') return said;
  if (/\b(planning|planeringsm\S*|prep\w*) /i.test(title)) return 'Meetup'; // a meeting about a protest is none
  return GUESS.find(([, words]) => words.test(title))?.[0] || 'Meetup';
}

// Whether the shorter of two titles stands almost whole in the other one.
function alike(a, b) {
  const [few, many] = [new Set(tokens(a)), new Set(tokens(b))].sort((x, y) => x.size - y.size);
  return few.size > 1 && [...few].filter((w) => many.has(w)).length >= few.size * 0.8;
}

// The events of a feed, in the shape that the model used to give them. rows: what the site has. answers: data/read.json, what
// Claude decided about an unsure one. An event that the site has under its own address keeps the place it has there.
export function readFeed(src, refs, { rows = [], answers = {}, today }) {
  const host = isAggregator(stripSourceSuffix(src.name)) || src.strict || COPIES.includes(src.kind) ? '' : stripSourceSuffix(src.name).replace(/,.*$/, '');
  return [...refs].flatMap(([ref, r]) => {
    if (!r.times.some((t) => t.lastDay >= today)) return [];
    const key = keyOf(src.name, r.title, eventPage(r.url) || r.location);
    const pages = [eventPage(r.url), eventPage(r.idUrl)].filter(Boolean);
    const own = pages.length ? rows.filter((x) => pages.includes(eventPage(x.url))) : [];
    const { day: _, ...said } = answers[key] || {};
    const decided = Object.keys(said).length > 0;
    const judged = own.length ? { relevant: true } : aboutSafety(r, src);
    let where;
    if (own.length) {
      const [x] = own;
      const place = x.city && placeOf(x.city, x.country);
      const tz = place ? zoneAt(place) : '';
      where = { format: x.online ? (x.city ? 'hybrid' : 'online') : 'in person', city: x.city, country: x.country, tz, ...(x.city && !tz && { unsure: 'in which time zone is it?' }) };
    } else where = whereIs(r, src);
    const known = r.knownTz && !isUtc(r.knownTz);
    if (known && where.unsure === 'in which time zone is it?') delete where.unsure;
    const event = { ref, title: r.title, url: r.url, type: guessType(r), organizer: r.host || host, cost: '', applyBy: r.applyBy || '', confidence: 1, ...judged, ...where };
    const closed = !own.length && PRIVATE.test(`${r.title} ${plain(r.text)}`) && 'can the public come?';
    event.unsure = [judged.unsure, closed, where.unsure, r.caution].filter(Boolean).join(' ');
    if (said.city) {
      const place = placeOf(said.city, said.country);
      const tz = place && zoneAt(place);
      if (tz) event.tz = tz;
    }
    if (decided) Object.assign(event, said.skip ? { relevant: false, skipped: true, reason: said.skip } : { ...said, relevant: true }, { unsure: '' });
    return applyFeedTimes(event, new Map([[ref, r]])).map((e) => {
      const twin = !own.length && !decided && e.relevant && !host && rows.find((x) => x.start === e.start && alike(x.title, e.title) && plain(`${x.city} ${x.country}`) !== plain(`${e.city} ${e.country}`));
      return { ...e, key, location: r.location, ...(twin && { unsure: [e.unsure, `is it the same as ${twin.id}?`].filter(Boolean).join(' ') }) };
    });
  });
}

// ---- web pages ----

const MONTHS = new Map(); // "januar" -> 1, in the languages of the pages that are read
for (const lang of ['en', 'de', 'fr', 'es', 'it', 'nl', 'cs', 'ro', 'sv', 'tr', 'id', 'pt', 'pl']) {
  for (let m = 0; m < 12; m++) {
    for (const month of ['long', 'short']) {
      for (const style of [{ month }, { month, day: 'numeric' }]) {
        const part = new Intl.DateTimeFormat(lang, { ...style, timeZone: 'UTC' }).formatToParts(new Date(Date.UTC(2027, m, 5))).find((x) => x.type === 'month');
        const word = part?.value.toLowerCase().replace(/\.$/, '');
        if (word && /^\p{L}{3,}$/u.test(word) && !MONTHS.has(word)) MONTHS.set(word, m + 1);
      }
    }
  }
}
MONTHS.set('sept', 9);
const NAMES = [...MONTHS.keys()].sort((a, b) => b.length - a.length).join('|');
const DAY = '(\\d{1,2})(?:st|nd|rd|th|\\.|er|º)?';
const YEAR = "(?:,?\\s*(?:de |del )?(20\\d\\d))?";
const DATES = new RegExp([
  '\\b(20\\d\\d)-(\\d\\d)-(\\d\\d)', // 2027-01-12
  `(?<!\\p{L})(${NAMES})\\.? ${DAY}(?!\\d)(?:\\s*[–-]\\s*(?:(?:${NAMES})\\.? )?\\d{1,2})?${YEAR}`, // January 12–14, 2027
  `(?<!\\d)${DAY}(?:\\s*[–-]\\s*\\d{1,2}\\.?)? (?:de |of )?(${NAMES})(?!\\p{L})\\.?${YEAR}`, // 12.–14. Januar 2027
  '(?<!\\d)(\\d{1,2})\\.\\s?(\\d{1,2})\\.\\s?(20\\d\\d)', // 12.1.2027
].join('|'), 'giu');

// Many event pages show a date as a small tile, with the month and the day each on a line of its own. On one line it is a date.
const TILE = new RegExp(`^[^\\S\\n]*(?:(${NAMES})\\.?\\s*\\n\\s*(\\d{1,2})|(\\d{1,2})\\.?\\s*\\n\\s*(${NAMES})\\.?)[^\\S\\n]*$`, 'gimu');
export const joinTiles = (text) => text.replace(TILE, (_, m1, d1, d2, m2) => `${m1 || m2} ${d1 || d2}`);

const iso = (y, m, d) => { const t = new Date(Date.UTC(y, m - 1, d)); return m >= 1 && m <= 12 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : ''; };

// The weekday may stand on the line above the date, as in a tile.
const WEEKDAY = /(?:^|\P{L})(sun|mon|tue|wed|thu|fri|sat)(?:day|sday|nesday|rsday|urday)?,?\s+$/iu;
const WEEK = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
// Days that are about something else than an event.
const NO_EVENT = /(updated|verified|early bird|deadline|closes|closed)( ends| on|,|:)? ?$/i;

// Every day from today on that a text names: [{ day, at, end }]. A date without a year is the next one, and only within five months:
// further away it is more likely one of last year. It is a past one when its weekday does not fit, when it is marked so, or when
// the same date stands close by with a past year. years: only dates with a year count, for a page that lists past events without.
export function daysIn(text, today, { years = false } = {}) {
  const year = Number(today.slice(0, 4));
  const out = [];
  const past = []; // [{ date: "03-25", at }]
  for (const m of text.matchAll(DATES)) {
    const [, y1, m1, d1, n2, d2, y2, d3, n3, y3, d4, m4, y4] = m;
    const month = Number(m1 || m4) || MONTHS.get((n2 || n3).toLowerCase());
    const date = Number(d1 || d2 || d3 || d4);
    const said = Number(y1 || y2 || y3 || y4);
    let day = iso(said || year, month, date);
    if (!said && day && day < today) day = iso(year + 1, month, date);
    if (said && day && day < today) past.push({ date: day.slice(5), at: m.index });
    const before = text.slice(Math.max(0, m.index - 24), m.index);
    if (NO_EVENT.test(before)) continue;
    if (!said && day) {
      const weekday = before.match(WEEKDAY)?.[1].toLowerCase();
      const gone = /^\W*past\b/i.test(text.slice(m.index + m[0].length)) || (weekday && WEEK[new Date(day).getUTCDay()] !== weekday);
      if (gone) past.push({ date: day.slice(5), at: m.index });
      if (gone || years) continue;
    }
    if (!day || day < today || (!said && Date.parse(day) - Date.parse(today) > 150 * 864e5) || Number(day.slice(0, 4)) > year + 2) continue;
    out.push({ day, at: m.index, end: m.index + m[0].length, ...(!said && { bare: true }) });
  }
  return out.filter((d) => !d.bare || !past.some((p) => p.date === d.day.slice(5) && Math.abs(p.at - d.at) < 400));
}

// What goes from a source into the public log and issue: without phone numbers and email addresses, which nobody needs there.
export const quote = (text) => plain(text).replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]')
  .replace(/(?:\+|\b00)\d[\d\s().-]{6,}\d|\(?\b\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/g, '[phone]');

const AROUND = 220;
const near = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) <= 864e5;

// What a page has that the site does not: { days: the days of events that both have, open: [{ key, day, text }], ahead: every day
// from today on that it names }. A page that names none any more has lost its events, which is what lib/health.js looks for.
// read: the keys that Claude has dealt with. A day counts as known when the site has an event then whose title stands beside it.
export function readPage(src, content, { rows = [], answers = {}, today }) {
  const text = joinTiles([].concat(content.parts || content).join('\n').replace(/\[[^\]\s]{60,}\]/g, ' ').replace(/[^\S\n]+/g, ' '));
  const days = new Set();
  const open = new Map();
  let last = null;
  const named = daysIn(text, today, src);
  for (const { day, at, end } of named) {
    const piece = text.slice(Math.max(0, at - AROUND), end + AROUND);
    if (src.strict && !(SAFETY.test(piece) || NEAR_AI.test(piece) || aiProtest(piece))) continue;
    const words = new Set(tokens(piece));
    const known = rows.some((x) => {
      if (!(near(x.start, day) || near(x.end, day) || (x.applyBy && near(x.applyBy, day)) || (x.start <= day && x.end >= day && x.start !== x.end))) return false;
      const title = tokens(x.title);
      return title.length > 0 && title.filter((w) => words.has(w)).length >= Math.min(title.length, Math.max(2, title.length * 0.6));
    });
    if (known) { days.add(day); continue; }
    // The same day named twice in one place is one event.
    if (last && last.day === day && at - last.end < AROUND) { last.end = end; continue; }
    const letters = (s) => s.toLowerCase().replace(/[^\p{L}]+/gu, '');
    const key = keyOf(src.name, day, letters(text.slice(Math.max(0, at - 60), at)).slice(-25), letters(text.slice(end, end + 60)).slice(0, 25));
    last = { day, end };
    if (!answers[key]) open.set(key, { key, day, text: quote(piece) });
  }
  return { days: [...days].sort(), open: [...open.values()], ahead: [...new Set(named.map((d) => d.day))].sort() };
}
