import { listPublished } from '../lib/db.js';
import { listedEvents } from '../lib/listed.js';
import { bareHome, homePage } from '../lib/pages.js';

// The homepage. Vercel keeps a copy near the visitor and renews it in the background, so nobody waits for the database.
export default async function handler(req, res) {
  let body;
  // For search engines, every view of the calendar is the homepage. As a tag in the page, phones would share this address
  // instead of the view on the screen.
  res.setHeader('link', '<https://aisafetyevents.com/>; rel="canonical"');
  try {
    body = homePage(listedEvents(await listPublished()), Date.now(), req.query);
    res.setHeader('cache-control', 'public, max-age=0, s-maxage=600, stale-while-revalidate=86400');
  } catch (err) {
    console.error('home failed:', err.message);
    body = bareHome();
    res.setHeader('cache-control', 'no-store');
  }
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.status(200).send(body);
}
