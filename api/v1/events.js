import { eventsAnswer } from '../../lib/api.js';
import { snapshotEvents, snapshotRead } from '../../lib/snapshot.js';
import { apiCall, count } from '../../lib/usage.js';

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
    const { status, body } = eventsAnswer(req.query || {}, snapshotEvents(), snapshotRead());
    res.setHeader('cache-control', status === 200 ? 'public, s-maxage=3600, stale-while-revalidate=86400, stale-if-error=86400' : 'no-store');
    if (status === 200 && req.method === 'GET') await count(apiCall(req));
    return res.status(status).json(body);
  } catch (err) {
    console.error('api failed:', err.message);
    res.setHeader('cache-control', 'no-store');
    res.setHeader('retry-after', '300');
    return res.status(503).json({ error: 'The events could not be loaded. Try again in a few minutes.' });
  }
}
