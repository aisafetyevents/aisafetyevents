import { listPublished } from '../lib/db.js';
import { listedEvents } from '../lib/listed.js';
import { answer } from '../lib/pages.js';
import alerts from '../lib/alerts-handler.js';

export const config = { maxDuration: 60 };

// /event/<id>, /in/<place>, /by/<organizer>, /action, /developers and /sitemap.xml, and every address that does not exist. vercel.json sends them here.
// Email alerts share this function: the Hobby plan allows 12, and the site already has that many.
export default async function handler(req, res) {
  const query = req.query || {};
  if (query.alerts) return alerts(req, res);
  try {
    const { status, type, body } = answer(query, query.missing || query.action || query.developers ? [] : listedEvents(await listPublished()));
    res.setHeader('content-type', type);
    res.setHeader('cache-control', 'public, s-maxage=600, stale-while-revalidate=3600');
    res.status(status).send(body);
  } catch (err) {
    console.error('page failed:', err.message);
    res.setHeader('content-type', 'text/plain; charset=utf-8');
    res.setHeader('cache-control', 'no-store');
    res.setHeader('retry-after', '300'); // tells search engines to come back, not to drop the page
    res.status(503).send('The events could not be loaded. Try again in a minute.');
  }
}
