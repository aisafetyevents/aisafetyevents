import { getEvent, setStatus } from '../lib/db.js';
import { verify, esc } from '../lib/mail.js';

const page = (title, inner) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title>
<style>body{margin:0;font:17px/1.5 -apple-system,"Segoe UI",sans-serif;color:#0b0b0c;background:#fff}
main{max-width:520px;margin:0 auto;padding:48px 20px}h1{font-size:28px;letter-spacing:-.03em;margin:0 0 12px}
p{color:#6e6e73;margin:0 0 20px}button,a.b{font:600 16px/1 inherit;border:0;border-radius:999px;padding:14px 20px;background:#0b0b0c;color:#fff;cursor:pointer;text-decoration:none;display:inline-block}</style>
</head><body><main>${inner}</main></body></html>`;

// The emailed link opens a confirm page (GET); only the button press (POST) changes anything,
// so mail scanners that pre-open links cannot approve or reject by accident.
export default async function handler(req, res) {
  const src = req.method === 'POST' ? req.body || {} : req.query || {};
  const id = String(src.id || '');
  const action = String(src.action || '');
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  try {
    if (!['approve', 'reject'].includes(action) || !verify(id, action, src.sig)) {
      return res.status(403).send(page('Link not valid', '<h1>This link is not valid</h1><p>Open the newest review email and try again.</p>'));
    }
    const e = await getEvent(id);
    if (!e) return res.status(404).send(page('Not found', '<h1>That submission no longer exists</h1>'));
    const verb = action === 'approve' ? 'Approve' : 'Reject';

    if (req.method !== 'POST') {
      return res.status(200).send(page(verb + ' event', `<h1>${verb} this event?</h1>
<p><b style="color:#0b0b0c">${esc(e.title)}</b><br>${esc(e.start)} · ${esc([e.city, e.country].filter(Boolean).join(', ') || 'Online')}${e.address ? `<br>${esc(e.address)}` : ''}<br>${esc(e.url)}</p>
<p>It is currently ${esc(e.status)}.</p>
<form method="post" action="/api/review"><input type="hidden" name="id" value="${esc(id)}"><input type="hidden" name="action" value="${esc(action)}">
<input type="hidden" name="sig" value="${esc(src.sig)}"><button type="submit">${verb}</button></form>`));
    }
    await setStatus(id, action === 'approve' ? 'published' : 'rejected');
    return res.status(200).send(page('Done', `<h1>${action === 'approve' ? 'Approved. It is on the calendar.' : 'Rejected. It will not appear.'}</h1>
<p>${esc(e.title)}</p><a class="b" href="/">Open the calendar</a>`));
  } catch (err) {
    console.error('review failed:', err.message);
    return res.status(500).send(page('Error', '<h1>Something went wrong</h1><p>Try the link again in a minute.</p>'));
  }
}
