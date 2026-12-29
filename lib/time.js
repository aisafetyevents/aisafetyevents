// Turns the exact start and end in a calendar feed into the local date and time of the event.
// Feeds usually give UTC, and an evening in the Americas is already the next day in UTC, so this is done in code
// and never left to the model.

// Short names for zones that keep the same time as a US zone or the UK. Other zones read "Berlin time".
const SAME_AS = {
  'America/Los_Angeles': ['PT', 'America/Los_Angeles'], 'America/Vancouver': ['PT', 'America/Los_Angeles'],
  'America/Denver': ['MT', 'America/Denver'], 'America/Edmonton': ['MT', 'America/Denver'],
  'America/Chicago': ['CT', 'America/Chicago'], 'America/Winnipeg': ['CT', 'America/Chicago'],
  'America/New_York': ['ET', 'America/New_York'], 'America/Toronto': ['ET', 'America/New_York'],
  'America/Detroit': ['ET', 'America/New_York'], 'Europe/London': ['UK time', 'Europe/London'],
};

export function validZone(tz) {
  if (typeof tz !== 'string' || !/^(UTC|[A-Za-z]+(\/[A-Za-z0-9_+-]+)+)$/.test(tz)) return '';
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return tz;
  } catch {
    return '';
  }
}

export const isUtc = (tz) => /^(Etc\/)?(UTC|GMT|UCT|Zulu)$/i.test(tz || '');

// The wall clock in a zone at one moment: { day: 'YYYY-MM-DD', clock: 'HH:MM' }.
export function wallClock(ms, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, clock: `${p.hour}:${p.minute}` };
}

// The moment a wall clock in a zone shows this date and time. Two passes settle the days the clocks change.
export function momentOf(day, clock, tz) {
  const wall = Date.parse(`${day}T${clock}:00Z`);
  let ms = wall;
  for (let i = 0; i < 2; i++) {
    const w = wallClock(ms, tz);
    ms += wall - Date.parse(`${w.day}T${w.clock}:00Z`);
  }
  return ms;
}

export function zoneLabel(tz, ms) {
  if (isUtc(tz)) return 'UTC';
  const fixed = tz.match(/^Etc\/GMT([+-])(\d+)$/);
  if (fixed) return `UTC${fixed[1] === '+' ? '-' : '+'}${fixed[2]}`; // these names have the sign the other way around
  // British Columbia stopped changing its clocks in 2026, so in winter it is an hour ahead of "PT".
  const [label, like] = SAME_AS[tz] || [];
  if (label && wallClock(ms, tz).clock === wallClock(ms, like).clock) return label;
  const short = new Intl.DateTimeFormat('en-GB', { timeZone: tz, timeZoneName: 'short' })
    .formatToParts(new Date(ms)).find((x) => x.type === 'timeZoneName').value;
  if (/^CES?T$/.test(short)) return short;
  return tz.split('/').pop().replace(/_/g, ' ') + ' time';
}

// The zone a short label on a row stands for, or '' when the label is not one of ours.
const LABEL_ZONES = { UTC: 'UTC', CET: 'Europe/Berlin', CEST: 'Europe/Berlin', ...Object.fromEntries(Object.values(SAME_AS)) };

// True when a row's time ("16:00–18:00 PT") is another moment than the same clock in this zone. In winter "PT" is an hour
// behind Vancouver, so the row looks right and is still saved to calendars an hour late.
export function otherMoment(day, time, tz) {
  const [, clock, label] = String(time || '').match(/^(\d\d:\d\d)(?:\s*[–-]\s*\d\d:\d\d)?\s+([^,]+?)\s*(?:,|$)/) || [];
  const zone = LABEL_ZONES[label];
  return Boolean(zone && validZone(tz)) && momentOf(day, clock, zone) !== momentOf(day, clock, tz);
}

// True when a row's time ("09:00–12:30 ET", in its own zone) is another moment than the exact start in a feed, given in UTC.
// This needs no guess about where the event is. A row without a clock or a zone we know tells nothing.
export function startMoved(day, time, utcDay, utcClock) {
  const [, clock, label] = String(time || '').match(/^(\d\d:\d\d)(?:\s*[–-]\s*\d\d:\d\d)?\s+([^,]+?)\s*(?:,|$)/) || [];
  const zone = LABEL_ZONES[label];
  return Boolean(zone && utcDay && utcClock) && momentOf(day, clock, zone) !== momentOf(utcDay, utcClock, 'UTC');
}

// One DTSTART or DTEND. Gives { day } for an all-day value, { ms, tz } for an exact moment
// (tz only when the feed names a real one), { day, clock } for a time without any zone, or null.
export function parseIcsTime(value, params = '') {
  const m = String(value || '').match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})\d{0,2}(Z?))?$/);
  if (!m) return null;
  const day = `${m[1]}-${m[2]}-${m[3]}`;
  if (Number.isNaN(Date.parse(day))) return null;
  if (!m[4]) return { day };
  const clock = `${m[4]}:${m[5]}`;
  if (m[6]) return { ms: Date.parse(`${day}T${clock}:00Z`), tz: '' };
  const tz = validZone((String(params).match(/TZID="?([^";:]+)/) || [])[1]);
  if (!tz) return { day, clock };
  return { ms: momentOf(day, clock, tz), tz: isUtc(tz) ? '' : tz };
}

const HOUR = 36e5;

// { start, end, time } as people at the event would write them.
export function localTimes(startMs, endMs, tz) {
  const a = wallClock(startMs, tz);
  const hasEnd = Number.isFinite(endMs) && endMs > startMs;
  const b = hasEnd ? wallClock(endMs, tz) : a;
  const last = hasEnd ? wallClock(endMs - 1, tz).day : a.day; // an end at midnight sharp is the end of the day before
  const night = hasEnd && endMs - startMs <= 12 * HOUR; // running past midnight does not make it two days
  const time = (hasEnd && endMs - startMs < 24 * HOUR ? `${a.clock}–${b.clock}` : a.clock) + ' ' + zoneLabel(tz, startMs);
  return { start: a.day, end: night ? a.day : last, time };
}
