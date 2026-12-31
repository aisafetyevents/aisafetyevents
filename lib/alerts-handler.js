import { listPublished } from './db.js';
import { hashIp, sendMail, verify, esc } from './mail.js';
import {
  TYPES, blastMail, checkToken, confirmMail, deliver, dueDigest, dueNew, eventsFor, eventsMail,
  frequencyText, links, listedEvents, newId, readPrefs, token, wantsNew, wantsWeekly, welcomeMail,
} from './alerts.js';
import {
  activeSubscribers, alreadySent, blastsToday, confirmSubscriber, getSubscriber, logBlast,
  markSent, recentSignups, savePrefs, touchAlert, unsubscribe, upsertPending,
} from './alerts-db.js';
import { LOGO } from './pages.js';

export const config = { maxDuration: 60 };

const htmlType = 'text/html; charset=utf-8';

function page(title, inner) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(title)}</title>
<meta name="theme-color" content="#ffffff">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/favicon-48.png" type="image/png" sizes="48x48">
<link rel="icon" href="/icon-192.png" type="image/png" sizes="192x192">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png" sizes="180x180">
<link rel="manifest" href="/site.webmanifest">
<script>
try{var t=localStorage.getItem('aise-theme');if(t){document.documentElement.dataset.theme=t}}catch(e){}
</script>
<link rel="stylesheet" href="/page.css">
<style>
.alert-page{max-width:30rem}
.alert-page .f{margin:0 0 1.1rem}
.alert-page label{display:block;margin:0 0 .4rem;font-weight:500}
.alert-page input[type=text],.alert-page input[type=email],.alert-page select,.alert-page textarea{display:block;width:100%;min-height:2.75rem;padding:.5rem .9rem;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:inherit;font:inherit}
.alert-page textarea{min-height:8rem}
.alert-page .types{display:flex;flex-wrap:wrap;gap:.4rem .8rem}
.alert-page .go{display:inline-flex;align-items:center;min-height:2.75rem;padding:0 1.35rem;border:0;border-radius:999px;background:var(--blue);color:var(--on-blue);font:inherit;font-weight:500;cursor:pointer}
.alert-page .note{color:var(--muted)}
</style>
</head><body>
<header><a class="home" href="/">${LOGO}AI safety events</a><a class="back" href="/">See the calendar</a></header>
<main class="alert-page">${inner}</main>
<footer><p class="small"><a href="/">aisafetyevents.com</a></p></footer>
</body></html>`;
}

function readBody(req) {
  let body = req.body;
  if (typeof body === 'string') {
    if (body.includes('=') && !body.trim().startsWith('{')) {
      body = Object.fromEntries(new URLSearchParams(body));
    } else {
      try { body = JSON.parse(body); } catch { body = {}; }
    }
  }
  return body && typeof body === 'object' ? body : {};
}

function queryOf(req) {
  return { ...(req.query || {}), ...readBody(req) };
}

function sendHtml(res, status, title, inner) {
  res.setHeader('content-type', htmlType);
  res.setHeader('cache-control', 'no-store');
  res.setHeader('x-robots-tag', 'noindex');
  return res.status(status).send(page(title, inner));
}

function prefsForm(sub, action) {
  const types = new Set(sub.types || []);
  return `<form method="post" action="${esc(action)}">
