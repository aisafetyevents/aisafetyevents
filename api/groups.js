import { groupsAnswer } from '../lib/groups.js';
import { snapshotEvents } from '../lib/snapshot.js';

export default async function handler(req, res) {
  try {
    const { status, body } = groupsAnswer(req.query || {}, snapshotEvents());
    res.setHeader('cache-control', 'public, s-maxage=3600, stale-while-revalidate=86400');
    res.setHeader('access-control-allow-origin', '*');
    res.status(status).json(body);
  } catch (err) {
    console.error('groups failed:', err.message);
    res.status(500).json({ error: 'The groups could not be loaded.' });
  }
}
