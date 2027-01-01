// The dates of an event that repeats, such as a weekly call.
import { isOnlineOnly } from './calendar.js';

const LETTERS = { ø: 'o', æ: 'ae', œ: 'oe', ß: 'ss', ł: 'l', đ: 'd', ð: 'd', þ: 'th' };
export const slug = (name) => String(name || '').toLowerCase().replace(/[øæœßłđðþ]/g, (c) => LETTERS[c])
  .normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');

// "Cancelled: Title" is how the pipeline marks a cancelled event.
export const cancelled = (e) => /^cancelled:\s*/i.test(e.title);
export const plainTitle = (e) => e.title.replace(/^cancelled:\s*/i, '');

// The same event has the same title, place and host. A chapter can be written in several ways, such as
// "PauseAI CZ" and "PauseAI CZ Brno" in Brno, or "PauseAI CZ (students)", so those additions do not count. Without a host or a city it also has to come from the same calendar:
// chapters of one organization give their online meetings the same name. An event posted through the form is never a date of one
// that was not.
const hostOf = (e) => slug(String(e.host || '').replace(/\(.*?\)|\bstudent group\b/gi, ' ').replace(e.city || '\n', ' ')) || e.host || '';
export const seriesKey = (e) => JSON.stringify([slug(plainTitle(e)) || e.title, slug(e.country), slug(e.city), isOnlineOnly(e), hostOf(e),
  e.host && e.city ? '' : e.source || '', e.via === 'post']);

// Gives each event that has several dates the number of its series, for the page (soonest in lib/home.html).
export function withSeries(events) {
  const by = new Map();
  for (const e of events) by.set(seriesKey(e), [...(by.get(seriesKey(e)) || []), e]);
  let n = 0;
  const number = new Map();
  for (const list of by.values()) if (new Set(list.map((e) => e.start)).size > 1) { n++; for (const e of list) number.set(e, n); }
  return events.map((e) => (number.has(e) ? { ...e, series: number.get(e) } : e));
}

// A list shows only the next dates of an event that repeats, so that a weekly call does not fill it (Michael, 29 December 2026).
// events: in the order of their days. A cancelled date is shown among them and does not count as one.
export const MOST = 3;
export function soonest(events, most = MOST) {
  const seen = new Map();
  return events.filter((e) => {
    const key = seriesKey(e);
    const days = seen.get(key) || new Set();
    if (days.has(e.start)) return true;
    if (days.size >= most) return false;
    if (!cancelled(e)) seen.set(key, days.add(e.start));
    return true;
  });
}
