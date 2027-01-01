import { offeredPlaces } from '../lib/geo.js';
import { PLACE_NAMES } from '../lib/places.js';
import { knownMarches } from '../lib/marches.js';
import { eventsPayload, snapshotEvents } from '../lib/snapshot.js';
import ORGS from '../orgs.js';

export default async function handler(req, res) {
  try {
    const events = snapshotEvents();
    res.setHeader('cache-control', 'public, s-maxage=3600, stale-while-revalidate=86400');
    res.status(200).json({
      events: eventsPayload(events),
      offer: offeredPlaces(events),
      placeNames: PLACE_NAMES,
      orgs: ORGS.map(({ slug, name, short }) => ({ slug, name, short })),
      knownMarches: knownMarches(),
    });
  } catch (err) {
    console.error('events failed:', err.message);
    res.status(500).json({ error: 'The events could not be loaded.' });
  }
}
