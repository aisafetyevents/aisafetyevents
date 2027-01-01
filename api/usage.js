import { claimReport, readUsage, reportHtml, summary, unclaimReport } from '../lib/usage.js';
import { isProduction } from '../lib/host.js';
import { sendMail, sign, siteUrl, verify } from '../lib/mail.js';

// With the signed link from the email: the numbers, for the owner. Without it: sends the weekly email if one is due, and shows
// nothing. vercel.json calls that on Mondays. Anyone else who does can only make the one email of the week come earlier.
export default async function handler(req, res) {
  res.setHeader('cache-control', 'no-store');
  res.setHeader('x-robots-tag', 'noindex');
  res.setHeader('referrer-policy', 'no-referrer');
  if (req.method !== 'GET') return res.status(405).json({ error: 'Use GET.' });
  try {
    const sig = req.query?.sig;
    if (sig) {
      if (!verify('usage', 'read', sig)) return res.status(403).json({ error: 'This link is not valid. Use the one in the newest email.' });
      res.setHeader('content-type', 'text/html; charset=utf-8');
      return res.status(200).send(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Use of the site</title></head>
<body style="margin:0;background:#fff"><main style="max-width:520px;margin:0 auto;padding:24px 16px 48px">${reportHtml(summary(await readUsage()))}</main></body></html>`);
    }
    if (!isProduction()) return res.status(204).end();
    if (await claimReport()) {
      try {
        const s = summary(await readUsage());
        await sendMail({
          subject: `aisafetyevents.com: ${s.visits.now} ${s.visits.now === 1 ? 'visit' : 'visits'} in the last 7 days`,
          html: `${reportHtml(s)}<p style="font:16px/1.5 -apple-system,Segoe UI,Roboto,sans-serif"><a href="${siteUrl()}/api/usage?sig=${sign('usage', 'read')}">See the numbers now</a>. This link is only for you.</p>`,
        });
      } catch (err) {
        await unclaimReport(); // so that the next call tries again
        throw err;
      }
    }
    return res.status(204).end();
  } catch (err) {
    console.error('usage failed:', err.message);
    return res.status(500).json({ error: 'The numbers could not be loaded.' });
  }
}
