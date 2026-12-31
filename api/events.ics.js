import { snapshotCalendar, snapshotEvents } from '../lib/snapshot.js';
import { buildCalendar, buildEvent, calendarHeaders, calendarName, escapeText, eventPasses, parseFilters } from '../lib/calendar.js';
import { count, feedRead } from '../lib/usage.js';
import ORGS from '../orgs.js';

const PRODID = '-//aisafetyevents.com//AI Safety Events//EN';

function fromParts(events, filters, parts) {
  const chosen = events.filter((e) => e && parts[e.id] && eventPasses(e, filters));
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${PRODID}`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(calendarName(filters, ORGS))}`,
    'REFRESH-INTERVAL;VALUE=DURATION:PT6H',
    'X-PUBLISHED-TTL:PT6H',
  ];
  for (const e of chosen) lines.push(parts[e.id]);
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('allow', 'GET, HEAD');
    return res.status(405).json({ error: 'Use GET.' });
  }
  try {
    const events = snapshotEvents();
    const id = req.query?.event;
    const one = id && events.find((e) => e.id === String(id));
    if (id && !one) return res.status(404).json({ error: 'This event is not on the calendar.' });
    const filters = parseFilters(req.query || {}, events, ORGS);
    const site = process.env.SITE_URL || 'https://aisafetyevents.com';
    const cached = snapshotCalendar();
    const body = one
      ? (cached?.one?.[one.id] || buildEvent(one, { site }))
      : (cached?.parts ? fromParts(events, filters, cached.parts) : buildCalendar(events, filters, { site, orgs: ORGS }));
    for (const [k, v] of Object.entries(calendarHeaders(one ? 'event.ics' : undefined))) res.setHeader(k, v);
    res.setHeader('cache-control', 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400');
    if (req.method === 'HEAD') return res.status(200).end();
    await count(feedRead(req));
    return res.status(200).send(body);
  } catch (err) {
    console.error('calendar failed:', err.message);
    res.status(500).json({ error: 'The calendar could not be loaded.' });
  }
}
