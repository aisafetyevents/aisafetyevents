// Works out the dates of a repeating event (RFC 5545): RRULE and RDATE give them, EXDATE takes some away, and an entry
// with a RECURRENCE-ID replaces one of them, or that one and all later ones (RANGE=THISANDFUTURE).
// ical.js steps through the rule on the wall clock of the event's own zone. Here that clock becomes an exact moment,
// so 18:00 stays 18:00 when the clocks change.
// A time is what parseIcsTime gives: { day }, { day, clock } or { ms, tz }.
import ICAL from 'ical.js';
import { momentOf, wallClock } from './time.js';

export const HORIZON_DAYS = 90; // how far ahead a series is listed
const NEXT_DAYS = 400; // a rare one, such as a yearly meeting, still shows its next date
const MAX_STEPS = 20000; // a daily series since 1972

const addDays = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);

const wall = (t, tz) => (t.ms == null ? { day: t.day, clock: t.clock || '' } : wallClock(t.ms, t.tz || tz || 'UTC'));
const at = (day, clock, like) => {
  if (like.ms != null) return { ms: momentOf(day, clock, like.tz || 'UTC'), tz: like.tz };
  return like.clock ? { day, clock } : { day };
};
// Two spellings of one moment, such as a RECURRENCE-ID in UTC and a start in Berlin time, have one key.
const key = (t) => (t.ms != null ? String(t.ms) : t.day + (t.clock || ''));
export const dayOf = (t, tz) => wall(t, tz).day;

// The end that is as far from this start as the event's own end is from its start.
function endFor(start, ev) {
  if (!ev.end) return ev.duration ? plus(start, ev.duration) : undefined;
  if (start.ms != null && ev.start.ms != null && ev.end.ms != null) return { ms: start.ms + ev.end.ms - ev.start.ms, tz: start.tz };
  const s = wall(ev.start);
  const e = wall(ev.end, ev.start.tz);
  const day = addDays(wall(start).day, daysBetween(s.day, e.day));
  return e.clock ? { day, clock: e.clock } : { day };
}

// DURATION instead of DTEND: "PT1H30M", "P2D".
function plus(start, text) {
  let seconds;
  try { seconds = ICAL.Duration.fromString(text).toSeconds(); } catch { return undefined; }
  if (!(seconds > 0)) return undefined;
  if (start.ms != null) return { ms: start.ms + seconds * 1000, tz: start.tz };
  if (!start.clock) return { day: addDays(start.day, Math.ceil(seconds / 86400)) };
  const end = new Date(Date.parse(`${start.day}T${start.clock}:00Z`) + seconds * 1000).toISOString();
  return { day: end.slice(0, 10), clock: end.slice(11, 16) };
}
export const endOf = (ev) => (ev.end || !ev.duration || !ev.start ? ev.end : plus(ev.start, ev.duration));