<input type="hidden" name="id" value="${esc(sub.id)}">
<input type="hidden" name="sig" value="${esc(token(sub.id, 'manage'))}">
<div class="f"><label for="place">Area</label>
<input id="place" name="city" type="text" maxlength="80" value="${esc((sub.place_label || '').replace(/^within \d+ miles of /, ''))}" required>
<p class="note">A city, a US state, or a country. A city uses the distance below.</p></div>
<div class="f"><label for="radius">Distance for a city</label>
<select id="radius" name="radius">${[40, 80, 161, 402].map((km) => `<option value="${km}"${Number(sub.radius_km) === km || (!sub.radius_km && km === 80) ? ' selected' : ''}>${Math.round(km / 1.609)} miles</option>`).join('')}</select></div>
<div class="f"><span>Event types</span>
<div class="types">${TYPES.map((t) => `<label><input type="checkbox" name="types" value="${esc(t)}"${types.size === 0 || types.has(t) ? ' checked' : ''}> ${esc(t)}</label>`).join('')}</div>
<p class="note">Leave all on for every type.</p></div>
<div class="f"><label for="online">Online events</label>
<select id="online" name="online">
<option value="region"${sub.online === 'region' ? ' selected' : ''}>From groups in this region</option>
<option value="all"${sub.online === 'all' ? ' selected' : ''}>From anywhere</option>
<option value="none"${sub.online === 'none' ? ' selected' : ''}>Not at all</option>
</select></div>
<div class="f"><label for="frequency">How often</label>
<select id="frequency" name="frequency">
<option value="both"${sub.frequency === 'both' ? ' selected' : ''}>New events, and a weekly list</option>
<option value="new"${sub.frequency === 'new' ? ' selected' : ''}>Only new events</option>
<option value="weekly"${sub.frequency === 'weekly' ? ' selected' : ''}>Only the weekly list</option>
</select></div>
<button class="go" type="submit">Save</button>
</form>
<p class="note" style="margin-top:1.5rem"><a href="${esc(links(sub.id).unsubscribe)}">Unsubscribe</a></p>`;
}

async function loadEvents() {
  return listedEvents(await listPublished());
}

function cronAllowed(req) {
  const secret = process.env.CRON_SECRET;
  if (secret) return req.headers.authorization === `Bearer ${secret}`;
  return process.env.SITE_ENV === 'production' || process.env.VERCEL_ENV === 'production' || process.env.ALERTS_JOB === '1';
}

async function runNew(now = Date.now()) {
  const events = (await loadEvents()).filter((e) => dueNew(e, now) && e.end >= new Date(now).toISOString().slice(0, 10));
  const subs = (await activeSubscribers()).filter(wantsNew);
  let mailed = 0;
  for (const sub of subs) {
    const seen = await alreadySent(sub.id, 'new');
    const fresh = eventsFor(sub, events).filter((e) => !seen.has(e.id));
    if (!fresh.length) continue;
    const mail = eventsMail(sub, fresh.slice(0, 20), 'new');
    const sent = await deliver(sub, mail, `alert-new/${sub.id}/${fresh.map((e) => e.id).sort().join(',').slice(0, 180)}`);
    if (!sent.skipped) {
      await markSent(sub.id, fresh.map((e) => e.id), 'new');
      await touchAlert(sub.id, 'alert');
      mailed++;
    }
  }
  return { mailed, events: events.length, subscribers: subs.length };
}

async function runDigest(now = Date.now()) {
  const today = new Date(now).toISOString().slice(0, 10);
  const until = new Date(now + 21 * 864e5).toISOString().slice(0, 10);
  const events = (await loadEvents()).filter((e) => e.end >= today);
  const subs = (await activeSubscribers()).filter((s) => wantsWeekly(s) && dueDigest(s, now));
  let mailed = 0;
  for (const sub of subs) {
    const coming = eventsFor(sub, events, { from: today, to: until }).slice(0, 20);
    if (!coming.length) {
      await touchAlert(sub.id, 'digest');
      continue;
    }
    const mail = eventsMail(sub, coming, 'weekly');
    const sent = await deliver(sub, mail, `alert-weekly/${sub.id}/${today}`);
    if (!sent.skipped) {
      await markSent(sub.id, coming.map((e) => e.id), 'weekly');
      await touchAlert(sub.id, 'digest');
      mailed++;
    }
  }
  return { mailed, subscribers: subs.length };
}

async function runBlast({ eventId, subject, message, place }) {
  if ((await blastsToday()) >= 3) return { error: 'Three announcements have already gone out today.', status: 429 };
  const events = await loadEvents();
  const event = eventId ? events.find((e) => e.id === eventId) : null;
  const area = place || (event ? (event.city && event.at?.[0] ? `n:${event.at[0][0]},${event.at[0][1]},80|${event.city}, ${event.country}` : event.country ? `c:${event.country}` : '') : '');
  if (!area) return { error: 'Name an event or an area.', status: 400 };
  const text = String(message || '').trim();
  if (!text || text.length > 2000) return { error: 'Write a short announcement.', status: 400 };
  const inArea = { place: area, online: 'none', types: [] };
  const audience = (await activeSubscribers()).filter((s) => {
    if (event) return eventsFor(s, [event]).length > 0;
    return eventsFor({ ...s, place: area, online: 'none' }, events).length > 0 || eventsFor(inArea, eventsFor(s, events)).length > 0;
  });
  let mailed = 0;
  for (const sub of audience) {
    const mail = blastMail(sub, { subject, message: text, events: event ? [event] : [] });
    const sent = await deliver(sub, mail, `alert-blast/${sub.id}/${Date.now()}`);
    if (!sent.skipped) mailed++;
  }
  await logBlast(eventId, mailed);
  return { mailed, audience: audience.length };
}

export default async function handler(req, res) {
  const q = queryOf(req);
  const pageName = String(q.page || '');
  const job = String(q.job || '');

  try {
    if (job) {
      if (req.method !== 'GET') return res.status(405).json({ error: 'Use GET.' });
      if (!cronAllowed(req)) return res.status(401).json({ error: 'Not allowed.' });
      if (job === 'new') return res.status(200).json(await runNew());
      if (job === 'digest') return res.status(200).json(await runDigest());
      if (job === 'hourly') {
        const fresh = await runNew();
        const weekly = new Date().getUTCDay() === 0 ? await runDigest() : { mailed: 0, skipped: true };
        return res.status(200).json({ new: fresh, digest: weekly });
      }
      return res.status(400).json({ error: 'Unknown job.' });
    }

    if (pageName === 'confirm' || (!pageName && q.action === 'confirm')) {
      const id = String(q.id || '');
      if (!checkToken(id, 'confirm', q.sig, q.exp)) return sendHtml(res, 403, 'Link not valid', '<h1>This link is not valid</h1><p class="note">Open the newest confirmation email, or sign up again.</p>');
      if (req.method !== 'POST') {
        return sendHtml(res, 200, 'Confirm email alerts', `<h1>Confirm email alerts?</h1>
