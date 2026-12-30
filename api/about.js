import { aboutPayload, snapshotEvents } from '../lib/snapshot.js';

export default async function handler(req, res) {
  try {
    res.setHeader('cache-control', 'public, s-maxage=3600, stale-while-revalidate=86400, stale-if-error=86400');
    res.status(200).json(aboutPayload(snapshotEvents()));
  } catch (err) {
    console.error('about failed:', err.message);
    res.setHeader('cache-control', 'no-store');
    res.status(500).json({ error: 'The descriptions could not be loaded.' });
  }
}
