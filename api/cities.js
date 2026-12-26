// Places for the search box of the location sheet: /api/cities?q=ger gives { countries: ["Germany"], states: [], cities: [{ name, lat, lon }] }.
import { suggest, suggestCountries, suggestStates } from '../lib/geo.js';

export default function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('allow', 'GET, HEAD');
    return res.status(405).json({ error: 'Use GET.' });
  }
  res.setHeader('cache-control', 'public, max-age=86400, s-maxage=604800');
  const q = String((req.query && req.query.q) || '').slice(0, 60);
  return res.status(200).json({ countries: suggestCountries(q), states: suggestStates(q), cities: suggest(q) });
}
