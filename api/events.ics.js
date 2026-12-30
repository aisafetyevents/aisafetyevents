import { snapshotEvents } from '../lib/snapshot.js';
import { buildCalendar, buildEvent, calendarHeaders, parseFilters } from '../lib/calendar.js';
import { count, feedRead } from '../lib/usage.js';
import ORGS from '../orgs.js';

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
    const body = one ? buildEvent(one, { site }) : buildCalendar(events, filters, { site, orgs: ORGS });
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
