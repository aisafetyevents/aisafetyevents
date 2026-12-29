import { eventsAnswer } from '../../lib/api.js';
import { lastRead, listPublished } from '../../lib/db.js';
import { listedEvents } from '../../lib/listed.js';
import { apiCall, count } from '../../lib/usage.js';

// The events for other sites. /developers explains it, lib/api.js has the rules. It only reads, and needs no key.
export default async function handler(req, res) {
  res.setHeader('access-control-allow-origin', '*');
  if (req.method === 'OPTIONS') {
    res.setHeader('access-control-allow-methods', 'GET, HEAD, OPTIONS');
    res.setHeader('access-control-allow-headers', '*');
    res.setHeader('access-control-max-age', '86400');
    return res.status(204).end();
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('allow', 'GET, HEAD, OPTIONS');
    return res.status(405).json({ error: 'Use GET.' });
  }
  try {
    // Without the time of the last read the list is still right.
    const [rows, read] = await Promise.all([listPublished(), lastRead().catch(() => null)]);
    const { status, body } = eventsAnswer(req.query || {}, listedEvents(rows), read);
    // When the database does not answer, the last good answer is given for up to a day.
    res.setHeader('cache-control', status === 200 ? 'public, s-maxage=300, stale-while-revalidate=600, stale-if-error=86400' : 'no-store');
    if (status === 200 && req.method === 'GET') await count(apiCall(req));
    return res.status(status).json(body);
  } catch (err) {
    console.error('api failed:', err.message);
    res.setHeader('cache-control', 'no-store');
    res.setHeader('retry-after', '300');
    return res.status(503).json({ error: 'The events could not be loaded. Try again in a few minutes.' });
  }
}
