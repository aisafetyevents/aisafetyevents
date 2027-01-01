import { bareHome, homePage } from '../lib/pages.js';
import { snapshotEvents } from '../lib/snapshot.js';

// Fallback if a request still reaches this function. The live homepage is public/index.html.
export default async function handler(req, res) {
  let body;
  res.setHeader('link', '<https://aisafetyevents.com/>; rel="canonical"');
  try {
    body = homePage(snapshotEvents(), Date.now(), req.query);
    res.setHeader('cache-control', 'public, max-age=0, s-maxage=600, stale-while-revalidate=86400');
  } catch (err) {
    console.error('home failed:', err.message);
    body = bareHome();
    res.setHeader('cache-control', 'no-store');
  }
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.status(200).send(body);
}