// UNTIL is compared here, not in ical.js, because it is in UTC while the rule runs on the local clock.
function splitUntil(rule) {
  const m = rule.match(/(?:^|;)UNTIL=(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?/i);
  const rest = rule.replace(/(^|;)UNTIL=[^;]*/i, '$1').replace(/;{2,}/g, ';').replace(/^;|;$/g, '');
  if (!m) return { rest, over: () => false };
  const day = `${m[1]}-${m[2]}-${m[3]}`;
  const clock = m[4] ? `${m[4]}:${m[5]}` : '';
  const ms = m[7] ? Date.parse(`${day}T${clock}:${m[6] || '00'}Z`) : null;
  return { rest, over: (t) => {
    const w = wall(t);
    if (ms != null && t.ms != null) return t.ms > ms;
    return w.day > day || (w.day === day && Boolean(clock && w.clock) && w.clock > clock);
  } };
}

function* ruleDates(ev, rule) {
  const first = wall(ev.start);
  const { rest, over } = splitUntil(rule);
  const steps = ICAL.Recur.fromString(rest).iterator(ICAL.Time.fromString(first.clock ? `${first.day}T${first.clock}:00` : first.day));
  for (let i = 0; i < MAX_STEPS; i++) {
    const t = steps.next();
    if (!t) return;
    const s = t.toString();
    const next = at(s.slice(0, 10), s.slice(11, 16), ev.start);
    if (over(next)) return;
    yield next;
  }
  throw new Error('Repeats too often to list: ' + rule);
}

// master: the entry with the rule. changes: the entries of the same UID that have a RECURRENCE-ID.
// Returns [{ ev, id, start, end, cancelled }], soonest first. ev is the entry whose text applies on that date.
// id is the moment the rule gives, which stays the same when one date is moved.
export function occurrences(master, changes = [], { from, horizon = HORIZON_DAYS }) {
  const lastDay = addDays(from, NEXT_DAYS);
  const listDay = addDays(from, horizon);
  const dates = new Map([[key(master.start), master.start]]); // the first date counts even if the rule does not name it
  const soon = (t) => { const day = dayOf(endFor(t, master) || t); return day >= from; };
  for (const rule of master.rrule || []) {
    let next = false;
    for (const t of ruleDates(master, rule)) {
      const day = dayOf(t);
      if (day > lastDay || (day > listDay && next)) break;
      dates.set(key(t), t);
      // Past the horizon only the next date is wanted, and only if there was none before it that still takes place.
      if (soon(t) && !(master.exdate || []).some((x) => matches(x, t))) next = true;
    }
  }
  for (const t of master.rdate || []) dates.set(key(t), t.ms != null || t.clock || !wall(master.start).clock ? t : at(t.day, wall(master.start).clock, master.start));

  const single = changes.filter((c) => !c.future);
  const ongoing = changes.filter((c) => c.future && c.start).sort((a, b) => dayOf(a.rid).localeCompare(dayOf(b.rid)));
  const used = new Set();
  const out = [];
  for (const t of dates.values()) {
    const change = single.find((c) => matches(c.rid, t));
    if (change) used.add(change);
    const later = ongoing.filter((c) => key(c.rid) === key(t) || dayOf(c.rid) < dayOf(t)).pop();
    if (change) {
      out.push(one(change, t, master));
    } else if ((master.exdate || []).some((x) => matches(x, t))) {
      out.push({ ev: master, id: t, start: t, end: endFor(t, master), cancelled: true });
    } else if (later) {
      const to = wall(later.start);
      const start = at(addDays(dayOf(t), daysBetween(dayOf(later.rid), to.day)), to.clock, later.start);
      out.push({ ev: later, id: t, start, end: endFor(start, later), cancelled: later.STATUS === 'CANCELLED' });
    } else {
      out.push({ ev: master, id: t, start: t, end: endFor(t, master), cancelled: master.STATUS === 'CANCELLED' });
    }
  }
  // A change to a date outside the rule, or beyond the horizon, is still a dated event in the feed.
  for (const c of single) if (!used.has(c)) out.push(one(c, c.rid, master));
  const live = new Set(out.filter((o) => !o.cancelled).map((o) => dayOf(o.start)));
  return out
    .filter((o) => o.start && dayOf(o.end || o.start, o.start.tz) >= from)
    .filter((o) => !(o.cancelled && live.has(dayOf(o.start)))) // moved within the day, not called off
    .sort((a, b) => (dayOf(a.start) + wall(a.start).clock).localeCompare(dayOf(b.start) + wall(b.start).clock));
}

const one = (change, id, master) => ({ ev: change, id, start: change.start || id, end: change.start ? endOf(change) : endFor(id, master), cancelled: change.STATUS === 'CANCELLED' });

// An EXDATE or RECURRENCE-ID that gives only a day stands for whatever the series has on that day.
function matches(x, t) {
  if (x.day && !x.clock) return x.day === dayOf(t);
  return key(x) === key(t) || (x.ms != null && t.clock != null && t.ms == null && wall(x).day === t.day && wall(x).clock === t.clock);
}
