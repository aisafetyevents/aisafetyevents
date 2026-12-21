import { listPublished } from '../lib/db.js';
import { endorsers, publicOrgs } from '../lib/endorse.js';

export default async function handler(req, res) {
  try {
    const rows = await listPublished();
    res.setHeader('cache-control', 'public, s-maxage=120, stale-while-revalidate=600');
    res.status(200).json({
      events: rows.map(({ status, dedupeKey, ...e }) => ({ ...e, orgs: endorsers(e) })),
      orgs: publicOrgs(),
    });
  } catch (err) {
    console.error('events failed:', err.message);
    res.status(500).json({ error: 'The events could not be loaded.' });
  }
}
