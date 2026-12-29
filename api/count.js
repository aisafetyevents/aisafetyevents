import { count, pageView } from '../lib/usage.js';

// public/count.js calls this once for each page that opens. It stores numbers and never who came: lib/usage.js.
export default async function handler(req, res) {
  res.setHeader('cache-control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST.' });
  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = null; }
  }
  if (!body || typeof body !== 'object') return res.status(400).json({ error: 'Send the page as JSON.' });
  if (req.headers['sec-fetch-site'] !== 'cross-site') await count(pageView(req, body));
  return res.status(204).end();
}
