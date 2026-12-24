import { listPublished } from '../lib/db.js';
import { listedEvents } from '../lib/listed.js';
import { bareHome, homePage } from '../lib/pages.js';

// The homepage. Vercel keeps a copy near the visitor and renews it in the background, so nobody waits for the database.
export default async function handler(req, res) {
  let body;
  try {
    body = homePage(listedEvents(await listPublished()));
    res.setHeader('cache-control', 'public, max-age=0, s-maxage=600, stale-while-revalidate=86400');
  } catch (err) {
    console.error('home failed:', err.message);
    body = bareHome();
    res.setHeader('cache-control', 'no-store');
  }
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.status(200).send(body);
}
