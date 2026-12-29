// Places for the search box of the location sheet: /api/cities?q=ger gives { countries: ["Germany"], areas: [], states: [], cities: [{ name, lat, lon }] }.
// /api/cities?near=43.7,-79.4 gives { city: { name, lat, lon } } for "Use my location", or null. The page rounds the position to about
// 10 km before it sends it, uses that point as the centre of the nearby search, and stores only the rounded point and the city name.
import { cityNear, searchPlaces } from '../lib/geo.js';

export default function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('allow', 'GET, HEAD');
    return res.status(405).json({ error: 'Use GET.' });
  }
  res.setHeader('cache-control', 'public, max-age=86400, s-maxage=604800');
  const near = req.query && req.query.near;
  if (near !== undefined) {
    const m = String(near).match(/^(-?\d{1,2}(?:\.\d)?),(-?\d{1,3}(?:\.\d)?)$/);
    if (!m || Math.abs(m[1]) > 90 || Math.abs(m[2]) > 180) return res.status(400).json({ error: 'Use near=43.7,-79.4.' });
    return res.status(200).json({ city: cityNear([Number(m[1]), Number(m[2])]) });
  }
  const q = String((req.query && req.query.q) || '').slice(0, 60);
  return res.status(200).json(searchPlaces(q));
}
