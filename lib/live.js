// What has to hold for the answer of /api/v1/events, for the check of the live site (scripts/check-live.mjs).
import { TYPES } from './type.js';

export function eventProblems(events) {
  if (!Array.isArray(events) || events.length < 50) return [`only ${events?.length ?? 'no list of'} events`];
  const day = /^\d{4}-\d\d-\d\d$/;
  const wrong = {
    'have no title, id or link': (e) => !e.id || !e.title || !/^https:\/\//.test(e.url),
    'have no usable dates': (e) => !day.test(e.startDate) || !day.test(e.endDate) || e.endDate < e.startDate,
    'have an unknown type': (e) => !TYPES.includes(e.type),
    'start on another day than their exact time': (e) => e.startsAt && Math.abs(Date.parse(e.startsAt) - Date.parse(e.startDate)) > 38 * 36e5,
    'end before they start': (e) => e.endsAt && e.endsAt <= e.startsAt,
  };
  const out = Object.entries(wrong).map(([what, is]) => [events.filter(is), what]).filter(([list]) => list.length)
    .map(([list, what]) => `${list.length} events ${what}, such as ${list[0].id}`);
  const ids = new Set(events.map((e) => e.id));
  if (ids.size < events.length) out.push(`${events.length - ids.size} ids are there twice`);
  return out;
}

// A read starts about every half hour. GitHub can hold one back for hours, but after 8 hours without one something is broken.
export function freshProblems(readAt, now = Date.now()) {
  const hours = (now - Date.parse(readAt)) / 36e5;
  return hours <= 8 ? [] : [Number.isFinite(hours) ? `the sources were last read ${Math.round(hours)} hours ago` : 'it does not say when the sources were last read'];
}
