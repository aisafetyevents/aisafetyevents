import { snapshotEvents } from '../lib/snapshot.js';
import { answer } from '../lib/pages.js';
import alerts from '../lib/alerts-handler.js';

export const config = { maxDuration: 60 };

// Fallback for a page that was not in the last build, and the email-alert routes.
export default async function handler(req, res) {
  const query = req.query || {};
  if (query.alerts) return alerts(req, res);
  try {
    const { status, type, body } = answer(query, query.missing || query.action || query.developers ? [] : snapshotEvents());
    if (query.embed) res.setHeader('content-security-policy', 'frame-ancestors *');
    res.setHeader('content-type', type);
    res.setHeader('cache-control', 'public, s-maxage=3600, stale-while-revalidate=86400');
    res.status(status).send(body);
  } catch (err) {
    console.error('page failed:', err.message);
    res.setHeader('content-type', 'text/plain; charset=utf-8');
    res.setHeader('cache-control', 'no-store');
    res.setHeader('retry-after', '300');
    res.status(503).send('The events could not be loaded. Try again in a minute.');
  }
}
