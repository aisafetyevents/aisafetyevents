import { countFeedback } from '../lib/db.js';
import { hashIp, sendMail, feedbackMail } from '../lib/mail.js';

export const config = { maxDuration: 30 };

const LIMIT = 4000;

// Public: a visitor says what would make the site better. The message goes to the owner by email and is not stored.
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST.' });
  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = null; }
  }
  if (!body || typeof body !== 'object') return res.status(400).json({ error: 'Send the message as JSON.' });
  if (body.website) return res.status(200).json({ status: 'sent' }); // honeypot: bots fill this hidden field

  const message = typeof body.message === 'string' ? body.message.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim() : '';
  if (!message) return res.status(400).json({ error: 'Write a message first.' });
  if (message.length > LIMIT) return res.status(400).json({ error: `Shorten the message to ${LIMIT} characters.` });
  // One plain address, because it becomes the reply address of the email.
  if (email && (email.length > 200 || !/^[^\s@<>,;:"()[\]\\]+@[^\s@<>,;:"()[\]\\]+\.[^\s@<>,;:"()[\]\\]+$/.test(email))) {
    return res.status(400).json({ error: 'Check your email address, or leave it empty.' });
  }

  try {
    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
    if (!(await countFeedback(hashIp(ip)))) return res.status(429).json({ error: 'Too many messages for now. Try again later.' });
    await sendMail(feedbackMail(message, email));
    return res.status(200).json({ status: 'sent' });
  } catch (err) {
    // Nothing is stored, so a message that was not emailed must not look sent.
    console.error('feedback failed:', err.message);
    return res.status(500).json({ error: 'The message could not be sent. Try again in a minute.' });
  }
}
