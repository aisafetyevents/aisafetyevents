import { listPublished } from '../lib/db.js';
import { displayOrg, hostOrg } from '../lib/org.js';
import { endorsers } from '../lib/endorse.js';
import ORGS from '../orgs.js';

export default async function handler(req, res) {
  try {
    const rows = await listPublished();
    res.setHeader('cache-control', 'public, s-maxage=120, stale-while-revalidate=600');
    res.status(200).json({
      // org: the organization running the event; host: the chapter or name to show; endorsedBy: slugs from orgs.js
      events: rows.map(({ status, dedupeKey, ...e }) => ({ ...e, org: hostOrg(e), host: displayOrg(e), endorsedBy: endorsers(e) })),
      orgs: ORGS.map(({ slug, name, short, hue }) => ({ slug, name, short, hue })),
    });
  } catch (err) {
    console.error('events failed:', err.message);
    res.status(500).json({ error: 'The events could not be loaded.' });
  }
}
