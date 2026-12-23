import { listPublished } from '../lib/db.js';
import { listedEvents } from '../lib/listed.js';
import { buildCalendar, calendarHeaders, parseFilters } from '../lib/calendar.js';
import ORGS from '../orgs.js';

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('allow', 'GET, HEAD');
    return res.status(405).json({ error: 'Use GET.' });
  }
  try {
    const events = listedEvents(await listPublished());
    const filters = parseFilters(req.query || {}, events, ORGS);
    const site = process.env.SITE_URL || 'https://aisafetyevents.com';
    const body = buildCalendar(events, filters, { site, orgs: ORGS });
    for (const [k, v] of Object.entries(calendarHeaders())) res.setHeader(k, v);
    if (req.method === 'HEAD') return res.status(200).end();
    return res.status(200).send(body);
  } catch (err) {
    console.error('calendar failed:', err.message);
    res.status(500).json({ error: 'The calendar could not be loaded.' });
  }
}
