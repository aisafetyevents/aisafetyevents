import { listPublished } from '../lib/db.js';
import { listedEvents } from '../lib/listed.js';

// { "<id>": "<description>" } for the homepage, which asks for it once the events are on the screen. In /api/events the
// texts would keep a phone waiting for the first event.
export default async function handler(req, res) {
  try {
    const events = listedEvents(await listPublished());
    res.setHeader('cache-control', 'public, s-maxage=300, stale-while-revalidate=600, stale-if-error=86400');
    res.status(200).json(Object.fromEntries(events.filter((e) => e.about).map((e) => [e.id, e.about])));
  } catch (err) {
    console.error('about failed:', err.message);
    res.setHeader('cache-control', 'no-store');
    res.status(500).json({ error: 'The descriptions could not be loaded.' });
  }
}
