// Shared by the site's API routes and the ingestion pipeline: one schema, one dedupe rule.
import { otherMoment, startMoved } from './time.js';
import { TYPES, typeOf } from './type.js';

export { TYPES };

export const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const str = (v, max = 200) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

export function slug(s) {
  return String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
}

const STOP = new Set(['the', 'a', 'an', 'and', 'of', 'for', 'in', 'at', 'on', 'to', 'with', 'by', 'meetup', 'meeting', 'event', 'online', '2026', '2027', '2028']);
// The whole title, unlike slug(), and an accent does not split a word: "Montréal" is "montreal".
// "Pause AI" is the group PauseAI, and "'27" is 2027.
export function tokens(title) {
  return String(title).toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/\b(pause|stop|control)[ -]ai\b/g, '$1ai')
    .replace(/['’‘](2[6-8])\b/g, ' 20$1').split(/[^a-z0-9]+/).filter((w) => w && !STOP.has(w));
}
export function dedupeKey(e) {
  return e.start + '|' + tokens(e.title).join('-');
}

export const daysApart = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5;

// https only, tracking and invite-code parameters removed.
export function cleanUrl(u, base) {
  try {
    const x = new URL(u, base);
    if (x.protocol !== 'https:') return '';
    for (const k of [...x.searchParams.keys()]) {
      if (/^(utm_.*|fbclid|gclid|ref|c|k|tk|aff)$/i.test(k)) x.searchParams.delete(k);
    }
    x.hash = '';
    if (/(^|\.)meetup\.com$/.test(x.hostname)) x.pathname = x.pathname.replace(/^\/[a-z]{2}-[a-z]{2}(?=\/)/i, ''); // the page in another language
    return x.toString().replace(/\?$/, '');
  } catch {
    return '';
  }
}

// Sites that copy events from others. Their pages are not the organizer's.
const isListing = (u) => /^https:\/\/(www\.)?(allai\.events|aiconferencefinder\.com|ethics\.ai)\//i.test(String(u || ''));

// A calendar feed is not a page people can open for one event.
export const isFeedUrl = (u) => /^https:\/\/api\.lu\.ma\/ics\/|\.ics(\?|$)|\/ical\/?(\?|$)/i.test(String(u || ''));

// The same event page under one address, or '' if the address is not one event's own page.
export function eventPage(u) {
  const google = String(u || '').match(/^https:\/\/calendar\.google\.com\/(?:calendar\/)?event\?eid=([\w-]+)/);
  if (google) return 'calendar.google.com/event/' + google[1];
  const indybay = String(u || '').match(/^https:\/\/(?:www\.)?(indybay\.org\/newsitems\/[\d/]+)\.php/);
  if (indybay) return indybay[1];
  // The words after the id change with the title. A group or a list on these sites has no id of this length after /events/.
  const forum = String(u || '').match(/^https:\/\/(?:www\.)?(lesswrong\.com|forum\.effectivealtruism\.org)\/events\/(\w{17})(?![^/?#])/);
  if (forum) return `${forum[1]}/events/${forum[2]}`;
  const m = String(u || '').match(/^https:\/\/(?:www\.)?(lu\.ma|luma\.com|partiful\.com|meetup\.com)\/([^?#]+?)\/?$/i);
  if (!m) return '';
  const host = m[1].toLowerCase() === 'lu.ma' ? 'luma.com' : m[1].toLowerCase();
  if (host === 'partiful.com' && !/^e\//.test(m[2])) return '';
  if (host === 'meetup.com' && !/^[\w-]+\/events\/\w+$/.test(m[2])) return '';
  return `${host}/${m[2]}`;
}

// A date a full year too early, such as "24 Dec 2025 to 24 Dec 2026" for a one-day event.
function fixYear(start, end, type, today) {
  if (['Course', 'Fellowship'].includes(type) || Date.parse(today) - Date.parse(start) < 300 * 864e5) return start;
  const next = Number(start.slice(0, 4)) + 1 + start.slice(4);
  return isDate(next) && next <= end ? next : start;
}

// Returns a clean event, or null if it lacks a title, a valid start date or an https link.
export function normalize(raw, { base, via = 'auto', source = '', today = new Date().toISOString().slice(0, 10) } = {}) {
  if (!raw || typeof raw !== 'object') return null;
  const title = str(raw.title, 160);
  if (!title || !isDate(raw.start)) return null;
  const type = TYPES.includes(raw.type) ? raw.type : 'Other';
  const start = isDate(raw.end) ? fixYear(raw.start, raw.end, type, today) : raw.start;
  const url = cleanUrl(str(raw.url, 500), base);
  if (!url || isFeedUrl(url)) return null;
  // An event that is only online has no place. The city or country a source gives for it is that of the group behind it.
  const online = raw.format ? raw.format !== 'in person' : raw.online === true;
  const remote = online && (raw.format === 'online' || !str(raw.city) || str(raw.city).toLowerCase() === 'online');
  const e = {
    title,
    start,
    end: isDate(raw.end) && raw.end >= start ? raw.end : start,
    duration: str(raw.duration, 40),
    city: remote || str(raw.city) === str(raw.country) && str(raw.city) !== 'Singapore' ? '' : str(raw.city, 80),
    country: remote ? '' : str(raw.country, 80),
    online,
    type,
    organizer: str(raw.organizer, 120),
    cost: str(raw.cost, 60),
    applyBy: isDate(raw.applyBy) ? raw.applyBy : '',
    url,
    time: str(raw.time, 80),
    source: str(raw.source || source, 120),
    via,
  };
  e.type = typeOf(e);
  e.id = start + '-' + (slug(title) || 'event');
  e.dedupeKey = dedupeKey(e);
  return e;
}

// The sign-up page of an event stands for the event's own page.
const ownPage = (url) => url.replace(/^https:\/\/(www\.)?|\/$/g, '').replace(/(\/[^/?#]+)\/(sign-?up|register|registration|tickets|rsvp)$/i, '$1');
const sameAddress = (a, b) => ownPage(a) === ownPage(b);

// Two pages on one site whose titles each have a word the other lacks, such as the "Research Track" and the
// "Applied Track" of one fellowship, are two events.
function siblings(e, x, t, u) {
  if (!e.url || !x.url || sameAddress(e.url, x.url)) return false;
  const host = (url) => new URL(url).hostname.replace(/^www\./, '');
  return host(e.url) === host(x.url) && [...t].some((w) => !u.has(w)) && [...u].some((w) => !t.has(w));
}

// One city written in two ways: "Montréal" and "Montreal", "London" and "London, UK", "NYC" and "New York".
// "Bay Area" covers its cities, but two of those cities are still two places.
const CITY = { nyc: 'new york', brooklyn: 'new york', manhattan: 'new york', 'new york city': 'new york', sf: 'san francisco', 'washington dc': 'washington', dc: 'washington' };
const BAY = ['san francisco', 'berkeley', 'oakland', 'palo alto', 'stanford', 'mountain view'];
function places(city) {
  const plain = String(city || '').toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/\./g, '');
  return plain.split(/[,;]|\/|&|\band\b/).map((p) => p.replace(/[^a-z0-9]+/g, ' ').trim()).filter(Boolean).map((p) => CITY[p] || p);
}
// False only when both cities are known and are different ones.
export function sameCity(a, b) {
  const x = places(a);
  const y = places(b);
  if (!x.length || !y.length) return true;
  const covers = (p, q) => p === q || (/bay area/.test(p) && BAY.includes(q));
  return x.some((p) => y.some((q) => covers(p, q) || covers(q, p)));
}

// Countries as the sources write them. They keep two events apart when a city is missing or the titles are merely alike.
const COUNTRY = { us: 'usa', 'united states': 'usa', 'united states of america': 'usa', 'united kingdom': 'uk', england: 'uk', scotland: 'uk', wales: 'uk', 'great britain': 'uk', czechia: 'czech republic', 'the netherlands': 'netherlands', turkey: 'turkiye', 'united arab emirates': 'uae' };
// An event in two countries, "USA; UK", is the same as its listing under one of them.
export function sameCountry(a, b) {
  const [x, y] = [a, b].map((c) => String(c || '').toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/\./g, '')
    .split(/[;/]/).map((p) => p.trim()).filter(Boolean).map((p) => COUNTRY[p] || p));
  return !x.length || !y.length || x.some((c) => y.includes(c));
}

// The side of the Atlantic an event's clock belongs to, or '' when the time does not say.
const side = (e) => (/\b([ECMP][SD]?T)\b/.test(e.time || '') ? 'america' : /\b(GMT|BST|UK time|CES?T|WES?T)\b/.test(e.time || '') ? 'europe' : '');

// "E", "C", "M" or "P" for a North American clock. Two events people go to on two of these clocks are in two places.
const usZone = (e) => (String(e.time || '').match(/\b([ECMP])[SD]?T\b/) || ['', ''])[1];

// Marches with one name are held in many cities on one day. When a city is missing, the country decides, and then the
// time zone. One title that names the city is one event, also when a source gives the suburb: "PauseAI Melbourne" in Hawthorn.
function samePlace(e, x) {
  const words = tokens(e.title);
  if (dedupeKey(e) === dedupeKey(x) && [...places(e.city), ...places(x.city)].some((p) => p.split(' ').every((w) => words.includes(w)))) return true;
  // A march is held in many cities on one day, a conference is not: "Copenhagen" and its suburb "Brøndby" are one place.
  if (e.type === 'Conference' && x.type === 'Conference' && e.country && x.country && sameCountry(e.country, x.country) && dedupeKey(e) === dedupeKey(x)) return true;
  if (e.city && x.city) return sameCity(e.city, x.city);
  if (!sameCountry(e.country, x.country)) return false;
  if (!e.online && !x.online && usZone(e) && usZone(x) && usZone(e) !== usZone(x)) return false;
  return Boolean(e.online || x.online || !side(e) || !side(x) || side(e) === side(x));
}

// One conference under a short and a long name, "IASEAI '27" and "IASEAI'27 Flagship Conference": the same days in the same
// city, and the long name only adds words. A workshop, track or social at a conference is an event of its own.
const GENERIC = new Set(['conference', 'summit', 'ai', 'safety', 'alignment', 'governance', 'international', 'annual', 'global']);
const PART = /^(workshops?|track|tutorials?|sessions?|symposium|socials?|dinner|reception|party|afterparty|hackathon|day|poster|keynote|panel)$/;
function sameConference(e, x, t, u) {
  if (e.type !== 'Conference' || x.type !== 'Conference' || !e.city || !x.city) return false;
  if (e.end !== x.end || !(e.end > e.start)) return false;
  const [short, long] = [t, u].map((s) => [...s].filter((w) => w !== 'conference')).sort((a, b) => a.length - b.length);
  return short.some((w) => !GENERIC.has(w)) && short.every((w) => long.includes(w))
    && !long.some((w) => PART.test(w) && !short.includes(w));
}

// One page can list several programmes that start on one day: the "Iliad Intensive" and the "Iliad Fellowship".
const PROGRAMME = /^(fellowship|intensive|bootcamp|residency|course|sprint|hackathon|workshop|conference|retreat|seminar|school)$/;
function otherProgramme(t, u) {
  const only = (a, b) => [...a].some((w) => PROGRAMME.test(w) && !b.has(w));
  return only(t, u) && only(u, t);
}

// existing: [{ start, end, title, url, city, type }]. Returns the matching entry or null.
// idUrl: a second address of the same page, if the feed gives one.
export function findDuplicate(e, existing, idUrl = '') {
  const t = new Set(tokens(e.title));
  const pages = [eventPage(e.url), eventPage(idUrl)].filter(Boolean);
  for (const x of existing) {
    if (x.start !== e.start) continue;
    if (x.url && pages.includes(eventPage(x.url))) return x;
    const u = new Set(tokens(x.title));
    const sameTitle = dedupeKey(x) === dedupeKey(e);
    const near = samePlace(e, x);
    // Not the page of one event, so it may list one event in each of several cities.
    if (x.url && sameAddress(x.url, e.url) && !otherProgramme(t, u) && (near || (sameTitle && sameCountry(e.country, x.country)))) return x;
    if (!near) continue;
    if (sameTitle || sameConference(e, x, t, u)) return x;
    let inter = 0;
    for (const w of t) if (u.has(w)) inter++;
    const jaccard = inter / (t.size + u.size - inter || 1);
    if (jaccard >= 0.6 && sameCountry(e.country, x.country) && !siblings(e, x, t, u)) return x;
  }
  return null;
}

// Two events with one title on one day need two ids. The second one gets its city added, or what else tells it apart
// when the source gives no city. An id that is taken would lose the event, because the insert then does nothing.
export function freeId(e, rows) {
  const taken = new Set(rows.map((x) => x.id));
  if (!taken.has(e.id)) return e.id;
  const page = eventPage(e.url).split('/').pop();
  const free = [e.city, e.country, page].map((part) => slug(part || '')).filter(Boolean).map((part) => `${e.id}-${part}`).find((id) => !taken.has(id));
  if (free) return free;
  let n = 2;
  while (taken.has(`${e.id}-${n}`)) n++;
  return `${e.id}-${n}`;
}

const CANCELLED = /^cancell?ed\b:?\s*/i;

export const isCancelled = (title) => CANCELLED.test(title);

// The event under its plain title, to find the row it cancels.
export function uncancelled(e) {
  const plain = { ...e, title: e.title.replace(CANCELLED, '') };
  return { ...plain, dedupeKey: dedupeKey(plain) };
}

// Rows that look like this event but are a day off, or on the same day under a very different title.
export function lookAlikes(e, existing) {
  const words = new Set(tokens(e.title));
  return existing.filter((x) => Math.abs(Date.parse(x.start) - Date.parse(e.start)) <= 864e5 && words.size > 1
    && tokens(x.title).filter((w) => words.has(w)).length >= 0.7 * Math.min(words.size, tokens(x.title).length));
}

// The hand-checked event that a source gives with the same address and a like name, but a day off. "22 or 23 February" is
// read as the 22nd in one run and the 23rd in the next. checked: the events of data/found.json as they are on the site.
// was: the date that the event had before the organizer moved it, which other lists may still have.
export function checkedTwin(e, checked) {
  const before = checked.filter((x) => x.was && x.was === e.start && sameAddress(x.url, e.url) && tokens(x.title).join() === tokens(e.title).join());
  if (before.length === 1) return before[0];
  const found = lookAlikes(e, checked).filter((x) => x.url && sameAddress(x.url, e.url) && x.start !== e.start && samePlace(e, x));
  return found.length === 1 ? found[0] : null;
}

// What to change about rows already on the site, given one event from a source.
// raw carries the exact feed times (see applyFeedTimes in pipeline/extract.mjs) or checked: true for a hand-checked event.
// pages lists the event page of every event in the source. An address that several of them share does not identify one event.
// Returns { fixes: [{ row, set }], drop: [row] }. Only pipeline rows are touched, never events people posted.
export function corrections(e, raw, existing, pages = [eventPage(e.url)]) {
  const fixes = [];
  const drop = [];
  const own = existing.filter((x) => x.via === 'auto' && x.id);
  const address = eventPage(e.url);
  const page = pages.filter((p) => p === address).length === 1 ? address : '';
  // Rows from before links were read out of the feed point to the feed or the calendar. Those match by source, day and title,
  // where one title may add words to the other ("Weekly Mass Call", "Stop The AI Race Weekly Mass Call").
  const words = new Set(tokens(e.title));
  const fromFeed = (x) => page && raw.utcDay && !pages.includes(eventPage(x.url)) && x.source === e.source && [e.start, raw.utcDay].includes(x.start) && samePlace(e, x)
    && words.size > 0 && tokens(x.title).length > 0
    && (tokens(x.title).every((w) => words.has(w)) || [...words].every((w) => tokens(x.title).includes(w)));
  const sameWords = (x) => tokens(x.title).join() === tokens(e.title).join();
  const isPage = (x) => [page, eventPage(raw.idUrl)].filter(Boolean).includes(eventPage(x.url));
  const samePage = own.filter((x) => page && (isPage(x) || fromFeed(x)))
    .sort((a, b) => (eventPage(b.url) === page) - (eventPage(a.url) === page)); // of two rows, keep the one with the short address

  // Stored from the UTC time: on the UTC date although the event is on another one, or showing another clock than the feed.
  // When the zone is only the model's reading of the place, a start in the middle of the night means it read it wrong.
  const daytime = raw.tzKnown || (e.time >= '07:00' && e.time < '23:00');
  const slipped = (x) => raw.utcDay && daytime && x.start !== e.start && x.start === raw.utcDay;
  const clockOf = (t) => (String(t || '').match(/^(\d{1,2}:\d{2})/) || ['', ''])[1].padStart(5, '0');
  const wrongClock = (x) => {
    if (!raw.utcClock || !x.time || !/^\d/.test(x.time)) return false;
    if (raw.tzKnown) return clockOf(x.time) !== clockOf(e.time) || otherMoment(e.start, x.time, raw.tz);
    // The organizer moved the start to another hour of the same day. The zone may only be read from the place, but the row's own
    // time then still shows another clock and another moment. A row whose time was checked by hand stays, and so does one from another calendar.
    if (!e.online && daytime && raw.tz !== 'UTC' && !raw.byHand && x.source === e.source && clockOf(x.time) !== clockOf(e.time) && startMoved(x.start, x.time, raw.utcDay, raw.utcClock)) return true;
    return !e.online && daytime && raw.tz !== 'UTC' && /UTC/.test(x.time) && clockOf(x.time) === raw.utcClock; // in person, shown in UTC
  };
  // Other sources use the short address of a page, so a row that has its id gets that one.
  const byId = (x) => page && raw.idUrl && eventPage(x.url) !== page && eventPage(x.url) === eventPage(raw.idUrl);
  // An event checked by hand has the right page, also for a row that got the page of a like-named event elsewhere.
  const checkedPage = (x) => raw.checked && page && eventPage(x.url) && eventPage(x.url) !== page && sameWords(x) && e.city && x.city && sameCity(e.city, x.city);
  const link = (x) => (isFeedUrl(x.url) || checkedPage(x) || byId(x) || (fromFeed(x) && eventPage(x.url) !== page) ? { url: e.url } : {});
  // Two rows for one page, a day apart. When the feed's zone is unknown, the row on the UTC date is the unconverted copy.
  // When the page was read in its own zone (raw.zoned), the row on another date than the page shows is the copy.
  // Such a copy may carry another link, so the same source and title also count, unless the page lists that title on
  // the other date too (raw.titleDays).
  const today = new Date().toISOString().slice(0, 10);
  const startOf = (x) => (x.end > x.start ? fixYear(x.start, x.end, x.type, today) : x.start);
  const dayApart = (x, y) => Math.abs(Date.parse(startOf(x)) - Date.parse(startOf(y))) === 864e5;
  const local = raw.utcDay && raw.tz === 'UTC' && samePage.find((x) => x.start !== raw.utcDay);
  // A page read in its own zone may leave out the event's link; then the title on that day finds the row.
  const right = local || samePage.find((x) => x.start === e.start) || (raw.zoned && !page && findDuplicate(e, own));
  const copy = (x) => right && x !== right && (dayApart(x, right) ? (local ? x.start === raw.utcDay : raw.zoned)
    : raw.utcDay && x.start === right.start && isPage(right) && (isPage(x) || (fromFeed(x) && sameWords(x)))); // the same page listed twice on one day
  const twins = !raw.zoned || !right ? [] : own.filter((x) => !samePage.includes(x) && x.source === e.source
    && tokens(x.title).join() === tokens(e.title).join() && dayApart(x, right) && !(raw.titleDays || []).includes(startOf(x)));
  drop.push(...twins);
  // The organizer's feed has this page once, and a row agrees with it. A row more than a day off cannot come from the time
  // zone: it is the date from before the event was moved, or from a list that still has it.
  const agrees = raw.utcDay && samePage.find((x) => isPage(x) && x.start === e.start);
  const outdated = (x) => agrees && isPage(x) && daysApart(x.start, e.start) > 1 && !(x.start <= e.end && x.end >= e.start);
  // The only row of this page, more than a day off, and nothing agrees with it: the organizer moved the event. No time zone
  // explains that, so a zone read from the place or from the organizer's home is enough here.
  const moved = (x) => raw.utcDay && samePage.length === 1 && isPage(x) && raw.tz && raw.tz !== 'UTC' && daytime
    && daysApart(x.start, e.start) > 1 && !(x.start <= e.end && x.end >= e.start);
  for (const x of samePage) {
    if (copy(x) || outdated(x)) {
      drop.push(x);
    } else if (x === right) {
      if (wrongClock(x) || (raw.checked && e.time && x.time !== e.time)) fixes.push({ row: x, set: { time: e.time } });
    } else if (slipped(x) || moved(x) || ((raw.tzKnown || raw.checked) && x.start !== e.start)) {
      if (right) drop.push(x);
      else fixes.push({ row: x, set: { start: e.start, end: e.end, ...(e.time && { time: e.time }), ...link(x) } });
    }
  }

  // The same for an event on the organizer's own website: only the old date that a person wrote down says which row it is.
  const before = raw.checked && raw.was && !right && !own.some((x) => x.start === e.start && sameWords(x)) ? own.filter((x) => x.start === raw.was && sameWords(x) && x.url && sameAddress(x.url, e.url)) : [];
  if (before.length === 1 && !fixes.length) fixes.push({ row: before[0], set: { start: e.start, end: e.end, ...(e.time && { time: e.time }) } });

  const same = right || findDuplicate(uncancelled(e), own);
  if (same && !drop.includes(same) && !fixes.some((f) => f.row === same && f.set.start)) {
    const set = link(same);
    // The organizer's calendar has the event: its page and time replace those of a listing site.
    if (raw.utcDay && page && !samePage.length && isListing(same.url) && sameWords(same)) {
      set.url = e.url;
      if (raw.tz && raw.tz !== 'UTC' && daytime && e.time && e.time !== same.time) set.time = e.time;
    }
    // The same for an event checked by hand on the organizer's own website, whose address says nothing about a page of its own.
    if (raw.checked && isListing(same.url) && !isListing(e.url) && sameWords(same) && samePlace(e, same) && same.start === e.start) set.url = e.url;
    if (CANCELLED.test(e.title) && !CANCELLED.test(same.title)) set.title = 'Cancelled: ' + same.title;
    // The organizer gave the event another name: a word of the row's title is gone from the same calendar. The name of the group or
    // the city does not count, because it was added here to make a short title clear. Neither does a title that only got longer.
    const kept = new Set([e.title, e.source, e.organizer, e.city, same.organizer, same.city].flatMap((x) => tokens(x || '')));
    if (raw.utcDay && !raw.checked && !raw.byHand && page && isPage(same) && same.source === e.source && same.start === e.start
      && ![e, same].some((x) => CANCELLED.test(x.title)) && tokens(same.title).some((w) => !kept.has(w))) set.title = e.title;
    // The organizer's calendar says that people can also join online. The other way round is not certain: a calendar leaves the
    // address out when it is only for people who register, and that looks like an online event.
    // Someone who opened the page can say it as well: a feed does not name the tickets, and one of them may be for joining online.
    const both = raw.utcDay ? raw.format === 'hybrid' : raw.checked && e.online && e.city;
    if (both && page && isPage(same) && same.online === false) set.online = true;
    // Online only, says the person who opened the page. The city on the row is then that of the group, from a feed without an address.
    if (raw.checked && e.online && !e.city && page && isPage(same) && same.online === false) Object.assign(set, { online: true, city: '', country: '' });
    // An event on the organizer's own website has no page we know by its address. The title, day and place then have to agree.
    if (raw.checked && !right && e.time && same.time !== e.time && sameWords(same)) set.time = e.time;
    // The first day already agrees, so nothing above looked at the last one. Only an end written in the file counts.
    if (raw.checked && raw.end && same.start === e.start && same.end !== e.end && sameWords(same)) set.end = e.end;
    // The organizer's calendar gives the last day too. One day there and weeks on the row is the first meeting of a course,
    // which stays; only a row that is one day too long is wrong then.
    const longer = e.end > e.start || Date.parse(same.end) - Date.parse(e.end) === 864e5;
    if (raw.feedEnd && page && isPage(same) && same.start === e.start && same.end !== e.end && longer) set.end = e.end;
    if (Object.keys(set).length) fixes.push({ row: same, set });
  }
  return { fixes, drop };
}
