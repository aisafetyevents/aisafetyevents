// Collapse rows that are the same listing stored twice: a UTC date next to the local one,
// or a year-typo span that covers the real day. Weekly repeats of one URL stay separate.
import { cleanUrl, eventPage, findDuplicate, sameCity, sameCountry, tokens } from './normalize.js';

const DAY = 864e5;
const LOCAL_ZONE = /\b(?:PT|PST|PDT|ET|EST|EDT|CT|CST|CDT|MT|MST|MDT|CET|CEST|GMT|BST|WET|WEST|JST|AEST|AEDT|UK time|[A-Za-z][A-Za-z]+(?: [A-Za-z][A-Za-z]+)? time)\b/;
const MERGE_FIELDS = ['time', 'city', 'country', 'organizer', 'cost', 'duration', 'applyBy', 'type'];

const dayMs = (iso) => Date.parse(`${iso}T00:00:00Z`);

export function titleKey(title) {
  return [...new Set(tokens(title))].sort().join('-'); // sources put the same words in another order
}

export function urlKey(url) {
  const page = eventPage(url);
  if (page) return page.toLowerCase();
  const cleaned = cleanUrl(url) || String(url || '');
  return cleaned.replace(/^https:\/\/(www\.)?/i, '').replace(/\/$/, '').toLowerCase();
}

// Rows of the pages that sources.json says never to list. Only what the pipeline added, never an event someone posted.
export function skippedRows(rows, never) {
  return rows.filter((x) => x.via === 'auto' && x.id && never.includes(urlKey(x.url)));
}

export function eventEnd(e) {
  return e && e.end && e.end >= e.start ? e.end : e.start;
}

export function spanDays(e) {
  if (!e || !e.start) return 0;
  return Math.round((dayMs(eventEnd(e)) - dayMs(e.start)) / DAY);
}

export function rangesOverlap(a, b) {
  return a.start <= eventEnd(b) && b.start <= eventEnd(a);
}

export function startsWithinOneDay(a, b) {
  return Math.abs(dayMs(a.start) - dayMs(b.start)) <= DAY;
}

// Same normalized title and URL, and either a one-day timezone slip or overlapping dates.
export function sameListing(a, b) {
  if (!a || !b || !a.start || !b.start) return false;
  const key = listingKey(a);
  return Boolean(key) && key === listingKey(b) && sameTimeAndPlace(a, b);
}

// Title and URL together, or '' when one is missing: such a row is never a copy of another.
function listingKey(e) {
  const title = titleKey(e.title);
  const url = urlKey(e.url);
  return title && url ? `${title} ${url}` : '';
}

function sameTimeAndPlace(a, b) {
  // A campaign page can carry one like-named march per city. Only an event's own page overrides the place.
  if (!eventPage(a.url) && (!sameCountry(a.country, b.country) || (a.start !== b.start && !sameCity(a.city, b.city)))) return false;
  // A slipped copy shows another clock. The same local clock on the next day is the next date of a daily series.
  const clock = (e) => (isLocalTime(e.time) ? String(e.time).match(/^\d{1,2}:\d{2}/)?.[0] : '');
  if (a.start !== b.start && spanDays(a) === 0 && spanDays(b) === 0 && clock(a) && clock(a) === clock(b)) return false;
  return startsWithinOneDay(a, b) || rangesOverlap(a, b);
}

export function isUtcTime(time) {
  const t = String(time || '');
  return /\bUTC\b/.test(t) && !LOCAL_ZONE.test(t);
}

export function isLocalTime(time) {
  return LOCAL_ZONE.test(String(time || ''));
}

function filled(e) {
  return MERGE_FIELDS.filter((k) => e[k]).length + (e.url ? 1 : 0);
}

function addedAtMs(e) {
  const t = Date.parse(e && e.addedAt || '');
  return Number.isFinite(t) ? t : 0;
}

// Prefer a normal short span, then a local clock, then fuller metadata, then the newer row.
export function rank(e) {
  const span = spanDays(e);
  const duration = span >= 32 ? 0 : span >= 14 ? 1 : 2;
  const zone = isLocalTime(e.time) ? 2 : isUtcTime(e.time) ? 0 : 1;
  return [duration, zone, filled(e), addedAtMs(e)];
}

export function better(a, b) {
  const ra = rank(a);
  const rb = rank(b);
  for (let i = 0; i < ra.length; i++) {
    if (ra[i] !== rb[i]) return ra[i] > rb[i] ? a : b;
  }
  return a;
}

export function mergeCopy(keep, drop) {
  const out = { ...keep };
  for (const k of MERGE_FIELDS) {
    if (!out[k] && drop[k]) out[k] = drop[k];
  }
  if (isUtcTime(out.time) && isLocalTime(drop.time)) out.time = drop.time;
  if (Array.isArray(keep.endorsedBy) || Array.isArray(drop.endorsedBy)) {
    out.endorsedBy = [...new Set([...(keep.endorsedBy || []), ...(drop.endorsedBy || [])])];
  }
  return out;
}

export function findShiftedDuplicate(e, existing) {
  return (existing || []).find((x) => sameListing(e, x)) || null;
}

// A post waiting for review is not on the calendar. The next read must still be able to publish the same event.
export const heldPost = (row) => Boolean(row && row.status === 'pending' && row.via === 'post');

// The row on the site for this event, or null. own: the rows with the event's own page. One page is one event, so a single
// such row comes before one that only has a like title on that day: a feed without a time zone can be a day off.
export function rowFor(e, existing, own = [], idUrl = '') {
  return (own.length === 1 && own[0]) || findDuplicate(e, existing, idUrl) || findShiftedDuplicate(e, existing);
}

function byStartTitle(a, b) {
  return String(a.start || '').localeCompare(String(b.start || '')) || String(a.title || '').localeCompare(String(b.title || ''));
}

// Returns { events, dropped }. `events` keeps one merged row per listing; `dropped` are the extras.
export function collapseDuplicates(rows) {
  const list = (rows || []).filter(Boolean);
  const parent = list.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const union = (i, j) => {
    const a = find(i);
    const b = find(j);
    if (a !== b) parent[a] = b;
  };
  // Every visit runs this, so only rows with one title and URL are compared, and each key is worked out once.
  const alike = new Map();
  list.forEach((e, i) => {
    const key = e.start && listingKey(e);
    if (!key) return;
    const before = alike.get(key) || [];
    for (const j of before) if (sameTimeAndPlace(list[j], e)) union(j, i);
    alike.set(key, [...before, i]);
  });
  const groups = new Map();
  for (let i = 0; i < list.length; i++) {
    const root = find(i);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(list[i]);
  }
  const events = [];
  const dropped = [];
  for (const group of groups.values()) {
    let winner = group[0];
    for (const row of group.slice(1)) winner = better(winner, row);
    let merged = { ...winner };
    for (const row of group) {
      if (row === winner) continue;
      merged = mergeCopy(merged, row);
      dropped.push(row);
    }
    events.push(merged);
  }
  events.sort(byStartTitle);
  return { events, dropped };
}
