// City names for the "near a city" box: /api/cities?q=berl gives { cities: [{ name, lat, lon }] }.
import { suggest } from '../lib/geo.js';

export default function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('allow', 'GET, HEAD');
    return res.status(405).json({ error: 'Use GET.' });
  }
  res.setHeader('cache-control', 'public, max-age=86400, s-maxage=604800');
  return res.status(200).json({ cities: suggest(String((req.query && req.query.q) || '').slice(0, 60)) });
}
