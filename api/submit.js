import { normalize, findDuplicate, freeId } from '../lib/normalize.js';
import { postedPlace } from '../lib/geo.js';
import { findShiftedDuplicate } from '../lib/dedupe.js';
import { insertEvent, listFrom, recentFromIp } from '../lib/db.js';
import { screen } from '../lib/llm.js';
import { hashIp, sendMail, reviewMail } from '../lib/mail.js';

export const config = { maxDuration: 60 };

// Public: anyone can submit. Clearly on-topic events publish at once; anything else is held and emailed to the owner.
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST.' });
  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = null; }
  }
  if (!body || typeof body !== 'object') return res.status(400).json({ error: 'Send the event as JSON.' });
  if (body.website) return res.status(200).json({ status: 'pending' }); // honeypot: bots fill this hidden field

  const e = normalize(body, { via: 'post', source: 'Posted on the site' });
  if (!e) return res.status(400).json({ error: 'Add a name, a start date and a link starting with https://' });
  const today = new Date().toISOString().slice(0, 10);
  if (e.end < today) return res.status(400).json({ error: 'That date has already passed.' });

  // A place that the site cannot find would put the event under no city, or the wrong one.
  if (e.city || e.country) {
    const place = postedPlace(e.city, e.country);
    if (!place) return res.status(400).json({ error: 'Choose the nearest city from the list.' });
    Object.assign(e, place);
  } else if (!e.online) return res.status(400).json({ error: 'Choose the nearest city, or say that people can join online.' });

  try {
    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
    const ipHash = hashIp(ip);
    if ((await recentFromIp(ipHash)) >= 5) return res.status(429).json({ error: 'Too many posts from this connection. Try again in an hour.' });

    const existing = await listFrom(e.start);
    if (findDuplicate(e, existing) || findShiftedDuplicate(e, existing)) return res.status(409).json({ error: 'That event is already on the calendar.' });
    e.id = freeId(e, existing); // the same title on the same day in another city is another event

    // If screening is unavailable, hold the post rather than publish it unchecked.
    let verdict = { keep: false, confidence: 0, reason: 'Automatic screening was unavailable' };
    try { verdict = await screen(e); } catch (err) { console.error('screen failed:', err.message); }
    const publish = verdict.keep && verdict.confidence >= 0.7;

    const inserted = await insertEvent(e, publish ? 'published' : 'pending', ipHash);
    if (!inserted) return res.status(409).json({ error: 'That event is already on the calendar.' });

    if (!publish) {
      try { await sendMail(reviewMail(e, verdict.reason)); } catch (err) { console.error('review email failed:', err.message); }
    }
    return res.status(200).json({ status: publish ? 'published' : 'pending' });
  } catch (err) {
    console.error('submit failed:', err.message);
    return res.status(500).json({ error: 'The event could not be saved. Try again in a minute.' });
  }
}
