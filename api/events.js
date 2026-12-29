import { listPublished } from '../lib/db.js';
import { offeredPlaces } from '../lib/geo.js';
import { listedEvents } from '../lib/listed.js';
import { PLACE_NAMES } from '../lib/places.js';
import ORGS from '../orgs.js';

export default async function handler(req, res) {
  try {
    const rows = await listPublished();
    const events = listedEvents(rows).map(({ updatedAt, about, ...e }) => e);
    res.setHeader('cache-control', 'public, s-maxage=120, stale-while-revalidate=600');
    res.status(200).json({
      // org: the organization running the event; host: the chapter or name to show; endorsedBy: slugs from orgs.js
      events,
      offer: offeredPlaces(events), // regions and main cities for the location list
      placeNames: PLACE_NAMES,
      orgs: ORGS.map(({ slug, name, short, hue, color }) => ({ slug, name, short, hue, color })),
    });
  } catch (err) {
    console.error('events failed:', err.message);
    res.status(500).json({ error: 'The events could not be loaded.' });
  }
}