<p class="note">This address will get mail about events in the area you chose.</p>
<form method="post" action="/alerts/confirm"><input type="hidden" name="id" value="${esc(id)}"><input type="hidden" name="exp" value="${esc(q.exp)}"><input type="hidden" name="sig" value="${esc(q.sig)}">
<button class="go" type="submit">Confirm</button></form>`);
      }
      const sub = await confirmSubscriber(id);
      if (!sub) return sendHtml(res, 404, 'Not found', '<h1>That signup is gone</h1><p class="note">Sign up again from the calendar.</p>');
      try { await deliver(sub, welcomeMail(sub), `alert-welcome/${sub.id}`); } catch (err) { console.error('welcome mail failed:', err.message); }
      return sendHtml(res, 200, 'Confirmed', `<h1>You are on the list</h1><p class="note">${esc(frequencyText(sub.frequency))}</p><p><a href="${esc(links(sub.id).manage)}">Manage preferences</a></p>`);
    }

    if (pageName === 'unsubscribe' || q.action === 'unsubscribe') {
      const id = String(q.id || '');
      const oneClick = req.method === 'POST' && (q['List-Unsubscribe'] === 'One-Click' || String(req.headers['content-type'] || '').includes('application/x-www-form-urlencoded'));
      if (!checkToken(id, 'unsubscribe', q.sig, q.exp) && !verify(id, 'manage', q.sig)) {
        return sendHtml(res, 403, 'Link not valid', '<h1>This link is not valid</h1><p class="note">Use the unsubscribe link in the newest email.</p>');
      }
      if (req.method === 'POST') {
        await unsubscribe(id);
        if (oneClick && q['List-Unsubscribe'] === 'One-Click') {
          res.setHeader('cache-control', 'no-store');
          return res.status(200).end();
        }
        return sendHtml(res, 200, 'Unsubscribed', '<h1>You are unsubscribed</h1><p class="note">This address will get no more event alerts.</p>');
      }
      return sendHtml(res, 200, 'Unsubscribe', `<h1>Stop these emails?</h1>
<form method="post" action="/alerts/unsubscribe"><input type="hidden" name="id" value="${esc(id)}"><input type="hidden" name="exp" value="${esc(q.exp || '')}"><input type="hidden" name="sig" value="${esc(q.sig)}">
<button class="go" type="submit">Unsubscribe</button></form>`);
    }

    if (pageName === 'manage') {
      const id = String(q.id || '');
      if (!verify(id, 'manage', q.sig)) return sendHtml(res, 403, 'Link not valid', '<h1>This link is not valid</h1><p class="note">Use the manage link in the newest email.</p>');
      const sub = await getSubscriber(id);
      if (!sub || sub.status !== 'active') return sendHtml(res, 404, 'Not found', '<h1>This address is not on the list</h1>');
      if (req.method === 'POST') {
        const prefs = readPrefs({ ...q, email: sub.email, types: [].concat(q.types || []) });
        if (prefs.error) return sendHtml(res, 400, 'Check the form', `<h1>Check the form</h1><p class="note">${esc(prefs.error)}</p>${prefsForm(sub, '/alerts/manage')}`);
        const saved = await savePrefs(id, prefs);
        return sendHtml(res, 200, 'Saved', `<h1>Preferences saved</h1><p class="note">Mail will cover events ${esc(saved.place_label)}.</p>${prefsForm(saved, '/alerts/manage')}`);
      }
      return sendHtml(res, 200, 'Manage email alerts', `<h1>Email alerts</h1><p class="note">${esc(sub.email)} · ${esc(sub.place_label)}</p>${prefsForm(sub, '/alerts/manage')}`);
    }

    if (pageName === 'send') {
      if (!verify('alerts', 'admin', q.sig)) return sendHtml(res, 403, 'Not allowed', '<h1>This page is only for the owner</h1>');
      if (req.method === 'POST') {
        const result = await runBlast({ eventId: String(q.event || ''), subject: String(q.subject || ''), message: String(q.message || ''), place: String(q.place || '') });
        if (result.error) return sendHtml(res, result.status, 'Not sent', `<h1>Not sent</h1><p class="note">${esc(result.error)}</p>`);
        return sendHtml(res, 200, 'Sent', `<h1>Announcement sent</h1><p class="note">${result.mailed} of ${result.audience} subscribers were mailed.</p>`);
      }
      return sendHtml(res, 200, 'Send an announcement', `<h1>Send an announcement</h1>
