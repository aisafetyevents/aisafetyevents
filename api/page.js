import { listPublished } from '../lib/db.js';
import { listedEvents } from '../lib/listed.js';
import { answer } from '../lib/pages.js';

// /event/<id>, /in/<place>, /by/<organizer>, /action, /developers and /sitemap.xml, and every address that does not exist. vercel.json sends them here.
export default async function handler(req, res) {
  try {
    const query = req.query || {};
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