<p class="note">Only confirmed subscribers in the event’s area get it. Three a day.</p>
<form method="post" action="/alerts/send?sig=${esc(q.sig)}">
<div class="f"><label for="event">Event id</label><input id="event" name="event" type="text" maxlength="200" placeholder="2027-03-12-reading-group"></div>
<div class="f"><label for="place">Or an area</label><input id="place" name="place" type="text" maxlength="120" placeholder="c:Germany"></div>
<div class="f"><label for="subject">Subject</label><input id="subject" name="subject" type="text" maxlength="120" required></div>
<div class="f"><label for="message">Message</label><textarea id="message" name="message" maxlength="2000" required></textarea></div>
<button class="go" type="submit">Send</button>
</form>`);
    }

    if (pageName === 'ask' || q.action === 'ask') {
      if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST.' });
      if (q.website) return res.status(200).json({ status: 'sent' });
      const eventId = String(q.event || '').slice(0, 200);
      const message = String(q.message || '').trim();
      const email = String(q.email || '').trim();
      if (!eventId || !message) return res.status(400).json({ error: 'Name the event and write the announcement.' });
      const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
      if ((await recentSignups(hashIp(ip))) >= 5) return res.status(429).json({ error: 'Too many requests for now. Try again later.' });
      await sendMail({
        subject: 'Organizer asked for an area announcement',
        html: `<p>An organizer asked to announce an event to people nearby.</p>
<p>Event: ${esc(eventId)}<br>Reply: ${esc(email || 'none')}</p>
<p style="white-space:pre-wrap">${esc(message)}</p>
<p><a href="${esc(links('x').blast)}&event=${encodeURIComponent(eventId)}">Open the send page</a></p>`,
        replyTo: email || undefined,
      });
      return res.status(200).json({ status: 'sent' });
    }

    // Public signup.
    if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST.' });
    if (q.website) return res.status(200).json({ status: 'pending' });
    const prefs = readPrefs(q);
    if (prefs.error) return res.status(400).json({ error: prefs.error });
    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
    const ipHash = hashIp(ip);
    if ((await recentSignups(ipHash)) >= 5) return res.status(429).json({ error: 'Too many signups from this connection. Try again in an hour.' });
    const saved = await upsertPending({ ...prefs, id: newId(), ipHash });
    if (saved.status === 'active') {
      await savePrefs(saved.id, prefs);
      return res.status(200).json({ status: 'updated', message: 'This address was already confirmed. Its area is updated.' });
    }
    let mailed = false;
    try {
      const sent = await deliver(saved, confirmMail(saved), `alert-confirm/${saved.id}/${saved.place}`);
      mailed = !sent.skipped;
    } catch (err) {
      console.error('confirm mail failed:', err.message);
      return res.status(500).json({ error: 'The confirmation email could not be sent. Try again in a minute.' });
    }
    return res.status(200).json({
      status: 'pending',
      mailed,
      message: mailed ? 'Check your email and confirm the address.' : 'Saved. On this copy of the site, mail only goes to the owner.',
    });
  } catch (err) {
    console.error('alerts failed:', err.message);
    if (pageName) return sendHtml(res, 500, 'Error', '<h1>Something went wrong</h1><p class="note">Try again in a minute.</p>');
    return res.status(500).json({ error: 'The signup could not be saved. Try again in a minute.' });
  }
}
